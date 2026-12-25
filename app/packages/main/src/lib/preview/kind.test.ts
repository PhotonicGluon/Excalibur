import { describe, expect, test } from "vitest";

import { getPreviewKind } from "./kind";

describe("getPreviewKind", () => {
    test.each([
        ["notes.txt", "text"],
        ["README.md", "text"],
        ["data.json", "text"],
        ["data.csv", "text"],
        ["config.yaml", "text"],
        ["server.log", "text"],
        ["main.py", "text"],
        ["App.tsx", "text"],
        [".gitignore", "text"],
        [".env", "text"],
        ["photo.JPG", "image"],
        ["photo.jpeg", "image"],
        ["icon.png", "image"],
        ["anim.gif", "image"],
        ["pic.webp", "image"],
        ["logo.svg", "image"],
        ["clip.mp4", "video"],
        ["clip.webm", "video"],
        ["clip.mov", "video"],
        ["song.mp3", "audio"],
        ["song.m4a", "audio"],
        ["song.aac", "audio"],
        ["song.ogg", "audio"],
        ["song.opus", "audio"],
        ["song.wav", "audio"],
        ["song.weba", "audio"],
        ["song.mid", "none"],
        ["photo.heic", "none"],
        ["scan.tiff", "none"],
        ["archive.zip", "none"],
        ["document.pdf", "pdf"],
        ["SCAN.PDF", "pdf"],
        ["binary", "none"],
        ["program.exe", "none"],
    ])("%s -> %s", (name, expected) => {
        expect(getPreviewKind(name)).toBe(expected);
    });

    test("uses the given MIME type over the name", () => {
        expect(getPreviewKind("whatever.bin", "image/png")).toBe("image");
        expect(getPreviewKind("whatever.bin", "text/plain")).toBe("text");
    });
});
