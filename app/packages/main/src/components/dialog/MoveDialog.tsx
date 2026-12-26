import React, { useEffect, useState } from "react";

import {
    IonButton,
    IonButtons,
    IonContent,
    IonFooter,
    IonHeader,
    IonIcon,
    IonModal,
    IonTitle,
    IonToolbar,
} from "@ionic/react";
import { close } from "ionicons/icons";

import { SortType } from "@lib/files/sorting";
import { Directory } from "@lib/files/structures";
import { pluralise } from "@lib/util";

import { checkNames, moveItems } from "@api/files";

import { useAuth } from "@components/auth/context";
import DirectoryListRaw from "@components/explorer/DirectoryListRaw";
import { useExplorerContext } from "@components/explorer/context";
import { useVaultIndex } from "@components/files/context";

interface MoveDialogProps {
    /** Whether the dialog is open */
    isOpen: boolean;
    /** Callback when the dialog is dismissed */
    onDidDismiss: () => void;
    /** IDs of the items to move */
    itemIDs: string[];
    /**
     * Callback when the move request times out.
     *
     * Note that, even after the timeout, items may still be moved..
     */
    onTimeout?: () => void;
    /** Callback when items were moved */
    onMoved?: () => void;
}

/** The maximum number of conflicts that are listed in the pop-up alert when moving multiple items */
const MAX_NUM_LISTED_CONFLICTS = 10;

