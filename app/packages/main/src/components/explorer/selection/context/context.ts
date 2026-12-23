import { createContext, useContext } from "react";

import { Directory, File } from "@lib/files/structures";

/** The items selected in the current folder, for actions on several items at once */
export interface Selection {
    /** Whether items are being selected */
    enabled: boolean;
    /** IDs of the selected items */
    ids: ReadonlySet<string>;
    /** The (known) items in the current folder */
    items: (File | Directory)[];
    /**
     * Toggles the selection state of the item.
     *
     * @param id the ID of the item
     */
    toggle: (id: string) => void;
    /** Selects all items in the folder (up to the selection limit) */
    selectAll: () => void;
    /**
     * Deselects the given items, leaving any others selected.
     *
     * @param ids the IDs of the items
     */
    deselect: (ids: string[]) => void;
    /** Deselects all selected items */
    clear: () => void;
    /**
     * Starts selecting items.
     *
     * @param id the ID of an item to select straight away
     */
    enter: (id?: string) => void;
    /** Stops selecting items */
    exit: () => void;
    /**
     * Records the latest listing of a folder.
     *
     * Selected items that are no longer in the current folder are deselected.
     *
     * @param directory the listed folder, or `null` if it is still loading
     */
    setListing: (directory: Directory | null) => void;
}

export const selectionContext = createContext<Selection>({
    enabled: false,
    ids: new Set(),
    items: [],
    toggle: () => {},
    selectAll: () => {},
    deselect: () => {},
    clear: () => {},
    enter: () => {},
    exit: () => {},
    setListing: () => {},
});

/**
 * Hook to get the current selection.
 *
 * @returns the selection
 */
export function useSelection(): Selection {
    return useContext(selectionContext);
}
