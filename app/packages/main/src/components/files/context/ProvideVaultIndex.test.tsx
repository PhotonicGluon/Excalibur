import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "vitest-browser-react";

import { getAllItems, listdir } from "@api/files";

import { fakeAuth } from "../../../test/fakes";
import { authContext } from "../../auth/context";
import { ProvideVaultIndex } from "./ProvideVaultIndex";
import { useVaultIndex } from "./context";

vi.mock("@api/files", () => ({ getAllItems: vi.fn(), listdir: vi.fn() }));

const getAllItemsMock = vi.mocked(getAllItems);
const listdirMock = vi.mocked(listdir);

describe("ProvideVaultIndex", () => {
    const auth = fakeAuth();

    async function renderVaultIndex() {
        const { result } = await renderHook(() => useVaultIndex(), {
            wrapper: ({ children }) => (
                <authContext.Provider value={auth}>
                    <ProvideVaultIndex>{children}</ProvideVaultIndex>
                </authContext.Provider>
            ),
        });
        return result.current;
    }

    beforeEach(() => {
        getAllItemsMock.mockReset();
        listdirMock.mockReset();
        listdirMock.mockResolvedValue({
            success: true,
            directory: { id: "root", parent_id: null, type: "directory", creation_time: 0, name: null, name_enc: null },
        } as unknown as Awaited<ReturnType<typeof listdir>>);
    });

    it("reports a failure if loading the index throws (instead of rejecting), and retries next time", async () => {
        getAllItemsMock.mockRejectedValue(new Error("Body read failed"));
        const vaultIndex = await renderVaultIndex();

        const first = await vaultIndex.listdirByPath(".");
        expect(first.success).toBe(false);
        expect(first.error).toContain("Body read failed");
        expect(getAllItemsMock).toHaveBeenCalledTimes(1);

        // Load failure must be forgotten; the next call tries to load the index again
        const second = await vaultIndex.listdirByPath(".");
        expect(second.success).toBe(false);
        expect(getAllItemsMock.mock.calls.length).toBeGreaterThan(1);
    });
});
