import { beforeEach, describe, expect, test, vi } from "vitest";

import { computeNameTag } from "@lib/files/names";
import { scheduleMerkleSync } from "@lib/merkle";

import { popFetch } from "@api/fetch";

import { fakeAuth } from "@test/fakes";

import { moveItems } from "./move";
import { readCall } from "./test-utils";

vi.mock("@api/fetch", () => ({ popFetch: vi.fn() }));
vi.mock("@lib/merkle", () => ({ scheduleMerkleSync: vi.fn() }));

const popFetchMock = vi.mocked(popFetch);
const auth = fakeAuth();
const DEST = "00000000-0000-0000-0000-0000000000aa";

beforeEach(() => {
    popFetchMock.mockReset();
    vi.mocked(scheduleMerkleSync).mockReset();
});

describe("moveItems", () => {
    test("sends name tags that are bound to the destination", async () => {
        popFetchMock.mockResolvedValue(new Response("", { status: 200 }));

        const result = await moveItems(
            auth,
            [
                { id: "a", name: "one.txt" },
                { id: "b", name: "two.txt" },
            ],
            DEST,
        );
        expect(result).toEqual({ success: true });

        const call = await readCall(popFetchMock);
        expect(call.url).toBe("http://fake.api.url/files/move");
        expect(call.method).toBe("POST");
        expect(call.headers["X-Encrypted"]).toBe("true");
        expect(call.body).toEqual({
            dest_id: DEST,
            items: {
                a: computeNameTag(auth.vaultInfo!.nameKeys, DEST, "one.txt").toString("base64"),
                b: computeNameTag(auth.vaultInfo!.nameKeys, DEST, "two.txt").toString("base64"),
            },
        });
        expect(scheduleMerkleSync).toHaveBeenCalledOnce();
    });

    test("does nothing for no items", async () => {
        expect(await moveItems(auth, [], DEST)).toEqual({ success: true });
        expect(popFetchMock).not.toHaveBeenCalled();
    });

    test.each([
        [401, "Unauthorized"],
        [404, "not found"],
        [408, "Request timeout"],
        [409, "already exists"],
        [412, "into itself"],
        [422, "Validation error"],
        [500, "Unknown error"],
    ])("maps status %i to an error without syncing", async (status, message) => {
        popFetchMock.mockResolvedValue(new Response("", { status }));

        const result = await moveItems(auth, [{ id: "a", name: "n" }], DEST);
        expect(result.success).toBe(false);
        expect(result.error).toContain(message);
        expect(scheduleMerkleSync).not.toHaveBeenCalled();
    });
});
