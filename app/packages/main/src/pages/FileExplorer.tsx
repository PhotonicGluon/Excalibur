import { Capacitor } from "@capacitor/core";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useParams } from "react-router";

import { Color, menuController } from "@ionic/core/components";
import {
    IonButton,
    IonButtons,
    IonContent,
    IonFab,
    IonFabButton,
    IonFabList,
    IonHeader,
    IonIcon,
    IonItem,
    IonLabel,
    IonList,
    IonMenuButton,
    IonPage,
    IonPopover,
    IonRefresher,
    IonRefresherContent,
    IonText,
    IonToolbar,
    mdTransitionAnimation,
    useIonAlert,
    useIonRouter,
    useIonToast,
    useIonViewWillEnter,
} from "@ionic/react";
import {
    add,
    checkboxOutline,
    documentOutline,
    ellipsisVertical,
    folderOutline,
    grid,
    list,
    listOutline,
    personOutline,
    searchOutline,
} from "ionicons/icons";

import { MAX_SELECTION_COUNT, TOAST_DURATION } from "@lib/consts";
import { validateName } from "@lib/files/names";
import { File } from "@lib/files/structures";
import { useTokenManager, useUploadFile } from "@lib/hooks";
import { pluralise } from "@lib/util";

import { checkDirs, checkNames, deleteItems, mkdir, renameItems } from "@api/files";

import FolderOpener from "@native/FolderOpenerPlugin";

import LoadingIndicator from "@components/LoadingIndicator";
import SegmentedToggle from "@components/SegmentedToggle";
import SidebarMenu from "@components/SidebarMenu";
import { useAuth } from "@components/auth/context";
import MoveDialog from "@components/dialog/MoveDialog";
import SearchDialog from "@components/dialog/SearchDialog";
import DirectoryBreadcrumbs from "@components/explorer/DirectoryBreadcrumbs";
import { ViewLayout } from "@components/explorer/DirectoryList";
import FilesArea from "@components/explorer/FilesArea";
import SelectionToolbar from "@components/explorer/SelectionToolbar";
import { explorerContext } from "@components/explorer/context";
import JobsModal from "@components/explorer/jobs/JobsModal";
import { ProvideJobs } from "@components/explorer/jobs/context";
import PreviewModal from "@components/explorer/preview/PreviewModal";
import { selectionContext, useProvideSelection } from "@components/explorer/selection/context";
import { useVaultIndex } from "@components/files/context";
import VaultMigrationBanner from "@components/migration/VaultMigrationBanner";

const FabButton: React.FC<{ onCreateFolder: () => void; isJobsDialogOpen: boolean }> = (props) => {
    // Hooks
    const { onUploadFile } = useUploadFile();

    // Render
    return (
        <IonFab
            id="fab-button"
            slot="fixed"
            vertical="bottom"
            horizontal="end"
            className={`${props.isJobsDialogOpen ? "mb-16" : ""} transform-all duration-100`}
        >
            <IonFabButton>
                <IonIcon icon={add} />
            </IonFabButton>
            <IonFabList side="top">
                <IonFabButton id="fab-create-folder" aria-label="Create Folder" onClick={() => props.onCreateFolder()}>
                    <IonIcon icon={folderOutline} />
                </IonFabButton>
                <IonFabButton id="fab-upload-file" aria-label="Upload File" onClick={() => onUploadFile()}>
                    <IonIcon icon={documentOutline} />
                </IonFabButton>
            </IonFabList>
        </IonFab>
    );
};

