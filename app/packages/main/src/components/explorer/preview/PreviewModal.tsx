import { Capacitor } from "@capacitor/core";
import { ScreenOrientation } from "@capacitor/screen-orientation";
import React, { useEffect, useRef, useState } from "react";

import {
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonIcon,
    IonLabel,
    IonModal,
    IonNote,
    IonToolbar,
} from "@ionic/react";
import { close, contractOutline, downloadOutline, ellipsisVertical, expandOutline, repeat } from "ionicons/icons";

import { File } from "@lib/files/structures";
import { useEffectOnce } from "@lib/hooks";
import { useFileDownload } from "@lib/hooks/file-download";
import { mimetypeToIcon } from "@lib/icons";
import { getPreviewKind } from "@lib/preview/kind";
import { bytesToHumanReadable } from "@lib/util";
import { timestampToDateString } from "@lib/util/date";
import { getMIMEType } from "@lib/util/mime";

import { useItemActionsMenu } from "@components/explorer/ItemActionsMenu";
import { useSettings } from "@components/settings/context";

import ImagePreview from "./ImagePreview";
import MediaPreview from "./MediaPreview";
import PDFPreview from "./PDFPreview";
import TextPreview from "./TextPreview";
import { PreviewUnavailable } from "./states-components";

interface ContainerProps {
    /** The file to preview */
    file: File;
    /** Whether the popup is open */
    isOpen: boolean;
    /** Called when the popup should close */
    onClose: () => void;
    /** Called once the popup has finished closing */
    onDidDismiss: () => void;
}

const PreviewModal: React.FC<ContainerProps> = ({ file, isOpen, onClose, onDidDismiss }) => {
    // Contexts
    const settings = useSettings();
    const { download } = useFileDownload();
    const [showPopover] = useItemActionsMenu(
        { itemUUID: file.id, fullpath: file.fullpath, name: file.name, isDir: false },
        { onBeforeAction: onClose, includeDownload: false },
    );

    // States
    const [loop, setLoop] = useState(false);
    const [fullScreen, setFullScreen] = useState(false);

    // References
    /** Complete, decrypted file data, if a preview loaded it; reused when downloading */
    const loadedBlob = useRef<Blob | null>(null);

    // Effects
    useEffectOnce(() => {
        // Allow landscape orientation for better preview experience
        // TODO: Perhaps the better way is just to design a landscape UI
        if (Capacitor.isNativePlatform()) {
            // Unlock screen orientation
            ScreenOrientation.unlock().catch((error: Error) => {
                console.warn(error);
            });

            return () => {
                // Lock screen orientation to portrait
                ScreenOrientation.lock({ orientation: "portrait" }).catch((error: Error) => {
                    console.warn(error);
                });
            };
        }
    });

    useEffect(() => {
        window.dispatchEvent(new Event("resize"));
    }, [fullScreen]);

    // Render
    const mimetype = getMIMEType(file.name);
    const kind = getPreviewKind(file.name, mimetype);

    function onDownload() {
        /* async */ download({ id: file.id, name: file.name }, loadedBlob.current ?? undefined);
    }

    let body: React.ReactNode;
    switch (kind) {
        case "text":
            body = <TextPreview file={file} onDownload={onDownload} />;
            break;
        case "image":
            body = (
                <ImagePreview file={file} onLoaded={(blob) => (loadedBlob.current = blob)} onDownload={onDownload} />
            );
            break;
        case "audio":
        case "video":
            body = (
                <MediaPreview
                    file={file}
                    kind={kind}
                    onLoaded={(blob) => (loadedBlob.current = blob)}
                    onDownload={onDownload}
                    loop={loop}
                />
            );
            break;
        case "pdf":
            body = <PDFPreview file={file} onLoaded={(blob) => (loadedBlob.current = blob)} onDownload={onDownload} />;
            break;
        default:
            body = <PreviewUnavailable onDownload={onDownload} />;
            break;
    }
    return (
        <IonModal
            className={
                "file-preview-modal " +
                (fullScreen
                    ? "[--border-radius:0] [--height:100%] [--width:100%]"
                    : "md:[--height:min(90vh,800px)] md:[--width:min(90vw,1100px)]")
            }
            data-testid="file-preview"
            isOpen={isOpen}
            onDidDismiss={onDidDismiss}
            onWillDismiss={onClose}
        >
            <IonHeader>
                <IonToolbar>
                    <div className="flex min-w-0 items-center gap-3 pl-4">
                        <IonIcon
                            className="size-6 shrink-0"
                            icon={mimetypeToIcon(mimetype ?? "unknown/unknown", settings.iconStyle)}
                        />
                        <div className="min-w-0">
                            <IonLabel className="block truncate font-medium" data-testid="preview-title">
                                {file.name}
                            </IonLabel>
                            <IonNote className="block truncate text-xs">
                                {bytesToHumanReadable(file.size, settings.fileSizeUnits)} ·{" "}
                                {timestampToDateString(file.creation_time)}
                            </IonNote>
                        </div>
                    </div>
                    <IonButtons slot="end" className="max-xl:*:[--padding-end:6px] max-xl:*:[--padding-start:6px]">
                        {(kind === "audio" || kind === "video") && (
                            <IonButton
                                onClick={() => setLoop((value) => !value)}
                                aria-label={loop ? `Stop looping ${kind}` : `Loop ${kind}`}
                                color={loop ? "primary" : undefined}
                                data-testid="preview-loop"
                            >
                                <IonIcon slot="icon-only" icon={repeat} />
                            </IonButton>
                        )}
                        <IonButton onClick={onDownload} aria-label="Download">
                            <IonIcon icon={downloadOutline} />
                            <span className="ml-1 hidden xl:inline">Download</span>
                        </IonButton>
                        {kind === "pdf" && (
                            <IonButton
                                onClick={() => setFullScreen((value) => !value)}
                                aria-label={fullScreen ? "Exit full screen" : "Full screen"}
                            >
                                <IonIcon slot="icon-only" icon={fullScreen ? contractOutline : expandOutline} />
                            </IonButton>
                        )}
                        <IonButton onClick={(e) => showPopover({ event: e.nativeEvent })} aria-label="More actions">
                            <IonIcon slot="icon-only" icon={ellipsisVertical} />
                        </IonButton>
                        <IonButton onClick={onClose} aria-label="Close preview">
                            <IonIcon slot="icon-only" icon={close} />
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>
            <IonContent scrollY={false} className="[--padding-bottom:var(--ion-safe-area-bottom)]">
                {body}
            </IonContent>
        </IonModal>
    );
};

export default PreviewModal;
