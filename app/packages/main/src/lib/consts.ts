/** Whether the process is running in development mode */
export const IS_DEV = import.meta.env.DEV;
/** Whether the process is running in test mode */
export const IS_TEST = import.meta.env.MODE === "test";

/**
 * Most items that can be selected at once.
 *
 * This value must be lower than the maximum number of items that the server accepts in a batch.
 */
export const MAX_SELECTION_COUNT = 10_000;

/** Downloads bigger than this (in bytes) are confirmed first, since downloads are prepared in memory */
export const LARGE_DOWNLOAD_SIZE = 1024 ** 3;

/** How long a toast lasts on screen, in milliseconds */
export const TOAST_DURATION: number = !IS_TEST ? 2000 : 100;
