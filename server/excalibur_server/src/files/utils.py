from collections.abc import Iterable
from uuid import UUID

from sqlalchemy.orm import Session
from sqlmodel import select

from excalibur_server.api.logging import logger
from excalibur_server.src.config import CONFIG
from excalibur_server.src.db.operations import get_item, get_items_in_folder, get_session, mark_dirty_many
from excalibur_server.src.db.tables import FSItem
from excalibur_server.src.files.structures import Directory, File


# Helper functions
def _collect_subtrees(session: Session, items: list[FSItem]) -> list[FSItem]:
    """
    Collects the items and everything inside them.

    :param session: the session to read with
    :param items: the top-level items
    :returns: the rows of all the items in breadth-first order, so reversing it puts children before parents
    """

    ordered: list[FSItem] = []
    seen_ids: set[UUID] = set()
    queue: list[FSItem] = []

    for item in items:
        db_item = session.get(FSItem, item.id)
        if db_item is not None and db_item.id not in seen_ids:
            seen_ids.add(db_item.id)
            queue.append(db_item)

    while queue:
        curr = queue.pop(0)
        ordered.append(curr)
        if not curr.is_folder:
            continue

        for child in session.execute(select(FSItem).where(FSItem.parent_id == curr.id)).scalars():
            if child.id not in seen_ids:  # Guards against circular references
                seen_ids.add(child.id)
                queue.append(child)

    return ordered


# Main functions
def listdir(folder_id: UUID) -> Directory | None:
    """
    Lists the contents of a directory.

    :param folder_id: the ID of the folder to list
    :return: a `Directory` object with a list of `File` and `Directory` objects, or `None` if the
        folder does not exist or is not a directory
    """

    folder = get_item(folder_id)
    if folder is None or not folder.is_folder:
        return None

    fsitems = get_items_in_folder(folder_id)

    items = []
    for fsitem in fsitems:
        if fsitem.is_folder:
            items.append(Directory.from_fsitem(fsitem))
        else:
            items.append(File.from_fsitem(fsitem))

    directory = Directory.from_fsitem(folder)
    directory.items = items
    return directory


def rmitem(items: Iterable[FSItem]):
    """
    Removes several files and directories (along with everything inside the directories) at the same
    time.

    None of the items may be a descendant of another one.

    :param items: the items to remove
    """

    items = list(items)
    if not items:
        return

    with get_session() as session, session.begin():
        mark_dirty_many({item.parent_id for item in items if item.parent_id is not None}, session)

        ordered = _collect_subtrees(session, items)
        file_paths = [CONFIG.storage.vault_folder / item.system_path for item in ordered if not item.is_folder]

        for db_item in reversed(ordered):
            session.delete(db_item)

    for path in file_paths:
        try:
            path.unlink(missing_ok=True)
        except OSError as e:
            logger.warning(f"Could not remove file '{path.name}' after deleting its item: {e}")
