import { beforeEach, describe, expect, test, vi } from "vitest";

import { scheduleMerkleSync } from "@lib/merkle";

import { popFetch } from "@api/fetch";

import { fakeAuth } from "@test/fakes";

import { renameItems } from "./rename";
import { readCall } from "./test-utils";

vi.mock("@api/fetch", () => ({ popFetch: vi.fn() }));
vi.mock("@lib/merkle", () => ({ scheduleMerkleSync: vi.fn() }));

const popFetchMock = vi.mocked(popFetch);
const auth = fakeAuth();
const PARENT = "00000000-0000-0000-0000-0000000000bb";
const ITEM = "00000000-0000-0000-0000-0000000000cc";

beforeEach(() => {
    popFetchMock.mockReset();
    vi.mocked(scheduleMerkleSync).mockReset();
    (auth.authInfo as { maxEncryptedNameSize?: number }).maxEncryptedNameSize = 1024;
});

describe("renameItems", () => {
    test("posts the encrypted names to /files/rename", async () => {
        popFetchMock.mockResolvedValue(new Response("", { status: 200 }));

        expect(await renameItems(auth, { [ITEM]: { parentID: PARENT, name: "new" } })).toEqual({ success: true });

        const call = await readCall(popFetchMock);
        expect(call.url).toBe("http://fake.api.url/files/rename");
        expect(call.method).toBe("POST");
        expect(call.headers["X-Encrypted"]).toBe("true");
        expect(Object.keys(call.body)).toEqual([ITEM]);
        expect(Object.keys(call.body[ITEM]).sort()).toEqual(["name_enc", "name_tag"]);
        expect(scheduleMerkleSync).toHaveBeenCalledOnce();
    });

    test("does nothing for no renames", async () => {
        expect(await renameItems(auth, {})).toEqual({ success: true });
        expect(popFetchMock).not.toHaveBeenCalled();
    });

    test("rejects names that are too long without sending anything", async () => {
        (auth.authInfo as { maxEncryptedNameSize?: number }).maxEncryptedNameSize = 1;

        const result = await renameItems(auth, { [ITEM]: { parentID: PARENT, name: "new" } });
        expect(result).toEqual({ success: false, error: "Name is too long" });
        expect(popFetchMock).not.toHaveBeenCalled();
    });

    test.each([
        [401, "Unauthorized"],
        [404, "Item not found"],
        [408, "Request timeout"],
        [409, "already exists"],
        [412, "root directory"],
        [422, "Validation error"],
        [500, "Unknown error"],
    ])("maps status %i to an error without syncing", async (status, message) => {
        popFetchMock.mockResolvedValue(new Response("", { status }));

        const result = await renameItems(auth, { [ITEM]: { parentID: PARENT, name: "new" } });
        expect(result.success).toBe(false);
        expect(result.error).toContain(message);
        expect(scheduleMerkleSync).not.toHaveBeenCalled();
    });
});
