import { NameKeys } from "@lib/files/names/keys";

import { AuthProvider } from "@components/auth/context";

export const FAKE_API_URL = "http://fake.api.url";
export const FAKE_KEY = Buffer.alloc(16, 1);

/**
 * @returns a minimal fake `AuthProvider` that is just enough for API functions to build a request
 */
export function fakeAuth(): AuthProvider {
    return {
        authInfo: { key: FAKE_KEY },
        serverInfo: { apiURL: FAKE_API_URL },
        vaultInfo: { nameKeys: new NameKeys(Buffer.alloc(32, 2), "00000000-0000-0000-0000-000000000001") },
        noc: null,
        getToken: () => "fake-token",
    } as unknown as AuthProvider;
}
