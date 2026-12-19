from base64 import b64decode, b64encode
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session

from excalibur_server.api.app import app
from excalibur_server.src.db.operations import add_item, get_item, get_item_by_name_tag, get_session, remove_item
from excalibur_server.src.db.tables import FSItem
from excalibur_server.src.files.structures import MAX_BATCH_ITEMS


def _make(db_session: Session, root_id, parent_id, name: str, name_fields, is_folder: bool = False) -> FSItem:
    item = FSItem(parent_id=parent_id, root_id=root_id, is_folder=is_folder, **name_fields(parent_id, name))
    db_session.add(item)
    db_session.commit()
    return item


def _wipe(root_id, db_session: Session):
    """
    Removes everything that the test created in the user's vault (items may have moved anywhere).
    """

    db_session.rollback()
    db_session.expire_all()
    with get_session() as session, session.begin():
        for item in session.query(FSItem).filter(FSItem.root_id == root_id, FSItem.id != root_id).all():
            session.delete(item)


@pytest.fixture
def move_body(encrypted_name):
    def _move_body(dest_id: UUID | str, *named_items: tuple[FSItem | UUID, str]) -> dict:
        # Tags are bound to the parent, so we compute the tag as if the item were in the destination
        tag_parent = UUID(str(dest_id)) if dest_id != "." else UUID(int=0)
        return {
            "dest_id": str(dest_id),
            "items": {
                str(getattr(item, "id", item)): encrypted_name(tag_parent, name)["name_tag"]
                for item, name in named_items
            },
        }

    return _move_body


