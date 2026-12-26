import { randID } from "@lib/auth/util";

import { EncryptedRangeReader } from "./range-reader";

/** A stream being served to a player */
interface StreamSession {
    /** Reader for the file's plaintext */
    reader: EncryptedRangeReader;
    /** MIME type to serve the file as */
    mime: string;
    /** Controller that aborts reads in progress when the session closes */
    controller: AbortController;
}

/** A successful answer to a range request */
export interface RangeReplyOK {
    ok: true;
    /** Total plaintext size */
    size: number;
    /** MIME type of the file */
    mime: string;
    /** Index of the first byte being sent */
    start: number;
    /** Index of the last byte being sent, inclusive */
    end: number;
    /** Stream of bytes within the range */
    stream: ReadableStream<Uint8Array>;
}

/** A failed answer to a range request */
export interface RangeReplyError {
    ok: false;
    /** HTTP status to answer with */
    status: number;
    /** Why the request failed */
    error: string;
    /** Total plaintext size, if known */
    size?: number;
}

export type RangeReply = RangeReplyOK | RangeReplyError;

// Global variables
const sessions = new Map<string, StreamSession>();

// Functions
/**
 * Starts serving a file.
 *
 * @param reader the reader for the file's plaintext
 * @param mime the MIME type to serve the file as
 * @returns the session's token
 */
export function openSession(reader: EncryptedRangeReader, mime: string): string {
    const token = randID().replace(/[^A-Za-z0-9_-]/g, "");
    sessions.set(token, { reader, mime, controller: new AbortController() });
    return token;
}

/**
 * Stops serving a file, aborting any reads in progress.
 *
 * @param token the session's token
 */
export function closeSession(token: string) {
    sessions.get(token)?.controller.abort();
    sessions.delete(token);
}

/**
 * @param token a session token
 * @returns whether the session is open
 */
export function hasSession(token: string): boolean {
    return sessions.has(token);
}

/**
 * Answers a request for a byte range of a session's file.
 *
 * @param token the session's token
 * @param start the first byte requested
 * @param end the last byte requested, inclusive, limited to the size of the file
 * @returns the reply
 */
export function handleRangeRequest(token: string, start: number, end: number): RangeReply {
    const session = sessions.get(token);
    if (!session) {
        return { ok: false, status: 404, error: "Unknown stream" };
    }

    const size = session.reader.size;
    if (start >= size || start < 0 || end < start) {
        return { ok: false, status: 416, error: "Range not satisfiable", size };
    }

    const last = Math.min(end, size - 1);
    return {
        ok: true,
        size,
        mime: session.mime,
        start,
        end: last,
        stream: session.reader.read(start, last, session.controller.signal),
    };
}
