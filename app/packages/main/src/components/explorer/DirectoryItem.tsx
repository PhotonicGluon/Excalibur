import React from "react";

import {
    IonButton,
    IonButtons,
    IonCheckbox,
    IonCol,
    IonGrid,
    IonIcon,
    IonItem,
    IonLabel,
    IonNote,
    IonRow,
    IonSkeletonText,
    IonThumbnail,
    useIonRouter,
} from "@ionic/react";
import { ellipsisVertical } from "ionicons/icons";

import { File, FileLike } from "@lib/files/structures";
import { getIcon, mimetypeToIcon } from "@lib/icons";
import { bytesToHumanReadable } from "@lib/util";
import { timestampToDateString } from "@lib/util/date";
import { getMIMEType } from "@lib/util/mime";

import { useExplorerContext } from "@components/explorer/context";
import { useSettings } from "@components/settings/context";

import { useItemActionsMenu } from "./ItemActionsMenu";

/**
 * Delay, in milliseconds, to allow the UI to update and show the "tap" animations when navigating
 * into a directory.
 */
const NAVIGATION_DELAY = 75;

type FileLikePartial = Partial<FileLike> & Partial<Omit<File, "type">>;
export interface ContainerProps extends FileLikePartial {
    /** The DOM element ID of the directory item */
    id?: string;
    /** The server-assigned UUID of the underlying file/folder, used to refer to it in requests */
    itemUUID?: string;
    /** Whether the item should be disabled */
    disabled?: boolean;
    /** Whether the item is displayed as a grid item */
    isGridType: boolean;
    /** Whether the item is on an odd row */
    oddRow: boolean;
    /** Whether to show the ellipsis menu */
    ellipsisMenuEnabled?: boolean;
    /** Optional override for the click handler */
    onClickItemOverride?: (fullpath: string) => void;
    /** Whether items are being selected, so that clicking this one selects it */
    isSelecting?: boolean;
    /** Whether this specific item is selected */
    selected?: boolean;
    /** Callback for when the item is clicked while items are being selected */
    onToggle?: () => void;
    /**
     * Callback for starting a selection with this item.
     *
     * If not given, the option is not offered.
     */
    onSelect?: () => void;
}

