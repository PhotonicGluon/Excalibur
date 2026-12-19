import { vi } from "vitest";

import ExEF from "@lib/crypto/exef";

import { FAKE_KEY } from "@test/fakes";

/**
 * @returns the URL, method, headers and decrypted JSON body of the `popFetch` call at the given index
 */
export async function readCall(popFetchMock: ReturnType<typeof vi.fn>, index: number = 0) {
    const [url, , init] = popFetchMock.mock.calls[index];
    const headers = init.headers as Record<string, string>;
    const raw = Buffer.from(init.body);
    const plain = headers["X-Encrypted"] === "true" ? await new ExEF(FAKE_KEY).decrypt(raw) : raw;
    return { url: url as string, method: init.method as string, headers, body: JSON.parse(plain.toString("utf-8")) };
}

/**
 * @returns a response that the server would send, with its body encrypted
 */
export async function encryptedResponse(status: number, json: unknown = ""): Promise<Response> {
    const body = await new ExEF(FAKE_KEY, { version: 4 }).encrypt(Buffer.from(JSON.stringify(json), "utf-8"));
    return new Response(body as unknown as BodyInit, { status, headers: { "X-Encrypted": "true" } });
}
