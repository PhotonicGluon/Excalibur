import { IS_DEV } from "@lib/consts";
import { type ItemType } from "@lib/files/structures";
import { scheduleMerkleSync } from "@lib/merkle";

import { popFetch } from "@api/fetch";
import { LARGE_OPERATION_TIMEOUT } from "@api/merkle/consts";
import { sendEncryptedBody } from "@api/request";

import { AuthProvider } from "@components/auth/context";

/**
 * Deletes the items with the given IDs.
 *
 * If any item cannot be deleted, none of them are.
 *
 * @param auth the current authentication provider
 * @param itemIDs the IDs of the items to delete
 * @param isDir if true, the items may include directories, which are deleted recursively.
 *      Otherwise, all items must be files
 * @param force if true, directories will be deleted even if they are not empty
 * @returns a promise which resolves to an object with a success boolean and optionally an error
 *      message. If the items were deleted successfully, the `deletedType` field will also be set
 *      to `"directory"` or `"file"` according to `isDir`
 */
export async function deleteItems(
    auth: AuthProvider,
    itemIDs: string[],
    isDir?: boolean,
    force?: boolean,
): Promise<{ success: boolean; error?: string; deletedType?: ItemType }> {
    const body = { item_ids: itemIDs, as_dir: isDir ?? false, force: force ?? false };

    let response: Response;
    if (IS_DEV) {
        // In development the server also accepts plaintext bodies
        response = await popFetch(
            `${auth.serverInfo!.apiURL}/files/delete`,
            auth.authInfo!.key!,
            {
                method: "POST",
                headers: { Authorization: `Bearer ${auth.getToken()}`, "Content-Type": "application/json" },
                body: JSON.stringify(body),
            },
            LARGE_OPERATION_TIMEOUT,
        );
    } else {
        response = await sendEncryptedBody(auth, "POST", "/files/delete", body, LARGE_OPERATION_TIMEOUT);
    }

    switch (response.status) {
        case 200:
            // Continue with normal flow
            break;
        case 400:
            return { success: false, error: "Cannot delete directory if `as_dir` is not set" };
        case 401:
            return { success: false, error: "Unauthorized" };
        case 404:
            return { success: false, error: "Item not found" };
        case 408:
            return { success: false, error: "Request timeout" };
        case 412:
            return { success: false, error: "Cannot delete root directory" };
        case 417:
            return { success: false, error: "Cannot delete directory if it is not empty (and `force` is not set)" };
        case 422:
            return { success: false, error: "Validation error" };
        default:
            return { success: false, error: "Unknown error" };
    }

    // Trigger a sync and report success
    scheduleMerkleSync(auth);
    return { success: true, deletedType: isDir ? "directory" : "file" };
}
