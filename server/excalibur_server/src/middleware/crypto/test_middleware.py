import asyncio
import json
from datetime import UTC, datetime
from uuid import UUID

import pytest
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.testclient import TestClient

from excalibur_server.api.app import app
from excalibur_server.api.cache import MASTER_KEYS_CACHE
from excalibur_server.src.auth.credentials import generate_auth_token
from excalibur_server.src.crypto.exef import ExEF
from excalibur_server.src.crypto.exef.v4.structures import HEADER_SIZE, TAG_SIZE
from excalibur_server.src.middleware.crypto.middleware import EncryptionHandler
from excalibur_server.src.middleware.crypto.structures import EncryptedRoute

TEST_KEY = b"one demo 16B key"
TEST_COMM_UUID = "middleware-test-uuid"


@pytest.fixture(scope="module", autouse=True)
def seed_cache():
    MASTER_KEYS_CACHE[TEST_COMM_UUID] = TEST_KEY
    yield
    MASTER_KEYS_CACHE.pop(TEST_COMM_UUID, None)


@pytest.fixture(scope="module")
def auth_header():
    token = generate_auth_token(
        UUID("01234567-89ab-dcef-0123-456789abcdef"),
        TEST_COMM_UUID,
        datetime.now(tz=UTC).timestamp() + 9999,
    )
    return {"Authorization": f"Bearer {token}"}


def _valid_encrypted_body(plaintext: bytes) -> bytes:
    return ExEF(TEST_KEY).encrypt(plaintext)


def _strip_tag(exef_data: bytes) -> bytes:
    # Drop the trailing authentication tag, making the final chunk incomplete
    return exef_data[:-TAG_SIZE]


def _flip_ciphertext_bit(exef_data: bytes) -> bytes:
    data = bytearray(exef_data)
    ct_start = HEADER_SIZE  # First body byte, immediately after the header
    ct_end = len(data) - TAG_SIZE
    if ct_start < ct_end:
        data[ct_start] ^= 0x01
    return bytes(data)


class TestEncryptedBodyIntegrity:
    def test_valid_encrypted_body_is_accepted(self, auth_header):
        body = json.dumps("hello world").encode()
        encrypted = _valid_encrypted_body(body)

        with TestClient(app) as client:
            response = client.post(
                "/api/auth/pop-demo/encrypted",
                headers={
                    **auth_header,
                    "Content-Type": "application/octet-stream",
                    "X-Encrypted": "true",
                    "X-Content-Type": "text/plain",
                },
                content=encrypted,
            )
        # 200 OK with the decrypted payload echoed back (encrypted)
        assert response.status_code == 200

    def test_tag_stripped_body_is_rejected(self, auth_header):
        body = json.dumps("hello world").encode()
        tampered = _strip_tag(_valid_encrypted_body(body))

        with TestClient(app) as client:
            response = client.post(
                "/api/auth/pop-demo/encrypted",
                headers={
                    **auth_header,
                    "Content-Type": "application/octet-stream",
                    "X-Encrypted": "true",
                    "X-Content-Type": "text/plain",
                },
                content=tampered,
            )
        assert response.status_code == 401

    def test_tampered_ciphertext_is_rejected(self, auth_header):
        body = json.dumps("hello world").encode()
        tampered = _flip_ciphertext_bit(_valid_encrypted_body(body))

        with TestClient(app) as client:
            response = client.post(
                "/api/auth/pop-demo/encrypted",
                headers={
                    **auth_header,
                    "Content-Type": "application/octet-stream",
                    "X-Encrypted": "true",
                    "X-Content-Type": "text/plain",
                },
                content=tampered,
            )
        assert response.status_code == 401


class TestRequestDisconnect:
    @pytest.mark.parametrize("received", [0, 1], ids=["before-body", "mid-body"])
    def test_disconnect_is_passed_through(self, received, auth_header):
        partial = {"type": "http.request", "body": _valid_encrypted_body(b"hello")[:-TAG_SIZE], "more_body": True}
        messages = iter([partial] * received + [{"type": "http.disconnect"}])
        seen = []

        async def app(scope, receive, send):
            seen.append(await receive())

        async def receive():
            return next(messages)

        async def send(message):
            pass

        handler = EncryptionHandler(app, EncryptedRoute(), encrypt_response=True)
        scope = {
            "type": "http",
            "method": "POST",
            "headers": [(b"authorization", auth_header["Authorization"].encode()), (b"x-encrypted", b"true")],
        }
        asyncio.run(handler(scope, receive, send))

        assert seen[0]["type"] == "http.disconnect"


async def _encrypt_through_middleware(app, auth_header) -> bytes:
    """
    Runs the app's response through the encryption handler, and returns the body that was sent.
    """

    handler = EncryptionHandler(app, EncryptedRoute(encrypted_body=False), encrypt_response=True)
    scope = {
        "type": "http",
        "method": "GET",
        "headers": [(b"authorization", auth_header["Authorization"].encode())],
        "asgi": {"spec_version": "2.4"},  # So that `StreamingResponse` does not listen for a disconnect
    }
    sent = []

    async def receive():
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message.get("body", b""))

    await handler(scope, receive, send)
    return b"".join(sent)


def _streaming_response(chunks: list[bytes], length: int) -> StreamingResponse:
    return StreamingResponse(iter(chunks), headers={"Content-Length": str(length)})


class TestEncryptedResponseCompleteness:
    @pytest.mark.parametrize(
        "make_response",
        [
            lambda _: Response(b""),
            lambda path: FileResponse(path),
            lambda _: _streaming_response([], 0),
            lambda _: _streaming_response([b""], 0),
            lambda _: _streaming_response([b"", b""], 0),
        ],
        ids=["response", "file", "stream-no-chunks", "stream-empty-chunk", "stream-empty-chunks"],
    )
    def test_empty_response_is_fully_encrypted(self, make_response, auth_header, tmp_path):
        path = tmp_path / "empty"
        path.touch()

        output = asyncio.run(_encrypt_through_middleware(make_response(path), auth_header))

        assert len(output) == ExEF.compute_encrypted_size(0)
        assert ExEF(TEST_KEY).decrypt(output) == b""

    @pytest.mark.parametrize("chunks", [[], [b""], [b"Hello"]], ids=["no-chunks", "empty-chunk", "partial"])
    def test_short_response_is_rejected(self, chunks, auth_header):
        with pytest.raises(ValueError, match="shorter than the declared Content-Length"):
            asyncio.run(_encrypt_through_middleware(_streaming_response(chunks, 12), auth_header))
