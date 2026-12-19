from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from excalibur_server.api.app import app
from excalibur_server.src.config import CONFIG
from excalibur_server.src.crypto.exef import ExEF
from excalibur_server.src.db.operations import get_item
from excalibur_server.src.db.tables import FSItem
from excalibur_server.src.files.structures import MAX_BATCH_ITEMS


def _body(*items, as_dir: bool = True, force: bool = False) -> dict:
    return {"item_ids": [str(getattr(item, "id", item)) for item in items], "as_dir": as_dir, "force": force}


def _blob(item: FSItem):
    assert not item.is_folder
    return CONFIG.storage.vault_folder / item.system_path


class TestDelete:
    @pytest.fixture
    def tree(self, test_user, db_session: Session, name_fields) -> dict[str, FSItem]:
        root_id = test_user["root_id"]

        def make(name: str, parent: FSItem | None, is_folder: bool = False) -> FSItem:
            parent_id = parent.id if parent else root_id
            item = FSItem(parent_id=parent_id, root_id=root_id, is_folder=is_folder, **name_fields(parent_id, name))
            if not is_folder:
                path = _blob(item)
                path.parent.mkdir(parents=True, exist_ok=True)
                item.size = path.write_bytes(ExEF(b"one demo 16B key").encrypt(name.encode()))
            return item

        top = make("top", None, True)
        tree = {
            "top": top,
            "a": make("a.txt", top),
            "sub": make("sub", top, True),
            "empty": make("empty", None, True),
            "loose": make("loose.txt", None),
        }
        tree["b"] = make("b.txt", tree["sub"])

        db_session.add_all(tree.values())
        db_session.commit()
        yield tree

        for item in tree.values():
            if get_item(item.id) is not None:
                db_session.delete(db_session.get(FSItem, item.id))
            if not item.is_folder:
                _blob(item).unlink(missing_ok=True)
        db_session.commit()

    def test_no_auth(self):
        response = TestClient(app).post("/api/files/delete", json=_body(uuid4()))
        assert response.status_code == 401

    def test_delete_file(self, auth_client: TestClient, tree):
        response = auth_client.post("/api/files/delete", json=_body(tree["loose"], as_dir=False))
        assert response.status_code == 200
        assert get_item(tree["loose"].id) is None
        assert not _blob(tree["loose"]).exists()

    def test_delete_with_encrypted_body(self, encrypted_post, tree):
        response = encrypted_post("/api/files/delete", _body(tree["loose"], tree["empty"]))
        assert response.status_code == 200
        assert get_item(tree["loose"].id) is None
        assert get_item(tree["empty"].id) is None

    def test_delete_empty_list(self, auth_client: TestClient, tree):
        assert auth_client.post("/api/files/delete", json=_body()).status_code == 200
        assert all(get_item(item.id) is not None for item in tree.values())

    def test_delete_mixed_batch_with_contents(self, auth_client: TestClient, tree):
        response = auth_client.post("/api/files/delete", json=_body(tree["top"], tree["loose"], force=True))
        assert response.status_code == 200

        for key in ("top", "a", "sub", "b", "loose"):
            assert get_item(tree[key].id) is None, key
        for key in ("a", "b", "loose"):
            assert not _blob(tree[key]).exists(), key
        assert get_item(tree["empty"].id) is not None

    def test_folder_requires_as_dir(self, auth_client: TestClient, tree):
        response = auth_client.post("/api/files/delete", json=_body(tree["loose"], tree["empty"], as_dir=False))
        assert response.status_code == 400
        assert get_item(tree["loose"].id) is not None
        assert get_item(tree["empty"].id) is not None

    def test_non_empty_folder_requires_force(self, auth_client: TestClient, tree):
        response = auth_client.post("/api/files/delete", json=_body(tree["loose"], tree["top"]))
        assert response.status_code == 417
        assert all(get_item(item.id) is not None for item in tree.values())
        assert _blob(tree["b"]).exists()

    def test_empty_folder_does_not_require_force(self, auth_client: TestClient, tree):
        assert auth_client.post("/api/files/delete", json=_body(tree["empty"])).status_code == 200
        assert get_item(tree["empty"].id) is None

    def test_nested_selection_and_duplicates(self, auth_client: TestClient, tree):
        body = _body(tree["top"], tree["sub"], tree["b"], tree["top"], force=True)
        assert auth_client.post("/api/files/delete", json=body).status_code == 200
        for key in ("top", "a", "sub", "b"):
            assert get_item(tree[key].id) is None, key

    def test_root(self, auth_client: TestClient, test_user, tree):
        response = auth_client.post("/api/files/delete", json=_body(tree["loose"], test_user["root_id"]))
        assert response.status_code == 412
        assert get_item(tree["loose"].id) is not None

    def test_nonexistent_changes_nothing(self, auth_client: TestClient, tree):
        response = auth_client.post("/api/files/delete", json=_body(tree["loose"], uuid4()))
        assert response.status_code == 404
        assert get_item(tree["loose"].id) is not None
        assert _blob(tree["loose"]).exists()

    def test_item_of_another_user_changes_nothing(self, auth_client: TestClient, db_session: Session, tree):
        other_root = FSItem(parent_id=None, root_id=uuid4(), is_folder=True)
        other_root.root_id = other_root.id
        other = FSItem(parent_id=other_root.id, root_id=other_root.id, name="other.txt.exef")
        db_session.add_all([other_root, other])
        db_session.commit()
        other_id, other_root_id = other.id, other_root.id

        try:
            response = auth_client.post("/api/files/delete", json=_body(tree["loose"], other_id))
            assert response.status_code == 404
            assert get_item(tree["loose"].id) is not None
            assert get_item(other_id) is not None
        finally:
            db_session.delete(db_session.get(FSItem, other_id))
            db_session.delete(db_session.get(FSItem, other_root_id))
            db_session.commit()

    def test_invalid_body(self, auth_client: TestClient):
        assert auth_client.post("/api/files/delete", json={"item_ids": ["not-a-uuid"]}).status_code == 422
        assert auth_client.post("/api/files/delete", json={}).status_code == 422

    def test_too_many_items(self, auth_client: TestClient):
        body = {"item_ids": [str(uuid4()) for _ in range(MAX_BATCH_ITEMS + 1)]}
        assert auth_client.post("/api/files/delete", json=body).status_code == 422

    def test_legacy_plaintext_items(self, auth_client: TestClient, test_user, db_session: Session):
        legacy = FSItem(parent_id=test_user["root_id"], root_id=test_user["root_id"], name="legacy.txt.exef")
        db_session.add(legacy)
        db_session.commit()

        assert auth_client.post("/api/files/delete", json=_body(legacy, as_dir=False)).status_code == 200
        assert get_item(legacy.id) is None

    def test_blob_already_missing(self, auth_client: TestClient, tree):
        _blob(tree["loose"]).unlink()
        assert auth_client.post("/api/files/delete", json=_body(tree["loose"], as_dir=False)).status_code == 200
        assert get_item(tree["loose"].id) is None

    def test_blob_unlink_failure_leaves_no_rows(self, auth_client: TestClient, tree, monkeypatch):
        def fail(self, *args, **kwargs):
            raise PermissionError("nope")

        monkeypatch.setattr("pathlib.Path.unlink", fail)
        response = auth_client.post("/api/files/delete", json=_body(tree["loose"], as_dir=False))
        assert response.status_code == 200
        assert get_item(tree["loose"].id) is None

    def test_notifies_each_parent_once(self, auth_client: TestClient, test_user, tree, notified):
        calls = notified("delete")
        body = _body(tree["a"], tree["sub"], tree["loose"], tree["empty"], force=True)
        assert auth_client.post("/api/files/delete", json=body).status_code == 200
        assert sorted(calls, key=str) == sorted([tree["top"].id, test_user["root_id"]], key=str)


