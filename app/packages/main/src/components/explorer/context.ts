import { createContext, useContext } from "react";

import { AlertOptions, Color } from "@ionic/core";
import { HookOverlayOptions } from "@ionic/react/dist/types/hooks/HookOverlayOptions";

import { File } from "@lib/files/structures";

/**
 * Explorer context to be shared among explorer components that require it.
 */
export interface ExplorerContext {
    /** Current path (use `.` for root folder) */
    path: string;
    /**
     * Function to call when renaming is requested.
     *
     * @param itemID the ID of the item to rename
     * @param path the path to the item
     */
    onRename: (itemID: string, path: string) => Promise<void>;
    /**
     * Function to call when moving is requested.
     *
     * @param itemID the ID of the item to move
     */
    onMove: (itemID: string) => Promise<void>;
    /**
     * Function to call when deletion is requested.
     *
     * @param itemID the ID of the item to delete
     * @param isDir whether the item is a directory
     */
    onDelete: (itemID: string, isDir: boolean) => Promise<void>;
    /**
     * Function to call when deletion of several items is requested.
     *
     * @param itemIDs the IDs of items in the current folder
     */
    onDeleteMany: (itemIDs: string[]) => Promise<void>;
    /**
     * Function to call when moving of several items is requested.
     *
     * @param itemIDs the IDs of items in the current folder
     */
    onMoveMany: (itemIDs: string[]) => Promise<void>;
    /**
     * Function that opens the preview popup for a file.
     *
     * @param file the file to preview
     */
    openPreview: (file: File) => void;
    /**
     * Present an alert.
     *
     * @param options the alert options
     */
    presentAlert: (options: AlertOptions & HookOverlayOptions) => Promise<void>;
    /** Dismiss the currently presented alert */
    dismissAlert: () => Promise<void>;
    /**
     * Present a snackbar.
     *
     * @param message message to display on the snackbar
     * @param colour colour of the snackbar
     */
    presentSnackbar: (message: string, colour?: Color) => Promise<void>;
    /**
     * Updates the blocking state.
     *
     * @param isBlocking whether the blocking indicator should be shown
     * @param message message to show on the blocking indicator
     */
    updateBlocking: (isBlocking: boolean, message?: string) => void;
}

export const explorerContext = createContext<ExplorerContext>(null!);

/**
 * Hook to get the explorer context.
 *
 * @returns The explorer context
 */
export function useExplorerContext(): ExplorerContext {
    return useContext(explorerContext);
}
