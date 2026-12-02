import { vi } from "vitest";
import { render } from "vitest-browser-react";

import { IonApp } from "@ionic/react";
import { IonReactRouter } from "@ionic/react-router";

import { authContext } from "@components/auth/context";

import ServerChoice from "./ServerChoice";

const AUTODETECT_URL = `${window.location.origin.replace(/:\d+$/, "")}:52419/api/well-known/version`;
const BASE_URL = window.location.origin.replace(/:\d+$/, "");

/**
 * Stubs `fetch` so that the autodetect request gets `autodetect`, and anything else is unreachable.
 *
 * @param autodetect how the autodetect request should behave
 * @returns the fetch mock
 */
function stubFetch(autodetect: () => Promise<Response>) {
    const fetchMock = vi.fn((url: string | URL | Request) => {
        if (String(url) === AUTODETECT_URL) return autodetect();
        return Promise.reject(new TypeError("Failed to fetch"));
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
}

function renderPage() {
    return render(
        <IonApp>
            <authContext.Provider
                value={{
                    authInfo: null,
                    serverInfo: null,
                    vaultInfo: null,
                    noc: null,
                    getToken: () => null,
                    setAuthInfo: () => {},
                    setServerInfo: () => {},
                    setVaultInfo: () => {},
                    logout: () => Promise.resolve(),
                }}
            >
                <IonReactRouter>
                    <ServerChoice />
                </IonReactRouter>
            </authContext.Provider>
        </IonApp>,
    );
}

/** Lets the (fire-and-forget) autodetect request settle */
async function settle() {
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 100));
}

const serverInputValue = () => document.querySelector("#server-input")!.getAttribute("value");

describe("<ServerChoice /> autodetect", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    test("picks up a server that responds with 200", async () => {
        stubFetch(async () => new Response(JSON.stringify({ version: "1.0.0" }), { status: 200 }));
        renderPage();
        await vi.waitFor(() => expect(serverInputValue()).toBe(BASE_URL));
    });

    test.each([
        ["404", async () => new Response("", { status: 404 })],
        ["timeout (408)", async () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
        ["network failure (418)", async () => Promise.reject(new TypeError("Failed to fetch"))],
    ])("does not autodetect on %s", async (_name, autodetect) => {
        stubFetch(autodetect);
        renderPage();
        await settle();
        expect(serverInputValue()).not.toBe(BASE_URL);
    });
});