class TestMove:
    @pytest.fixture
    def move_folder(self, test_user, db_session: Session, name_fields) -> tuple[FSItem, FSItem]:
        root_id = test_user["root_id"]
        containing = _make(db_session, root_id, root_id, "move-folder", name_fields, True)
        move_into = _make(db_session, root_id, containing.id, "move-into", name_fields, True)
        yield containing, move_into

        _wipe(root_id, db_session)

    @pytest.fixture
    def files(self, test_user, db_session: Session, move_folder, name_fields) -> list[FSItem]:
        containing, _ = move_folder
        return [_make(db_session, test_user["root_id"], containing.id, f"m-file-{i}", name_fields) for i in range(3)]

    def test_no_auth(self, move_body):
        response = TestClient(app).post("/api/files/move", json=move_body(uuid4(), (uuid4(), "x")))
        assert response.status_code == 401

    def test_move_multiple(self, auth_client: TestClient, files, move_folder, move_body):
        _, move_into = move_folder
        originals = {file.id: file.name_enc for file in files}

        body = move_body(move_into.id, *((file, f"m-file-{i}") for i, file in enumerate(files)))
        response = auth_client.post("/api/files/move", json=body)
        assert response.status_code == 200

        for file in files:
            moved = get_item(file.id)
            assert moved.parent_id == move_into.id
            assert moved.name_tag == b64decode(body["items"][str(file.id)])
            assert moved.name_enc == originals[file.id]  # The encrypted name does not change
            assert get_item_by_name_tag(move_into.id, moved.name_tag).id == file.id

    def test_move_with_encrypted_body(self, encrypted_post, files, move_folder, move_body):
        _, move_into = move_folder
        response = encrypted_post(
            "/api/files/move", move_body(move_into.id, (files[0], "m-file-0"), (files[1], "m-file-1"))
        )
        assert response.status_code == 200
        assert get_item(files[0].id).parent_id == move_into.id
        assert get_item(files[1].id).parent_id == move_into.id
        assert get_item(files[2].id).parent_id == move_folder[0].id

    def test_move_empty(self, auth_client: TestClient, files, move_folder, move_body):
        assert auth_client.post("/api/files/move", json=move_body(move_folder[1].id)).status_code == 200
        assert all(get_item(file.id).parent_id == move_folder[0].id for file in files)

    def test_move_into_root(self, auth_client: TestClient, test_user, files, move_body):
        root_id = test_user["root_id"]
        response = auth_client.post("/api/files/move", json=move_body(root_id, (files[0], "m-file-0")))
        assert response.status_code == 200
        assert get_item(files[0].id).parent_id == root_id

    def test_move_into_root_with_dot(self, auth_client: TestClient, test_user, files, encrypted_name):
        root_id = test_user["root_id"]
        body = {"dest_id": ".", "items": {str(files[0].id): encrypted_name(root_id, "m-file-0")["name_tag"]}}
        assert auth_client.post("/api/files/move", json=body).status_code == 200
        assert get_item(files[0].id).parent_id == root_id

    def test_nonexistent_item_changes_nothing(self, auth_client: TestClient, files, move_folder, move_body):
        body = move_body(move_folder[1].id, (files[0], "m-file-0"), (uuid4(), "x"))
        assert auth_client.post("/api/files/move", json=body).status_code == 404
        assert get_item(files[0].id).parent_id == move_folder[0].id

    def test_item_of_another_user_changes_nothing(
        self, auth_client: TestClient, db_session: Session, files, move_folder, move_body
    ):
        other_root = FSItem(parent_id=None, root_id=uuid4(), is_folder=True)
        other_item = FSItem(parent_id=other_root.id, root_id=other_root.id, name_enc=b"orig", name_tag=b"\x0c" * 32)
        db_session.add_all([other_root, other_item])
        db_session.commit()
        other_root_id, other_item_id = other_root.id, other_item.id

        try:
            body = move_body(move_folder[1].id, (files[0], "m-file-0"), (other_item_id, "x"))
            assert auth_client.post("/api/files/move", json=body).status_code == 404
            assert get_item(files[0].id).parent_id == move_folder[0].id
            assert get_item(other_item_id).parent_id == other_root_id
        finally:
            db_session.delete(db_session.get(FSItem, other_item_id))
            db_session.delete(db_session.get(FSItem, other_root_id))
            db_session.commit()

    def test_into_folder_of_another_user(self, auth_client: TestClient, db_session: Session, files, move_body):
        other_root = FSItem(parent_id=None, root_id=uuid4(), is_folder=True)
        db_session.add(other_root)
        db_session.commit()
        other_root_id = other_root.id

        try:
            body = move_body(other_root_id, (files[0], "m-file-0"))
            assert auth_client.post("/api/files/move", json=body).status_code == 404
            assert get_item(files[0].id).parent_id != other_root_id
        finally:
            db_session.delete(db_session.get(FSItem, other_root_id))
            db_session.commit()

    def test_destination_nonexistent(self, auth_client: TestClient, files, move_body):
        assert auth_client.post("/api/files/move", json=move_body(uuid4(), (files[0], "x"))).status_code == 404

    def test_destination_is_a_file(self, auth_client: TestClient, files, move_body):
        response = auth_client.post("/api/files/move", json=move_body(files[1].id, (files[0], "m-file-0")))
        assert response.status_code == 404

    def test_dest_same_as_current(self, auth_client: TestClient, files, move_folder, move_body):
        response = auth_client.post("/api/files/move", json=move_body(move_folder[0].id, (files[0], "m-file-0")))
        assert response.status_code == 409

    def test_one_already_in_destination_changes_nothing(
        self, auth_client: TestClient, test_user, db_session: Session, files, move_folder, move_body, name_fields
    ):
        _, move_into = move_folder
        inside = _make(db_session, test_user["root_id"], move_into.id, "m-inside", name_fields)

        body = move_body(move_into.id, (files[0], "m-file-0"), (inside, "m-inside"))
        assert auth_client.post("/api/files/move", json=body).status_code == 409
        assert get_item(files[0].id).parent_id == move_folder[0].id

    def test_move_root(self, auth_client: TestClient, test_user, files, move_folder, move_body):
        body = move_body(move_folder[1].id, (files[0], "m-file-0"), (test_user["root_id"], "x"))
        assert auth_client.post("/api/files/move", json=body).status_code == 412
        assert get_item(files[0].id).parent_id == move_folder[0].id

    def test_collision_with_existing_rolls_back(
        self, auth_client: TestClient, test_user, db_session: Session, files, move_folder, move_body, name_fields
    ):
        _, move_into = move_folder
        _make(db_session, test_user["root_id"], move_into.id, "m-file-1", name_fields)  # Same name as `files[1]`
        original_tags = {file.id: file.name_tag for file in files}

        body = move_body(move_into.id, *((file, f"m-file-{i}") for i, file in enumerate(files)))
        assert auth_client.post("/api/files/move", json=body).status_code == 409

        for file in files:
            item = get_item(file.id)
            assert item.parent_id == move_folder[0].id
            assert item.name_tag == original_tags[file.id]

    def test_duplicate_tags_in_batch_roll_back(self, auth_client: TestClient, files, move_folder, move_body):
        _, move_into = move_folder
        body = move_body(move_into.id, (files[0], "same-name"), (files[1], "same-name"))
        assert auth_client.post("/api/files/move", json=body).status_code == 409
        assert get_item(files[0].id).parent_id == move_folder[0].id
        assert get_item(files[1].id).parent_id == move_folder[0].id

    def test_invalid_tags(self, auth_client: TestClient, files, move_folder):
        dest = str(move_folder[1].id)
        for body in (
            {"dest_id": dest, "items": {str(files[0].id): b64encode(b"short").decode()}},
            {"dest_id": dest, "items": {"not-a-uuid": b64encode(b"\x01" * 32).decode()}},
            {"dest_id": dest},
            {"items": {}},
            {"dest_id": dest, "name_tag": b64encode(b"\x01" * 32).decode()},  # The old body format
        ):
            assert auth_client.post("/api/files/move", json=body).status_code == 422
        assert get_item(files[0].id).parent_id == move_folder[0].id

    def test_too_many_items(self, auth_client: TestClient, move_folder):
        tag = b64encode(b"\x01" * 32).decode()
        body = {"dest_id": str(move_folder[1].id), "items": {str(uuid4()): tag for _ in range(MAX_BATCH_ITEMS + 1)}}
        assert auth_client.post("/api/files/move", json=body).status_code == 422

    def test_notifies_each_folder_once(
        self, auth_client: TestClient, test_user, files, move_folder, move_body, notified
    ):
        calls = notified("move")
        root_id = test_user["root_id"]
        # `files[0]` starts in the root, so there are two distinct source folders
        auth_client.post("/api/files/move", json=move_body(root_id, (files[0], "m-file-0"))).raise_for_status()
        calls.clear()

        body = move_body(move_folder[1].id, (files[0], "m-file-0"), (files[1], "m-file-1"), (files[2], "m-file-2"))
        assert auth_client.post("/api/files/move", json=body).status_code == 200
        assert sorted(calls, key=str) == sorted([root_id, move_folder[0].id, move_folder[1].id], key=str)


