import { useCallback, useState } from "react";

import { MAX_SELECTION_COUNT } from "@lib/consts";
import { Directory, File } from "@lib/files/structures";
import { splitPath } from "@lib/util";

import { Selection } from "./context";

interface State {
    /** The path that the rest of the state belongs to */
    path: string;
    enabled: boolean;
    ids: ReadonlySet<string>;
    items: (File | Directory)[];
}

/**
 * Helper function that returns the "empty state" for a given path.
 *
 * @param path path of the current folder
 * @returns empty state for that path
 */
function emptyState(path: string): State {
    return { path, enabled: false, ids: new Set(), items: [] };
}

/**
 * Hook that holds the selection of the folder at a path.
 *
 * Changing the path ends the selection.
 *
 * @param path the path of the current folder
 * @param onLimitReached called when items are not selected because of the selection limit
 * @returns the selection
 */
export function useProvideSelection(path: string, onLimitReached: () => void): Selection {
    // States
    const [storedState, setState] = useState<State>(() => emptyState(path));
    const state = storedState.path === path ? storedState : emptyState(path); // Reset state when the path changes
    if (state !== storedState) {
        setState(state);
    }
    const { enabled, ids, items } = state;

    // Handlers
    const toggle = useCallback(
        (id: string) => {
            if (!ids.has(id) && ids.size >= MAX_SELECTION_COUNT) {
                onLimitReached();
                return;
            }
            setState((previous) => {
                const next = new Set(previous.ids);
                if (!next.delete(id)) {
                    next.add(id);
                }
                return { ...previous, ids: next };
            });
        },
        [ids, onLimitReached],
    );

    const selectAll = useCallback(() => {
        if (items.length > MAX_SELECTION_COUNT) {
            onLimitReached();
        }
        setState((previous) => ({
            ...previous,
            ids: new Set(previous.items.slice(0, MAX_SELECTION_COUNT).map((item) => item.id)),
        }));
    }, [items, onLimitReached]);

    const deselect = useCallback((ids: string[]) => {
        setState((previous) => ({
            ...previous,
            ids: new Set([...previous.ids].filter((id) => !ids.includes(id))),
        }));
    }, []);

    const clear = useCallback(() => {
        setState((previous) => ({ ...previous, ids: new Set() }));
    }, []);

    const enter = useCallback((id?: string) => {
        setState((previous) => ({ ...previous, enabled: true, ids: new Set(id ? [id] : []) }));
    }, []);

    const exit = useCallback(() => {
        setState((previous) => ({ ...previous, enabled: false, ids: new Set() }));
    }, []);

    const setListing = useCallback(
        (directory: Directory | null) => {
            // Don't update listing if the path changed away from the current folder
            if (!directory || directory.fullpath !== (splitPath(path).join("/") || ".")) {
                return;
            }

            const items = directory.items ?? [];
            const present = new Set(items.map((item) => item.id));
            setState((previous) => ({
                ...previous,
                items,
                ids: new Set([...previous.ids].filter((id) => present.has(id))),
            }));
        },
        [path],
    );

    return { enabled, ids, items, toggle, selectAll, deselect, clear, enter, exit, setListing };
}
