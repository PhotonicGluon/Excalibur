import { TreeEntry } from "./vault-index";
import { assignZipPaths, sanitizeSegment } from "./zip-names";

/** An entry whose items are identified by their position and name, unless given as `id:name` */
function entry(path: string[], type: "file" | "directory" = "file"): TreeEntry {
    const parts = path.map((part, i) => {
        const [id, name] = part.includes("=") ? part.split("=") : [path.slice(0, i + 1).join(">"), part];
        return { id, name };
    });
    return { id: parts.at(-1)!.id, path: parts, type, size: 0 };
}

const zipPaths = (entries: TreeEntry[]) => assignZipPaths(entries).files.map((file) => file.arcpath);

describe("sanitizeSegment", () => {
    it.each([
        ["report.txt", "report.txt"],
        [".hidden", ".hidden"],
        ["../x", ".._x"],
        ["a\\b", "a_b"],
        ["a/b", "a_b"],
        ["C:\\x", "x"],
        ["/etc", "etc"],
        ["a:b", "a_b"],
        ["a\0b\nc\u007f", "a_b_c_"],
    ])("should make %j safe", (name, expected) => {
        expect(sanitizeSegment(name)).toBe(expected);
    });

    it.each(["", ".", "..", ".. ", "/", "C:", "../"])("should reject %j or make it harmless", (name) => {
        expect([null, ".._"]).toContain(sanitizeSegment(name)); // Only `null` or `".._"` is allowed
    });
});

describe("assignZipPaths", () => {
    it("should keep the folder structure, marking folders with a trailing slash", () => {
        expect(zipPaths([entry(["docs", "a.txt"]), entry(["docs", "empty"], "directory")])).toEqual([
            "docs/a.txt",
            "docs/empty/",
        ]);
    });

    it("should number duplicate names, ignoring case and normalisation", () => {
        expect(
            zipPaths([
                entry(["1=a.txt"]),
                entry(["2=A.txt"]),
                entry(["3=a.txt"]),
                entry(["4=a (1).txt"]),
                entry(["5=\u00e9"]),
                entry(["6=e\u0301"]),
            ]),
        ).toEqual(["a.txt", "A (1).txt", "a (2).txt", "a (1) (1).txt", "\u00e9", "e\u0301 (1)"]);
    });

    it("should not merge folders that share a name", () => {
        expect(
            zipPaths([entry(["x=v1.0", "f=a.txt"]), entry(["y=v1.0", "g=a.txt"]), entry(["x=v1.0", "h=b.txt"])]),
        ).toEqual(["v1.0/a.txt", "v1.0 (1)/a.txt", "v1.0/b.txt"]);
    });

    it("should leave out entries under names that cannot be made safe", () => {
        const result = assignZipPaths([entry(["d=..", "a.txt"]), entry(["d=..", "b.txt"]), entry(["ok.txt"])]);
        expect(result.files.map((file) => file.arcpath)).toEqual(["ok.txt"]);
        expect(result.rejected).toBe(1);
    });
});
