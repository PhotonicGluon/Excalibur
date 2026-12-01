import packageInfo from "../../../package.json" with { type: "json" };
import { SERVER_URL } from "./constants";

/**
 * Checks that the server is compatible with the current client version before any tests run.
 */
export default async function globalSetup() {
    // Check compatibility with server
    const compatibilityResponse = await fetch(`${SERVER_URL}/api/well-known/compatible?version=${packageInfo.version}`);
    const isCompatible: boolean = await compatibilityResponse.json();
    if (!isCompatible) {
        // For ease of debugging, get the server's version too
        const serverVersionResponse = await fetch(`${SERVER_URL}/api/well-known/version`);
        const serverVersion: string = (await serverVersionResponse.json())["version"];

        throw new Error(
            `Current client version (${packageInfo.version}) is NOT compatible with the server's version (${serverVersion}).`,
        );
    }
}
