import { beforeEach, describe, expect, test, vi } from "vitest";

import { scheduleMerkleSync } from "@lib/merkle";

import { popFetch } from "@api/fetch";

import { fakeAuth } from "@test/fakes";

import { deleteItems } from "./delete";
import { readCall } from "./test-utils";

vi.mock("@api/fetch", () => ({ popFetch: vi.fn() }));
vi.mock("@lib/merkle", () => ({ scheduleMerkleSync: vi.fn() }));
const consts = vi.hoisted(() => ({ IS_DEV: false }));
vi.mock("@lib/consts", () => consts);

const popFetchMock = vi.mocked(popFetch);
const auth = fakeAuth();

beforeEach(() => {
    popFetchMock.mockReset();
    vi.mocked(scheduleMerkleSync).mockReset();
    consts.IS_DEV = false;
});

describe("deleteItems", () => {
    test("sends the IDs in an encrypted body", async () => {
        popFetchMock.mockResolvedValue(new Response("", { status: 200 }));

        const result = await deleteItems(auth, ["a", "b"], true, true);
        expect(result).toEqual({ success: true, deletedType: "directory" });

        const call = await readCall(popFetchMock);
        expect(call.url).toBe("http://fake.api.url/files/delete");
        expect(call.method).toBe("POST");
        expect(call.headers["X-Encrypted"]).toBe("true");
        expect(call.body).toEqual({ item_ids: ["a", "b"], as_dir: true, force: true });
        expect(scheduleMerkleSync).toHaveBeenCalledOnce();
    });

    test("defaults to deleting files only", async () => {
        popFetchMock.mockResolvedValue(new Response("", { status: 200 }));

        expect(await deleteItems(auth, ["a"])).toEqual({ success: true, deletedType: "file" });
        expect((await readCall(popFetchMock)).body).toEqual({ item_ids: ["a"], as_dir: false, force: false });
    });

    test("sends a plaintext body in development", async () => {
        consts.IS_DEV = true;
        popFetchMock.mockResolvedValue(new Response("", { status: 200 }));

        await deleteItems(auth, ["a"], true);

        const call = await readCall(popFetchMock);
        expect(call.headers["X-Encrypted"]).toBeUndefined();
        expect(call.headers["Content-Type"]).toBe("application/json");
        expect(call.body).toEqual({ item_ids: ["a"], as_dir: true, force: false });
    });

    test.each([
        [400, "`as_dir`"],
        [401, "Unauthorized"],
        [404, "Item not found"],
        [408, "Request timeout"],
        [412, "root directory"],
        [417, "not empty"],
        [422, "Validation error"],
        [500, "Unknown error"],
    ])("maps status %i to an error without syncing", async (status, message) => {
        popFetchMock.mockResolvedValue(new Response("", { status }));

        const result = await deleteItems(auth, ["a"]);
        expect(result.success).toBe(false);
        expect(result.error).toContain(message);
        expect(scheduleMerkleSync).not.toHaveBeenCalled();
    });
});
