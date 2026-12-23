import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthProvider } from "@components/auth/context";

import { unzipStored } from "@test/unzip";

import { DownloadCancelledError, DownloadError } from "./download";
import { ZipItem, downloadAsZip } from "./zip-download";

const { downloadAndDecrypt, saveBlob } = vi.hoisted(() => ({ downloadAndDecrypt: vi.fn(), saveBlob: vi.fn() }));

vi.mock("@lib/files/download", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    downloadAndDecrypt,
    saveBlob,
}));

const AUTH = {} as AuthProvider;

function file(id: string, zipPath: string, size: number = id.length): ZipItem {
    return { entry: { id, path: [], type: "file", size }, arcpath: zipPath };
}

const folder: ZipItem = { entry: { id: "empty", path: [], type: "directory", size: 0 }, arcpath: "docs/empty/" };

describe("downloadAsZip", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        saveBlob.mockResolvedValue("browser");
        downloadAndDecrypt.mockImplementation(async (_auth, id: string) => new Blob([id]));
    });

    const job = () => ({ signal: new AbortController().signal, onProgress: vi.fn(), onSaving: vi.fn() });

    it("should save the files and empty folders under their paths", async () => {
        const followed = job();
        await downloadAsZip(AUTH, [file("one", "docs/one.txt"), folder, file("two", "two.txt")], "a.zip", followed);

        expect(saveBlob).toHaveBeenCalledOnce();
        const [archive, name] = saveBlob.mock.calls[0];
        expect(name).toBe("a.zip");

        const entries = unzipStored(new Uint8Array(await (archive as Blob).arrayBuffer()));
        const decoded = [...entries].map(([path, data]) => [path, new TextDecoder().decode(data)]);
        expect(decoded).toEqual([
            ["docs/one.txt", "one"],
            ["docs/empty/", ""],
            ["two.txt", "two"],
        ]);
        expect(downloadAndDecrypt).toHaveBeenCalledTimes(2);
        expect(followed.onProgress).toHaveBeenLastCalledWith(1);
        expect(followed.onSaving).toHaveBeenCalledOnce();
    });

    it("should stop the other downloads and save nothing if one fails", async () => {
        const signals: AbortSignal[] = [];
        downloadAndDecrypt.mockImplementation((_auth, id: string, signal: AbortSignal) => {
            signals.push(signal);
            if (id === "bad") {
                return Promise.reject(new DownloadError("Failed to decrypt file"));
            }
            return new Promise((_resolve, reject) => {
                signal.addEventListener("abort", () => reject(new DownloadCancelledError()));
            });
        });
        const items = ["slow", "bad", "slower", "never", "started"].map((id) => file(id, id));

        await expect(downloadAsZip(AUTH, items, "a.zip", job())).rejects.toThrow("Failed to decrypt file");
        expect(signals.every((signal) => signal.aborted)).toBe(true);
        expect(downloadAndDecrypt.mock.calls.length).toBeLessThan(items.length);
        expect(saveBlob).not.toHaveBeenCalled();
    });

    it("should save nothing if cancelled", async () => {
        const controller = new AbortController();
        downloadAndDecrypt.mockImplementation(async () => {
            controller.abort();
            throw new DownloadCancelledError();
        });

        await expect(downloadAsZip(AUTH, [file("one", "one")], "a.zip", { signal: controller.signal })).rejects.toThrow(
            DownloadCancelledError,
        );
        expect(saveBlob).not.toHaveBeenCalled();
    });

    it("should report a failure to save", async () => {
        saveBlob.mockRejectedValue(new Error("disk full"));
        await expect(downloadAsZip(AUTH, [folder], "a.zip", job())).rejects.toThrow("Failed to save file: disk full");
    });
});
