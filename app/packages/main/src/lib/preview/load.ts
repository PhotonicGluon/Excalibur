/**
 * Limits for loading previews.
 */
export const PREVIEW_LIMITS = {
    /** Images up to this size (in bytes) load automatically; larger ones need a button press */
    imageAutoLoad: 20 * 1000 * 1000, // TODO: Make this a setting
    /** Number of bytes shown in a text preview */
    textSnippet: 64 * 1024, // TODO: Make this a setting
    /**
     * Videos that cannot be streamed are downloaded in full only up to this size without asking, in
     * bytes.
     *
     * Note that a `0` means to always ask.
     */
    videoFullLoad: 0,
};

/** Fraction of replacement characters above which decoded text is deemed binary */
const BINARY_REPLACEMENT_THRESHOLD = 0.1;

/**
 * Decodes the start of a file as UTF-8 text for previewing.
 *
 * This function also detects if the provided file is 'binary': if it contains NUL bytes, or if too
 * many bytes fail to decode.
 *
 * @param bytes the bytes to decode
 * @param truncated whether `bytes` was cut from a longer file
 * @returns the decoded text, or `null` if the content looks binary
 */
export function decodeTextPreview(bytes: Uint8Array, truncated: boolean): string | null {
    // If a NUL byte is found, the file is very likely to be binary
    if (bytes.includes(0)) {
        return null;
    }

    // With `stream: true`, an incomplete trailing character is held back instead of being replaced
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes, { stream: truncated });
    if (text.length === 0) {
        // Empty text is still text
        return text;
    }

    // Count replacements
    let replacements = 0;
    for (const char of text) {
        // uFFFD: "Replacement Character"
        if (char === "\uFFFD") {
            replacements++;
        }
    }
    if (replacements / text.length > BINARY_REPLACEMENT_THRESHOLD) {
        return null;
    }

    // Seems to be text
    return text;
}
