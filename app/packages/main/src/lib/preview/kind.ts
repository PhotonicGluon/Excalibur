import { getMIMEType } from "@lib/util/mime";

export type PreviewKind = "text" | "image" | "video" | "audio" | "pdf" | "none";

/** Non-`text/*` MIME types whose content is actually human-readable text */
const TEXT_MIME_TYPES = new Set([
    "application/json",
    "application/ld+json",
    "application/xml",
    "application/javascript",
    "application/x-javascript",
    "application/typescript",
    "application/yaml",
    "application/x-yaml",
    "application/toml",
    "application/x-python",
    "application/x-tex",
    "application/xhtml+xml",
]);

/** Extensions that are text, but that the `mime` package does not map (or maps to a binary type) */
const TEXT_EXTENSIONS = new Set([
    "log",
    "ini",
    "cfg",
    "conf",
    "env",
    "properties",
    "toml",
    "yaml",
    "yml",
    "ts",
    "tsx",
    "jsx",
    "py",
    "lock",
    "gitignore",
    "tex",
]);

/** Image MIME types that browsers (and Android WebView) can display */
const IMAGE_MIME_TYPES = new Set([
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/avif",
    "image/bmp",
    "image/svg+xml",
    "image/x-icon",
]);

/**
 * Possible video MIME types.
 *
 * Whether they can actually be played depends on the platform and browser/WebView configuration,
 * and will be checked at runtime.
 */
const VIDEO_MIME_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

/**
 * Possible audio MIME types.
 *
 * Whether they can actually be played depends on the platform and browser/WebView configuration,
 * and will be checked at runtime.
 */
const AUDIO_MIME_TYPES = new Set([
    "audio/mpeg",
    "audio/mp4",
    "audio/aac",
    "audio/ogg",
    "audio/wav",
    "audio/webm",
    "audio/flac",
]);

/** PDF MIME types that we support */
const PDF_MIME_TYPES = new Set(["application/pdf"]);

/**
 * Determines which kind of preview to show for a file.
 *
 * @param name the file name
 * @param mimetype the MIME type of the file, if already known; otherwise derived from the name
 * @returns the preview kind
 */
export function getPreviewKind(name: string, mimetype?: string | null): PreviewKind {
    const mime = (mimetype ?? getMIMEType(name) ?? "").toLowerCase();

    if (IMAGE_MIME_TYPES.has(mime)) {
        return "image";
    }
    if (VIDEO_MIME_TYPES.has(mime)) {
        return "video";
    }
    if (AUDIO_MIME_TYPES.has(mime)) {
        return "audio";
    }
    if (PDF_MIME_TYPES.has(mime)) {
        return "pdf";
    }
    if (mime.startsWith("text/") || TEXT_MIME_TYPES.has(mime)) {
        return "text";
    }

    // Fall back to the extension (or the whole name for dotfiles like `.gitignore`)
    const lastDot = name.lastIndexOf(".");
    const extension = lastDot === -1 ? "" : name.slice(lastDot + 1).toLowerCase();
    if (extension && TEXT_EXTENSIONS.has(extension)) {
        return "text";
    }

    return "none";
}
