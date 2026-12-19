import ExEF from "@lib/crypto/exef";

import { popFetch } from "@api/fetch";

import { AuthProvider } from "@components/auth/context";

/**
 * Sends a request whose body is JSON stringified and encrypted using the provided {@link e2eeKey}
 * to the given {@link apiURL} and authenticated using {@link token}.
 *
 * @param apiURL the URL of the API server to query
 * @param token authentication token for accessing the server
 * @param e2eeKey the key used to decrypt the end-to-end encrypted communications
 * @param method the HTTP method to use
 * @param path the path of the endpoint, relative to the API URL
 * @param body the JSON-serialisable body of the request
 * @returns the response from the server
 */
export async function sendEncryptedBodyManually(
    apiURL: string,
    token: string,
    e2eeKey: Buffer,
    method: string,
    path: string,
    body: unknown,
    timeout?: number | null,
): Promise<Response> {
    return await popFetch(
        `${apiURL}${path}`,
        e2eeKey,
        {
            method,
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/octet-stream",
                "X-Encrypted": "true",
                "X-Content-Type": "application/json",
            },
            // @ts-expect-error This is actually a valid body; its just that TS complains about it >:(
            body: await new ExEF(e2eeKey, { version: 4 }).encrypt(Buffer.from(JSON.stringify(body), "utf-8")),
        },
        timeout,
    );
}

/**
 * Sends a request whose body is JSON stringified and encrypted using the provided authentication
 * details in the {@link AuthProvider} {@link auth `auth`}.
 *
 * @param auth the current authentication provider
 * @param method the HTTP method to use
 * @param path the path of the endpoint, relative to the API URL
 * @param body the JSON-serialisable body of the request
 * @returns the response from the server
 */
export async function sendEncryptedBody(
    auth: AuthProvider,
    method: string,
    path: string,
    body: unknown,
    timeout?: number | null,
): Promise<Response> {
    return await sendEncryptedBodyManually(
        auth.serverInfo!.apiURL ?? "",
        auth.getToken() ?? "",
        auth.authInfo!.key!,
        method,
        path,
        body,
        timeout,
    );
}
