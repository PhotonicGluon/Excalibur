import json
from base64 import b64decode, b64encode
from uuid import uuid4

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from excalibur_server.api.app import app
from excalibur_server.src.crypto.exef import ExEF
from excalibur_server.src.db.operations import get_item
from excalibur_server.src.db.tables import FSItem
from excalibur_server.src.files.structures import MAX_BATCH_ITEMS


@pytest.fixture()
def dir_with_items(test_user, db_session: Session, name_fields) -> dict:
    root_id = test_user["root_id"]

    # Create folder
    folder = FSItem(parent_id=root_id, root_id=root_id, is_folder=True, **name_fields(root_id, "folder"))
    db_session.add(folder)

    # Create an empty folder
    empty_folder = FSItem(parent_id=root_id, root_id=root_id, is_folder=True, **name_fields(root_id, "empty-folder"))
    db_session.add(empty_folder)

    # Create file
    file = FSItem(parent_id=root_id, root_id=root_id, is_folder=False, size=0, **name_fields(root_id, "file"))
    db_session.add(file)

    # Create subfile in folder
    subfile = FSItem(parent_id=folder.id, root_id=root_id, is_folder=False, size=0, **name_fields(folder.id, "subfile"))
    db_session.add(subfile)

    # Commit all items
    db_session.commit()
    yield {"folder": folder, "empty-folder": empty_folder, "file": file, "subfile": subfile, "root": root_id}

    # Clean up
    if get_item(folder.id) is not None:
        db_session.delete(folder)
        db_session.delete(empty_folder)
        db_session.delete(file)
        db_session.delete(subfile)
        db_session.commit()


class TestCheckItems:
    def test_no_auth(self):
        assert TestClient(app).post("/api/files/check/item", json=[str(uuid4())]).status_code == 401

    def test_types(self, auth_client: TestClient, decrypt_json, dir_with_items):
        ids = [str(dir_with_items[key].id) for key in ("file", "folder", "empty-folder", "subfile")]
        response = auth_client.post("/api/files/check/item", json=ids)
        assert response.status_code == 200
        assert decrypt_json(response) == dict(zip(ids, ["file", "directory", "directory", "file"], strict=True))

    def test_unknown_invalid_and_foreign_are_null(
        self, auth_client: TestClient, db_session: Session, decrypt_json, dir_with_items
    ):
        other_root = FSItem(parent_id=None, root_id=uuid4(), is_folder=True)
        db_session.add(other_root)
        db_session.commit()
        other_root_id = str(other_root.id)

        try:
            ids = [str(uuid4()), "not-a-uuid", other_root_id, str(dir_with_items["file"].id)]
            response = auth_client.post("/api/files/check/item", json=ids)
            assert decrypt_json(response) == {ids[0]: None, ids[1]: None, ids[2]: None, ids[3]: "file"}
        finally:
            db_session.delete(db_session.get(FSItem, other_root.id))
            db_session.commit()

    def test_root_dot(self, auth_client: TestClient, decrypt_json, dir_with_items):
        response = auth_client.post("/api/files/check/item", json=["."])
        assert decrypt_json(response) == {".": "directory"}

    def test_empty_and_duplicates(self, auth_client: TestClient, decrypt_json, dir_with_items):
        assert decrypt_json(auth_client.post("/api/files/check/item", json=[])) == {}

        file_id = str(dir_with_items["file"].id)
        response = auth_client.post("/api/files/check/item", json=[file_id, file_id])
        assert decrypt_json(response) == {file_id: "file"}

    def test_encrypted_body(self, encrypted_post, decrypt_json, dir_with_items):
        ids = [str(dir_with_items["folder"].id), str(dir_with_items["file"].id)]
        response = encrypted_post("/api/files/check/item", ids)
        assert response.status_code == 200
        assert decrypt_json(response) == {ids[0]: "directory", ids[1]: "file"}

    def test_invalid_body(self, auth_client: TestClient):
        assert auth_client.post("/api/files/check/item", json={"a": 1}).status_code == 422

    def test_too_many_items(self, auth_client: TestClient):
        ids = [str(uuid4()) for _ in range(MAX_BATCH_ITEMS + 1)]
        assert auth_client.post("/api/files/check/item", json=ids).status_code == 422


