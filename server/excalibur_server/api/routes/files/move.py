from typing import Annotated
from uuid import UUID

from fastapi import BackgroundTasks, Body, Depends, HTTPException, status
from fastapi.responses import PlainTextResponse
from pydantic import Base64Bytes, BaseModel, Field, field_validator
from sqlalchemy.exc import IntegrityError

from excalibur_server.api.path_handling import get_user_item
from excalibur_server.api.routes.files import add_folder_change, encrypted_router
from excalibur_server.src.auth.credentials import Credentials, get_credentials
from excalibur_server.src.db.operations import get_item_ancestors, get_session, mark_dirty, write_lock
from excalibur_server.src.db.tables import FSItem
from excalibur_server.src.files.structures import MAX_BATCH_ITEMS, NAME_TAG_SIZE
from excalibur_server.src.users import get_user_from_id


class MoveRequest(BaseModel):
    dest_id: str
    "The ID of the directory to move the items into (`.` to specify the root directory)"
    items: dict[UUID, Base64Bytes] = Field(max_length=MAX_BATCH_ITEMS)
    "Mapping of the IDs of the items to move to their new name tags, which are bound to the new parent"

    @field_validator("items")
    @classmethod
    def validate_name_tags(cls, value: dict[UUID, bytes]) -> dict[UUID, bytes]:
        for name_tag in value.values():
            if len(name_tag) != NAME_TAG_SIZE:
                raise ValueError(f"name tags must be exactly {NAME_TAG_SIZE} bytes")
        return value


def _get_items_to_move(request: MoveRequest, root_id: UUID, dest_folder: FSItem) -> list[FSItem]:
    """
    Gets the items to move, checking that each of them can be moved.

    :param request: the move request
    :param root_id: the ID of the user's root directory
    :param dest_folder: the destination folder
    :returns: the items to move
    :raises HTTPException: if any item cannot be moved
    """

    items = []
    for item_id in request.items:
        item = get_user_item(str(item_id), root_id)
        if not item:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Item '{item_id}' not found")

        # Prohibit moving the root directory
        if item.id == root_id:
            raise HTTPException(status_code=status.HTTP_412_PRECONDITION_FAILED, detail="Cannot move root directory")

        # Raise conflict if the new location is the same as the current location
        if item.parent_id == dest_folder.id:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Item already exists at destination")

        items.append(item)

    return items


@encrypted_router.post(
    "/move",
    name="Move Items",
    responses={
        status.HTTP_200_OK: {"description": "Items moved", "content": None},
        status.HTTP_404_NOT_FOUND: {"description": "Item/destination not found"},
        status.HTTP_409_CONFLICT: {"description": "Item already exists at destination"},
        status.HTTP_412_PRECONDITION_FAILED: {
            "description": "Cannot move root directory, or move a directory into itself or one of its subdirectories"
        },
    },
    response_class=PlainTextResponse,
)
async def move_endpoint(
    background_tasks: BackgroundTasks,
    credentials: Annotated[Credentials, Depends(get_credentials)],
    request: Annotated[MoveRequest, Body(description="The destination and the items to move into it")],
):
    """
    Moves multiple files and directories into the same directory at once.

    Cannot move root directory (`.`), nor move a directory into itself or one of its subdirectories.

    Each name tag is bound to the item's parent, so the client has to provide the new tag of every
    item. The items' encrypted names do not change.

    Note that if one move fails, none of the items are moved.
    """

    root_id = get_user_from_id(credentials.user_id).fsitem_id

    # Get the destination folder
    dest_folder = get_user_item(request.dest_id, root_id)
    if not dest_folder or not dest_folder.is_folder:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Destination not found")

    items = _get_items_to_move(request, root_id, dest_folder)

    # Prohibit moving a directory into itself or its own subtree
    # (Note: the destination's ancestors include the destination itself)
    folder_ids = {item.id for item in items if item.is_folder}
    if folder_ids and any(ancestor.id in folder_ids for ancestor in get_item_ancestors(dest_folder.id)):
        raise HTTPException(
            status_code=status.HTTP_412_PRECONDITION_FAILED,
            detail="Cannot move a directory into itself or one of its subdirectories",
        )

    # Move the items in a single transaction, so that a conflict undoes every move. The dirty marking is part of the
    # transaction, so that it can never be missing for a move that went through
    item_ids = [item.id for item in items]
    with write_lock, get_session() as session:
        try:
            with session.begin():
                # Dirty the original paths' parents
                mark_dirty(item_ids, session)

                for item in items:
                    db_item = session.get(FSItem, item.id)
                    db_item.parent_id = dest_folder.id
                    db_item.name_tag = request.items[item.id]
                    session.add(db_item)
                session.flush()

                # Dirty the destination path's parents
                mark_dirty(item_ids, session)
        except IntegrityError:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Item already exists at destination")

    # Notify folder changes
    for parent_id in {item.parent_id for item in items}:  # Sources
        background_tasks.add_task(add_folder_change, credentials, parent_id)
    if items:
        background_tasks.add_task(add_folder_change, credentials, dest_folder.id)  # Destination