const DirectoryItem: React.FC<ContainerProps> = (props: ContainerProps) => {
    const isLoading = props.type === undefined;
    const isFile = props.type === "file";
    const selectable = !!props.isSelecting && !isLoading && props.type !== "parent";
    const ellipsisMenuEnabled = !props.isSelecting && (props.ellipsisMenuEnabled ?? props.type !== "parent");
    const mimetype = props.name ? getMIMEType(props.name) : null;

    // Contexts
    const settings = useSettings();
    const router = useIonRouter();
    const explorerContext = useExplorerContext();
    const [showPopover] = useItemActionsMenu(
        {
            itemUUID: props.itemUUID,
            fullpath: props.fullpath,
            name: props.name,
            isDir: !isFile,
        },
        { onSelect: props.onSelect },
    );

    // Functions
    /**
     * Handles the user clicking on an item.
     */
    function onClickItem() {
        if (selectable) {
            props.onToggle?.();
            return;
        }

        if (props.onClickItemOverride) {
            props.onClickItemOverride(props.fullpath!);
            return;
        }

        if (!isFile) {
            // Navigate into the directory
            setTimeout(() => {
                router.push(`/files/${props.fullpath}`, props.type !== "parent" ? "forward" : "back", "push");
            }, NAVIGATION_DELAY);
            return;
        }

        explorerContext.openPreview({
            id: props.itemUUID!,
            parent_id: props.parent_id ?? null,
            name: props.name!,
            creation_time: props.creation_time!,
            fullpath: props.fullpath!,
            type: "file",
            size: props.size!,
        });
    }

    // Render
    const lighter = props.isGridType
        ? "[--background:var(--ion-background-color-step-50)]"
        : "[--background:var(--ion-background-color)]";
    const darker = props.isGridType
        ? "light:[--background:var(--ion-background-color-step-150)] dark:[--background:var(--ion-background-color-step-100)]"
        : "light:[--background:var(--ion-background-color-step-100)] dark:[--background:var(--ion-background-color-step-50)]";
    let rowColourClass;
    switch (settings.rowAlternatingColours) {
        case "off":
            rowColourClass = lighter;
            break;
        case "normal":
            rowColourClass = props.oddRow ? lighter : darker;
            break;
        case "inverted":
            rowColourClass = props.oddRow ? darker : lighter;
            break;
    }

    let icon;
    switch (props.type) {
        case "file":
            icon = mimetypeToIcon(mimetype ? mimetype : "unknown/unknown", settings.iconStyle);
            break;
        case "directory":
            icon = getIcon("folder", settings.iconStyle);
            break;
        case "parent":
            icon = getIcon("returnUpBack", settings.iconStyle);
            break;
    }

    const selectedAttr = selectable ? !!props.selected : undefined;
    const checkbox = selectable && (
        <IonCheckbox
            className="pointer-events-none mr-3 w-auto! flex-none!"
            aria-label={props.name}
            checked={props.selected}
        />
    );

    const ListElement = (
        <IonItem
            id={props.id}
            className={rowColourClass + " " + (props.type === "parent" ? "col-span-full" : "")}
            button={!props.disabled && !isLoading}
        >
            {/* Main item content */}
            <div className="flex h-16 w-full items-center" data-name={props.name} data-selected={selectedAttr}>
                <IonGrid
                    className="w-full"
                    onClick={!props.disabled && !isLoading ? onClickItem : undefined}
                    onContextMenu={(e) => {
                        if (props.disabled || isLoading || !ellipsisMenuEnabled) return;
                        e.preventDefault();
                        showPopover({ event: e.nativeEvent, reference: "event", side: "bottom" });
                    }}
                >
                    <IonRow className="ion-align-items-center">
                        <IonCol className="flex items-center">
                            {checkbox}
                            <IonThumbnail className="size-6 flex-none *:size-full">
                                {!isLoading && <IonIcon icon={icon} color={props.disabled ? "light" : undefined} />}
                                {isLoading && <IonSkeletonText animated={true} />}
                            </IonThumbnail>
                            <div className="min-w-0 flex-1 pl-4 *:block">
                                <IonLabel className="max-w-100 truncate" color={props.disabled ? "light" : undefined}>
                                    {!isLoading && props.name}
                                    {isLoading && <IonSkeletonText animated={true}></IonSkeletonText>}
                                </IonLabel>
                                {!isLoading && props.size !== undefined && (
                                    <IonNote className="text-sm" color={props.disabled ? "medium" : undefined}>
                                        {bytesToHumanReadable(props.size, settings.fileSizeUnits)}
                                    </IonNote>
                                )}
                                {!isLoading && props.creation_time !== undefined && (
                                    <IonNote className="text-xs" color={props.disabled ? "dark" : undefined}>
                                        {timestampToDateString(props.creation_time!)}
                                    </IonNote>
                                )}
                                {isLoading && <IonSkeletonText animated={true}></IonSkeletonText>}
                            </div>
                        </IonCol>
                    </IonRow>
                </IonGrid>
            </div>

            {!props.disabled && !isLoading && ellipsisMenuEnabled && (
                <IonButtons className="m-0 size-12 justify-end" slot="end">
                    {/* Ellipsis menu button */}
                    <IonButton onClick={(e) => showPopover({ event: e.nativeEvent })}>
                        <IonIcon size="small" slot="icon-only" icon={ellipsisVertical} />
                    </IonButton>
                </IonButtons>
            )}
        </IonItem>
    );
    const GridElement = (
        <IonItem id={props.id} className={"rounded-2xl " + rowColourClass} button={!props.disabled && !isLoading}>
            <div className="flex h-20 w-full items-center" data-name={props.name} data-selected={selectedAttr}>
                {/* Main item content */}
                <IonGrid
                    // While selecting, the whole card can be clicked
                    className={selectable ? "w-full" : undefined}
                    onClick={!props.disabled && !isLoading ? onClickItem : undefined}
                    onContextMenu={(e) => {
                        if (props.disabled || isLoading || !ellipsisMenuEnabled) return;
                        e.preventDefault();
                        showPopover({ event: e.nativeEvent, reference: "event", side: "bottom" });
                    }}
                >
                    <IonRow className="ion-align-items-center">
                        {checkbox}
                        <IonCol className="flex w-72 flex-col space-y-1">
                            <div className="flex flex-row items-center space-x-2">
                                {!isLoading && (
                                    <>
                                        <IonThumbnail className="size-6 flex-none *:size-full">
                                            <IonIcon icon={icon} color={props.disabled ? "light" : undefined} />
                                        </IonThumbnail>
                                        <IonLabel className="truncate" color={props.disabled ? "light" : undefined}>
                                            {props.name}
                                        </IonLabel>
                                    </>
                                )}
                                {isLoading && <IonSkeletonText animated={true} />}
                            </div>

                            <div className="flex flex-col">
                                {!isLoading && (
                                    <>
                                        {props.size !== undefined && (
                                            <IonNote className="text-sm" color={props.disabled ? "medium" : undefined}>
                                                {bytesToHumanReadable(props.size, settings.fileSizeUnits)}
                                            </IonNote>
                                        )}
                                        {props.creation_time !== undefined && (
                                            <IonNote className="text-xs" color={props.disabled ? "dark" : undefined}>
                                                {timestampToDateString(props.creation_time!)}
                                            </IonNote>
                                        )}
                                    </>
                                )}
                                {isLoading && <IonSkeletonText animated={true}></IonSkeletonText>}
                            </div>
                        </IonCol>
                    </IonRow>
                </IonGrid>

                {!props.disabled && !isLoading && ellipsisMenuEnabled && (
                    <IonButtons className="m-0 size-12 justify-end">
                        {/* Ellipsis menu button */}
                        <IonButton onClick={(e) => showPopover({ event: e.nativeEvent })}>
                            <IonIcon size="small" slot="icon-only" icon={ellipsisVertical} />
                        </IonButton>
                    </IonButtons>
                )}
            </div>
        </IonItem>
    );

    return props.isGridType ? GridElement : ListElement;
};

export default DirectoryItem;
