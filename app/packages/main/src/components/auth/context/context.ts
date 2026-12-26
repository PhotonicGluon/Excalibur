import { createContext, useContext, useState } from "react";

import { SubstitutionCipher } from "@lib/files/names";
import { VaultInfo } from "@lib/users/structures";

import { E2EEData } from "@api/auth/e2ee";

export interface AuthInfo extends E2EEData {
    username: string;
}

export interface ServerInfo {
    /** API URL */
    apiURL: string | null;
    /** Whether the API URL is fixed and cannot be changed */
    isFixed?: boolean;
    /** Server version */
    version: string;
}

export interface AuthProvider {
    /** Authentication info, set upon login */
    authInfo: Omit<AuthInfo, "token"> | null;
    /** Server info, retrieved upon login */
    serverInfo: ServerInfo | null;
    /** Vault info, retrieved upon login */
    vaultInfo: VaultInfo | null;
    /** Name Obfuscation Cipher (NOC), which is derived from the vault key */
    noc: SubstitutionCipher | null;
    /** Retrieves the authentication token */
    getToken(): string | null;
    /** Set the authentication info */
    setAuthInfo: (authInfo: AuthInfo) => void;
    /** Set the server info */
    setServerInfo: (serverInfo: ServerInfo) => void;
    /** Set the vault info */
    setVaultInfo: (vaultInfo: VaultInfo) => void;
    /**
     * Function to log out of the server.
     *
     * @param full Whether to fully log out, including removing the saved API URL
     */
    logout: (full?: boolean) => Promise<void>;
}

export const authContext = createContext<AuthProvider>(null!);

/**
 * Hook to get the current authentication state.
 *
 * @returns the current authentication state
 */
export function useAuth(): AuthProvider {
    return useContext(authContext);
}

/**
 * Hook to get the authentication state as it was when the component mounted.
 *
 * Unlike {@link useAuth}, the returned object never changes, so effects that depend on it are not
 * re-run when the token is renewed. Only use this in components that are unmounted on logout.
 *
 * @note `getToken()` still returns the latest token
 * @returns the authentication state at mount
 */
export function useStableAuth(): AuthProvider {
    const auth = useAuth();
    const [stableAuth] = useState(auth);
    return stableAuth;
}
