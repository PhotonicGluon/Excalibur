import { describe, expect, test } from "vitest";

import { decodeTextPreview } from "./load";

const encode = (s: string) => new TextEncoder().encode(s);

describe("decodeTextPreview", () => {
    test("decodes plain text", () => {
        expect(decodeTextPreview(encode("Hello, world!\nLine 2"), false)).toBe("Hello, world!\nLine 2");
    });

    test("decodes multi-byte characters", () => {
        expect(decodeTextPreview(encode("héllo ✓ 日本語 🗡️"), false)).toBe("héllo ✓ 日本語 🗡️");
    });

    test("decodes empty content", () => {
        expect(decodeTextPreview(new Uint8Array(0), false)).toBe("");
    });

    test("drops a multi-byte character split by truncation", () => {
        const bytes = encode("abc✓"); // ✓ is 3 bytes
        const cut = bytes.subarray(0, bytes.length - 1);
        expect(decodeTextPreview(cut, true)).toBe("abc");
    });

    test("treats content with NUL bytes as binary", () => {
        expect(decodeTextPreview(new Uint8Array([0x48, 0x00, 0x49]), false)).toBeNull(); // "G NUL H"
    });

    test("treats mostly-invalid UTF-8 as binary", () => {
        const bytes = new Uint8Array(100).map((_, i) => (i % 2 === 0 ? 0xff : 0x41));
        expect(decodeTextPreview(bytes, false)).toBeNull();
    });

    test("tolerates a few invalid bytes", () => {
        const bytes = new Uint8Array([...encode("a".repeat(100)), 0xaa]);
        expect(decodeTextPreview(bytes, false)).toBe("a".repeat(100) + "\uFFFD");
    });
});
