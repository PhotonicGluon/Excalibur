import { expect } from "vitest";

import { getURLEncodedPath, isLocalNetworkURL, quote, quotePlus, validateURL } from "./url";

describe("validateURL", () => {
    it("valid URL", () => {
        expect(validateURL("http://example.com")).toBe(true);
    });

    it("invalid URL", () => {
        expect(validateURL("not a url")).toBe(false);
    });
});

describe("quote", () => {
    it("works with no spaces", () => {
        expect(quote("test")).toBe("test");
    });

    it("works with spaces", () => {
        expect(quote("John Doe")).toBe("John%20Doe");
    });

    it("works with mixed characters", () => {
        expect(quote("John Doe+the III (the best)")).toBe("John%20Doe%2Bthe%20III%20%28the%20best%29");
    });

    it("works with unicode", () => {
        expect(quote("漢字")).toBe("%E6%BC%A2%E5%AD%97");
        expect(quote("/El Niño/")).toBe("/El%20Ni%C3%B1o/");
    });
});

describe("quotePlus", () => {
    it("works with no spaces", () => {
        expect(quotePlus("test")).toBe("test");
    });

    it("works with spaces", () => {
        expect(quotePlus("John Doe")).toBe("John+Doe");
    });

    it("works with mixed characters", () => {
        expect(quotePlus("John Doe+the III (the best)")).toBe("John+Doe%2Bthe+III+%28the+best%29");
    });

    it("works with unicode", () => {
        expect(quotePlus("漢字")).toBe("%E6%BC%A2%E5%AD%97");
        expect(quotePlus("/El Niño/")).toBe("%2FEl+Ni%C3%B1o%2F");
    });
});

describe("getURLEncodedPath", () => {
    describe("no query", () => {
        it("no path", () => {
            expect(getURLEncodedPath("http://example.com")).toBe("/");
        });

        it("with simple path", () => {
            expect(getURLEncodedPath("http://example.com/test")).toBe("/test");
        });

        it("path with spaces", () => {
            expect(getURLEncodedPath("http://example.com/John Doe")).toBe("/John%20Doe");
        });

        it("path with slashes", () => {
            expect(getURLEncodedPath("http://example.com/John/Doe")).toBe("/John/Doe");
        });

        it("path with slashes and spaces", () => {
            expect(getURLEncodedPath("http://example.com/John/Doe Jr")).toBe("/John/Doe%20Jr");
        });

        it("path with mixed characters", () => {
            expect(getURLEncodedPath("http://example.com/John/Doe+the III")).toBe("/John/Doe%2Bthe%20III");
        });

        it("path with unicode", () => {
            expect(getURLEncodedPath("http://example.com/測試/測")).toBe("/%E6%B8%AC%E8%A9%A6/%E6%B8%AC");
        });
    });

    describe("with query", () => {
        it("query excluded by default", () => {
            expect(getURLEncodedPath("http://example.com/upload?force=true")).toBe("/upload");
        });

        it("no query string", () => {
            expect(getURLEncodedPath("http://example.com/test", true)).toBe("/test");
        });

        it("with query string", () => {
            expect(getURLEncodedPath("http://example.com/upload?force=true", true)).toBe("/upload?force=true");
        });

        it("multiple query params", () => {
            expect(getURLEncodedPath("http://example.com/upload?force=true&x=1", true)).toBe("/upload?force=true&x=1");
        });

        it("empty query string", () => {
            expect(getURLEncodedPath("http://example.com/upload?", true)).toBe("/upload");
        });
    });
});

describe("isLocalNetworkURL", () => {
    it.each([
        "http://10.0.2.2:8888",
        "http://192.168.1.5",
        "http://172.16.0.1",
        "http://169.254.1.1",
        "http://100.64.0.1",
        "http://[fd12:3456::1]:8080",
        "http://[fe80::1]",
        "http://[ff02::1]",
        "http://224.0.0.1",
        "http://224.1.2.3:4567",
        "http://239.255.255.250",
        "http://[ff00:1:2::]",
        "http://255.255.255.255",
    ])("%s is private", (url) => {
        expect(isLocalNetworkURL(url)).toBe(true);
    });

    it.each([
        "http://localhost:8888",
        "http://127.0.0.1",
        "http://172.32.0.1",
        "http://172.15.0.1",
        "http://100.128.0.1",
        "http://8.8.8.8",
        "https://example.com",
        "http://[2001:db8::1]",
        "http://[fbff::1]",
        "http://[fec0::1]",
        "http://223.255.255.255",
        "http://240.0.0.1",
        "http://255.255.255.254",
        "not a url",
    ])("%s is not private", (url) => {
        expect(isLocalNetworkURL(url)).toBe(false);
    });
});