const FileExplorer: React.FC = () => {
    // Contexts
    const params = useParams();
    const location = useLocation();

    const auth = useAuth();
    const router = useIonRouter();
    const vaultIndex = useVaultIndex();

    // States
    const [presentAlert, dismissAlert] = useIonAlert();
    const [presentToast, dismissToast] = useIonToast();

    const [viewLayout, setViewLayout] = useState<ViewLayout>("list"); // TODO: Make this a setting?

    const [showJobsModal, setShowJobsModal] = useState(false);

    const [showMoveDialog, setShowMoveDialog] = useState(false);
    const [moveItemIDs, setMoveItemIDs] = useState<string[]>([]);

    const [showSearchDialog, setShowSearchDialog] = useState(false);

    const [previewFile, setPreviewFile] = useState<File | null>(null);
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);

    const [refreshTrigger, setRefreshTrigger] = useState(0);

    const [hasBlocking, setHasBlocking] = useState(false);
    const [blockingMessage, setBlockingMessage] = useState("");

    // Context values
    const requestedPath =
        params["*"]
            ?.split("/")
            .map((part) => {
                try {
                    return decodeURIComponent(part);
                } catch {
                    return part;
                }
            })
            .join("/") || "."; // "." means root folder
    const scrollTargetID = location.hash.slice(1);

    // References
    const topBarRef = useRef<HTMLDivElement>(null);
    const pageRef = useRef<HTMLElement>(null);
    const previousPathRef = useRef(requestedPath);
    const handledScrollKeyRef = useRef<string | null>(null);

    // Helper functions
    /**
     * Displays a toast with the given message and colour.
     *
     * @param message the message to display
     * @param colour the colour of the toast
     */
    const presentSnackbar = useCallback(
        async (message: string, colour: Color = "primary") => {
            await dismissToast().catch(() => {}); // Safely handle cases where no toast is active
            presentToast({
                message: message,
                duration: TOAST_DURATION,
                position: "bottom",
                // The toast needs to be above selection toolbar if present
                positionAnchor: document.getElementById("selection-toolbar") ? "selection-toolbar" : "fab-button",
                color: colour,
                cssClass: "[--max-width:min(var(--spacing)*128,calc(100%-var(--spacing)*32))]",
            });
        },
        [presentToast, dismissToast],
    );

    /**
     * Updates the blocking state.
     *
     * @param isBlocking whether the app should be blocked
     * @param message the message to display while blocking
     */
    const updateBlocking = useCallback(
        (isBlocking: boolean, message?: string) => {
            console.debug("Updating blocking state:", isBlocking, message);
            setHasBlocking(isBlocking);
            setBlockingMessage(message || "");
        },
        [setHasBlocking, setBlockingMessage],
    );

    // Hooks
    useTokenManager();

    const onSelectionLimit = useCallback(() => {
        presentSnackbar(`Only ${MAX_SELECTION_COUNT} items can be selected at once`, "warning");
    }, [presentSnackbar]);
    const selection = useProvideSelection(requestedPath, onSelectionLimit);

    // Functions
    /**
     * Logs the user out of the app and navigates back to the login screen.
     *
     * @param withLogout If true, calls the logout function to invalidate the current token. If
     *      false, only navigates back to the login screen.
     */
    async function handleLogout(withLogout: boolean = true) {
        // Show toast
        presentSnackbar("You have been logged out", "success");

        // Navigate back to login
        router.push("/login", "forward", "replace");

        // Log user out
        if (withLogout) {
            await auth.logout();
        }
    }

    /**
     * Prompts the user for a folder name, then creates a new folder at the requested path.
     */
    function onCreateFolder() {
        // Ask for user input
        presentAlert({
            header: "Enter Folder Name",
            inputs: [{ type: "text", name: "folderName", placeholder: "Folder Name" }],
            buttons: [
                "Cancel",
                {
                    text: "Create",
                    handler: async (data: { folderName: string }) => {
                        const folderName = data.folderName;
                        const nameError = validateName(folderName);
                        if (nameError !== null) {
                            presentSnackbar(nameError, "danger");
                            return;
                        }

                        // Find the folder that we are creating the new folder in
                        const parentResponse = await vaultIndex.resolveFolderID(requestedPath);
                        if (!parentResponse.success) {
                            presentSnackbar(`Failed to find current folder: ${parentResponse.error}`, "danger");
                            return;
                        }
                        const parentID = parentResponse.id!;

                        // Check if folder exists
                        const checkResponse = await checkNames(auth, parentID, [folderName]);
                        if (!checkResponse.success) {
                            presentSnackbar(`Failed to check folder name: ${checkResponse.error}`, "danger");
                            return;
                        }
                        if (checkResponse.result![0]) {
                            presentSnackbar("Folder already exists", "danger");
                            return;
                        }

                        // Create the folder
                        const mkdirResponse = await mkdir(auth, parentID, folderName);
                        if (!mkdirResponse.success) {
                            presentSnackbar(`Failed to create folder: ${mkdirResponse.error}`, "danger");
                            return;
                        }

                        vaultIndex.invalidate(); // So that the new folder can be found
                        presentSnackbar("Folder created", "success");
                    },
                },
            ],
        });
    }

    /**
     * Handles the user clicking the rename button on a directory item.
     *
     * @param itemID the ID of the item to rename
     * @param path the path of the item to rename
     */
    async function onRenameItem(itemID: string, path: string) {
        const displayName = path.split("/").pop();

        // The item's parent is needed to tag its new name
        const itemResponse = await vaultIndex.getItem(itemID);
        if (!itemResponse.success || !itemResponse.item || itemResponse.item.parent_id === null) {
            presentSnackbar("Failed to find the item to rename", "danger");
            return;
        }
        const parentID = itemResponse.item.parent_id;

        // Ask for user input
        presentAlert({
            header: "Enter New Name",
            inputs: [
                {
                    type: "text",
                    name: "newDisplayName",
                    placeholder: "New Name",
                    value: displayName,
                },
            ],
            buttons: [
                "Cancel",
                {
                    text: "Rename",
                    handler: async (data: { newDisplayName: string }) => {
                        const newDisplayName = data.newDisplayName;
                        const nameError = validateName(newDisplayName);
                        if (nameError !== null) {
                            presentSnackbar(nameError, "danger");
                            return;
                        }

                        const renameResponse = await renameItems(auth, {
                            [itemID]: { parentID, name: newDisplayName },
                        });
                        if (!renameResponse.success) {
                            presentSnackbar(`Failed to rename item: ${renameResponse.error}`, "danger");
                            return;
                        }

                        vaultIndex.invalidate(); // Paths may have changed
                        presentSnackbar("Item renamed", "success");
                    },
                },
            ],
        });
    }

    /**
     * Handles the user clicking the move button on a directory item.
     *
     * @param itemID the ID of the item to move
     */
    async function onMoveItem(itemID: string) {
        setMoveItemIDs([itemID]);
        setShowMoveDialog(true);
    }

    /**
     * Handles the user moving several items at once.
     *
     * @param itemIDs the IDs of items in the current folder
     */
    async function onMoveMany(itemIDs: string[]) {
        setMoveItemIDs(itemIDs);
        setShowMoveDialog(true);
    }

    /**
     * Handles the user clicking the delete button on a directory item.
     *
     * @param itemID the ID of the item to delete
     * @param isDir `true` means the item is a directory, `false` means it's a file
     * @param force skips the confirmation dialog if `true`
     */
    async function onDeleteItem(itemID: string, isDir: boolean, force: boolean = false) {
        if (isDir) {
            const dirResponse = await checkDirs(auth, [itemID]);
            if (!dirResponse.success) {
                presentSnackbar(`Failed to delete item: ${dirResponse.error}`, "danger");
                return;
            }
            const dirState = dirResponse.result![itemID];
            if (dirState === null) {
                presentSnackbar("Failed to delete item: Directory not found", "danger");
                return;
            }
            if (dirState === "nonempty" && !force) {
                presentAlert({
                    header: "Directory is not empty",
                    message: "Are you sure that you want to delete the directory?",
                    buttons: [
                        {
                            text: "Cancel",
                            role: "cancel",
                        },
                        {
                            text: "Delete",
                            handler: async () => await onDeleteItem(itemID, isDir, true),
                        },
                    ],
                });
                return;
            }
        }

        updateBlocking(true, "Deleting...");
        const deleteResponse = await deleteItems(auth, [itemID], isDir, force);
        updateBlocking(false);

        if (!deleteResponse.success) {
            presentSnackbar(`Failed to delete item: ${deleteResponse.error}`, "danger");
            return;
        }

        vaultIndex.invalidate(); // Paths may have changed
        presentSnackbar(`Deleted ${isDir ? "directory" : "file"}`, "success");
    }

    /**
     * Handles the user deleting several items at once, after asking for confirmation once.
     *
     * @param itemIDs the IDs of items in the current folder
     */
    async function onDeleteMany(itemIDs: string[]) {
        const ids = new Set(itemIDs);
        const numFolders = selection.items.filter((item) => ids.has(item.id) && item.type === "directory").length;
        const description = pluralise(itemIDs.length, "item");
        const folderNote =
            numFolders > 0 ? ` (${pluralise(numFolders, "folder")}, including all contents of folders)` : "";

        async function _delete() {
            updateBlocking(true, "Deleting...");
            // The confirmation already covers the contents of folders, so `force` is set
            const response = await deleteItems(auth, itemIDs, numFolders > 0, true);
            updateBlocking(false);

            if (!response.success) {
                presentSnackbar(`Failed to delete items: ${response.error}`, "danger");
                if (response.error === "Item not found" || response.error === "Request timeout") {
                    // The listing is out of date
                    vaultIndex.invalidate();
                    setRefreshTrigger((prev) => prev + 1);
                }
                return;
            }

            vaultIndex.invalidate(); // Paths may have changed
            selection.clear();
            presentSnackbar(`Deleted ${description}`, "success");
        }

        await presentAlert({
            header: "Delete items",
            message: `Delete ${description}${folderNote}?`,
            buttons: [
                { text: "Cancel", role: "cancel" },
                {
                    text: "Delete",
                    role: "destructive",
                    handler: () => {
                        /* async */ _delete();
                    },
                },
            ],
        });
    }

    // Effects
    useLayoutEffect(() => {
        if (previousPathRef.current === requestedPath) {
            // No need to manually render the first transition into the page
            return;
        }

        previousPathRef.current = requestedPath;

        const animation = mdTransitionAnimation(pageRef.current!, {
            enteringEl: pageRef.current!,
            direction: "forward",
        } as Parameters<typeof mdTransitionAnimation>[1]);
        animation.play().then(() => animation.destroy());
    }, [requestedPath]);

    useEffect(() => {
        if (!scrollTargetID || handledScrollKeyRef.current === location.key) {
            // No scroll target or already handled scroll; nothing to do
            return;
        }

        if (!selection.items.some((item) => item.id === scrollTargetID)) {
            // Item not found in current selection; nothing to do
            // (It may also be the case where the items are still loading)
            return;
        }

        // Search within this page only, as other (hidden) pages may still be mounted
        const frame = requestAnimationFrame(() => {
            const element = pageRef.current?.querySelector(`[id="${CSS.escape(scrollTargetID)}"]`);
            if (!element) {
                return;
            }

            element.scrollIntoView({ behavior: "smooth", block: "center" });
            handledScrollKeyRef.current = location.key;
        });

        return () => cancelAnimationFrame(frame);
    }, [scrollTargetID, location.key, selection.items]);

    // Lifecycle events
    useIonViewWillEnter(() => {
        // Make the top bar scroll to the end
        topBarRef.current!.scrollLeft = topBarRef.current!.scrollWidth;
    });

    // Render
    return (
        <>
            {/* Hamburger menu */}
            <SidebarMenu
                mainContentID="main-content"
                menuController={menuController}
                exitButtonText="Logout"
                onExit={() => handleLogout()}
            ></SidebarMenu>

            {/* Ellipsis menu */}
            <IonPopover dismissOnSelect={true} trigger="ellipsis-button">
                <IonContent>
                    <IonList lines="none" className="h-full [&_ion-label]:flex [&_ion-label]:items-center">
                        <IonItem button={true} onClick={() => setShowSearchDialog(true)}>
                            <IonLabel>
                                <IonIcon icon={searchOutline} size="large" />
                                <IonText className="pl-2">Search</IonText>
                            </IonLabel>
                        </IonItem>
                        <IonItem button={true} onClick={() => selection.enter()}>
                            <IonLabel>
                                <IonIcon icon={checkboxOutline} size="large" />
                                <IonText className="pl-2">Select</IonText>
                            </IonLabel>
                        </IonItem>
                        <IonItem button={true} onClick={() => setShowJobsModal(true)}>
                            <IonLabel>
                                <IonIcon icon={listOutline} size="large" />
                                <IonText className="pl-2">Jobs</IonText>
                            </IonLabel>
                        </IonItem>
                        <IonItem
                            className={!Capacitor.isPluginAvailable("FolderOpener") ? "hidden" : ""}
                            button={true}
                            onClick={() => {
                                FolderOpener.openExcaliburFolder().catch((error) => {
                                    presentSnackbar(`Failed to open Excalibur folder: ${error}`, "danger");
                                });
                            }}
                        >
                            <IonLabel>
                                <IonIcon icon={folderOutline} size="large" />
                                <IonText className="pl-2">Open Excalibur Folder</IonText>
                            </IonLabel>
                        </IonItem>
                        <IonItem button={true} routerLink="/preferences" routerDirection="forward">
                            <IonLabel>
                                <IonIcon icon={personOutline} size="large" />
                                <IonText className="pl-2">Preferences</IonText>
                            </IonLabel>
                        </IonItem>
                    </IonList>
                </IonContent>
            </IonPopover>

            {/* Main content */}
            <IonPage id="main-content" ref={pageRef}>
                <ProvideJobs>
                    <explorerContext.Provider
                        value={{
                            path: requestedPath,
                            onRename: onRenameItem,
                            onMove: onMoveItem,
                            onDelete: onDeleteItem,
                            onDeleteMany: onDeleteMany,
                            onMoveMany: onMoveMany,
                            openPreview: (file) => {
                                setPreviewFile(file);
                                setIsPreviewOpen(true);
                            },
                            presentAlert: presentAlert,
                            dismissAlert: dismissAlert,
                            presentSnackbar: presentSnackbar,
                            updateBlocking: updateBlocking,
                        }}
                    >
                        <selectionContext.Provider value={selection}>
                            {/* Header content */}
                            <IonHeader>
                                <IonToolbar className={"min-h-16" + (!Capacitor.isNativePlatform() ? " pt-1" : "")}>
                                    {/* Left-side buttons */}
                                    <IonButtons className="w-24" slot="start">
                                        <IonMenuButton onClick={() => menuController.open()} />
                                    </IonButtons>

                                    {/* Right-side buttons */}
                                    <IonButtons className="w-24 justify-end" slot="end">
                                        {/* Ellipsis menu trigger button */}
                                        <IonButton id="ellipsis-button">
                                            <IonIcon slot="icon-only" icon={ellipsisVertical} />
                                        </IonButton>
                                    </IonButtons>
                                </IonToolbar>
                            </IonHeader>

                            {/* Body content */}
                            <IonContent fullscreen>
                                {/* Refresh indicator */}
                                <IonRefresher
                                    slot="fixed"
                                    onIonRefresh={(event) => {
                                        vaultIndex.invalidate();
                                        setRefreshTrigger((prev) => prev + 1);
                                        event.detail.complete();
                                    }}
                                >
                                    <IonRefresherContent />
                                </IonRefresher>

                                {/* Dialogs */}
                                <MoveDialog
                                    isOpen={showMoveDialog}
                                    onDidDismiss={() => setShowMoveDialog(false)}
                                    onMoved={selection.clear}
                                    onTimeout={() => setRefreshTrigger((prev) => prev + 1)}
                                    itemIDs={moveItemIDs}
                                />
                                <SearchDialog
                                    isOpen={showSearchDialog}
                                    onDidDismiss={() => setShowSearchDialog(false)}
                                />

                                {/* Vault migration prompt */}
                                <VaultMigrationBanner />

                                {/* Top bar */}
                                <div
                                    ref={topBarRef}
                                    className="ml-1 flex w-full scrollbar-thumb-blue-500/50 scrollbar-track-transparent overflow-x-scroll pt-2 hover:scrollbar-thumb-blue-500/50"
                                >
                                    <DirectoryBreadcrumbs className="grow flex-nowrap" path={requestedPath} />
                                    <div className="hidden xl:block">
                                        {" "}
                                        <SegmentedToggle<ViewLayout>
                                            className="h-8 pr-4"
                                            values={["list", "grid"]}
                                            displayNodes={[<IonIcon icon={list} />, <IonIcon icon={grid} />]}
                                            onChange={(value) => setViewLayout(value)}
                                        />
                                    </div>
                                </div>

                                {/* Fab button */}
                                {!selection.enabled && (
                                    <FabButton isJobsDialogOpen={showJobsModal} onCreateFolder={onCreateFolder} />
                                )}

                                {/* Files */}
                                <FilesArea viewLayout={viewLayout} refreshTrigger={refreshTrigger} />

                                {/* Jobs modal */}
                                <JobsModal isShown={showJobsModal} setIsShown={setShowJobsModal} />

                                {/* File preview */}
                                {previewFile && (
                                    <PreviewModal
                                        key={previewFile.id}
                                        file={previewFile}
                                        isOpen={isPreviewOpen}
                                        onClose={() => setIsPreviewOpen(false)}
                                        onDidDismiss={() => setPreviewFile(null)}
                                    />
                                )}

                                {/* Loading indicator */}
                                <LoadingIndicator isShown={hasBlocking} message={blockingMessage} />
                            </IonContent>

                            {/* Selection toolbar */}
                            <SelectionToolbar />
                        </selectionContext.Provider>
                    </explorerContext.Provider>
                </ProvideJobs>
            </IonPage>
        </>
    );
};

export default FileExplorer;