class TestCheckNames:
    @staticmethod
    def _decrypt_and_parse_response(response: httpx2.Response) -> str:
        assert response.status_code == 200
        if response.headers.get("X-Encrypted") == "true":
            assert ExEF.validate(response.content), "Did not return an encrypted response"
            content = ExEF(b"one demo 16B key").decrypt(response.content)
        else:
            content = response.content

        # Convert to bits
        return "".join(format(byte, "08b") for byte in content)

    @pytest.fixture
    def tag(self, encrypted_name):
        """
        :returns: helper that gives the Base64 name tag of a name in a folder
        """

        return lambda parent_id, name: encrypted_name(parent_id, name)["name_tag"]

    def test_no_auth(self, dir_with_items, tag):
        root_id = dir_with_items["root"]
        response = TestClient(app).post(
            "/api/files/check/names", json={"parent_id": str(root_id), "name_tags": [tag(root_id, "file")]}
        )
        assert response.status_code == 401

    def test_endpoint(self, auth_client: TestClient, dir_with_items, tag):
        root_id = dir_with_items["root"]
        response = auth_client.post(
            "/api/files/check/names",
            json={
                "parent_id": str(root_id),
                "name_tags": [tag(root_id, "file"), tag(root_id, "folder"), tag(root_id, "does-not-exist")],
            },
        )
        assert self._decrypt_and_parse_response(response)[:3] == "110"

    def test_in_subfolder(self, auth_client: TestClient, dir_with_items, tag):
        folder_id = dir_with_items["folder"].id
        response = auth_client.post(
            "/api/files/check/names",
            json={
                "parent_id": str(folder_id),
                "name_tags": [tag(folder_id, "subfile"), tag(folder_id, "file"), tag(folder_id, "folder")],
            },
        )
        assert self._decrypt_and_parse_response(response)[:3] == "100"

    def test_empty(self, auth_client: TestClient, dir_with_items):
        response = auth_client.post(
            "/api/files/check/names", json={"parent_id": str(dir_with_items["root"]), "name_tags": []}
        )
        assert response.status_code == 200
        assert self._decrypt_and_parse_response(response) == ""

    def test_root_dot(self, auth_client: TestClient, dir_with_items, tag):
        root_id = dir_with_items["root"]
        response = auth_client.post(
            "/api/files/check/names", json={"parent_id": ".", "name_tags": [tag(root_id, "file"), tag(root_id, "nope")]}
        )
        assert self._decrypt_and_parse_response(response)[:2] == "10"

    def test_encrypted(self, auth_client: TestClient, dir_with_items, tag):
        root_id = dir_with_items["root"]
        headers = {
            "Content-Type": "application/octet-stream",
            "X-Encrypted": "true",
            "X-Content-Type": "application/json",
        }

        body = {
            "parent_id": ".",
            "name_tags": [tag(root_id, "file"), tag(root_id, "folder"), tag(root_id, "does-not-exist")],
        }
        body_encrypted = ExEF(b"one demo 16B key").encrypt(json.dumps(body).encode("UTF-8"))
        response = auth_client.post("/api/files/check/names", headers=headers, content=body_encrypted)
        assert response.status_code == 200
        assert self._decrypt_and_parse_response(response)[:3] == "110"

    def test_parent_not_found(self, auth_client: TestClient, dir_with_items, tag):
        parent_id = uuid4()
        response = auth_client.post(
            "/api/files/check/names", json={"parent_id": str(parent_id), "name_tags": [tag(parent_id, "file")]}
        )
        assert response.status_code == 404

    def test_parent_is_not_a_folder(self, auth_client: TestClient, dir_with_items, tag):
        file_id = dir_with_items["file"].id
        response = auth_client.post(
            "/api/files/check/names", json={"parent_id": str(file_id), "name_tags": [tag(file_id, "file")]}
        )
        assert response.status_code == 404

    def test_parent_of_another_user(self, auth_client: TestClient, db_session: Session, tag):
        other_root = FSItem(parent_id=None, root_id=uuid4(), is_folder=True)
        other_item = FSItem(
            parent_id=other_root.id,
            root_id=other_root.id,
            name_enc=b"x",
            name_tag=b64decode(tag(other_root.id, "foreign")),
        )
        db_session.add_all([other_root, other_item])
        db_session.commit()

        try:
            response = auth_client.post(
                "/api/files/check/names",
                json={"parent_id": str(other_root.id), "name_tags": [tag(other_root.id, "foreign")]},
            )
            assert response.status_code == 404
        finally:
            db_session.delete(other_item)
            db_session.delete(other_root)
            db_session.commit()

    def test_invalid_tags_never_match(self, auth_client: TestClient, dir_with_items, tag):
        root_id = dir_with_items["root"]
        response = auth_client.post(
            "/api/files/check/names",
            json={"parent_id": str(root_id), "name_tags": [b64encode(b"short").decode(), tag(root_id, "file")]},
        )
        assert self._decrypt_and_parse_response(response)[:2] == "01"

    def test_legacy_items_have_no_tag(self, auth_client: TestClient, test_user, db_session: Session, tag):
        root_id = test_user["root_id"]
        legacy = FSItem(parent_id=root_id, root_id=root_id, name="legacy-check")
        db_session.add(legacy)
        db_session.commit()

        try:
            # Legacy items cannot be found by tag; the client checks its decrypted listing for those
            response = auth_client.post(
                "/api/files/check/names", json={"parent_id": ".", "name_tags": [tag(root_id, "legacy-check")]}
            )
            assert self._decrypt_and_parse_response(response)[:1] == "0"
        finally:
            db_session.delete(legacy)
            db_session.commit()

    def test_tricky(self, auth_client: TestClient, dir_with_items, tag):
        root_id = dir_with_items["root"]
        folder_id = dir_with_items["folder"].id
        response = auth_client.post(
            "/api/files/check/names",
            json={
                "parent_id": str(root_id),
                "name_tags": [
                    tag(root_id, "file"),
                    tag(root_id, "file"),  # Duplicate of the above
                    tag(root_id, "does-not-exist"),
                    tag(root_id, "folder/subfile"),  # Not a direct child
                    tag(folder_id, "subfile"),  # Exists, but in a different folder
                    tag(root_id, "empty-folder"),
                    tag(root_id, "folder"),
                ],
            },
        )
        assert self._decrypt_and_parse_response(response)[:7] == "1100011"

    @pytest.mark.parametrize("num_tags", [8, 16, 24, 32])
    def test_num_tags_being_multiple_of_8(self, auth_client: TestClient, dir_with_items, tag, num_tags):
        root_id = dir_with_items["root"]
        response = auth_client.post(
            "/api/files/check/names",
            json={"parent_id": str(root_id), "name_tags": [tag(root_id, "file")] * num_tags},
        )
        assert self._decrypt_and_parse_response(response) == "1" * num_tags


