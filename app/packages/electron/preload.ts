import { electronAPI } from "@electron-toolkit/preload";
import { contextBridge, ipcRenderer } from "electron";

// Custom APIs for renderer
const api = {};

/**
 * The window's side of the custom streaming protocol in `stream-protocol.ts`, through which file
 * previews stream decrypted media to `<video>` elements.
 */
const excaliburStream = {
    register: (token: string) => ipcRenderer.send("excalibur_stream:register", token),
    unregister: (token: string) => ipcRenderer.send("excalibur_stream:unregister", token),
    onOpen: (callback: (id: number, token: string, start: number, end: number) => void) => {
        ipcRenderer.on("excalibur_stream:open", (_, id, token, start, end) => callback(id, token, start, end));
    },
    onPull: (callback: (id: number) => void) => {
        ipcRenderer.on("excalibur_stream:pull", (_, id) => callback(id));
    },
    onCancel: (callback: (id: number) => void) => {
        ipcRenderer.on("excalibur_stream:cancel", (_, id) => callback(id));
    },
    sendHead: (id: number, head: unknown) => ipcRenderer.send("excalibur_stream:head", id, head),
    sendData: (id: number, chunk: Uint8Array | null) => ipcRenderer.send("excalibur_stream:data", id, chunk),
    sendError: (id: number, message: string) => ipcRenderer.send("excalibur_stream:error", id, message),
};

// Use `contextBridge` APIs to expose Electron APIs to renderer only if context isolation is
// enabled, otherwise just add to the DOM global
if (process.contextIsolated) {
    try {
        contextBridge.exposeInMainWorld("electron", electronAPI);
        contextBridge.exposeInMainWorld("api", api);
        contextBridge.exposeInMainWorld("excaliburStream", excaliburStream);
    } catch (error) {
        console.error(error);
    }
} else {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).electron = electronAPI;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).api = api;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).excaliburStream = excaliburStream;
}
