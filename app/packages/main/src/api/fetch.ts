import { generatePoPHeader } from "@lib/auth/pop";
import { getURLEncodedPath } from "@lib/url";

/**
 * Fetches a URL with a timeout.
 *
 * @param url the URL to fetch
 * @param options the options to pass to fetch. If it has a `signal`, the request is aborted when
 *      either that signal or the timeout fires
 * @param timeout the timeout, in seconds. If null, no timeout is applied
 * @returns the response from fetch, or 408 if the request times out or is aborted, or 418 if the
 *      request fails for any other reason
 * @note an abort by the caller's signal also gives 408. Callers that need to tell the two apart
 *      should check the `signal.aborted` property
 */
export async function timedFetch(url: string, options?: RequestInit, timeout: number | null = 3): Promise<Response> {
    // Set up possible aborting signals
    const signals: AbortSignal[] = [];
    if (timeout) {
        signals.push(AbortSignal.timeout(timeout * 1000));
    }
    if (options?.signal) {
        signals.push(options.signal);
    }

    let abortSignal: AbortSignal | undefined;
    switch (signals.length) {
        case 2:
            abortSignal = AbortSignal.any(signals);
            break;
        case 1:
            abortSignal = signals[0];
            break;
        default:
            abortSignal = undefined;
            break;
    }

    // Perform the fetch
    try {
        return await globalThis.fetch(url, {
            ...options,
            signal: abortSignal,
        });
    } catch (error) {
        if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")) {
            return new Response("Request timed out", { status: 408 }); // 408 Request Timeout
        }
        return new Response(`${error}`, { status: 418 }); // 418 I'm a teapot (placeholder for generic error)
    }
}

/**
 * Sets up an `XMLHttpRequest` for sending a request with a timeout.
 *
 * @param url the URL to fetch
 * @param method HTTP method
 * @param timeout the timeout, in seconds. If null or 0, no timeout is applied
 * @returns XMLHttpRequest with the timeout
 * @note when there is a timeout, the `timeout` event fires instead of `load`. Callers are
 *      responsible for registering a `timeout` listener and treating it as a 408
 */
export function timedXHR(url: string, method: string, timeout: number | null = 3): XMLHttpRequest {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.timeout = timeout ? timeout * 1000 : 0;
    return xhr;
}

/**
 * Fetches a URL with a Proof of Possession (PoP) and timeout.
 *
 * @param url the URL to fetch
 * @param masterKey the master key to use for generating the PoP
 * @param options the options to pass to fetch
 * @param timeout the timeout, in seconds. If null, no timeout is applied
 * @returns the response from fetch, or 408 if the request times out, or 418 if the request fails
 * for any other reason
 */
export async function popFetch(
    url: string,
    masterKey: Buffer,
    options?: RequestInit,
    timeout: number | null = 5,
): Promise<Response> {
    let popHeader;
    if (options && masterKey) {
        const method = options.method ?? "GET";
        const path = getURLEncodedPath(url, true);
        popHeader = generatePoPHeader(masterKey, method, path);
    }

    let headers = options?.headers;
    if (popHeader) {
        headers = {
            "X-Auth-PoP": popHeader,
            ...options?.headers,
        };
    }

    return timedFetch(url, { ...options, headers }, timeout);
}

/**
 * Sets up an `XMLHttpRequest` for sending a request with a Proof of Possession (PoP) and timeout.
 *
 * @param url the URL to fetch
 * @param token the authentication token to use
 * @param masterKey the master key to use for generating the PoP
 * @param method HTTP method
 * @param timeout the timeout, in seconds. If null or 0, no timeout is applied
 * @returns XMLHttpRequest with the timeout and PoP
 * @note when there is a timeout, the `timeout` event fires instead of `load`. Callers are
 *      responsible for registering a `timeout` listener and treating it as a 408
 */
export function popXHR(
    url: string,
    token: string,
    masterKey: Buffer,
    method: string,
    timeout: number | null = 5,
): XMLHttpRequest {
    const xhr = timedXHR(url, method, timeout);

    if (masterKey) {
        const path = getURLEncodedPath(url, true);
        const popHeader = generatePoPHeader(masterKey, method, path);

        xhr.setRequestHeader("Authorization", `Bearer ${token}`);
        xhr.setRequestHeader("X-Auth-PoP", popHeader);
    }

    return xhr;
}
