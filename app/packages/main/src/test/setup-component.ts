import { cleanup } from "vitest-browser-react";

import { setupIonicReact } from "@ionic/react";

import "./locators";

// Patch process object to prevent errors while component testing
globalThis.process = globalThis.process || ({} as NodeJS.Process);
globalThis.process.env = globalThis.process.env || {};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis.process as any).version = globalThis.process.version || "x.x.x";

// Setup Ionic React
setupIonicReact();

// Ionic moves overlays out of the React root, so any leftovers must be removed after each test
afterEach(async () => {
    await cleanup();
    document
        .querySelectorAll("ion-modal, ion-popover, ion-alert, ion-toast, ion-loading, ion-action-sheet")
        .forEach((overlay) => overlay.remove());
});
