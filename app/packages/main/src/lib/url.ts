/**
 * Validate a URL string.
 * @param url The URL to validate
 *
 * @returns True if the URL is valid, false otherwise
 */
export function validateURL(url: string): boolean {
    try {
        new URL(url);
        return true;
    } catch {
        return false;
    }
}

/**
 * Characters that are always safe to use in a URL, as defined by [RFC3986
 * ](https://datatracker.ietf.org/doc/html/rfc3986#appendix-A)
 */
const ALWAYS_SAFE = "ABCDEFGHIJKLMNOPQRSTUVWXYZ" + "abcdefghijklmnopqrstuvwxyz" + "0123456789" + "_.-~";

/**
 * Implementation of Python's `urllib.quote()` function.
 *
 * This function follows [RFC3986's list of (un)reserved characters
 * ](https://datatracker.ietf.org/doc/html/rfc3986#appendix-A) that needs to be encoded.
 *
 * @param str String to encode
 * @param safe Characters that should not be encoded
 * @returns The encoded string
 */
export function quote(str: string, safe: string = "/") {
    const safeChars = ALWAYS_SAFE + safe;
    const encoder = new TextEncoder();

    let result = "";
    for (let i = 0; i < str.length; i++) {
        const char = str[i];
        if (safeChars.includes(char)) {
            result += char;
        } else {
            result += encoder
                .encode(char)
                .reduce((hex, byte) => hex + "%" + byte.toString(16).padStart(2, "0"), "")
                .toUpperCase();
        }
    }
    return result;
}

/**
 * Implementation of Python's `urllib.quotePlus()` function.
 *
 * This function follows [RFC3986's list of (un)reserved characters
 * ](https://datatracker.ietf.org/doc/html/rfc3986#appendix-A) that needs to be encoded. This also
 * converts spaces to pluses and removes the `safe` default from {@link quote}.
 *
 * @param str The string to encode
 * @param safe Characters that should not be encoded
 * @returns The encoded string
 */
export function quotePlus(str: string, safe: string = "") {
    if (!str.includes(" ")) {
        return quote(str, safe);
    }
    return quote(str, safe + " ").replaceAll(" ", "+");
}

/**
 * Encodes the path of a URL.
 *
 * @param url the URL to encode the path of
 * @param includeQuery whether to include the query string in the encoded path
 * @returns the encoded path
 */
export function getURLEncodedPath(url: string, includeQuery: boolean = false) {
    const urlObj = new URL(url);
    const basePath = decodeURIComponent(urlObj.pathname); // Decode it to just get the raw path
    let result = quote(basePath);
    if (includeQuery && urlObj.search) {
        result += urlObj.search;
    }
    return result;
}

/**
 * Checks whether a URL points to a local network resource.
 *
 * Follows the definition of "local network URL" in
 * https://developer.android.com/privacy-and-security/local-network-definition.
 *
 * @param url the URL to check
 * @returns true if the host is on a local network, false otherwise (or if the URL is invalid)
 */
export function isLocalNetworkURL(url: string): boolean {
    // If not valid URL, return false
    let hostname: string;
    try {
        hostname = new URL(url).hostname.toLowerCase();
    } catch {
        return false;
    }

    // IPv6
    // (Note: URL parser wraps IPv6 addresses in brackets)
    if (hostname.startsWith("[")) {
        // Four categories:
        // - Link-local
        // - Directly-connected routes
        // - Stub networks like Thread
        // - Multiple-subnets
        //
        // Plus multicast (ff00::/8)
        const ip = hostname.slice(1, -1);
        return /^f[cd][0-9a-f]{2}:/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip) || /^ff[0-9a-f]{2}:/.test(ip);
    }

    // IPv4
    const match = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(hostname);
    if (match) {
        const [a, b, c, d] = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
        return (
            a === 10 || // RFC1918
            (a === 172 && b >= 16 && b <= 31) || // RFC1918
            (a === 192 && b === 168) || // RFC1918
            (a === 169 && b === 254) || // Link local
            (a === 100 && b >= 64 && b <= 127) || // CGNAT
            (a >= 224 && a <= 239) || // Multicast 224.0.0.0/4
            (a === 255 && b === 255 && c === 255 && d === 255) //  IPv4 broadcast address (255.255.255.255)
        );
    }

    return false;
}
