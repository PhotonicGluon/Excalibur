import ExEF from "@lib/crypto/exef";
import { b64decode } from "@lib/util";

import { sendEncryptedBody } from "@api/request";

import { AuthProvider } from "@components/auth/context";

import { LARGE_OPERATION_TIMEOUT } from "./consts";

/**
 * Gets the content MAC inputs for the given items.
 *
 * The item's content MAC inputs will be `null` if either
 * - the item does not exist;
 * - the item does not belong to the user; or
 * - the item is a folder
 *
 * @param auth the current authentication provider
 * @param itemIDs the IDs of the items to get content MAC inputs for
 * @returns a promise which resolves to an object with a success boolean and optionally an error
 *      message, or a mapping of item ID to its content MAC input (Buffer or null)
 */
export async function getContentMACInputs(
    auth: AuthProvider,
    itemIDs: string[],
): Promise<{ success: boolean; error?: string; inputs?: Record<string, Buffer | null> }> {
    try {
        const response = await sendEncryptedBody(
            auth,
            "POST",
            "/merkle/content-mac-inputs",
            itemIDs,
            LARGE_OPERATION_TIMEOUT,
        );
        switch (response.status) {
            case 200:
                break; // Continue with normal flow
            case 401:
                return { success: false, error: "Unauthorized" };
            case 408:
                return { success: false, error: "Request timeout" };
            default:
                return { success: false, error: "Unknown error" };
        }

        const inputsWire = (await new ExEF(auth.authInfo!.key!).decryptResponse<Record<string, string | null>>(
            response,
        ))!;
        const inputs = new Map<string, Buffer | null>();
        for (const [id, inputWire] of Object.entries(inputsWire)) {
            if (inputWire === null) {
                inputs.set(id, null);
            } else {
                inputs.set(id, b64decode(inputWire));
            }
        }
        return { success: true, inputs: Object.fromEntries(inputs) };
    } catch (error) {
        return { success: false, error: (error as Error).message };
    }
}
