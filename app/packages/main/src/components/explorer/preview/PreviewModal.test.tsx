import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

import { IonApp } from "@ionic/react";

import { File } from "@lib/files/structures";
import { DEFAULT_SETTINGS_VALUES, SettingsPreferenceValues } from "@lib/preferences/settings";
import { StreamingUnsupported } from "@lib/preview/stream/range-reader";

import { AuthProvider, authContext } from "@components/auth/context";
import { explorerContext } from "@components/explorer/context";
import { Job } from "@components/explorer/jobs";
import { jobsContext } from "@components/explorer/jobs/context";
import { settingsContext } from "@components/settings/context";

import "@theme/tailwind.css";

import { makePDF } from "../../../test/make-pdf";
import PreviewModal from "./PreviewModal";

const { downloadAndDecrypt, downloadAndDecryptHead, saveBlob, savedFileExists, openReader, startStream } = vi.hoisted(
    () => ({
        downloadAndDecrypt: vi.fn(),
        downloadAndDecryptHead: vi.fn(),
        saveBlob: vi.fn(),
        savedFileExists: vi.fn(),
        openReader: vi.fn(),
        startStream: vi.fn(),
    }),
);

vi.mock("@lib/files/download", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@lib/files/download")>()),
    downloadAndDecrypt,
    downloadAndDecryptHead,
    saveBlob,
    savedFileExists,
}));

vi.mock("@lib/preview/stream/range-reader", async (importOriginal) => {
    const original = await importOriginal<typeof import("@lib/preview/stream/range-reader")>();
    return { ...original, EncryptedRangeReader: { open: openReader } };
});

vi.mock("@lib/preview/stream/transport", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@lib/preview/stream/transport")>()),
    startStream,
}));

/** A 1x1 PNG image */
const PNG_BYTES = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="),
    (c) => c.charCodeAt(0),
);

function makeFile(name: string, size: number = 1234): File {
    return {
        id: "file-uuid",
        parent_id: null,
        name,
        creation_time: 1577934245,
        fullpath: `/folder/${name}`,
        type: "file",
        size,
    };
}

interface RenderOptions {
    onClose?: () => void;
    onRename?: () => Promise<void>;
    settings?: Partial<SettingsPreferenceValues>;
}

function modalTree(file: File, options: RenderOptions = {}) {
    return (
        <IonApp>
            <authContext.Provider value={{ authInfo: null, vaultInfo: null } as unknown as AuthProvider}>
                <settingsContext.Provider
                    value={{
                        ...DEFAULT_SETTINGS_VALUES,
                        theme: "dark",
                        rowAlternatingColours: "normal",
                        checkUpdate: false,
                        checkUpdateInterval: 0,
                        ...options.settings,
                        change: () => {},
                        save: () => Promise.resolve(),
                    }}
                >
                    <jobsContext.Provider
                        value={{
                            jobs: new Map(),
                            addJob: (_id: string, _job: Job) => {},
                            getJob: (_id: string) => ({
                                id: _id,
                                name: "",
                                description: "",
                                progress: 0,
                                direction: "download",
                            }),
                            updateJob: () => {},
                            updateProgress: () => {},
                            cancelJob: () => {},
                            deleteJob: () => {},
                            clearComplete: () => {},
                        }}
                    >
                        <explorerContext.Provider
                            value={{
                                path: "/",
                                onRename: options.onRename ?? (() => Promise.resolve()),
                                onMove: () => Promise.resolve(),
                                onDelete: () => Promise.resolve(),
                                openPreview: () => {},
                                presentAlert: () => Promise.resolve(),
                                dismissAlert: () => Promise.resolve(),
                                presentSnackbar: () => Promise.resolve(),
                                updateBlocking: () => {},
                            }}
                        >
                            <PreviewModal
                                file={file}
                                isOpen={true}
                                onClose={options.onClose ?? (() => {})}
                                onDidDismiss={() => {}}
                            />
                        </explorerContext.Provider>
                    </jobsContext.Provider>
                </settingsContext.Provider>
            </authContext.Provider>
        </IonApp>
    );
}

function renderModal(file: File, options: RenderOptions = {}) {
    return render(modalTree(file, options));
}

const encode = (s: string) => new TextEncoder().encode(s);

