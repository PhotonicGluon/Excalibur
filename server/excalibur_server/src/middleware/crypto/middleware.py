from collections.abc import Awaitable, Callable

from starlette import status
from starlette.datastructures import MutableHeaders
from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from excalibur_server.api.cache import MASTER_KEYS_CACHE
from excalibur_server.api.logging import logger
from excalibur_server.env import is_debug
from excalibur_server.src.auth.credentials import decode_token
from excalibur_server.src.config import CONFIG
from excalibur_server.src.crypto.exef import ExEF
from excalibur_server.src.middleware.crypto.routing import ROUTING_TREE
from excalibur_server.src.middleware.crypto.structures import EncryptedRoute


class RouteEncryptionMiddleware:
    """
    Middleware that encrypts the traffic of encrypted routes.
    """

    def __init__(self, app: ASGIApp, encrypt_response: bool = True) -> None:
        """
        Constructor

        :param app: the ASGI app
        :param encrypt_response: whether to encrypt the response
        """

        self.app = app
        self.encrypt_response = encrypt_response

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """
        Handles the request

        :param scope: the scope
        :param receive: the receive function
        :param send: the send function
        """

        # We only handle HTTP requests
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        # Check if the route should be encrypted
        path = scope["path"]
        method = scope["method"]
        route_data = ROUTING_TREE.traverse(path).get(method)
        if route_data is None:
            # Pass through
            await self.app(scope, receive, send)
            return

        # Handle using the actual handler
        handler = EncryptionHandler(self.app, route_data, self.encrypt_response)
        await handler(scope, receive, send)


