from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Annotated
from uuid import UUID

from fastapi import Body, Depends, status

from excalibur_server.api.logging import logger
from excalibur_server.api.routes.merkle import encrypted_router
from excalibur_server.src.auth.credentials import Credentials, get_credentials
from excalibur_server.src.config import CONFIG
from excalibur_server.src.db.operations import get_item, get_user_from_id
from excalibur_server.src.merkle.mac import get_content_mac_input

MAX_WORKERS = 8  # TODO: Make this a setting in v0.10.0?
"""Maximum number of files read concurrently"""


@encrypted_router.post(
    "/content-mac-inputs",
    name="Get Content MAC Inputs",
    responses={
        status.HTTP_200_OK: {
            "description": "Content MAC inputs retrieved successfully",
            "example": {
                "item_id": "base64_string",
                "item_id_2": "another_base64_string",
                "non_existent": None,
            },
        },
    },
)
def content_mac_inputs_endpoint(
    credentials: Annotated[Credentials, Depends(get_credentials)],
    ids: Annotated[list[UUID], Body(description="List of item IDs to get content MAC inputs for")],
):
    """
    Gets the inputs for the content MAC for the given items.

    The item's content MAC inputs will be `null` if either
    - the item does not exist;
    - the item does not belong to the user;
    - the item is a folder; or
    - the item is a file and is missing or unreadable

    Otherwise the content MAC input is represented as a Base64-encoded string.
    """

    user = get_user_from_id(credentials.user_id)
    root_id = user.fsitem_id

    content_mac_inputs = {}

    # Get the files that need to be read
    paths: dict[UUID, Path] = {}
    for id in ids:
        item = get_item(id)
        if item is None or item.root_id != root_id or item.is_folder:
            content_mac_inputs[id] = None
            continue

        path = CONFIG.storage.vault_folder / item.system_path
        if not path.is_file():
            content_mac_inputs[id] = None
            continue

        paths[id] = path

    # Read the files in parallel
    def _read(id: UUID) -> str | None:
        try:
            with open(paths[id], "rb") as f:
                return b64encode(get_content_mac_input(f)).decode("utf-8")
        except (OSError, ValueError) as e:
            logger.warning(f"Could not get content MAC input for item '{id}': {e}")
            return None

    if paths:
        with ThreadPoolExecutor(max_workers=min(MAX_WORKERS, len(paths))) as executor:
            for id, result in zip(paths, executor.map(_read, paths)):
                content_mac_inputs[id] = result

    return content_mac_inputs
