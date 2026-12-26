import { beforeEach, describe, expect, test, vi } from "vitest";

import { popFetch } from "@api/fetch";

import { fakeAuth } from "@test/fakes";

import { checkDirs, checkItems } from "./checks";
import { encryptedResponse, readCall } from "./test-utils";

vi.mock("@api/fetch", () => ({ popFetch: vi.fn() }));

const popFetchMock = vi.mocked(popFetch);
const auth = fakeAuth();

beforeEach(() => popFetchMock.mockReset());

describe.each([
    ["checkItems", checkItems, "/files/check/item", { a: "file", b: "directory", c: null }],
    ["checkDirs", checkDirs, "/files/check/dir", { a: "empty", b: "nonempty", c: null }],
] as const)("%s", (_name, check, path, serverResult) => {
    test("sends the IDs in an encrypted body and parses the result", async () => {
        popFetchMock.mockResolvedValue(await encryptedResponse(200, serverResult));

        const result = await check(auth, ["a", "b", "c"]);
        expect(result).toEqual({ success: true, result: serverResult });

        const call = await readCall(popFetchMock);
        expect(call.url).toBe(`http://fake.api.url${path}`);
        expect(call.method).toBe("POST");
        expect(call.headers["X-Encrypted"]).toBe("true");
        expect(call.body).toEqual(["a", "b", "c"]);
    });

    test("allows the root directory", async () => {
        popFetchMock.mockResolvedValue(await encryptedResponse(200, { ".": serverResult.b }));

        await check(auth, ["."]);
        expect((await readCall(popFetchMock)).body).toEqual(["."]);
    });

    test("does nothing for no IDs", async () => {
        expect(await check(auth, [])).toEqual({ success: true, result: {} });
        expect(popFetchMock).not.toHaveBeenCalled();
    });

    test.each([
        [401, "Unauthorized"],
        [408, "Request timeout"],
        [422, "Validation error"],
        [500, "Unknown error"],
    ])("maps status %i to an error", async (status, message) => {
        popFetchMock.mockResolvedValue(new Response("", { status }));

        expect(await check(auth, ["a"])).toEqual({ success: false, error: message });
    });
});
