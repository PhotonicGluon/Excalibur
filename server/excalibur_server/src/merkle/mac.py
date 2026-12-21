import os
from io import SEEK_END, BytesIO
from typing import IO

from excalibur_server.src.crypto.exef import identify_version
from excalibur_server.src.crypto.exef.v4 import ExEFv4, HeaderV4

SUPPORTED_EXEF_VERSIONS = (3, 4)


def get_content_mac_input(exef_data: bytes | IO[bytes]) -> bytes:
    """
    Get the content MAC input for the given ExEF binary IO or raw ExEF data.

    :param exef_data: the ExEF data to get the content MAC input for
    :raises ValueError: if the ExEF version is not supported
    :return: the content MAC input for the given ExEF data
    """

    if isinstance(exef_data, bytes):
        exef_data: IO[bytes] = BytesIO(exef_data)

    exef_data.seek(0)
    version = identify_version(exef_data.read(5))

    if version not in SUPPORTED_EXEF_VERSIONS:
        raise ValueError(f"Unsupported ExEF version: {version}")

    exef_data.seek(0)
    if version == 3:
        # Just need header and footer
        header = exef_data.read(40)
        exef_data.seek(-16, SEEK_END)  # Seek 16 bytes from the back
        footer = exef_data.read(16)
        return header + footer

    # Version 4
    header = HeaderV4.from_serialized(exef_data.read(ExEFv4.header_size))
    chunk_count = header.chunk_count

    # Generate offsets of the tags
    stride = header.chunk_size + ExEFv4.tag_size
    first_tag_offset = ExEFv4.header_size + header.chunk_size
    offsets = range(first_tag_offset, first_tag_offset + (chunk_count - 1) * stride, stride)

    # If a file descriptor is available, use positional reads for efficiency
    try:
        file_descriptor = exef_data.fileno()
    except (AttributeError, OSError):
        file_descriptor = None

    if file_descriptor is not None:
        last_offset = os.fstat(file_descriptor).st_size - ExEFv4.tag_size

        tags = [os.pread(file_descriptor, ExEFv4.tag_size, offset) for offset in offsets]
        tags.append(os.pread(file_descriptor, ExEFv4.tag_size, last_offset))
    else:
        # Fallback to sequential reads
        tags = []
        for offset in offsets:
            exef_data.seek(offset)
            tags.append(exef_data.read(ExEFv4.tag_size))

        exef_data.seek(-ExEFv4.tag_size, SEEK_END)  # Last tag is at end of file
        tags.append(exef_data.read(ExEFv4.tag_size))

    return b"".join(tags)
