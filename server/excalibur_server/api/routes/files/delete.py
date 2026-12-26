from typing import Annotated
from uuid import UUID

from fastapi import BackgroundTasks, Body, Depends, HTTPException, status
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field

from excalibur_server.api.path_handling import get_user_item
from excalibur_server.api.routes.files import add_folder_change, encrypted_router
from excalibur_server.src.auth.credentials import Credentials, get_credentials
from excalibur_server.src.db.operations import get_item, is_dir_empty
from excalibur_server.src.db.tables import FSItem
from excalibur_server.src.files.structures import MAX_BATCH_ITEMS
from excalibur_server.src.files.utils import rmitem
from excalibur_server.src.users import get_user_from_id


class DeleteRequest(BaseModel):
    item_ids: list[UUID] = Field(max_length=MAX_BATCH_ITEMS)
    "The IDs of the items to delete"
    as_dir: bool = False
    "Whether the request is allowed to delete directories"
    force: bool = False
    "Whether to delete directories even if they are not empty"


def _has_selected_ancestor(item, selected: dict[UUID, FSItem]) -> bool:
    """
    :param item: the item to check
    :param selected: the selected items
    :returns: whether any ancestor of the item is one of the selected items
    """

    seen_ids = {item.id}
    parent_id = item.parent_id
    while parent_id is not None and parent_id not in seen_ids:
        if parent_id in selected:
            return True
        seen_ids.add(parent_id)
        parent = get_item(parent_id)
        parent_id = parent.parent_id if parent is not None else None
    return False


@encrypted_router.post(
    "/delete",
    name="Delete Items",
    responses={
        status.HTTP_200_OK: {"description": "Items deleted", "content": None},
        status.HTTP_400_BAD_REQUEST: {"description": "Cannot delete directories if `as_dir` is not set"},
        status.HTTP_404_NOT_FOUND: {"description": "Item not found"},
        status.HTTP_412_PRECONDITION_FAILED: {"description": "Cannot delete root directory"},
        status.HTTP_417_EXPECTATION_FAILED: {
            "description": "Cannot delete a directory that is not empty (and `force` is not set)"
        },
    },
    response_class=PlainTextResponse,
)
def delete_endpoint(
    background_tasks: BackgroundTasks,
    credentials: Annotated[Credentials, Depends(get_credentials)],
    request: Annotated[DeleteRequest, Body(description="The items to delete, and how to delete them")],
):
    """
    Deletes multiple files and directories at once.

    Note that if any item cannot be deleted, none of the items are deleted.

    If deleting a directory, `as_dir` must be set to `true`. If the directory is not empty, `force`
    must be set to `true`. Note that all files and subdirectories of a deleted directory will be
    deleted as well.
    """

    root_id = get_user_from_id(credentials.user_id).fsitem_id

    # Validate every item before deleting anything
    items: dict[UUID, FSItem] = {}
    for item_id in request.item_ids:
        item = get_user_item(str(item_id), root_id)
        if not item:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Item '{item_id}' not found")

        # Prohibit deletion of the root directory
        if item.id == root_id:
            raise HTTPException(status_code=status.HTTP_412_PRECONDITION_FAILED, detail="Cannot delete root directory")

        items[item.id] = item

    for item in items.values():
        if not item.is_folder:
            continue
        if not request.as_dir:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot delete directory if `as_dir` is not set"
            )
        if not request.force and not is_dir_empty(item.id):
            raise HTTPException(status_code=status.HTTP_417_EXPECTATION_FAILED, detail="Directory is not empty")

    # Drop the items that are inside other selected items, since they are deleted with those items
    top_level_items = [item for item in items.values() if not _has_selected_ancestor(item, items)]
    rmitem(top_level_items)

    # Notify about each affected folder once
    for parent_id in {item.parent_id for item in top_level_items}:
        background_tasks.add_task(add_folder_change, credentials, parent_id)
