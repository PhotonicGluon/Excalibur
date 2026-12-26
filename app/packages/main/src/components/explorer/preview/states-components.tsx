import React from "react";

import { IonButton, IonIcon, IonNote, IonSpinner, IonText } from "@ionic/react";
import { alertCircleOutline, downloadOutline, eyeOffOutline, eyeOutline, refreshOutline } from "ionicons/icons";

export const PreviewCentred: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">{children}</div>
);

export const PreviewLoading: React.FC<{ progress?: number | null }> = ({ progress }) => (
    <PreviewCentred>
        <IonSpinner name="crescent" />
        <IonNote data-testid="preview-loading">
            {progress === undefined || progress === null
                ? "Loading Preview..."
                : `Loading Preview... ${Math.round(progress * 100)}%`}
        </IonNote>
    </PreviewCentred>
);

export const PreviewError: React.FC<{ message: string; onRetry: () => void; onDownload?: () => void }> = ({
    message,
    onRetry,
    onDownload,
}) => (
    <PreviewCentred>
        <IonIcon icon={alertCircleOutline} color="danger" className="size-16" />
        <IonText color="danger" data-testid="preview-error">
            {message}
        </IonText>
        <IonButton fill="outline" onClick={onRetry}>
            <IonIcon slot="start" icon={refreshOutline} />
            Retry
        </IonButton>
        {onDownload && (
            <IonButton fill="clear" onClick={onDownload}>
                <IonIcon slot="start" icon={downloadOutline} />
                Download
            </IonButton>
        )}
    </PreviewCentred>
);

export const PreviewLoadButton: React.FC<{ label: string; note?: string; onLoad: () => void }> = ({
    label,
    note,
    onLoad,
}) => (
    <PreviewCentred>
        <IonIcon icon={eyeOutline} className="size-16 opacity-60" />
        <IonButton onClick={onLoad}>{label}</IonButton>
        {note && <IonNote>{note}</IonNote>}
    </PreviewCentred>
);

export const PreviewUnavailable: React.FC<{ reason?: string; onDownload: () => void }> = ({ reason, onDownload }) => (
    <PreviewCentred>
        <IonIcon icon={eyeOffOutline} className="size-16 opacity-60" />
        <IonText className="text-lg" data-testid="preview-unavailable">
            Preview Unavailable
        </IonText>
        {reason && <IonNote>{reason}</IonNote>}
        <IonButton fill="outline" onClick={onDownload}>
            <IonIcon slot="start" icon={downloadOutline} />
            Download
        </IonButton>
    </PreviewCentred>
);
