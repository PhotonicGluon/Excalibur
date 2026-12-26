import { electronApp, is, optimizer } from "@electron-toolkit/utils";
import { BrowserWindow, WebContents, app, ipcMain, protocol, shell } from "electron";
import { join } from "path";

import { STREAM_SCHEME, StreamHead, StreamProtocol } from "./stream-protocol";

// Media streamed to file previews (see `stream-protocol.ts`); must be registered before `ready`
protocol.registerSchemesAsPrivileged([
    { scheme: STREAM_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
]);

const streamProtocol = new StreamProtocol<WebContents>((owner, channel, ...args) => {
    if (!owner.isDestroyed()) owner.send(channel, ...args);
});
const streamOwners = new WeakSet<WebContents>();

/**
 * Serves the custom streaming protocol, and answers stream messages from windows.
 */
function setUpStreamProtocol(): void {
    protocol.handle(STREAM_SCHEME, (request) => streamProtocol.handle(request));

    ipcMain.on("excalibur_stream:register", (event, token: string) => {
        const owner = event.sender;
        if (!streamOwners.has(owner)) {
            streamOwners.add(owner);
            // Reloading or closing the window loses its streams
            owner.on("did-start-navigation", (details) => {
                if (details.isMainFrame && !details.isSameDocument) streamProtocol.forgetOwner(owner);
            });
            owner.once("destroyed", () => streamProtocol.forgetOwner(owner));
        }
        streamProtocol.register(token, owner);
    });
    ipcMain.on("excalibur_stream:unregister", (_, token: string) => streamProtocol.unregister(token));
    ipcMain.on("excalibur_stream:head", (_, id: number, head: StreamHead) => streamProtocol.onHead(id, head));
    ipcMain.on("excalibur_stream:data", (_, id: number, chunk: Uint8Array | null) => streamProtocol.onData(id, chunk));
    ipcMain.on("excalibur_stream:error", (_, id: number, message: string) => streamProtocol.onError(id, message));
}

function createWindow(): void {
    // Create the browser window
    const mainWindow = new BrowserWindow({
        width: 900,
        height: 670,
        show: false,
        autoHideMenuBar: true,
        // ...(process.platform === "linux" ? { icon } : {}),
        webPreferences: {
            preload: join(__dirname, "preload", "index.mjs"),
            sandbox: false,
            devTools: !app.isPackaged, // Enable devtools in development only
        },
    });

    mainWindow.on("ready-to-show", () => {
        mainWindow.show();
    });

    mainWindow.webContents.setWindowOpenHandler((details) => {
        shell.openExternal(details.url);
        return { action: "deny" };
    });

    // Load the remote URL for development or the local html file for production
    if (is.dev && process.env["ELECTRON_RENDERER_URL"]) {
        mainWindow.loadURL(process.env["ELECTRON_RENDERER_URL"]);
    } else {
        mainWindow.loadFile(join(__dirname, "renderer", "index.html"));
    }
}

// This method will be called when Electron has finished initialization and is ready to create
// browser windows; some APIs can only be used after this event occurs
app.whenReady().then(() => {
    // Set app user model id for windows
    electronApp.setAppUserModelId("com.excalibur.app");

    // Default open or close DevTools by F12 in development and ignore CommandOrControl + R in
    // production
    // (See https://github.com/alex8088/electron-toolkit/tree/master/packages/utils)
    app.on("browser-window-created", (_, window) => {
        optimizer.watchWindowShortcuts(window);
    });

    setUpStreamProtocol();
    createWindow();

    app.on("activate", function () {
        // On macOS it's common to re-create a window in the app when the dock icon is clicked and
        // there are no other windows open
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

// Quit when all windows are closed, except on macOS
// (On macOS it is common for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q)
app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
        app.quit();
    }
});