class EncryptionHandler:
    """
    Handles the encryption of the request and response.
    """

    def __init__(self, app: ASGIApp, route_data: EncryptedRoute, encrypt_response: bool) -> None:
        """
        Constructor

        :param app: the ASGI app
        :param route_data: the route data
        :param encrypt_response: whether to encrypt the response
        """

        self.app = app
        self.route_data = route_data

        self._scope: Scope | None = None
        self._receive: Receive | None = None
        self._send: Send | None = None

        self._e2ee_key: bytes | None = None

        self._initial_message: Message | None = None
        self._started_response: bool = False

        self._should_encrypt_response: bool = self.route_data.encrypted_response and encrypt_response
        self._rejection_reason: str | None = None

    # Magic methods
    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        """
        Handles the request.

        :param scope: the scope
        :param receive: the receive function
        :param send: the send function
        """

        self._scope = scope
        self._receive = receive
        self._send = send
        self._exef: ExEF | None = None

        # Try to set the E2EE key using the scope headers
        self._set_e2ee_key(MutableHeaders(scope=scope))

        await self.app(scope, self._receive_wrapper(scope), self._send_wrapper())

    # Helper functions
    async def _raise_credentials_exception(
        self, detail: str = "Middleware processing: missing, invalid, or expired bearer token"
    ) -> None:
        """
        Raises the credentials exception, returning a JSON response.

        :param detail: the reason for the exception
        """

        response = JSONResponse(
            {"detail": detail},
            status_code=status.HTTP_401_UNAUTHORIZED,
            headers={"WWW-Authenticate": "Bearer"},
            media_type="application/json",
        )
        await response(self._scope, self._receive, self._send)

    def _set_e2ee_key(self, headers: MutableHeaders) -> None:
        """
        Tries to set the E2EE key.

        :param headers: the headers
        """

        if self._e2ee_key is not None:
            return

        # Try to obtain the e2ee data
        if headers.get("Authorization") is None:
            return

        auth = headers.get("Authorization").split(" ")
        if auth[0] != "Bearer" or len(auth) != 2:
            return

        token = decode_token(auth[1], CONFIG.security.jwt_key)
        if token is None:
            return

        # Get master key
        if "uuid" not in token:
            return

        comm_uuid = token["uuid"]
        if comm_uuid not in MASTER_KEYS_CACHE:
            return

        self._e2ee_key = MASTER_KEYS_CACHE[comm_uuid]

    def _reject_request(self, reason: str) -> None:
        """
        Rejects the request, so that the client never receives the body.

        :param reason: the reason for the rejection
        :raises HTTPException: always
        """

        self._rejection_reason = f"Middleware processing: {reason}"
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=self._rejection_reason)

    async def _decrypt_request(self, message: Message) -> Message:
        """
        Decrypts the request.

        :param message: the message to decrypt
        :return: the decrypted message, or the disconnect message if the client disconnected
        :raises HTTPException: if the body is incomplete or fails authentication
        """

        # Let disconnects pass through (since disconnects have no body to decrypt)
        if message["type"] == "http.disconnect":
            return message

        # Collect entire encrypted body before touching plaintext
        self._exef.decryptor.update(message.get("body", b""))
        decrypted_body = b""
        while message.get("more_body", False):
            message = await self._receive()
            if message["type"] == "http.disconnect":
                return message
            self._exef.decryptor.update(message.get("body", b""))
            decrypted_body += self._exef.decryptor.get()

        while not self._exef.decryptor.is_queue_clear:  # Make sure to empty the queue
            decrypted_body += self._exef.decryptor.get()

        # Make sure that the auth tag is present and already accounted for
        if not self._exef.decryptor.fully_processed:
            # Nothing left in queue but still not fully processed. Likely that the footer was
            # stripped; treat as a credentials/integrity failure
            self._reject_request("encrypted request body is incomplete")

        # Make sure that the GCM tag is valid
        try:
            self._exef.decryptor.verify()
        except ValueError:
            # Mismatched tag; ciphertext likely tampered with
            self._reject_request("encrypted request body failed authentication")

        # Update body
        message["body"] = decrypted_body
        message["more_body"] = False  # All body data is in this single message

        # Update headers
        headers = MutableHeaders(raw=self._scope["headers"])
        headers["Content-Length"] = str(len(decrypted_body))
        if original_content_type := headers.get("X-Content-Type"):
            headers["Content-Type"] = original_content_type

        self._scope["headers"] = headers.raw

        logger.debug(f"s<c {len(decrypted_body)} decrypted bytes")
        return message

    async def _encrypt_response(self, message: Message):
        """
        Encrypts the response and send it.

        :param message: the message to encrypt
        :raises ValueError: if the response has no `Content-Length` header
        :raises ValueError: if the body ends before the declared `Content-Length` has been supplied
        """

        # Encrypt response
        message_type = message["type"]
        if message_type == "http.response.start":
            # Don't send the initial message until we've determined how to modify the outgoing headers correctly
            self._initial_message = message
            self._started_response = False

            # Get content length of the new message
            headers = MutableHeaders(raw=message["headers"])
            content_length = headers.get("Content-Length")
            if content_length is None:
                raise ValueError("Content-Length header not found")
            content_length = int(content_length)
            new_content_length = ExEF.compute_encrypted_size(content_length)

            # Set headers
            headers["Content-Type"] = "application/octet-stream"
            headers["Content-Length"] = str(new_content_length)
            headers["Access-Control-Expose-Headers"] = "X-Encrypted"
            headers["X-Encrypted"] = "true"

            self._initial_message["headers"] = headers.raw

            # Set parameters
            self._exef.encryptor.set_params(length=content_length)

            # Now send the message
            await self._send(self._initial_message)
            return

        if message_type == "http.response.body":
            # Encrypt body
            plaintext_body = message.get("body", b"")
            if plaintext_body == b"" and self._started_response:
                # For some reason, in production mode, uvicorn may sometimes send an empty message to mark the end of
                # the body. We don't need to encrypt it (since the body has already ended and encrypted) but we still
                # need to send it to tell the client that the response has ended.
                self._check_response_complete(message)
                await self._send(message)
                return

            self._exef.encryptor.update(plaintext_body)

            # Determine what we need to send
            to_send = None
            if not self._started_response:
                # Need to send both header and the initial body
                header = self._exef.encryptor.get()
                encrypted_body = self._exef.encryptor.get()
                to_send = header + encrypted_body
            else:
                # Just need to send the body
                encrypted_body = self._exef.encryptor.get()
                to_send = encrypted_body

            if self._exef.encryptor.fully_processed:
                footer = self._exef.encryptor.get()
                to_send += footer

            self._check_response_complete(message)
            message["body"] = to_send

            # Update headers
            message["headers"] = self._initial_message["headers"]

            # Send message
            if not self._started_response:
                self._started_response = True
            await self._send(message)
            logger.debug(f"s>c {len(to_send)} encrypted bytes")

    def _check_response_complete(self, message: Message):
        """
        Checks that the encryption is complete if this is the last message of the response body.

        :param message: the response body message
        :raises ValueError: if the body ends before the encryption is complete
        """

        if not message.get("more_body", False) and not self._exef.encryptor.fully_processed:
            raise ValueError("response body is shorter than the declared Content-Length")

    def _receive_wrapper(self, scope: Scope) -> Callable[[], Awaitable[Message]]:
        """
        Wrapper for the receive function.

        :param scope: the scope
        :return: the receive function, which decrypts the request if needed
        """

        async def wrapper() -> Message:
            message = await self._receive()

            # Check if the incoming request needs to be decrypted
            if not self.route_data.encrypted_body:
                return message

            if is_debug() and MutableHeaders(scope=self._scope).get("X-Encrypted", "false") == "false":
                return message

            # Try to set the E2EE key using the scope headers
            if self._e2ee_key is None:
                self._set_e2ee_key(MutableHeaders(scope=scope))
                if self._e2ee_key is None:
                    # We wanted to decrypt but no key was found...
                    if message["type"] == "http.disconnect":
                        return message
                    self._reject_request("no encryption key found to decrypt the request body")

            if self._exef is None:
                self._exef = ExEF(self._e2ee_key, strength=CONFIG.security.key_strength, version=4, salt=None)

            return await self._decrypt_request(message)

        return wrapper

    def _send_wrapper(self) -> Callable[[Message], Awaitable[None]]:
        """
        Wrapper for the send function.

        :return: the send function, which encrypts the response if needed
        """

        async def wrapper(message: Message) -> None:
            """
            Handles the outgoing response.

            :param message: the message to be sent
            """

            if self._rejection_reason is not None:
                # Replace the app's response, which has multiple messages, with a single rejection
                if message["type"] == "http.response.start":
                    await self._raise_credentials_exception(self._rejection_reason)
                return

            # Check if need to encrypt response
            if not self._should_encrypt_response:
                await self._send(message)
                return

            message_type = message["type"]
            if message_type == "http.response.start" and message["status"] in self.route_data.excluded_statuses:
                self._should_encrypt_response = False
                await self._send(message)
                return

            if self._e2ee_key is None:
                # Try again using the headers
                if "headers" in message:
                    self._set_e2ee_key(MutableHeaders(scope=message))

                if self._e2ee_key is None:
                    # Wanted to encrypt but still no key found
                    return await self._raise_credentials_exception()

            if self._exef is None and not self._started_response:
                self._exef = ExEF(self._e2ee_key, strength=CONFIG.security.key_strength, version=4, salt=None)

            await self._encrypt_response(message)

        return wrapper
