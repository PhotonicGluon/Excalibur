import { IonContent, IonIcon, IonItem, IonLabel, IonList, IonText, useIonPopover } from "@ionic/react";
import {
    checkboxOutline,
    downloadOutline,
    moveOutline,
    pencilOutline,
    shieldCheckmarkOutline,
    trashOutline,
} from "ionicons/icons";

import { useFileDownload } from "@lib/hooks/file-download";
import { verifyItemIntegrity } from "@lib/merkle";

import { useAuth } from "@components/auth/context";
import { useExplorerContext } from "@components/explorer/context";

/**
 * The item that the actions menu acts on.
 */
export interface ActionableItem {
    /** The server-assigned UUID of the file/folder */
    itemUUID?: string;
    /** Path to the item from the root directory */
    fullpath?: string;
    /** Name of the item */
    name?: string;
    /** Whether the item is a directory */
    isDir: boolean;
}

export interface ItemActionsMenuOptions {
    /**
     * Callback that is called before an action is executed (e.g., rename, move, delete).
     */
    onBeforeAction?: () => void;
    /** Whether to include the "Download" entry for files (default `true`) */
    includeDownload?: boolean;
    /**
     * Callback for starting a selection with this item.
     *
     * If not given, the option is not offered.
     */
    onSelect?: () => void;
}

/**
 * Stops the menu from being squeezed when it fits neither below nor above where it was opened.
 *
 * In that case, Ionic pins the menu's bottom to the bottom of the screen but leaves its top where
 * it is. So, we move the top up until the whole menu fits (or until the top of the screen, after
 * which the menu scrolls).
 *
 * @param event the event fired before the popover is presented
 */
function keepMenuOnScreen(event: CustomEvent) {
    const popover = event.target as HTMLIonPopoverElement;
    const content = popover.shadowRoot?.querySelector<HTMLElement>(".popover-content");
    const list = popover.querySelector("ion-list");
    if (!content || !list) {
        return;
    }

    // Ionic only positions the menu after this event, so wait for it to do so
    const observer = new MutationObserver(() => {
        const bottom = content.style.bottom; // Only set by Ionic when the menu is squeezed
        if (!bottom) {
            return;
        }
        observer.disconnect();

        const { paddingTop, paddingBottom } = getComputedStyle(list);
        const height = Array.from(list.children).reduce(
            (total, child) => total + (child as HTMLElement).offsetHeight,
            parseFloat(paddingTop) + parseFloat(paddingBottom),
        );
        content.style.maxHeight =
            "calc(100% - var(--ion-safe-area-top, 0px) - var(--ion-safe-area-bottom, 0px) - 16px)";
        content.style.top = `max(var(--ion-safe-area-top, 0px) + 8px, 100% - ${height}px - ${bottom})`;
    });
    observer.observe(content, { attributeFilter: ["style"] });
}

/**
 * React hook that provides the item actions popover menu for an item.
 *
 * @param item the item that the menu acts on
 * @param options extra options
 * @returns a tuple of functions to show and dismiss the popover
 */
export function useItemActionsMenu(item: ActionableItem, options: ItemActionsMenuOptions = {}) {
    const auth = useAuth();
    const explorerContext = useExplorerContext();
    const { download } = useFileDownload();
    const showDownload = (options.includeDownload ?? true) && !item.isDir && !!item.itemUUID && !!item.name;

    /**
     * Handles the user clicking the select button on an item.
     */
    function onClickSelect() {
        options.onSelect!();
        dismissPopover();
    }

    /**
     * Handles the user clicking the download button on a file.
     */
    async function onClickDownload() {
        dismissPopover();
        await download({ id: item.itemUUID!, name: item.name! });
    }

    /**
     * Handles the user clicking the rename button on an item.
     */
    async function onClickRename() {
        options.onBeforeAction?.();
        await explorerContext.onRename(item.itemUUID!, item.fullpath!);
        dismissPopover();
    }

    /**
     * Handles the user clicking the move button on an item.
     */
    async function onClickMove() {
        options.onBeforeAction?.();
        await explorerContext.onMove(item.itemUUID!);
        dismissPopover();
    }

    /**
     * Handles the user clicking the delete button on an item.
     */
    async function onClickDelete() {
        options.onBeforeAction?.();
        await explorerContext.onDelete(item.itemUUID!, item.isDir);
        dismissPopover();
    }

    /**
     * Handles the user clicking the verify integrity button on an item.
     */
    async function onClickVerify() {
        dismissPopover();
        if (!item.itemUUID) {
            return;
        }

        explorerContext.updateBlocking(true, "Verifying...");
        const result = await verifyItemIntegrity(auth, item.itemUUID, (msg) => {
            explorerContext.updateBlocking(true, msg);
        });
        explorerContext.updateBlocking(false);

        if (!result.success) {
            await explorerContext.presentSnackbar(`Could not verify item: ${result.error}`, "danger");
            return;
        }
        if (result.verified) {
            await explorerContext.presentSnackbar("No tampering detected", "success");
            return;
        }

        await explorerContext.presentSnackbar(
            result.details ?? "This item does not match the vault's trusted record",
            "danger",
        );
    }

    const Popover = () => (
        <IonContent>
            <IonList lines="none" className="h-full [&_ion-label]:flex [&_ion-label]:items-center">
                <IonItem>
                    <IonLabel className="w-full min-w-0 overflow-x-scroll pb-2 whitespace-nowrap">
                        <IonText className="font-mono">{item.name}</IonText>
                    </IonLabel>
                </IonItem>
                {options.onSelect && (
                    <IonItem button={true} onClick={() => onClickSelect()}>
                        <IonLabel>
                            <IonIcon icon={checkboxOutline} size="large" />
                            <IonText className="pl-2">Select</IonText>
                        </IonLabel>
                    </IonItem>
                )}
                {showDownload && (
                    <IonItem button={true} onClick={() => onClickDownload()}>
                        <IonLabel>
                            <IonIcon icon={downloadOutline} size="large" />
                            <IonText className="pl-2">Download</IonText>
                        </IonLabel>
                    </IonItem>
                )}
                <IonItem button={true} onClick={() => onClickRename()}>
                    <IonLabel>
                        <IonIcon icon={pencilOutline} size="large" />
                        <IonText className="pl-2">Rename</IonText>
                    </IonLabel>
                </IonItem>
                <IonItem button={true} onClick={() => onClickMove()}>
                    <IonLabel>
                        <IonIcon icon={moveOutline} size="large" />
                        <IonText className="pl-2">Move</IonText>
                    </IonLabel>
                </IonItem>
                <IonItem button={true} onClick={() => onClickDelete()}>
                    <IonLabel>
                        <IonIcon icon={trashOutline} size="large" />
                        <IonText className="pl-2">Delete</IonText>
                    </IonLabel>
                </IonItem>
                {item.itemUUID && (
                    <IonItem button={true} onClick={() => onClickVerify()}>
                        <IonLabel>
                            <IonIcon icon={shieldCheckmarkOutline} size="large" />
                            <IonText className="pl-2">Verify Integrity</IonText>
                        </IonLabel>
                    </IonItem>
                )}
            </IonList>
        </IonContent>
    );

    const [presentPopover, dismissPopover] = useIonPopover(Popover);

    /**
     * Shows the actions menu.
     *
     * @param popoverOptions options for the popover, such as the event that it should be positioned against
     */
    function showPopover(popoverOptions: Parameters<typeof presentPopover>[0]) {
        presentPopover({ ...popoverOptions, onWillPresent: keepMenuOnScreen });
    }

    return [showPopover, dismissPopover] as const;
}
