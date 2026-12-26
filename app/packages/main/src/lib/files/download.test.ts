import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { AuthProvider } from "@components/auth/context";

import {
    DownloadCancelledError,
    DownloadError,
    downloadAndDecrypt,
    downloadAndDecryptHead,
    saveBlob,
    savedFileExists,
} from "./download";

const { downloadFile, processStream, processStreamHead, getPlatform, stat, writeBlob } = vi.hoisted(() => ({
    downloadFile: vi.fn(),
    processStream: vi.fn(),
    processStreamHead: vi.fn(),
    getPlatform: vi.fn(),
    stat: vi.fn(),
    writeBlob: vi.fn(),
}));

vi.mock("@api/files", () => ({ downloadFile }));
vi.mock("comlink", () => ({
    wrap: () => ({ processStream, processStreamHead }),
    transfer: (value: unknown) => value,
    proxy: (value: unknown) => value,
}));
vi.mock("@capacitor/core", () => ({ Capacitor: { getPlatform } }));
vi.mock("@capacitor/filesystem", () => ({ Directory: { Documents: "DOCUMENTS" }, Filesystem: { stat } }));
vi.mock("capacitor-blob-writer", () => ({ default: writeBlob }));

const VAULT_KEY = Buffer.from("vault key");
const E2EE_KEY = Buffer.from("e2ee key");
const AUTH = {
    authInfo: { key: E2EE_KEY },
    vaultInfo: { key: VAULT_KEY },
} as unknown as AuthProvider;

