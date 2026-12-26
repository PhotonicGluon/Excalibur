/**
 * Reads a zip archive whose files are stored without compression, for checking it in tests.
 *
 * @param data the bytes of the archive
 * @returns the contents of each entry, keyed by its path. Folders have paths ending in `/`
 */
export function unzipStored(data: Uint8Array): Map<string, Uint8Array> {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);

    // The end of central directory record is at the very end, as there is no comment
    const end = data.byteLength - 22;
    if (view.getUint32(end, true) !== 0x06054b50) {
        throw new Error("Not a zip archive");
    }

    const entries = new Map<string, Uint8Array>();
    let offset = view.getUint32(end + 16, true);
    for (let i = 0; i < view.getUint16(end + 10, true); i++) {
        if (view.getUint32(offset, true) !== 0x02014b50 || view.getUint16(offset + 10, true) !== 0) {
            throw new Error("Unsupported zip entry");
        }
        const size = view.getUint32(offset + 24, true);
        const nameLength = view.getUint16(offset + 28, true);
        const name = new TextDecoder().decode(data.subarray(offset + 46, offset + 46 + nameLength));

        const local = view.getUint32(offset + 42, true);
        const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        entries.set(name, data.subarray(start, start + size));

        offset += 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    }
    return entries;
}
