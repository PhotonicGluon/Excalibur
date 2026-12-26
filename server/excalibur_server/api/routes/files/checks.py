from typing import Annotated, Literal

from fastapi import Body, Depends, HTTPException, status
from fastapi.responses import PlainTextResponse
from pydantic import Base64Bytes

from excalibur_server.api.path_handling import get_user_item
from excalibur_server.api.routes.files import encrypted_router
from excalibur_server.src.auth.credentials import Credentials, get_credentials
from excalibur_server.src.db.operations import get_items_by_name_tags, is_dir_empty
from excalibur_server.src.files.structures import MAX_BATCH_ITEMS
from excalibur_server.src.users import get_user_from_id


@encrypted_router.post(
    "/check/item",
    name="Check Existence of Items",
    responses={
        status.HTTP_200_OK: {
            "description": "The type of each item, or `null` if it does not exist",
            "content": {"application/json": {"example": {"item_id": "file", "folder_id": "directory", "gone": None}}},
        },
    },
    response_model=dict[str, Literal["file", "directory"] | None],
)
async def check_items_endpoint(
    credentials: Annotated[Credentials, Depends(get_credentials)],
    item_ids: Annotated[
        list[str],
        Body(
            max_length=MAX_BATCH_ITEMS,
            description="The IDs of the items to check (use `.` to specify root directory)",
        ),
    ],
):
    """
    Checks the existence of multiple files and directories.

    The response maps each ID (as it was given) to `file` or `directory`. It is `null` if the ID
    corresponding to the item is invalid, the item does not exist, or does not belong to the user.
    """

    root_id = get_user_from_id(credentials.user_id).fsitem_id

    result = {}
    for item_id in item_ids:
        item = get_user_item(item_id, root_id)
        result[item_id] = None if item is None else "directory" if item.is_folder else "file"
    return result


@encrypted_router.post(
    "/check/names",
    name="Check Existence of Names",
    responses={
        status.HTTP_200_OK: {
            "content": {"text/plain": None, "application/octet-stream": {"example": "See examples in description."}}
        },
    },
    response_class=PlainTextResponse,
)
async def check_names_endpoint(
    credentials: Annotated[Credentials, Depends(get_credentials)],
    parent_id: Annotated[str, Body(description="The ID of the folder to look in (use `.` to specify root directory)")],
    name_tags: Annotated[list[Base64Bytes], Body(description="The name tags of the items to look for in the folder")],
):
    """
    Checks the existence of multiple names in a folder via their name tags.

    The response is a packed bit string.
    - Bit `i` (counting from the first tag) is `1` if an item with the `i`-th tag exists in the
      folder and `0` if it doesn't.
    - Bits are packed **most significant bit first**: the first tag maps to the highest bit
      (`0b10000000`) of the first byte, the eighth tag maps to the lowest bit of the first byte, the
      ninth tag maps to the highest bit of the second byte, and so on.
    - If `len(name_tags)` is not a multiple of 8, the final byte is padded with `0`s **on the
      right** (i.e., the least significant bits). These padding bits carry no information, so
      clients should ignore everything past the `len(name_tags)`-th bit.

    Examples:
    - For 8 tags, the byte `0xCD` is `0b11001101` in binary, which means that the first, second,
      fifth, sixth, and eighth tags exist and the rest do not.
    - For 8 tags, the byte `0xF4` is `0b11110100` in binary, which means that the first four tags as
      well as the sixth tag exist and the rest do not.
    - For 6 tags, the byte `0xF4` is `0b11110100` in binary; truncating to 6 bits gives `0b111101`,
      which means that only the fifth tag does not exist. (The trailing `00` is padding.)
    - For 10 tags, the bytes `0xFF 0x40` are `0b11111111 0b01000000` in binary; truncating to 10
      bits gives `0b1111111101`, which means that only the ninth tag does not exist. The trailing
      `000000` is padding.
    """

    user_id = credentials.user_id
    root_id = get_user_from_id(user_id).fsitem_id

    # Look up the children of the folder by name
    parent = get_user_item(parent_id, root_id)
    if not parent or not parent.is_folder:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Folder not found")

    num_tags = len(name_tags)
    existing_tags = get_items_by_name_tags(parent.id, name_tags)
    items = [tag if tag in existing_tags else None for tag in name_tags]

    bytestring = bytearray()
    curr_byte = 0
    for i, item in enumerate(items):
        curr_byte <<= 1
        curr_byte |= 0 if item is None else 1
        if i % 8 == 7:
            bytestring.append(curr_byte)
            curr_byte = 0

    if num_tags % 8 != 0:
        # Right-pad `curr_byte` with zeros to make it 8 bits, then append to the bytestring
        bytestring.append(curr_byte << (8 - (num_tags % 8)))

    return PlainTextResponse(bytes(bytestring), media_type="application/octet-stream")


@encrypted_router.post(
    "/check/dir",
    name="Check Directory Types",
    responses={
        status.HTTP_200_OK: {
            "description": "Whether each directory is empty, or `null` if it is not an existing directory",
            "content": {"application/json": {"example": {"folder_id": "nonempty", "empty_id": "empty", "gone": None}}},
        },
    },
    response_model=dict[str, Literal["empty", "nonempty"] | None],
)
async def check_dirs_endpoint(
    credentials: Annotated[Credentials, Depends(get_credentials)],
    folder_ids: Annotated[
        list[str],
        Body(
            max_length=MAX_BATCH_ITEMS,
            description="The IDs of the folders to check (use `.` to specify root directory)",
        ),
    ],
):
    """
    Checks the existence of multiple directories, and whether each is empty.

    The response maps each ID (as it was given) to `empty` or `nonempty`. It is `null` if the ID
    does not belong to an existing directory of the user.
    """

    root_id = get_user_from_id(credentials.user_id).fsitem_id

    result = {}
    for folder_id in folder_ids:
        folder = get_user_item(folder_id, root_id)
        if folder is None or not folder.is_folder:
            result[folder_id] = None
        else:
            result[folder_id] = "empty" if is_dir_empty(folder.id) else "nonempty"
    return result