class TestCheckDirs:
    def test_no_auth(self):
        assert TestClient(app).post("/api/files/check/dir", json=[str(uuid4())]).status_code == 401

    def test_empty_and_non_empty(self, auth_client: TestClient, decrypt_json, dir_with_items):
        empty, non_empty = str(dir_with_items["empty-folder"].id), str(dir_with_items["folder"].id)
        response = auth_client.post("/api/files/check/dir", json=[empty, non_empty])
        assert response.status_code == 200
        assert decrypt_json(response) == {empty: "empty", non_empty: "nonempty"}

    def test_files_and_unknown_ids_are_null(self, auth_client: TestClient, decrypt_json, dir_with_items):
        ids = [str(dir_with_items["file"].id), str(uuid4()), "not-a-uuid"]
        response = auth_client.post("/api/files/check/dir", json=ids)
        assert decrypt_json(response) == dict.fromkeys(ids)

    def test_root_dot(self, auth_client: TestClient, decrypt_json, dir_with_items):
        assert decrypt_json(auth_client.post("/api/files/check/dir", json=["."])) == {".": "nonempty"}

    def test_empty_list(self, auth_client: TestClient, decrypt_json):
        assert decrypt_json(auth_client.post("/api/files/check/dir", json=[])) == {}

    def test_encrypted_body(self, encrypted_post, decrypt_json, dir_with_items):
        ids = [str(dir_with_items["folder"].id), str(dir_with_items["empty-folder"].id)]
        response = encrypted_post("/api/files/check/dir", ids)
        assert response.status_code == 200
        assert decrypt_json(response) == {ids[0]: "nonempty", ids[1]: "empty"}

    def test_foreign_folder_is_null(self, auth_client: TestClient, db_session: Session, decrypt_json):
        other_root = FSItem(parent_id=None, root_id=uuid4(), is_folder=True)
        db_session.add(other_root)
        db_session.commit()
        other_root_id = other_root.id

        try:
            response = auth_client.post("/api/files/check/dir", json=[str(other_root_id)])
            assert decrypt_json(response) == {str(other_root_id): None}
        finally:
            db_session.delete(db_session.get(FSItem, other_root_id))
            db_session.commit()

    def test_too_many_items(self, auth_client: TestClient):
        ids = [str(uuid4()) for _ in range(MAX_BATCH_ITEMS + 1)]
        assert auth_client.post("/api/files/check/dir", json=ids).status_code == 422