class TestMoveIntoSubtree:
    @pytest.fixture
    def tree(self, test_user, name_fields) -> dict[str, FSItem]:
        """
        top
        ├── child
        │   └── grandchild
        └── sibling
        """

        root_id = test_user["root_id"]

        top = FSItem(parent_id=root_id, root_id=root_id, is_folder=True, **name_fields(root_id, "subtree-top"))
        child = FSItem(parent_id=top.id, root_id=root_id, is_folder=True, **name_fields(top.id, "child"))
        grandchild = FSItem(parent_id=child.id, root_id=root_id, is_folder=True, **name_fields(child.id, "grandchild"))
        sibling = FSItem(parent_id=top.id, root_id=root_id, is_folder=True, **name_fields(top.id, "sibling"))
        items = {"top": top, "child": child, "grandchild": grandchild, "sibling": sibling}
        ids = {key: item.id for key, item in items.items()}
        try:
            for item in items.values():
                add_item(item)

            # `add_item` detaches the instances, so hand out fresh copies
            yield {key: get_item(item_id) for key, item_id in ids.items()}
        finally:
            for key in ("grandchild", "sibling", "child", "top"):
                if get_item(ids[key]) is not None:
                    remove_item(ids[key])

    def test_into_itself(self, auth_client: TestClient, tree, move_body):
        response = auth_client.post("/api/files/move", json=move_body(tree["child"].id, (tree["child"], "child")))
        assert response.status_code == 412
        assert get_item(tree["child"].id).parent_id == tree["top"].id

    def test_into_child(self, auth_client: TestClient, tree, move_body):
        response = auth_client.post("/api/files/move", json=move_body(tree["child"].id, (tree["top"], "subtree-top")))
        assert response.status_code == 412
        assert get_item(tree["top"].id).parent_id != tree["child"].id

    def test_into_grandchild(self, auth_client: TestClient, tree, move_body):
        body = move_body(tree["grandchild"].id, (tree["top"], "subtree-top"))
        assert auth_client.post("/api/files/move", json=body).status_code == 412
        assert get_item(tree["top"].id).parent_id != tree["grandchild"].id

    def test_into_descendant_of_another_selected_folder(self, auth_client: TestClient, test_user, tree, move_body):
        # `sibling` is fine on its own, but `top` cannot go into `grandchild`
        body = move_body(tree["grandchild"].id, (tree["sibling"], "sibling"), (tree["top"], "subtree-top"))
        assert auth_client.post("/api/files/move", json=body).status_code == 412
        assert get_item(tree["sibling"].id).parent_id == tree["top"].id

    def test_into_sibling_is_allowed(self, auth_client: TestClient, tree, move_body):
        response = auth_client.post("/api/files/move", json=move_body(tree["sibling"].id, (tree["child"], "child")))
        assert response.status_code == 200
        assert get_item(tree["child"].id).parent_id == tree["sibling"].id

    def test_into_parent_of_ancestor_is_allowed(self, auth_client: TestClient, test_user, tree, move_body):
        # Moving a deep folder up to the root is fine
        root_id = test_user["root_id"]
        response = auth_client.post("/api/files/move", json=move_body(root_id, (tree["grandchild"], "grandchild")))
        assert response.status_code == 200
        assert get_item(tree["grandchild"].id).parent_id == root_id

    def test_selected_parent_and_child_move_independently(self, auth_client: TestClient, test_user, tree, move_body):
        root_id = test_user["root_id"]
        body = move_body(root_id, (tree["child"], "child"), (tree["grandchild"], "grandchild"))
        assert auth_client.post("/api/files/move", json=body).status_code == 200
        assert get_item(tree["child"].id).parent_id == root_id
        assert get_item(tree["grandchild"].id).parent_id == root_id