class TestDeleteMerkleEffects:
    @pytest.fixture
    def nested(self, test_user, db_session: Session, name_fields) -> dict[str, FSItem]:
        root_id = test_user["root_id"]
        folder = FSItem(parent_id=root_id, root_id=root_id, is_folder=True, **name_fields(root_id, "m-delete"))
        file_1 = FSItem(parent_id=folder.id, root_id=root_id, **name_fields(folder.id, "m-1"))
        file_2 = FSItem(parent_id=folder.id, root_id=root_id, **name_fields(folder.id, "m-2"))
        db_session.add_all([folder, file_1, file_2])
        db_session.commit()
        yield {"folder": folder, "file_1": file_1, "file_2": file_2}

        for item in (file_1, file_2, folder):
            if get_item(item.id) is not None:
                db_session.delete(db_session.get(FSItem, item.id))
        db_session.commit()

    def test_delete_marks_ancestors_dirty_once(
        self, test_user, auth_client: TestClient, nested, mark_clean, assert_dirty
    ):
        root_id = test_user["root_id"]
        mark_clean(nested["file_1"].id)
        mark_clean(nested["file_2"].id)
        root_version = get_item(root_id).version
        folder_version = get_item(nested["folder"].id).version

        body = _body(nested["file_1"], nested["file_2"], as_dir=False)
        assert auth_client.post("/api/files/delete", json=body).status_code == 200

        assert_dirty(nested["folder"].id, folder_version)
        assert_dirty(root_id, root_version)

        # Both items share the same ancestors, which are only bumped once
        assert get_item(nested["folder"].id).version == folder_version + 1
        assert get_item(root_id).version == root_version + 1

    def test_delete_folder_marks_ancestors_dirty(
        self, test_user, auth_client: TestClient, nested, mark_clean, assert_dirty
    ):
        root_id = test_user["root_id"]
        mark_clean(nested["file_1"].id)
        root_version = get_item(root_id).version

        response = auth_client.post("/api/files/delete", json=_body(nested["folder"], force=True))
        assert response.status_code == 200
        assert get_item(nested["folder"].id) is None
        assert_dirty(root_id, root_version)

    def test_failed_delete_leaves_clean_tree(self, test_user, auth_client: TestClient, nested, mark_clean):
        mark_clean(nested["file_1"].id)
        root_version = get_item(test_user["root_id"]).version

        response = auth_client.post("/api/files/delete", json=_body(nested["file_1"], uuid4(), as_dir=False))
        assert response.status_code == 404
        assert get_item(test_user["root_id"]).version == root_version
        assert get_item(test_user["root_id"]).node_hash is not None
