import { expect } from "vitest";

import { fakeAuth } from "@test/fakes";

import { IndexedItem, VaultIndex, decryptItems } from "./vault-index";

const ROOT = "root";

function item(id: string, parent_id: string | null, name: string, type: "file" | "directory"): IndexedItem {
    return { id, parent_id, name, type, creation_time: 0, size: type === "file" ? 1 : undefined };
}

function makeIndex() {
    return new VaultIndex(ROOT, [
        item(ROOT, null, "", "directory"),
        item("docs", ROOT, "docs", "directory"),
        item("work", "docs", "work", "directory"),
        item("report", "work", "report.txt", "file"),
        item("readme", ROOT, "readme.md", "file"),
    ]);
}

describe("VaultIndex", () => {
    it("should resolve paths to IDs", () => {
        const index = makeIndex();
        expect(index.resolve(".")).toBe(ROOT);
        expect(index.resolve("docs")).toBe("docs");
        expect(index.resolve("docs/work/report.txt")).toBe("report");
        expect(index.resolve("docs/missing")).toBeNull();
    });

    it("should find the path of an item", () => {
        const index = makeIndex();
        expect(index.pathOf(ROOT)).toBe(".");
        expect(index.pathOf("work")).toBe("docs/work");
        expect(index.pathOf("report")).toBe("docs/work/report.txt");
        expect(index.pathOf("unknown")).toBeNull();
    });

    it("should have no path for an item whose ancestor is missing", () => {
        const index = makeIndex();
        index.remove("docs");
        expect(index.pathOf("report")).toBeNull();
    });

    it("should list the children of a folder", () => {
        const index = makeIndex();
        expect(index.childrenOf(ROOT).map((child) => child.id)).toEqual(["docs", "readme"]);
        expect(index.childrenOf("report")).toEqual([]);
    });

    describe("walking", () => {
        const paths = (index: VaultIndex, ids: string[]) =>
            index.walk(ids).entries.map((entry) => entry.path.map((part) => part.name).join("/"));

        it("should find the files and empty folders inside the given items", () => {
            const index = makeIndex();
            index.set(item("empty", "docs", "empty", "directory"));
            expect(paths(index, ["docs", "readme"])).toEqual(["docs/work/report.txt", "docs/empty", "readme.md"]);
            expect(paths(index, ["empty"])).toEqual(["empty"]);
        });

        it("should find every item that shares a name", () => {
            const index = makeIndex();
            index.set(item("twin", "work", "report.txt", "file"));
            expect(index.walk(["work"]).entries.map((entry) => entry.id)).toEqual(["report", "twin"]);
        });

        it("should leave out items with unreadable names", () => {
            const index = makeIndex();
            index.set({ ...item("work", "docs", "(Unknown)", "directory"), name_unreadable: true });
            const result = index.walk(["docs"]);
            expect(result.unreadable).toBe(1);
            expect(result.entries.map((entry) => entry.id)).toEqual(["docs"]);
        });

        it("should end when parent IDs form a cycle", () => {
            const index = makeIndex();
            index.set(item("docs", "work", "docs", "directory"));
            expect(index.walk(["docs"]).entries.map((entry) => entry.id)).toEqual(["report"]);
        });

        it("should report missing items", () => {
            expect(makeIndex().walk(["unknown"]).missing).toBe(true);
        });
    });

    it("should follow a rename", () => {
        const index = makeIndex();
        index.set(item("docs", ROOT, "papers", "directory"));
        expect(index.resolve("docs")).toBeNull();
        expect(index.resolve("papers/work/report.txt")).toBe("report");
    });

    it("should follow a move", () => {
        const index = makeIndex();
        index.set(item("report", ROOT, "report.txt", "file"));
        expect(index.pathOf("report")).toBe("report.txt");
        expect(index.childrenOf("work")).toEqual([]);
    });

    it("should replace the children of a folder with a fresh listing", () => {
        const index = makeIndex();
        index.replaceChildren(ROOT, [item("docs", ROOT, "docs", "directory"), item("new", ROOT, "new.txt", "file")]);
        expect(index.resolve("readme.md")).toBeNull();
        expect(index.resolve("new.txt")).toBe("new");
        expect(index.resolve("docs/work")).toBe("work");
    });

    describe("searching", () => {
        const searchIndex = new VaultIndex("root", [
            { id: "root", parent_id: null, name: "", type: "directory", creation_time: 0 },
            { id: "dir", parent_id: "root", name: "dir", type: "directory", creation_time: 0 },
            { id: "subdir", parent_id: "dir", name: "subdir", type: "directory", creation_time: 0 },
            { id: "a", parent_id: "dir", name: "apple-fruit-file.txt", type: "file", creation_time: 0, size: 1 },
            { id: "b", parent_id: "dir", name: "banana-fruit-file.txt", type: "file", creation_time: 0, size: 2 },
            { id: "c", parent_id: "dir", name: "snapple-fruit-file.txt", type: "file", creation_time: 0, size: 3 },
            { id: "d", parent_id: "subdir", name: "cherry-fruit-file.txt", type: "file", creation_time: 0, size: 4 },
            { id: "e", parent_id: "subdir", name: "dragon-fruit-file.txt", type: "file", creation_time: 0, size: 5 },
            { id: "f", parent_id: "dir", name: "elderberry-fruit-file.txt", type: "file", creation_time: 0, size: 6 },
            { id: "random", parent_id: "root", name: "some-random-file.txt", type: "file", creation_time: 0, size: 7 },
        ]);

        it("should return at most `limit` results", () => {
            expect(searchIndex.search("fruit-file", 3, 0.6)).toHaveLength(3);
            expect(searchIndex.search("fruit-file", 10, 0.6)).toHaveLength(6);
            expect(searchIndex.search("fruit-file", undefined, 0.6)).toHaveLength(6);
        });

        it("should give closer matches a higher similarity", () => {
            const results = searchIndex.search("apple-fruit-file.txt", undefined, 0.0);
            expect(results[0].item.name).toBe("apple-fruit-file.txt");
            expect(results[0].similarity).toBeCloseTo(1);
            expect(results.at(-1)!.similarity).toBeLessThan(results[0].similarity);
        });

        it("should obey the score threshold", () => {
            expect(searchIndex.search("file", undefined, 1.0).map((result) => result.item.name)).toHaveLength(0);
            expect(
                searchIndex
                    .search("file", undefined, 0.0)
                    .map((result) => result.item.name)
                    .includes("some-random-file.txt"),
            ).toBe(true);
        });
    });

    it("should convert items for the UI", () => {
        const index = makeIndex();
        expect(VaultIndex.toFileLike(index.get("report")!, "docs/work/report.txt")).toMatchObject({
            type: "file",
            name: "report.txt",
            fullpath: "docs/work/report.txt",
            parent_id: "work",
            size: 1,
        });
        expect(VaultIndex.toFileLike(index.get("docs")!, "docs")).toMatchObject({ type: "directory", items: null });
    });
});

describe("decryptItems", () => {
    it("should flag an item whose name cannot be read", async () => {
        const auth = fakeAuth();
        auth.vaultInfo = { ...auth.vaultInfo!, info: { obfuscatedNames: false } as never };
        const wire = { id: "0123456789", parent_id: ROOT, type: "file" as const, creation_time: 0, size: 1 };
        const [unreadable, readable] = await decryptItems(auth, [
            { ...wire, name_enc: "bm90IGVuY3J5cHRlZA==", name: null },
            { ...wire, id: "legacy", name_enc: null, name: "legacy.txt.exef" },
        ]);

        expect(unreadable.name_unreadable).toBe(true);
        expect(VaultIndex.toFileLike(unreadable, "path").name_unreadable).toBe(true);
        expect(readable.name).toBe("legacy.txt");
        expect(readable.name_unreadable).toBeUndefined();
    });
});
