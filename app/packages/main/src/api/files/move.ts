import { computeNameTag } from "@lib/files/names/crypto";
import { scheduleMerkleSync } from "@lib/merkle";

import { LARGE_OPERATION_TIMEOUT } from "@api/merkle/consts";
import { sendEncryptedBody } from "@api/request";

import { AuthProvider } from "@components/auth/context";

/**
 * Moves the items with the given IDs to the new destination folder.
 *
 * If any item cannot be moved, none of them are.
 *
 * @param auth the current authentication provider
 * @param items the items to move, as their IDs and their names
 * @param destFolderID the real ID of the new destination folder for the items (**not** `.`)
 * @returns a promise which resolves to an object with a success boolean and optionally an error
 *      message
 */
export async function moveItems(
    auth: AuthProvider,
    items: { id: string; name: string }[],
    destFolderID: string,
): Promise<{ success: boolean; error?: string }> {
    if (items.length === 0) {
        return { success: true };
    }

    const nameTags: Record<string, string> = {};
    for (const { id, name } of items) {
        nameTags[id] = computeNameTag(auth.vaultInfo!.nameKeys, destFolderID, name).toString("base64");
    }

    const response = await sendEncryptedBody(
        auth,
        "POST",
        "/files/move",
        { dest_id: destFolderID, items: nameTags },
        LARGE_OPERATION_TIMEOUT,
    );
    switch (response.status) {
        case 200:
            // Continue with normal flow
            break;
        case 401:
            return { success: false, error: "Unauthorized" };
        case 404:
            return { success: false, error: "Item/destination not found" };
        case 408:
            return { success: false, error: "Request timeout" };
        case 409:
            return { success: false, error: "Item with name already exists at destination" };
        case 412:
            return {
                success: false,
                error: "Cannot move root directory, or move a directory into itself or one of its subdirectories",
            };
        case 422:
            return { success: false, error: "Validation error" };
        default:
            return { success: false, error: "Unknown error" };
    }

    // Trigger a sync and report success
    scheduleMerkleSync(auth);
    return { success: true };
}
