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

import { moveItem } from "@api/files";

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
}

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

        for (const itemID of props.itemIDs) {
            // Get the item name
            // (Needed to tag the item with its new parent)
            const itemResponse = await vaultIndex.getItem(itemID);
            if (!itemResponse.success || !itemResponse.item) {
                await explorerContext.presentSnackbar("Failed to find the item to move", "danger");
                vaultIndex.invalidate(); // Earlier items may already have moved
                return;
            }
            const itemName = itemResponse.item.name;

            // Move the item
            const moveResponse = await moveItem(auth, itemID, itemName, destFolderID);
            if (!moveResponse.success) {
                await explorerContext.presentSnackbar(`Failed to move item: ${moveResponse.error}`, "danger");
                vaultIndex.invalidate(); // Earlier items may already have moved
                return;
            }
        }

        // Invalidate the vault index to refresh the UI
        vaultIndex.invalidate();
        await explorerContext.presentSnackbar(props.itemIDs.length === 1 ? "Item moved" : "Items moved", "success");
        props.onDidDismiss();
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
                        disabled: item.type === "file",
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