const terminate = vi.fn();
class FakeWorker {
    terminate = terminate;
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("Worker", FakeWorker);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

/**
 * Makes the mocked server answer the download with some fake encrypted data.
 */
function serveFile(e2ee: boolean = true) {
    const dataStream = new ReadableStream();
    downloadFile.mockResolvedValue({ success: true, fileSize: 42, e2ee, dataStream });
    return dataStream;
}

describe("downloadAndDecryptHead", () => {
    test("returns the head, then aborts the request and terminates the worker", async () => {
        const dataStream = serveFile();
        const head = { data: new Uint8Array([1, 2, 3]), complete: false, legacyTooLarge: false };
        processStreamHead.mockResolvedValue(head);

        const result = await downloadAndDecryptHead(AUTH, "file-id", 3);

        expect(result).toBe(head);
        expect(processStreamHead).toHaveBeenCalledWith(dataStream, VAULT_KEY, E2EE_KEY, 3);
        const requestSignal = downloadFile.mock.calls[0][2] as AbortSignal;
        expect(requestSignal.aborted).toBe(true);
        expect(terminate).toHaveBeenCalledOnce();
    });

    test("forwards the caller's cancellation to the request", async () => {
        serveFile();
        processStreamHead.mockReturnValue(new Promise(() => {}));
        const controller = new AbortController();

        const promise = downloadAndDecryptHead(AUTH, "file-id", 3, controller.signal);
        await vi.waitFor(() => expect(processStreamHead).toHaveBeenCalled());
        const requestSignal = downloadFile.mock.calls[0][2] as AbortSignal;
        expect(requestSignal.aborted).toBe(false);
        controller.abort();

        await expect(promise).rejects.toBeInstanceOf(DownloadCancelledError);
        expect(requestSignal.aborted).toBe(true);
        expect(terminate).toHaveBeenCalledOnce();
    });

    test("throws a DownloadError when decryption fails", async () => {
        serveFile();
        processStreamHead.mockRejectedValue(new Error("chunk authentication failed"));

        await expect(downloadAndDecryptHead(AUTH, "file-id", 3)).rejects.toThrow(
            "Failed to decrypt file: chunk authentication failed",
        );
    });
});

describe("downloadAndDecrypt", () => {
    test("returns the decrypted blob and reports progress", async () => {
        const dataStream = serveFile();
        const blob = new Blob(["plaintext"]);
        processStream.mockImplementation(async (_s, _v, _e, _size, onProgress: (p: number) => void) => {
            onProgress(0.5);
            onProgress(1);
            return blob;
        });

        const onDecryptStart = vi.fn();
        const onProgress = vi.fn();
        const signal = new AbortController().signal;
        const result = await downloadAndDecrypt(AUTH, "file-id", signal, { onDecryptStart, onProgress });

        expect(result).toBe(blob);
        expect(downloadFile).toHaveBeenCalledWith(AUTH, "file-id", signal);
        expect(processStream).toHaveBeenCalledWith(dataStream, VAULT_KEY, E2EE_KEY, 42, expect.any(Function));
        expect(onDecryptStart).toHaveBeenCalledWith(expect.any(FakeWorker));
        expect(onProgress.mock.calls).toEqual([[0.5], [1]]);
        expect(terminate).toHaveBeenCalledOnce();
    });

    test("passes no E2EE key when the response is not E2EE encrypted", async () => {
        serveFile(false);
        processStream.mockResolvedValue(new Blob());

        await downloadAndDecrypt(AUTH, "file-id");
        expect(processStream.mock.calls[0][2]).toBeNull();
    });

    test("throws a DownloadError when the file cannot be fetched", async () => {
        downloadFile.mockResolvedValue({ success: false, error: "Item not found or is not a file" });

        const promise = downloadAndDecrypt(AUTH, "file-id");
        await expect(promise).rejects.toBeInstanceOf(DownloadError);
        await expect(promise).rejects.toThrow("Failed to get file: Item not found or is not a file");
        expect(processStream).not.toHaveBeenCalled();
    });

    test("throws a DownloadError when decryption fails, and terminates the worker", async () => {
        serveFile();
        processStream.mockRejectedValue(new Error("chunk 3 failed to authenticate"));

        const promise = downloadAndDecrypt(AUTH, "file-id");
        await expect(promise).rejects.toBeInstanceOf(DownloadError);
        await expect(promise).rejects.toThrow("Failed to decrypt file: chunk 3 failed to authenticate");
        expect(terminate).toHaveBeenCalledOnce();
    });

    test("explains a header MAC failure as a wrong vault key", async () => {
        serveFile();
        processStream.mockRejectedValue(new Error("Invalid header MAC"));

        await expect(downloadAndDecrypt(AUTH, "file-id")).rejects.toThrow(
            "Failed to decrypt file: vault key may be incorrect",
        );
    });

    test("is cancelled when the signal aborts during the request", async () => {
        const controller = new AbortController();
        downloadFile.mockImplementation(async () => {
            controller.abort();
            return { success: false, error: "Request timeout" };
        });

        await expect(downloadAndDecrypt(AUTH, "file-id", controller.signal)).rejects.toBeInstanceOf(
            DownloadCancelledError,
        );
        expect(processStream).not.toHaveBeenCalled();
    });

    test("stops waiting on the worker when the signal aborts during decryption", async () => {
        serveFile();
        processStream.mockReturnValue(new Promise(() => {})); // A terminated worker never answers
        const controller = new AbortController();
        const onProgress = vi.fn();

        const promise = downloadAndDecrypt(AUTH, "file-id", controller.signal, { onProgress });
        await vi.waitFor(() => expect(processStream).toHaveBeenCalled());
        controller.abort();

        await expect(promise).rejects.toBeInstanceOf(DownloadCancelledError);
        expect(terminate).toHaveBeenCalledOnce();

        // Late progress reports are dropped
        processStream.mock.calls[0][4](0.9);
        expect(onProgress).not.toHaveBeenCalled();
    });
});

describe("savedFileExists", () => {
    test("is always false on the web", async () => {
        getPlatform.mockReturnValue("web");
        expect(await savedFileExists("a.txt")).toBe(false);
        expect(stat).not.toHaveBeenCalled();
    });

    test("checks the documents folder on native platforms", async () => {
        getPlatform.mockReturnValue("android");
        stat.mockResolvedValue({});
        expect(await savedFileExists("a.txt")).toBe(true);
        expect(stat).toHaveBeenCalledWith({ path: "Excalibur/a.txt", directory: "DOCUMENTS" });

        stat.mockRejectedValue(new Error("File does not exist"));
        expect(await savedFileExists("a.txt")).toBe(false);
    });
});

describe("saveBlob", () => {
    test("downloads through the browser on the web", async () => {
        getPlatform.mockReturnValue("web");
        const anchor = { href: "", download: "", click: vi.fn() };
        const appendChild = vi.fn();
        const removeChild = vi.fn();
        vi.stubGlobal("document", { createElement: () => anchor, body: { appendChild, removeChild } });
        const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fake");
        const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

        const blob = new Blob(["data"]);
        expect(await saveBlob(blob, "a.txt")).toBe("browser");
        expect(createObjectURL).toHaveBeenCalledWith(blob);
        expect(anchor).toMatchObject({ href: "blob:fake", download: "a.txt" });
        expect(anchor.click).toHaveBeenCalledOnce();

        // The object URL is released afterwards
        await vi.waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:fake"));
        expect(removeChild).toHaveBeenCalledWith(anchor);

        createObjectURL.mockRestore();
        revokeObjectURL.mockRestore();
    });

    test("writes to the documents folder on native platforms", async () => {
        getPlatform.mockReturnValue("android");
        writeBlob.mockResolvedValue("uri");

        const blob = new Blob(["data"]);
        expect(await saveBlob(blob, "a.txt")).toBe("documents");
        expect(writeBlob).toHaveBeenCalledWith(
            expect.objectContaining({ path: "Excalibur/a.txt", directory: "DOCUMENTS", blob, recursive: true }),
        );
    });

    test("propagates write failures", async () => {
        getPlatform.mockReturnValue("android");
        writeBlob.mockRejectedValue(new Error("disk full"));

        await expect(saveBlob(new Blob(), "a.txt")).rejects.toThrow("disk full");
    });
});
