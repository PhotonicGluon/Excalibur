/**
 * Tests to ensure that every API call has a 408 handler, unless explicitly exempted
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const API_DIR = path.resolve(__dirname);

/** Files whose calls intentionally have no 408 case, with the reason */
const NO_408_NEEDED: Record<string, string> = {
    "well-known.ts": "return type has no error field; `default` already maps a timeout to failure",
    "api-checks.ts": "`checkCompatibility` maps any non-200 (including 408) to `valid: false`",
    "request.ts": "shared helper that returns the raw response; each caller maps 408 itself",
    "files/file/download.ts": "no timeout yet (TODO); handler is kept for when one is chosen",
};

function listSources(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return listSources(full);
        return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [full] : [];
    });
}

const files = listSources(API_DIR)
    .map((full) => ({
        rel: path.relative(API_DIR, full).replaceAll(path.sep, "/"),
        src: fs.readFileSync(full, "utf-8"),
    }))
    .filter(({ rel }) => rel !== "fetch.ts");

const callCount = (src: string) => (src.match(/\b(popFetch|timedFetch)\(/g) ?? []).length;
const caseCount = (src: string) => (src.match(/case 408:/g) ?? []).length;
const hasNullTimeout = (src: string) => /^\s*null,?(\s*\/\/.*)?$/m.test(src);

describe("408 handler coverage", () => {
    const callers = files.filter(({ src }) => callCount(src) > 0);

    test("finds the API callers", () => {
        expect(callers.length).toBeGreaterThan(10);
    });

    test.each(
        callers
            .filter(({ rel, src }) => !(rel in NO_408_NEEDED) && !hasNullTimeout(src))
            .map(({ rel, src }) => [rel, src]),
    )("%s handles 408 for every call", (_rel, src) => {
        expect(caseCount(src)).toBeGreaterThanOrEqual(callCount(src));
    });

    test("exemptions are still accurate", () => {
        for (const rel of Object.keys(NO_408_NEEDED)) {
            expect(
                callers.some((f) => f.rel === rel),
                `${rel} no longer calls fetch; remove its exemption`,
            ).toBe(true);
        }
    });

    test("a literal `null` timeout never has a (dead) 408 handler unless a TODO is attached", () => {
        for (const { rel, src } of callers) {
            if (rel in NO_408_NEEDED) continue;
            if (hasNullTimeout(src) && !/TODO|FIXME/.test(src)) {
                expect(caseCount(src), `${rel} passes a null timeout, so case 408 is unreachable`).toBe(0);
            }
        }
    });
});