class TestMoveMerkleEffects:
    @pytest.fixture
    def move_tree(self, test_user, name_fields) -> dict:
        root_id = test_user["root_id"]

        source = FSItem(parent_id=root_id, root_id=root_id, is_folder=True, **name_fields(root_id, "merkle-move-src"))
        destination = FSItem(
            parent_id=root_id, root_id=root_id, is_folder=True, **name_fields(root_id, "merkle-move-dst")
        )
        item = FSItem(parent_id=source.id, root_id=root_id, size=1, **name_fields(source.id, "merkle-move.txt"))
        item_2 = FSItem(parent_id=source.id, root_id=root_id, size=1, **name_fields(source.id, "merkle-move-2.txt"))
        ids = {"source": source.id, "destination": destination.id, "item": item.id, "item_2": item_2.id}

        for fsitem in (source, destination, item, item_2):
            add_item(fsitem)

        yield ids

        for key in ("item", "item_2", "destination", "source"):
            if get_item(ids[key]) is not None:
                remove_item(ids[key])

    def test_move_marks_both_chains_dirty(
        self, test_user, auth_client: TestClient, move_tree: dict, mark_clean, assert_dirty, move_body
    ):
        root_id = test_user["root_id"]

        mark_clean(move_tree["item"])
        mark_clean(move_tree["item_2"])
        mark_clean(move_tree["destination"])

        source_version = get_item(move_tree["source"]).version
        destination_version = get_item(move_tree["destination"]).version
        item_version = get_item(move_tree["item"]).version

        body = move_body(
            move_tree["destination"], (move_tree["item"], "merkle-move.txt"), (move_tree["item_2"], "merkle-move-2.txt")
        )
        response = auth_client.post("/api/files/move", json=body)
        assert response.status_code == 200

        assert get_item(move_tree["item"]).parent_id == move_tree["destination"]

        # Both the folder the items left and the folder they arrived in are now dirty
        assert_dirty(move_tree["source"], source_version)
        assert_dirty(move_tree["destination"], destination_version)
        assert_dirty(move_tree["item"], item_version)
        assert get_item(root_id).node_hash is None

    def test_failed_move_leaves_tree_clean(self, auth_client: TestClient, move_tree: dict, mark_clean, move_body):
        mark_clean(move_tree["item"])
        source_version = get_item(move_tree["source"]).version

        body = move_body(move_tree["destination"], (move_tree["item"], "a"), (move_tree["item_2"], "a"))
        assert auth_client.post("/api/files/move", json=body).status_code == 409

        assert get_item(move_tree["source"]).version == source_version
        assert get_item(move_tree["source"]).node_hash is not None
