import { KeyStrength } from "@lib/crypto/exef";

// Types
export type Theme = "light" | "dark" | "system";
export type IconStyle = "default" | "reversed" | "outline" | "solid";
export type RowAlternatingColours = "off" | "normal" | "inverted";
export type FileSizeUnits = "si" | "iec";
export type FileReadChunkSize = 65536 | 131072 | 262144 | 524288 | 1_048_576 | 2_097_152 | 4_194_304;
export type SupportedKeyStrength = Exclude<KeyStrength, 192>; // 192-bit keys can't use WebCrypto -- no point using
export type CryptoChunkSizeExponent = 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22; // 16 KiB - 4 MiB
export type PreviewImageAutoLoadLimit = 0 | 5_242_880 | 10_485_760 | 20_971_520 | 52_428_800 | 104_857_600;
export type PreviewAudioFullLoadLimit = 0 | 5_242_880 | 10_485_760 | 20_971_520 | 52_428_800 | 104_857_600;
export type PreviewVideoFullLoadLimit = 0 | 20_971_520 | 52_428_800 | 104_857_600 | 262_144_000;
export type PreviewPDFFullLoadLimit = 0 | 5_242_880 | 10_485_760 | 20_971_520 | 52_428_800 | 104_857_600;
export type PreviewTextSnippetSize = 16384 | 65536 | 262144;

/**
 * Preferences for the settings page.
 */
export interface SettingsPreferenceValues {
    // Interface
    /** Theme to use */
    theme: Theme;
    /** Icon style to use */
    iconStyle: IconStyle;
    /** Row alternating colours preset to use */
    rowAlternatingColours: RowAlternatingColours;
    /**
     * File size units to use.
     * - `si` for SI units (1 KB = 1000 bytes)
     * - `iec` for IEC units (1 KiB = 1024 bytes)
     */
    fileSizeUnits: FileSizeUnits;

    // Operations
    /** Chunk size, in bytes, to use when reading files */
    fileReadChunkSize: FileReadChunkSize;
    /** Maximum number of concurrent uploads */
    concurrentUploadsLimit: number;
    /** Key strength, in bits, to use when generating keys */
    cryptoKeyStrength: SupportedKeyStrength;
    /** Chunk exponent to use when encrypting/decrypting files */
    cryptoChunkSizeExponent: CryptoChunkSizeExponent;
    /**
     * Images up to this size, in bytes, load automatically in previews.
     *
     * Images larger than this size wait for the user to ask.
     */
    previewImageAutoLoadLimit: PreviewImageAutoLoadLimit;
    /**
     * Audio that cannot be streamed will automatically load in full up to this size, in bytes.
     *
     * Audio larger than this size waits for the user to ask.
     */
    previewAudioFullLoadLimit: PreviewAudioFullLoadLimit;
    /**
     * Videos that cannot be streamed will automatically load in full up to this size, in bytes.
     *
     * Videos larger than this size wait for the user to ask.
     */
    previewVideoFullLoadLimit: PreviewVideoFullLoadLimit;
    /**
     * PDFs that cannot be read piece by piece will automatically load in full up to this size, in
     * bytes.
     *
     * PDFs larger than this size wait for the user to ask.
     */
    previewPDFFullLoadLimit: PreviewPDFFullLoadLimit;
    /** Number of bytes of a text file shown in its preview */
    previewTextSnippetSize: PreviewTextSnippetSize;

    // Check for updates
    /** Whether to automatically check for updates */
    checkUpdate: boolean;
    /** Interval between update checks, in hours */
    checkUpdateInterval: number;
    // TODO: Add update reference URL?
}

export const DEFAULT_SETTINGS_VALUES: SettingsPreferenceValues = {
    // Interface
    theme: "system",
    iconStyle: "default",
    rowAlternatingColours: "off",
    fileSizeUnits: "si",
    // Operations
    fileReadChunkSize: 262144, // 256 KiB
    concurrentUploadsLimit: 8,
    cryptoKeyStrength: 128,
    cryptoChunkSizeExponent: 16, // 64 KiB
    previewImageAutoLoadLimit: 20_971_520, // 20 MiB
    previewAudioFullLoadLimit: 20_971_520, // 20 MiB
    previewVideoFullLoadLimit: 0, // 0 = Ask
    previewPDFFullLoadLimit: 20_971_520, // 20 MiB
    previewTextSnippetSize: 65536, // 64 KiB
    // Check for updates
    checkUpdate: true,
    checkUpdateInterval: 24,
};
