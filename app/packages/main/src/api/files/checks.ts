import ExEF from "@lib/crypto/exef";
import { computeNameTag } from "@lib/files/names";

import { LARGE_OPERATION_TIMEOUT } from "@api/merkle/consts";
import { sendEncryptedBody } from "@api/request";

import { AuthProvider } from "@components/auth/context";

/**
 * The IDs given to a check, mapped to the result for each of them, or `null` if no such item
 * exists.
 */
type CheckResult<T> = Record<string, T | null>;

/**
 * Sends a batch check request and reads the result.
 *
 * @param auth the current authentication provider
 * @param path the path of the check endpoint
 * @param ids the IDs to check (use `.` to specify the root directory)
 */
async function _batchCheck<T>(
    auth: AuthProvider,
    path: string,
    ids: string[],
): Promise<{ success: boolean; error?: string; result?: CheckResult<T> }> {
    if (ids.length === 0) {
        return { success: true, result: {} };
    }

    const response = await sendEncryptedBody(auth, "POST", path, ids);
    switch (response.status) {
        case 200:
            // Continue with normal flow
            break;
        case 401:
            return { success: false, error: "Unauthorized" };
        case 408:
            return { success: false, error: "Request timeout" };
        case 422:
            return { success: false, error: "Validation error" };
        default:
            return { success: false, error: "Unknown error" };
    }

    const result = (await new ExEF(auth.authInfo!.key).decryptResponse<CheckResult<T>>(response))!;
    return {
        success: true,
        result,
    };
}

/**
 * Checks if items exist.
 *
 * @param auth the current authentication provider
 * @param itemIDs the IDs of the items to check (use `.` to specify the root directory)
 * @returns a promise which resolves to an object with a success boolean and optionally an error
 *      message or the result. The result maps each ID to the type of the item, or `null` if no such
 *      item exists
 */
export async function checkItems(
    auth: AuthProvider,
    itemIDs: string[],
): Promise<{ success: boolean; error?: string; result?: CheckResult<"file" | "directory"> }> {
    return await _batchCheck(auth, "/files/check/item", itemIDs);
}

/**
 * Checks the existence of multiple names in a folder.
 *
 * @param auth the current authentication provider
 * @param parentID the ID of the folder to look in. This must be the folder's real ID (so not `.`),
 *      since names are tagged together with their parent's ID
 * @param names the names to check
 * @returns a promise which resolves to an object with a success boolean and optionally an error
 *      message or the result of the check
 */
export async function checkNames(
    auth: AuthProvider,
    parentID: string,
    names: string[],
): Promise<{ success: boolean; error?: string; result?: boolean[] }> {
    const numNames = names.length;
    if (numNames === 0) {
        // No names to check, so end early
        return { success: true, result: [] };
    }

    const nameTags = names.map((name) => computeNameTag(auth.vaultInfo!.nameKeys, parentID, name).toString("base64"));

    const response = await sendEncryptedBody(
        auth,
        "POST",
        "/files/check/names",
        { parent_id: parentID, name_tags: nameTags },
        LARGE_OPERATION_TIMEOUT,
    );
    switch (response.status) {
        case 200:
            // Continue with normal flow
            break;
        case 401:
            return { success: false, error: "Unauthorized" };
        case 404:
            return { success: false, error: "Folder not found" };
        case 408:
            return { success: false, error: "Request timeout" };
        default:
            return { success: false, error: "Unknown error" };
    }

    // Decrypt the response if it is encrypted
    let content: Buffer = Buffer.from(await response.arrayBuffer());
    if (response.headers.get("X-Encrypted") === "true") {
        content = await new ExEF(auth.authInfo!.key!).decrypt(content);
    }

    // Split bytes back into existence/non-existence
    const result: boolean[] = [];
    for (let i = 0; i < numNames; i++) {
        const currByte = content[Math.floor(i / 8)];
        const currBitIndex = 7 - (i % 8); // Bit 7 = MSB, Bit 0 = LSB
        result.push(((currByte >> currBitIndex) & 1) === 1);
    }

    return { success: true, result };
}

/**
 * Checks the existence of directories, and whether each is empty.
 *
 * @param auth the current authentication provider
 * @param folderIDs the IDs of the folders to check (use `.` to specify the root directory)
 * @returns a promise which resolves to an object with a success boolean and optionally an error
 *      message or the result. The result maps each ID to `"empty"` or `"nonempty"`, or `null` if it
 *      is not a directory (that the user can access)
 */
export async function checkDirs(
    auth: AuthProvider,
    folderIDs: string[],
): Promise<{ success: boolean; error?: string; result?: CheckResult<"empty" | "nonempty"> }> {
    return await _batchCheck(auth, "/files/check/dir", folderIDs);
}
