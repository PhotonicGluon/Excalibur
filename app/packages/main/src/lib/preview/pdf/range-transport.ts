import type * as PDFJS from "pdfjs-dist";

import type { EncryptedRangeReader } from "@lib/preview/stream/range-reader";

/** Number of bytes that pdf.js can request at a time */
export const PDF_RANGE_CHUNK_SIZE = 1024 * 1024; // 1 MiB

/** Part of {@link EncryptedRangeReader} that the transport needs */
export type RangeSource = Pick<EncryptedRangeReader, "size" | "read">;

/**
 * Makes a transport with which pdf.js reads a document piece by piece.
 *
 * @param pdfjs the loaded pdf.js module
 * @param source where the bytes come from
 * @param onError called if bytes could not be read. Note that pdf.js has no way of being told
 *      this and would wait forever, so the caller should destroy the loading task
 * @returns the transport to be given to `getDocument()` as the `range` argument
 */
export function createRangeTransport(
    pdfjs: typeof PDFJS,
    source: RangeSource,
    onError: (error: Error) => void,
): PDFJS.PDFDataRangeTransport {
    const controller = new AbortController();

    class ReaderTransport extends pdfjs.PDFDataRangeTransport {
        /**
         * @param begin the offset of the first byte
         * @param end the offset of the last byte, plus 1. That is, the last byte that is read is at
         *      `end - 1`
         */
        override requestDataRange(begin: number, end: number) {
            new Response(source.read(begin, end - 1, controller.signal) as ReadableStream<Uint8Array>)
                .arrayBuffer()
                .then((buffer) => {
                    if (controller.signal.aborted) {
                        return;
                    }
                    this.onDataRange(begin, new Uint8Array(buffer));
                })
                .catch((e: Error) => {
                    if (controller.signal.aborted) {
                        return;
                    }
                    controller.abort();
                    onError(e);
                });
        }

        override abort() {
            controller.abort();
        }
    }

    return new ReaderTransport(source.size, null);
}
