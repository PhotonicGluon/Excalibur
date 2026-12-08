import json
from base64 import b64encode
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session

from excalibur_server.api.app import app
from excalibur_server.src.config import CONFIG
from excalibur_server.src.crypto.exef import ExEF
from excalibur_server.src.db.tables import FSItem
from excalibur_server.src.merkle.mac import get_content_mac_input


class TestContentMACInputs:
    def test_no_auth(self):
        response = TestClient(app).post("/api/merkle/content-mac-inputs", json={"ids": ["sample"]})
        assert response.status_code == 401

    @pytest.mark.parametrize(
        "files",
        [[1], [2], [1, 2], ["fake"], ["fake", 1], ["fake", 1, 2, "fake"]],
    )
    def test_get_files(self, auth_client: TestClient, merkle_files_with_content, files: list[int]):
        ids = []
        expected_content_mac_inputs = {}
        for file in files:
            if isinstance(file, int):
                ids.append(merkle_files_with_content[f"file{file}"][0])
                expected_content_mac_inputs[merkle_files_with_content[f"file{file}"][0]] = b64encode(
                    get_content_mac_input(merkle_files_with_content[f"file{file}"][1])
                ).decode("utf-8")
            else:
                fake_id = str(uuid4())
                ids.append(fake_id)
                expected_content_mac_inputs[fake_id] = None

        response = auth_client.post("/api/merkle/content-mac-inputs", json=ids)
        assert response.status_code == 200, ExEF(b"one demo 16B key").decrypt(response.content)

        content_mac_inputs = json.loads(ExEF(b"one demo 16B key").decrypt(response.content))
        assert content_mac_inputs == expected_content_mac_inputs

    @pytest.mark.parametrize("contents", [b"", b"not an ExEF file"], ids=["empty", "garbage"])
    def test_unreadable_file(
        self, test_user, auth_client: TestClient, db_session: Session, merkle_files_with_content, contents: bytes
    ):
        root_id = test_user["root_id"]
        file = FSItem(parent_id=root_id, root_id=root_id, name=f"broken-{uuid4().hex}.exef", size=len(contents))
        file_path = CONFIG.storage.vault_folder / file.system_path
        file_path.parent.mkdir(parents=True, exist_ok=True)
        file_path.write_bytes(contents)
        db_session.add(file)
        db_session.commit()

        valid_id, valid_contents = merkle_files_with_content["file1"]
        try:
            response = auth_client.post("/api/merkle/content-mac-inputs", json=[str(file.id), valid_id])
            assert response.status_code == 200

            # The broken file must not stop the others from being processed
            content_mac_inputs = json.loads(ExEF(b"one demo 16B key").decrypt(response.content))
            assert content_mac_inputs == {
                str(file.id): None,
                valid_id: b64encode(get_content_mac_input(valid_contents)).decode("utf-8"),
            }
        finally:
            file_path.unlink()
            db_session.delete(file)
            db_session.commit()
