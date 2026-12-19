from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlmodel import Session

from excalibur_server.src.db.operations import get_item, get_session, mark_dirty, remove_item, write_lock
from excalibur_server.src.db.tables import FSItem

THREADS = 8
ROUNDS = 25


@pytest.fixture
def folder_chain(db_session: Session):
    root_item = FSItem(name="race-root", is_folder=True, size=0)
    root = root_item.id
    root_item.root_id = root
    folder = FSItem(parent_id=root, root_id=root, name="race-folder", is_folder=True, size=0)
    file = FSItem(parent_id=folder.id, root_id=root, name="race-file", size=1)
    db_session.add(root_item)
    db_session.commit()
    db_session.add(folder)
    db_session.add(file)
    db_session.commit()
    ids = (root, folder.id, file.id)

    yield ids

    for item_id in (ids[2], ids[1], ids[0]):
        if get_item(item_id) is not None:
            remove_item(item_id)


def test_concurrent_writers_do_not_conflict(folder_chain):
    root, _, file = folder_chain
    before = {item_id: get_item(item_id).version for item_id in folder_chain}

    def worker(index: int):
        for _ in range(ROUNDS):
            if index % 2:
                mark_dirty([file])
            else:
                with write_lock, get_session() as session, session.begin():
                    for item_id in folder_chain:
                        node = session.get(FSItem, item_id)
                        node.node_hash = b"hash"
                        node.version += 1
                        session.add(node)

    # Any `Conflict on update!` would be raised out of `result()`
    with ThreadPoolExecutor(max_workers=THREADS) as pool:
        for future in [pool.submit(worker, i) for i in range(THREADS)]:
            future.result()

    # Every write was applied exactly once to every row on the chain
    for item_id in folder_chain:
        assert get_item(item_id).version == before[item_id] + THREADS * ROUNDS
    assert get_item(root).node_hash in (None, b"hash")