const MoveDialog: React.FC<MoveDialogProps> = (props) => {
    // Contexts
    const auth = useAuth();
    const explorerContext = useExplorerContext();
    const vaultIndex = useVaultIndex();

    // States
    const [destFolder, setDestFolder] = useState<string>(explorerContext.path);
    const [destFolderContents, setDestFolderContents] = useState<Directory | null>(null);
    const [destFolderID, setDestFolderID] = useState<string | null>(null);

    // Functions
    /**
     * Helper function that moves items into the destination folder, then closes the move dialog.
     *
     * @param items the items to move, as their IDs and their names
     * @param destID the ID of the destination folder
     */
    async function _moveInto(items: { id: string; name: string }[], destID: string) {
        // Move the items
        // (This is an all-or-nothing operation)
        const moveResponse = await moveItems(auth, items, destID);
        if (!moveResponse.success) {
            if (moveResponse.error === "Request timeout") {
                // The server may still go on to move the items, so we invalidate the vault index
                vaultIndex.invalidate();
                props.onTimeout?.();
            }
            await explorerContext.presentSnackbar(
                `Failed to move ${pluralise(items.length, "item")}: ${moveResponse.error}`,
                "danger",
            );
            return;
        }

        // Invalidate the vault index to refresh the UI
        vaultIndex.invalidate();
        props.onMoved?.();
        await explorerContext.presentSnackbar(pluralise(items.length, "Item") + " moved", "success");
        props.onDidDismiss();
    }

    /**
     * Refreshes the contents of the destination folder.
     */
    function refreshDestFolderContents() {
        console.debug("Refreshing destination folder contents: " + destFolder);
        vaultIndex.listdirByPath(destFolder).then((response) => {
            if (!response.success) {
                return;
            }

            const directory = response.directory!;
            setDestFolderID(directory.id);
            setDestFolderContents(directory);
        });
    }

    /**
     * Triggered when modal is about to be presented.
     */
    function onWillPresent() {
        if (destFolder !== explorerContext.path) {
            onClickFolder(explorerContext.path);
        } else {
            // We still need to refresh the contents of the current folder
            refreshDestFolderContents();
        }
    }

    /**
     * Handles clicking on a folder.
     */
    function onClickFolder(fullpath: string) {
        setDestFolderContents(null);
        setDestFolderID(null);
        setDestFolder(fullpath ? fullpath : "."); // Root folder is "."
    }

    /**
     * Handles the move operation.
     */
    async function handleMove() {
        if (destFolder === explorerContext.path) {
            await explorerContext.presentSnackbar("Item was already at this location", "warning");
            props.onDidDismiss();
            return;
        }

        if (destFolderID === null) {
            await explorerContext.presentSnackbar("Destination folder is still loading", "warning");
            return;
        }

        // Get the item names
        // (Needed to tag the items with their new parent)
        const items: { id: string; name: string }[] = [];
        for (const itemID of props.itemIDs) {
            const itemResponse = await vaultIndex.getItem(itemID);
            if (!itemResponse.success || !itemResponse.item) {
                await explorerContext.presentSnackbar("Failed to find the item to move", "danger");
                return;
            }
            if (itemResponse.item.name_unreadable) {
                await explorerContext.presentSnackbar("Cannot move items whose names cannot be read", "danger");
                return;
            }
            items.push({ id: itemID, name: itemResponse.item.name });
        }

        // Find names that are already taken at the destination
        const checkResponse = await checkNames(
            auth,
            destFolderID,
            items.map((item) => item.name),
        );
        if (!checkResponse.success) {
            await explorerContext.presentSnackbar(`Failed to check names: ${checkResponse.error}`, "danger");
            return;
        }
        const conflicts = items.filter((_item, i) => checkResponse.result![i]);
        if (conflicts.length === 0) {
            // No conflicts; all items can move directly
            await _moveInto(items, destFolderID);
            return;
        }

        // There are conflicts; list them in 'pages' and ask user to confirm moving
        const remaining = items.filter((_item, i) => !checkResponse.result![i]);
        let listed = conflicts
            .slice(0, MAX_NUM_LISTED_CONFLICTS)
            .map((item) => item.name)
            .join(", ");
        if (conflicts.length > MAX_NUM_LISTED_CONFLICTS) {
            listed += `, and ${conflicts.length - MAX_NUM_LISTED_CONFLICTS} more`;
        }
        await explorerContext.presentAlert({
            header: "Name conflicts",
            message: `Already in the destination folder: ${listed}`,
            buttons: [
                { text: "Cancel", role: "cancel" },
                ...(remaining.length > 0
                    ? [
                          {
                              text: "Skip conflicts",
                              handler: () => {
                                  /* async */ _moveInto(remaining, destFolderID);
                              },
                          },
                      ]
                    : []),
            ],
        });
    }

    // Effects
    useEffect(refreshDestFolderContents, [vaultIndex, destFolder]);

    // Render
    return (
        <IonModal
            className="min-h-172 [--height:80%] [--width:90vw]"
            id="move-modal"
            isOpen={props.isOpen}
            onDidDismiss={props.onDidDismiss}
            onWillPresent={onWillPresent}
            backdropDismiss={true}
            handle={false} // Hide drag handle for cleaner look
        >
            <IonHeader className="h-14">
                <IonToolbar className="pt-0">
                    <IonTitle>Select Destination</IonTitle>
                    <IonButtons slot="end">
                        <IonButton id="move-modal-close" onClick={props.onDidDismiss}>
                            <IonIcon size="large" icon={close} slot="icon-only" />
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>
            <IonContent className="flex h-172 flex-col">
                <DirectoryListRaw
                    path={destFolder}
                    directory={destFolderContents}
                    sortValues={{ sortType: SortType.NAME, sortAsc: true }}
                    viewLayout="list"
                    onParentClickOverride={onClickFolder}
                    directoryItemPropsOverride={(item) => ({
                        // A folder cannot be moved into itself, so also don't let the user browse into it
                        disabled: item.type === "file" || props.itemIDs.includes(item.id),
                        ellipsisMenuEnabled: false,
                        onClickItemOverride: onClickFolder,
                    })}
                />
            </IonContent>
            <IonFooter>
                <IonToolbar>
                    <IonButtons className="m-2 gap-2" slot="end">
                        <IonButton onClick={props.onDidDismiss}>Cancel</IonButton>
                        <IonButton id="move-modal-confirm" onClick={() => handleMove()} color="primary" fill="solid">
                            Move
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonFooter>
        </IonModal>
    );
};

export default MoveDialog;
