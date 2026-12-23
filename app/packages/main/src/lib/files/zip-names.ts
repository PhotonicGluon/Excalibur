import { TreeEntry } from "@lib/files/vault-index";

/**
 * Makes a name safe to use as one segment of a path in a zip archive.
 *
 * @param name the name to sanitise
 * @returns the safe name, or `null` if nothing usable is left
 */
export function sanitizeSegment(name: string): string | null {
    const safe = name
        .replace(/^(?:[A-Za-z]:(?=[/\\]|$))?[/\\]*/, "") // Drive letters and leading slashes
        // eslint-disable-next-line no-control-regex
        .replace(/[/\\:\u0000-\u001f\u007f-\u009f]/g, "_");

    // Rejects `.` and `..`, including forms like `.. ` that Windows treats the same
    return /^[. ]*$/.test(safe) ? null : safe;
}

/**
 * @param name a sanitised name
 * @param isFile whether the name is a file's, whose extension is kept at the end
 * @param taken keys of the names already in the same folder
 * @returns `name`, or `name (n).ext` if it is taken. The returned name is added to `taken`
 */
function claimName(name: string, isFile: boolean, taken: Set<string>): string {
    const dot = isFile ? name.lastIndexOf(".") : -1;
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : "";

    // Generate a key that normalizes the name for comparison
    const key = (candidate: string) => candidate.normalize("NFC").toUpperCase().toLowerCase();
    let candidate = name;
    for (let n = 1; taken.has(key(candidate)); n++) {
        candidate = `${stem} (${n})${extension}`;
    }
    taken.add(key(candidate));
    return candidate;
}

/**
 * Gives each entry a safe and unique path in a zip archive.
 *
 * @param entries the entries to place in the archive
 * @returns the entries with their paths (which end in `/` for folders), and the number of entries
 *      left out because their names cannot be made safe
 */
export function assignZipPaths(entries: TreeEntry[]): {
    files: { entry: TreeEntry; zipPath: string }[];
    rejected: number;
} {
    const segments = new Map<string, string>();
    const takenByFolder = new Map<string, Set<string>>();
    const rejectedIDs = new Set<string>();

    const files: { entry: TreeEntry; zipPath: string }[] = [];
    for (const entry of entries) {
        const parts: string[] = [];
        let parentID = "";
        for (const [i, { id, name }] of entry.path.entries()) {
            let segment = segments.get(id);
            if (segment === undefined) {
                const safe = sanitizeSegment(name);
                if (safe === null) {
                    rejectedIDs.add(id);
                    break;
                }
                if (!takenByFolder.has(parentID)) {
                    takenByFolder.set(parentID, new Set());
                }

                const isFile = entry.type === "file" && i === entry.path.length - 1;
                segment = claimName(safe, isFile, takenByFolder.get(parentID)!);
                segments.set(id, segment);
            }
            parts.push(segment);
            parentID = id;
        }

        if (parts.length === entry.path.length) {
            files.push({ entry, zipPath: parts.join("/") + (entry.type === "directory" ? "/" : "") });
        }
    }
    return { files, rejected: rejectedIDs.size };
}