describe("<PreviewModal />", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        savedFileExists.mockResolvedValue(false);
        saveBlob.mockResolvedValue("browser");
    });

    it("shows the file name and details in the header", async () => {
        downloadAndDecryptHead.mockReturnValue(new Promise(() => {}));
        await renderModal(makeFile("notes.txt", 1234));
        await expect.element(page.getByTestId("preview-title")).toHaveTextContent("notes.txt");
        await expect.element(page.getByText("1.23 kB", { exact: false })).toBeInTheDocument();
    });

    it("leaves room for the file name on a phone, even with every button", async () => {
        const { innerWidth, innerHeight } = window;
        await page.viewport(412, 915);
        try {
            openReader.mockReturnValue(new Promise(() => {}));
            await renderModal(makeFile("a-long-video-title-that-may-overflow-oh-no.webm"));
            const title = page.getByTestId("preview-title");
            await expect.element(title, { timeout: 5000 }).toBeInTheDocument(); // Wait for contents to fully appear
            await expect
                .poll(() => title.element().getBoundingClientRect().width, { timeout: 5000 })
                .toBeGreaterThan(60);
        } finally {
            await page.viewport(innerWidth, innerHeight);
        }
    });

    it.each([
        ["notes.txt", downloadAndDecryptHead],
        ["pic.png", downloadAndDecrypt],
        ["movie.webm", openReader],
        ["paper.pdf", openReader],
    ])("does not reload %s when the auth object changes", async (name, load) => {
        load.mockReturnValue(new Promise(() => {}));
        const file = makeFile(name);
        const screen = await renderModal(file);
        await expect.poll(() => load.mock.calls.length, { timeout: 5000 }).toBe(1);

        await screen.rerender(modalTree(file));
        await new Promise((resolve) => setTimeout(resolve, 200)); // Give any reload a chance to start
        expect(load).toHaveBeenCalledTimes(1);
    });

    describe("text", () => {
        it("shows the whole text of a small file", async () => {
            downloadAndDecryptHead.mockResolvedValue({
                data: encode("hello\nworld"),
                complete: true,
                legacyTooLarge: false,
            });
            await renderModal(makeFile("notes.txt"));
            await expect.element(page.getByTestId("preview-text")).toHaveTextContent("hello world");
            await expect.element(page.getByTestId("preview-truncated")).not.toBeInTheDocument();
        });

        it("indicates when the text is truncated", async () => {
            downloadAndDecryptHead.mockResolvedValue({
                data: encode("start..."),
                complete: false,
                legacyTooLarge: false,
            });
            await renderModal(makeFile("big.log", 5_000_000));
            await expect.element(page.getByTestId("preview-text")).toHaveTextContent("start...");
            await expect.element(page.getByTestId("preview-truncated")).toMatchTextContent("of 5.00 MB");
        });

        it("shows as much text as the settings ask for", async () => {
            downloadAndDecryptHead.mockResolvedValue({
                data: encode("a".repeat(16384)),
                complete: false,
                legacyTooLarge: false,
            });
            await renderModal(makeFile("notes.txt", 5_000_000), { settings: { previewTextSnippetSize: 16384 } });

            await expect
                .element(page.getByTestId("preview-truncated"))
                .toMatchTextContent("Showing the first 16.38 kB");
            expect(downloadAndDecryptHead).toHaveBeenCalledWith(
                expect.anything(),
                "file-uuid",
                16384,
                expect.any(AbortSignal),
            );
        });

        it("shows a special message if the file is empty", async () => {
            downloadAndDecryptHead.mockResolvedValue({
                data: encode(""),
                complete: true,
                legacyTooLarge: false,
            });
            await renderModal(makeFile("empty.txt"));
            await expect.element(page.getByTestId("preview-empty")).toBeInTheDocument();
        });

        it("treats binary content as unavailable", async () => {
            downloadAndDecryptHead.mockResolvedValue({
                data: new Uint8Array([1, 0, 2]),
                complete: true,
                legacyTooLarge: false,
            });
            await renderModal(makeFile("weird.txt"));
            await expect.element(page.getByTestId("preview-unavailable")).toBeInTheDocument();
            await expect.element(page.getByText("binary content", { exact: false })).toBeInTheDocument();
        });

        it("explains when a legacy ExEF v3 file is too large", async () => {
            downloadAndDecryptHead.mockResolvedValue({
                data: new Uint8Array(0),
                complete: false,
                legacyTooLarge: true,
            });
            await renderModal(makeFile("old.txt"));
            await expect.element(page.getByText("legacy ExEF v3 format", { exact: false })).toBeInTheDocument();
        });

        it("shows errors and retries", async () => {
            downloadAndDecryptHead.mockRejectedValueOnce(new Error("Failed to get file: Unknown error"));
            downloadAndDecryptHead.mockResolvedValueOnce({
                data: encode("ok now"),
                complete: true,
                legacyTooLarge: false,
            });
            await renderModal(makeFile("notes.txt"));
            await expect
                .element(page.getByTestId("preview-error"))
                .toHaveTextContent("Failed to get file: Unknown error");
            await page.getByRole("button", { name: "Retry" }).click();
            await expect.element(page.getByTestId("preview-text")).toHaveTextContent("ok now");
        });
    });

    describe("image", () => {
        it("shows SVGs from a data URL", async () => {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><script>alert(1)</script></svg>';
            downloadAndDecrypt.mockResolvedValue(new Blob([svg]));
            await renderModal(makeFile("drawing.svg", svg.length));

            const image = page.getByTestId("preview-image");
            await expect.element(image).toHaveAttribute("src", `data:image/svg+xml;base64,${btoa(svg)}`);
            await expect.poll(() => (image.element() as HTMLImageElement).naturalWidth).toBe(1);
        });

        it("loads a small image automatically, and reuses it when downloading", async () => {
            const blob = new Blob([PNG_BYTES]);
            downloadAndDecrypt.mockResolvedValue(blob);
            await renderModal(makeFile("pic.png", PNG_BYTES.length));

            await expect.element(page.getByTestId("preview-image")).toBeVisible();
            await page.getByRole("banner").getByRole("button", { name: "Download", exact: true }).click();
            await expect.poll(() => saveBlob).toHaveBeenCalledWith(blob, "pic.png");
            expect(downloadAndDecrypt).toHaveBeenCalledOnce();
        });

        it("asks before loading a large image", async () => {
            downloadAndDecrypt.mockResolvedValue(new Blob([PNG_BYTES]));
            await renderModal(makeFile("huge.png", 50_000_000));

            const loadButton = page.getByRole("button", { name: "Load preview (50.00 MB)" });
            await expect.element(loadButton).toBeInTheDocument();
            expect(downloadAndDecrypt).not.toHaveBeenCalled();

            await loadButton.click();
            await expect.element(page.getByTestId("preview-image")).toBeVisible();
        });

        it.each([
            ["a lower limit", 5_000_000, 6_000_000],
            ["auto-loading turned off", 0, PNG_BYTES.length],
        ])("asks before loading images over the limit in the settings (%s)", async (_, limit, size) => {
            downloadAndDecrypt.mockResolvedValue(new Blob([PNG_BYTES]));
            await renderModal(makeFile("pic.png", size), {
                settings: { previewImageAutoLoadLimit: limit as SettingsPreferenceValues["previewImageAutoLoadLimit"] },
            });

            await expect.element(page.getByRole("button", { name: /^Load preview/ })).toBeInTheDocument();
            expect(downloadAndDecrypt).not.toHaveBeenCalled();
        });

        it("loads larger images automatically if the settings allow it", async () => {
            downloadAndDecrypt.mockResolvedValue(new Blob([PNG_BYTES]));
            await renderModal(makeFile("huge.png", 50_000_000), {
                settings: { previewImageAutoLoadLimit: 104_857_600 },
            });

            await expect.element(page.getByTestId("preview-image")).toBeVisible();
            expect(downloadAndDecrypt).toHaveBeenCalledOnce();
        });

        it("says when an image cannot be displayed", async () => {
            downloadAndDecrypt.mockResolvedValue(new Blob([encode("not an image")]));
            await renderModal(makeFile("broken.png"));
            await expect.element(page.getByText("This image couldn't be displayed.")).toBeInTheDocument();
        });
    });

    describe("audio", () => {
        async function streamSampleAudio() {
            const audio = await (await fetch("/e2e/assets/sample-audio.ogg")).blob();
            const url = URL.createObjectURL(audio);
            openReader.mockResolvedValue({ size: audio.size });
            startStream.mockResolvedValue({ kind: "media", url, close: vi.fn() });
            return { url, size: audio.size };
        }

        const element = () => page.getByTestId("preview-audio").element() as HTMLAudioElement;

        it("streams through the player page, told to show audio", async () => {
            const reader = { size: 1234 };
            openReader.mockResolvedValue(reader);
            startStream.mockResolvedValue({ kind: "player", url: "/__stream/player?token=abc", close: vi.fn() });
            await renderModal(makeFile("song.mp3", 1234));

            await expect
                .element(page.getByTestId("preview-audio-player"))
                .toHaveAttribute("src", "/__stream/player?token=abc&kind=audio");
            expect(startStream).toHaveBeenCalledWith(reader, "audio/mpeg");
            expect(downloadAndDecrypt).not.toHaveBeenCalled();
        });

        it("waits for the user to play a media-URL stream", async () => {
            const { url, size } = await streamSampleAudio();
            try {
                await renderModal(makeFile("song.ogg", size));
                await expect.element(page.getByTestId("preview-audio")).toHaveAttribute("src", url);
                await expect.poll(() => element().readyState).toBeGreaterThanOrEqual(1);
                await expect.poll(() => document.querySelector("ion-modal ion-spinner")).toBeNull();
                expect(element().autoplay).toBe(false);
                expect(element().paused).toBe(true);
            } finally {
                URL.revokeObjectURL(url);
            }
        });

        it("can loop", async () => {
            const { url, size } = await streamSampleAudio();
            try {
                await renderModal(makeFile("song.ogg", size));
                await expect.element(page.getByTestId("preview-audio")).toHaveAttribute("src", url);

                await page.getByRole("button", { name: "Loop audio", exact: true }).click();
                await expect.poll(() => element().loop).toBe(true);
                await page.getByRole("button", { name: "Stop looping audio", exact: true }).click();
                await expect.poll(() => element().loop).toBe(false);
            } finally {
                URL.revokeObjectURL(url);
            }
        });

        it("can retry after streaming fails", async () => {
            const { url, size } = await streamSampleAudio();
            try {
                await renderModal(makeFile("song.ogg", size));
                await expect.poll(() => element()?.readyState).toBeGreaterThanOrEqual(1);
                element().currentTime = 0.5;
                await new Promise((resolve) => element().addEventListener("timeupdate", resolve, { once: true }));
                const first = element();
                first.dispatchEvent(new Event("error"));

                await expect.element(page.getByTestId("preview-error")).toHaveTextContent("Couldn't play audio.");
                await page.getByRole("button", { name: "Retry" }).click();

                // Should resume at where it last left off
                await expect.poll(() => startStream).toHaveBeenCalledTimes(2);
                await expect.poll(() => element() && element() !== first).toBe(true);
                await expect.poll(() => element().currentTime).toBeCloseTo(0.5, 1);
            } finally {
                URL.revokeObjectURL(url);
            }
        });

        it("loads unstreamable audio in full automatically under its own limit", async () => {
            openReader.mockRejectedValue(new StreamingUnsupported("exef-v3"));
            downloadAndDecrypt.mockResolvedValue(new Blob(["not really audio"]));
            await renderModal(makeFile("song.mp3", 1000), {
                settings: { previewAudioFullLoadLimit: 5_242_880 },
            });

            await expect.poll(() => downloadAndDecrypt).toHaveBeenCalledOnce();
            await expect.element(page.getByText("Couldn't play audio.")).toBeInTheDocument();
        });

        it("asks before loading audio over its limit", async () => {
            openReader.mockRejectedValue(new StreamingUnsupported("exef-v3"));
            downloadAndDecrypt.mockResolvedValue(new Blob(["not really audio"]));
            await renderModal(makeFile("song.mp3", 30_000_000), {
                settings: { previewAudioFullLoadLimit: 5_242_880 },
            });

            const loadButton = page.getByRole("button", { name: "Load audio (30.00 MB)" });
            await expect.element(loadButton).toBeInTheDocument();
            expect(downloadAndDecrypt).not.toHaveBeenCalled();

            await loadButton.click();
            await expect.poll(() => downloadAndDecrypt).toHaveBeenCalledOnce();
        });

        it("says when the device cannot play the format", async () => {
            const canPlayType = vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("");
            try {
                await renderModal(makeFile("song.mp3"));
                await expect
                    .element(page.getByText("This audio format isn't supported on this device."))
                    .toBeInTheDocument();
                expect(openReader).not.toHaveBeenCalled();
            } finally {
                canPlayType.mockRestore();
            }
        });
    });

    describe("video", () => {
        it("streams a video through the player page", async () => {
            const reader = { size: 1234 };
            const close = vi.fn();
            openReader.mockResolvedValue(reader);
            startStream.mockResolvedValue({ kind: "player", url: "about:blank#player", close });

            const screen = await renderModal(makeFile("clip.webm", 1234));
            await expect.element(page.getByTestId("preview-video-player")).toHaveAttribute("src", "about:blank#player");
            expect(openReader).toHaveBeenCalledWith(expect.anything(), "file-uuid", 1234, expect.any(AbortSignal));
            expect(startStream).toHaveBeenCalledWith(reader, "video/webm");
            expect(downloadAndDecrypt).not.toHaveBeenCalled();

            await screen.unmount();
            expect(close).toHaveBeenCalled();
        });

        it("plays media-URL streams in a video element", async () => {
            const video = await (await fetch("/e2e/assets/sample-video.webm")).blob();
            const url = URL.createObjectURL(video);
            const close = vi.fn();
            openReader.mockResolvedValue({ size: video.size });
            startStream.mockResolvedValue({ kind: "media", url, close });

            try {
                const screen = await renderModal(makeFile("clip.webm", video.size));
                await expect.element(page.getByTestId("preview-video")).toHaveAttribute("src", url);
                expect(page.getByTestId("preview-video-player").query()).toBeNull();
                await expect.poll(() => document.querySelector("ion-modal ion-spinner")).toBeNull();

                await screen.unmount();
                expect(close).toHaveBeenCalled();
            } finally {
                URL.revokeObjectURL(url);
            }
        });

        describe("looping", () => {
            const loopButton = () => page.getByRole("banner").getByRole("button", { name: "Loop video", exact: true });
            const stopLoopButton = () =>
                page.getByRole("banner").getByRole("button", { name: "Stop looping video", exact: true });

            it("is offered only for videos", async () => {
                downloadAndDecryptHead.mockResolvedValue({ data: encode("hi"), complete: true, legacyTooLarge: false });
                await renderModal(makeFile("notes.txt"));
                await expect.element(page.getByTestId("preview-text")).toBeVisible();
                expect(loopButton().query()).toBeNull();
            });

            it("is off when a preview opens, and toggles a media-URL player", async () => {
                const video = await (await fetch("/e2e/assets/sample-video.webm")).blob();
                const url = URL.createObjectURL(video);
                openReader.mockResolvedValue({ size: video.size });
                startStream.mockResolvedValue({ kind: "media", url, close: vi.fn() });

                try {
                    await renderModal(makeFile("clip.webm", video.size));
                    await expect.element(page.getByTestId("preview-video")).toHaveAttribute("src", url);
                    const element = () => page.getByTestId("preview-video").element() as HTMLVideoElement;
                    await expect.element(loopButton()).toBeInTheDocument();
                    expect(element().loop).toBe(false);

                    await loopButton().click();
                    await expect.element(stopLoopButton()).toBeInTheDocument();
                    expect(element().loop).toBe(true);

                    await stopLoopButton().click();
                    await expect.element(loopButton()).toBeInTheDocument();
                    expect(element().loop).toBe(false);
                } finally {
                    URL.revokeObjectURL(url);
                }
            });

            it("sends changes to the player page without reloading it", async () => {
                openReader.mockResolvedValue({ size: 1234 });
                startStream.mockResolvedValue({ kind: "player", url: "about:blank#player", close: vi.fn() });
                await renderModal(makeFile("clip.webm", 1234));

                const iframe = page.getByTestId("preview-video-player");
                await expect.element(iframe).toHaveAttribute("src", "about:blank#player");
                const postMessage = vi.spyOn((iframe.element() as HTMLIFrameElement).contentWindow!, "postMessage");

                await loopButton().click();
                await expect
                    .poll(() => postMessage)
                    .toHaveBeenCalledWith({ type: "stream-player-control", loop: true }, window.location.origin);
                await stopLoopButton().click();
                await expect
                    .poll(() => postMessage)
                    .toHaveBeenCalledWith({ type: "stream-player-control", loop: false }, window.location.origin);
                await expect.element(iframe).toHaveAttribute("src", "about:blank#player");
            });

            it("starts the player page looping if turned on before the stream is ready", async () => {
                let resolveStream!: (handle: unknown) => void;
                openReader.mockResolvedValue({ size: 1234 });
                startStream.mockReturnValue(new Promise((resolve) => (resolveStream = resolve)));
                await renderModal(makeFile("clip.webm", 1234));

                await loopButton().click();
                await expect.element(stopLoopButton()).toBeInTheDocument();
                await expect.poll(() => startStream).toHaveBeenCalled();
                resolveStream({ kind: "player", url: "/__stream/player?token=abc", close: vi.fn() });

                await expect
                    .element(page.getByTestId("preview-video-player"))
                    .toHaveAttribute("src", "/__stream/player?token=abc&loop=1");
            });
        });

        it.each([
            ["exef-v3", "legacy ExEF v3 format, which doesn't support streaming"],
            ["no-range", "the server didn't accept partial (Range) requests"],
            ["no-transport", "this platform doesn't support streaming"],
            ["size-mismatch", "encrypted header doesn't match its listed size"],
        ] as const)("explains why it cannot stream (%s)", async (reason, message) => {
            openReader.mockRejectedValue(new StreamingUnsupported(reason));
            await renderModal(makeFile("clip.webm", 50_000_000));

            await expect.element(page.getByRole("button", { name: "Load video (50.00 MB)" })).toBeInTheDocument();
            await expect.element(page.getByText(message, { exact: false })).toBeInTheDocument();
            expect(downloadAndDecrypt).not.toHaveBeenCalled();
        });

        it("loads the whole video on request, and reuses it when downloading", async () => {
            const blob = new Blob(["not really a video"]);
            openReader.mockRejectedValue(new StreamingUnsupported("exef-v3"));
            downloadAndDecrypt.mockResolvedValue(blob);
            await renderModal(makeFile("clip.webm", 50_000_000));

            await page.getByRole("button", { name: "Load video (50.00 MB)" }).click();
            await expect.poll(() => downloadAndDecrypt).toHaveBeenCalledOnce();
            await expect.element(page.getByText("Couldn't play video.")).toBeInTheDocument();

            await page.getByRole("banner").getByRole("button", { name: "Download", exact: true }).click();
            await expect.poll(() => saveBlob).toHaveBeenCalledWith(blob, "clip.webm");
            expect(downloadAndDecrypt).toHaveBeenCalledOnce();
        });

        it("loads unstreamable videos in full automatically under the limit in the settings", async () => {
            openReader.mockRejectedValue(new StreamingUnsupported("exef-v3"));
            downloadAndDecrypt.mockResolvedValue(new Blob(["not really a video"]));
            await renderModal(makeFile("clip.webm", 10_000_000), {
                settings: { previewVideoFullLoadLimit: 20_971_520 },
            });

            await expect.poll(() => downloadAndDecrypt).toHaveBeenCalledOnce();
            expect(page.getByRole("button", { name: /^Load video/ }).query()).toBeNull();
        });

        it("still asks for unstreamable videos over the limit in the settings", async () => {
            openReader.mockRejectedValue(new StreamingUnsupported("exef-v3"));
            await renderModal(makeFile("clip.webm", 30_000_000), {
                settings: { previewVideoFullLoadLimit: 20_971_520 },
            });

            await expect.element(page.getByRole("button", { name: "Load video (30.00 MB)" })).toBeInTheDocument();
            expect(downloadAndDecrypt).not.toHaveBeenCalled();
        });

        it("offers to retry or download when the player page fails, and resumes where it got to", async () => {
            openReader.mockResolvedValue({ size: 10 });
            startStream.mockResolvedValue({ kind: "player", url: "about:blank#player", close: vi.fn() });
            await renderModal(makeFile("clip.webm", 10));

            const iframe = () => page.getByTestId("preview-video-player").element() as HTMLIFrameElement;
            const fromPlayer = (event: string, detail: object) =>
                window.dispatchEvent(
                    new MessageEvent("message", {
                        origin: window.location.origin,
                        source: iframe().contentWindow,
                        data: { type: "stream-player", event, detail },
                    }),
                );

            await expect.element(page.getByTestId("preview-video-player")).toBeInTheDocument();
            fromPlayer("timeupdate", { currentTime: 42 });
            fromPlayer("error", { code: 2 });

            await expect.element(page.getByTestId("preview-error")).toHaveTextContent("Couldn't play video.");
            await expect
                .element(page.getByTestId("file-preview").getByRole("button", { name: "Download" }).nth(1))
                .toBeInTheDocument();
            await page.getByRole("button", { name: "Retry" }).click();

            await expect.element(page.getByTestId("preview-video-player")).toBeInTheDocument();
            const postMessage = vi.spyOn(iframe().contentWindow!, "postMessage");
            fromPlayer("loadedmetadata", { currentTime: 0 });
            expect(postMessage).toHaveBeenCalledWith(
                { type: "stream-player-control", seek: 42 },
                window.location.origin,
            );
        });

        it("shows errors when opening the stream fails, and retries", async () => {
            openReader.mockRejectedValueOnce(new Error("Failed to get file: Unknown error"));
            openReader.mockResolvedValueOnce({ size: 10 });
            startStream.mockResolvedValue({ kind: "player", url: "about:blank#retry", close: vi.fn() });
            await renderModal(makeFile("clip.webm", 10));

            await expect
                .element(page.getByTestId("preview-error"))
                .toHaveTextContent("Failed to get file: Unknown error");
            await page.getByRole("button", { name: "Retry" }).click();
            await expect.element(page.getByTestId("preview-video-player")).toHaveAttribute("src", "about:blank#retry");
        });

        it("says when the device cannot play the format", async () => {
            const canPlayType = vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("");
            try {
                await renderModal(makeFile("clip.webm"));
                await expect
                    .element(page.getByText("This video format isn't supported on this device."))
                    .toBeInTheDocument();
                expect(openReader).not.toHaveBeenCalled();
            } finally {
                canPlayType.mockRestore();
            }
        });
    });

    describe("PDF", () => {
        /** A range reader over the given bytes */
        const readerFor = (bytes: Uint8Array) => ({
            size: bytes.length,
            read: (start: number, end: number) => new Response(bytes.slice(start, end + 1)).body!,
        });
        const firstPage = () => page.getByText("Hello from page 1");

        it("shows the pages of a document, read by range", async () => {
            openReader.mockResolvedValue(readerFor(makePDF(3)));
            await renderModal(makeFile("doc.pdf"));

            await expect.element(page.getByTestId("preview-pdf-pages"), { timeout: 10_000 }).toHaveTextContent("/ 3");
            await expect.element(firstPage(), { timeout: 10_000 }).toBeInTheDocument();
            expect(downloadAndDecrypt).not.toHaveBeenCalled();
        });

        it("jumps to a typed page, and zooms", async () => {
            openReader.mockResolvedValue(readerFor(makePDF(3)));
            await renderModal(makeFile("doc.pdf"));
            await expect.element(firstPage(), { timeout: 10_000 }).toBeInTheDocument();

            const input = page.getByRole("textbox", { name: "Page number" });
            await input.fill("99");
            await userEvent.keyboard("{Enter}");
            await expect.element(input).toHaveValue("3");

            const width = () => document.querySelector<HTMLElement>(".pdfViewer .page")!.offsetWidth;
            const before = width();
            await page.getByRole("button", { name: "Zoom in" }).click();
            await expect.poll(width).toBeGreaterThan(before);
            await page.getByRole("button", { name: "Fit width" }).click();
            await expect.poll(width).toBe(before);
        });

        it("zooms about the point between the fingers by pinching", async () => {
            openReader.mockResolvedValue(readerFor(makePDF(3)));
            await renderModal(makeFile("doc.pdf"));
            await expect.element(firstPage(), { timeout: 10_000 }).toBeInTheDocument();

            const container = page.getByTestId("preview-pdf").element();
            const pdfPage = () => container.querySelector(".page")!.getBoundingClientRect();
            const bounds = container.getBoundingClientRect();
            const middle = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };

            /** Sends a touch event with two fingers the given distance apart, either side of the middle */
            function touch(type: string, distance: number) {
                const touches = [-1, 1].map((side, identifier) => {
                    const x = middle.x + (side * distance) / 2;
                    const point = { clientX: x, clientY: middle.y, screenX: x, screenY: middle.y };
                    return new Touch({ identifier, target: container, ...point });
                });
                const ended = type === "touchend";
                container.dispatchEvent(
                    new TouchEvent(type, {
                        touches: ended ? [] : touches,
                        changedTouches: touches,
                        bubbles: true,
                        cancelable: true,
                    }),
                );
            }

            /** Where the middle of the gesture falls on the first page, as fractions of its size */
            const underFingers = () => {
                const rect = pdfPage();
                return [(middle.x - rect.left) / rect.width, (middle.y - rect.top) / rect.height];
            };

            const before = pdfPage().width;
            const [x, y] = underFingers();
            touch("touchstart", 80);
            for (const distance of [140, 180, 220, 260]) {
                touch("touchmove", distance);
            }
            touch("touchend", 260);

            await expect.poll(() => pdfPage().width).toBeGreaterThan(before * 1.4);
            expect(underFingers()[0]).toBeCloseTo(x, 1);
            expect(underFingers()[1]).toBeCloseTo(y, 1);
        });

        it("zooms about the pointer when scrolling with Ctrl held", async () => {
            openReader.mockResolvedValue(readerFor(makePDF(3)));
            await renderModal(makeFile("doc.pdf"));
            await expect.element(firstPage(), { timeout: 10_000 }).toBeInTheDocument();

            const container = page.getByTestId("preview-pdf").element();
            const pdfPage = () => container.querySelector(".page")!.getBoundingClientRect();
            const bounds = container.getBoundingClientRect();
            const point = { clientX: bounds.left + bounds.width / 3, clientY: bounds.top + bounds.height / 3 };
            const underPointer = () => {
                const rect = pdfPage();
                return [(point.clientX - rect.left) / rect.width, (point.clientY - rect.top) / rect.height];
            };

            /** Scrolls the wheel, and returns whether the browser was left to handle it */
            const wheel = (deltaY: number, ctrlKey: boolean) =>
                container.dispatchEvent(new WheelEvent("wheel", { ...point, deltaY, ctrlKey, cancelable: true }));

            const before = pdfPage().width;
            const [x, y] = underPointer();
            expect(wheel(-100, false)).toBe(true);
            expect(pdfPage().width).toBe(before);

            // A mouse wheel notch is a small step, however far the browser says it scrolled
            expect(wheel(-100, true)).toBe(false);
            await expect.poll(() => pdfPage().width / before).toBeCloseTo(1.1, 1);

            for (let i = 0; i < 4; i++) wheel(-100, true);
            await expect.poll(() => pdfPage().width).toBeGreaterThan(before * 1.4);
            expect(underPointer()[0]).toBeCloseTo(x, 1);
            expect(underPointer()[1]).toBeCloseTo(y, 1);

            for (let i = 0; i < 5; i++) wheel(100, true);
            await expect.poll(() => pdfPage().width / before).toBeCloseTo(1, 1);
        });

        it("offers to load the whole file if it cannot be read by range", async () => {
            openReader.mockRejectedValue(new StreamingUnsupported("exef-v3"));
            const blob = new Blob([makePDF(1) as BlobPart]);
            downloadAndDecrypt.mockResolvedValue(blob);
            await renderModal(makeFile("old.pdf", blob.size), { settings: { previewPDFFullLoadLimit: 0 } });

            await expect.element(page.getByText("legacy ExEF v3 format", { exact: false })).toBeInTheDocument();
            expect(downloadAndDecrypt).not.toHaveBeenCalled();
            await page.getByRole("button", { name: /^Load preview/ }).click();

            await expect.element(firstPage(), { timeout: 10_000 }).toBeInTheDocument();
            await page.getByRole("banner").getByRole("button", { name: "Download", exact: true }).click();
            await expect.poll(() => saveBlob).toHaveBeenCalledWith(blob, "old.pdf");
            expect(downloadAndDecrypt).toHaveBeenCalledOnce();
        });

        it("fullscreen fills the window without reloading the content", async () => {
            const modal = () => document.querySelector<HTMLElement>("ion-modal")!;
            const wrapper = () => modal().shadowRoot!.querySelector(".modal-wrapper")!.getBoundingClientRect();
            const enter = () => page.getByRole("button", { name: "Full screen" });
            const exit = () => page.getByRole("button", { name: "Exit full screen" });

            openReader.mockResolvedValue(readerFor(makePDF(1)));
            await renderModal(makeFile("doc.pdf"));
            await expect.element(firstPage(), { timeout: 10_000 }).toBeInTheDocument();
            const viewer = page.getByTestId("preview-pdf").element();

            await enter().click();
            await expect.poll(() => wrapper().width).toBe(window.innerWidth);
            expect(wrapper().height).toBe(window.innerHeight);

            // The header is kept clear of any system bars again
            await expect.poll(() => modal().style.getPropertyValue("--ion-safe-area-top")).toBe("inherit");

            await exit().click();
            await expect.poll(() => wrapper().width).toBeLessThan(window.innerWidth);
            await expect.poll(() => modal().style.getPropertyValue("--ion-safe-area-top")).toBe("0px");

            expect(page.getByTestId("preview-pdf").element()).toBe(viewer);
            expect(openReader).toHaveBeenCalledOnce();
        });

        it("loads a small file in full without asking", async () => {
            openReader.mockRejectedValue(new StreamingUnsupported("no-range"));
            downloadAndDecrypt.mockResolvedValue(new Blob([makePDF(1) as BlobPart]));
            await renderModal(makeFile("small.pdf"));
            await expect.element(firstPage(), { timeout: 10_000 }).toBeInTheDocument();
        });

        it("says when a document is password-protected", async () => {
            openReader.mockResolvedValue(readerFor(makePDF(1, { encrypted: true })));
            await renderModal(makeFile("secret.pdf"));
            await expect
                .element(page.getByText("password-protected", { exact: false }), { timeout: 10_000 })
                .toBeInTheDocument();
        });

        it("says when a document is damaged", async () => {
            openReader.mockResolvedValue(readerFor(encode("this is not a PDF")));
            await renderModal(makeFile("broken.pdf"));
            await expect
                .element(page.getByText("couldn't be displayed", { exact: false }), { timeout: 10_000 })
                .toBeInTheDocument();
        });

        it("shows errors and retries", async () => {
            openReader.mockRejectedValueOnce(new Error("Failed to get file: Unknown error"));
            openReader.mockResolvedValueOnce(readerFor(makePDF(1)));
            await renderModal(makeFile("doc.pdf"));

            await expect.element(page.getByTestId("preview-error")).toBeInTheDocument();
            await page.getByRole("button", { name: "Retry" }).click();
            await expect.element(firstPage(), { timeout: 10_000 }).toBeInTheDocument();
        });
    });

    it("shows 'Preview unavailable' for other files", async () => {
        await renderModal(makeFile("archive.zip"));
        await expect.element(page.getByTestId("preview-unavailable")).toBeInTheDocument();
        expect(downloadAndDecrypt).not.toHaveBeenCalled();
        expect(downloadAndDecryptHead).not.toHaveBeenCalled();
    });

    it("downloads the file from the toolbar", async () => {
        downloadAndDecrypt.mockResolvedValue(new Blob(["zip data"]));
        await renderModal(makeFile("archive.zip"));
        await page.getByRole("banner").getByRole("button", { name: "Download", exact: true }).click();
        await expect.poll(() => downloadAndDecrypt).toHaveBeenCalled();
        await expect.poll(() => saveBlob).toHaveBeenCalledWith(expect.any(Blob), "archive.zip");
    });

    it("closes from the close button", async () => {
        const onClose = vi.fn();
        await renderModal(makeFile("archive.zip"), { onClose });
        await page.getByRole("button", { name: "Close preview" }).click();
        await expect.poll(() => onClose).toHaveBeenCalled();
    });

    it("opens the actions menu without a duplicate Download entry, and closes before acting", async () => {
        const onClose = vi.fn();
        const onRename = vi.fn().mockResolvedValue(undefined);
        await renderModal(makeFile("archive.zip"), { onClose, onRename });

        await page.getByRole("button", { name: "More actions" }).click();
        await expect.element(page.getByCss("ion-popover .item").filter({ hasText: "Rename" })).toBeInTheDocument();
        await expect
            .element(page.getByCss("ion-popover .item").filter({ hasText: "Download" }))
            .not.toBeInTheDocument();

        await page.getByCss("ion-popover .item").filter({ hasText: "Rename" }).click();
        await expect.poll(() => onRename).toHaveBeenCalled();
        expect(onClose).toHaveBeenCalled();
    });
});
