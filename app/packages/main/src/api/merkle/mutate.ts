import ExEF from "@lib/crypto/exef";
import { Attestation, Mutation } from "@lib/merkle";

import { sendEncryptedBody } from "@api/request";

import { AuthProvider } from "@components/auth/context";

import { AttestationBaseWire, AttestationWire } from "./attestation";
import { LARGE_OPERATION_TIMEOUT } from "./consts";
import { attestationFromWire, mutationToWire } from "./utils";

export interface MutationWire {
    expected_generation: number;
    node_hashes: Record<string, string>;
    content_macs: Record<string, string>;
    attestation: AttestationBaseWire;
}

/**
 * Applies a mutation to the Merkle tree.
 *
 * On a conflict, the caller should refetch the vault state and dirty items, rebuild the mutation,
 * and retry.
 *
 * @param auth the current authentication provider
 * @param mutation the mutation to apply
 * @returns a promise which resolves to an object with a success boolean, optionally an error
 *      message, whether the failure was a conflict (so the caller knows to retry), and (on success)
 *      the new attestation
 */
export async function applyMutation(
    auth: AuthProvider,
    mutation: Mutation,
): Promise<{ success: boolean; error?: string; conflict?: boolean; attestation?: Attestation }> {
    const response = await sendEncryptedBody(
        auth,
        "PUT",
        "/merkle/mutate",
        mutationToWire(mutation),
        LARGE_OPERATION_TIMEOUT,
    );
    switch (response.status) {
        case 200:
            break; // Continue with normal flow
        case 401:
            return { success: false, error: "Unauthorized" };
        case 408:
            return { success: false, error: "Request timeout" };
        case 409:
            return { success: false, error: "Mutation is invalid", conflict: true };
        default:
            return { success: false, error: "Unknown error" };
    }

    const attestation = attestationFromWire(
        (await new ExEF(auth.authInfo!.key!).decryptResponse<AttestationWire>(response))!,
    );
    return { success: true, attestation };
}
