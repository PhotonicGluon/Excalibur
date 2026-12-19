import { registerPlugin } from "@capacitor/core";

export interface LocalNetworkPlugin {
    /**
     * Checks whether the app may access the local network without prompting the user.
     */
    checkAccess(): Promise<{ granted: boolean }>;

    /**
     * Requests access to the local network, prompting the user if needed.
     *
     * Note that this always resolves with `granted: true` on Android versions that do not enforce
     * the permission (i.e., Android 16 and below).
     */
    requestAccess(): Promise<{ granted: boolean }>;
}

const LocalNetwork = registerPlugin<LocalNetworkPlugin>("LocalNetwork");

export default LocalNetwork;
