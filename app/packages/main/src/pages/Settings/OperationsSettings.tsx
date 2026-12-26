import { useState } from "react";

import {
    IonButton,
    IonButtons,
    IonCol,
    IonContent,
    IonGrid,
    IonHeader,
    IonIcon,
    IonInput,
    IonLabel,
    IonPage,
    IonRow,
    IonSelect,
    IonSelectOption,
    IonTitle,
    IonToolbar,
    useIonRouter,
} from "@ionic/react";
import { arrowBack } from "ionicons/icons";

import { KeyStrength } from "@lib/crypto/exef";
import {
    CryptoChunkSizeExponent,
    DEFAULT_SETTINGS_VALUES,
    FileReadChunkSize,
    PreviewAudioFullLoadLimit,
    PreviewImageAutoLoadLimit,
    PreviewPDFFullLoadLimit,
    PreviewTextSnippetSize,
    PreviewVideoFullLoadLimit,
    SettingsPreferenceValues,
} from "@lib/preferences/settings";

import SettingsItem from "@components/settings/SettingsItem";
import { useSettings } from "@components/settings/context";

const OperationsSettings: React.FC = () => {
    // Contexts
    const router = useIonRouter();
    const settings = useSettings();

    // States
    const [fileReadChunkSize, setFileReadChunkSize] = useState<FileReadChunkSize>(settings.fileReadChunkSize);
    const [concurrentUploadsLimit, setConcurrentUploadsLimit] = useState<number>(settings.concurrentUploadsLimit);
    const [cryptoKeyStrength, setCryptoKeyStrength] = useState<KeyStrength>(settings.cryptoKeyStrength);
    const [cryptoChunkSizeExponent, setCryptoChunkSizeExponent] = useState<CryptoChunkSizeExponent>(
        settings.cryptoChunkSizeExponent,
    );

    const [previewImageAutoLoadLimit, setPreviewImageAutoLoadLimit] = useState<PreviewImageAutoLoadLimit>(
        settings.previewImageAutoLoadLimit,
    );
    const [previewVideoFullLoadLimit, setPreviewVideoFullLoadLimit] = useState<PreviewVideoFullLoadLimit>(
        settings.previewVideoFullLoadLimit,
    );
    const [previewAudioFullLoadLimit, setPreviewAudioFullLoadLimit] = useState<PreviewAudioFullLoadLimit>(
        settings.previewAudioFullLoadLimit,
    );
    const [previewPDFFullLoadLimit, setPreviewPDFFullLoadLimit] = useState<PreviewPDFFullLoadLimit>(
        settings.previewPDFFullLoadLimit,
    );
    const [previewTextSnippetSize, setPreviewTextSnippetSize] = useState<PreviewTextSnippetSize>(
        settings.previewTextSnippetSize,
    );

    // Functions
    /**
     * Handles any updates to the settings' values.
     *
     * @param newSettings the new settings' values
     */
    function updateSettings(newSettings: SettingsPreferenceValues) {
        const settingsToSave: Partial<SettingsPreferenceValues> = {
            fileReadChunkSize: newSettings.fileReadChunkSize,
            concurrentUploadsLimit: newSettings.concurrentUploadsLimit,
            cryptoKeyStrength: newSettings.cryptoKeyStrength,
            cryptoChunkSizeExponent: newSettings.cryptoChunkSizeExponent,
            previewImageAutoLoadLimit: newSettings.previewImageAutoLoadLimit,
            previewAudioFullLoadLimit: newSettings.previewAudioFullLoadLimit,
            previewVideoFullLoadLimit: newSettings.previewVideoFullLoadLimit,
            previewPDFFullLoadLimit: newSettings.previewPDFFullLoadLimit,
            previewTextSnippetSize: newSettings.previewTextSnippetSize,
        };

        console.log(`Got new settings' values: ${JSON.stringify(settingsToSave)}`);
        settings.change(settingsToSave);
        settings.save(settingsToSave);
    }

    // Render
    return (
        <IonPage>
            {/* Header content */}
            <IonHeader>
                <IonToolbar className="[&::part(container)]:min-h-16">
                    <IonButtons slot="start">
                        <IonButton onClick={() => router.goBack()}>
                            <IonIcon className="size-6" slot="icon-only" icon={arrowBack} />
                        </IonButton>
                    </IonButtons>
                    <IonTitle>Operations Settings</IonTitle>
                </IonToolbar>
            </IonHeader>

            {/* Body content */}
            <IonContent fullscreen>
                {/* Settings list */}
                <IonGrid className="ion-padding-horizontal">
                    {/* I/O */}
                    <IonRow>
                        <IonCol>
                            <IonLabel>
                                <h2 className="text-lg font-bold">Input/Output</h2>
                                <p>Affects the input/output operations of Excalibur.</p>
                            </IonLabel>
                        </IonCol>
                    </IonRow>
                    <SettingsItem
                        label={<IonLabel>File Read Chunk Size</IonLabel>}
                        input={
                            <IonSelect
                                interface="popover"
                                fill="outline"
                                placeholder="Select chunk size"
                                value={fileReadChunkSize.toString()}
                                onIonChange={(e) => {
                                    const newFileReadChunkSize = parseInt(e.detail.value) as FileReadChunkSize;
                                    setFileReadChunkSize(newFileReadChunkSize);
                                    updateSettings({ ...settings, fileReadChunkSize: newFileReadChunkSize });
                                }}
                            >
                                <IonSelectOption value="65536">64 KiB</IonSelectOption>
                                <IonSelectOption value="131072">128 KiB</IonSelectOption>
                                <IonSelectOption value="262144">256 KiB</IonSelectOption>
                                <IonSelectOption value="524288">512 KiB</IonSelectOption>
                                <IonSelectOption value="1048576">1 MiB</IonSelectOption>
                                <IonSelectOption value="2097152">2 MiB</IonSelectOption>
                                <IonSelectOption value="4194304">4 MiB</IonSelectOption>
                            </IonSelect>
                        }
                    />
                    {/* Network */}
                    <IonRow>
                        <IonCol>
                            <IonLabel>
                                <h2 className="text-lg font-bold">Network</h2>
                                <p>Affects the network operations of Excalibur.</p>
                            </IonLabel>
                        </IonCol>
                    </IonRow>
                    <SettingsItem
                        label={<IonLabel>Concurrent Uploads Limit</IonLabel>}
                        input={
                            <IonInput
                                fill="outline"
                                type="number"
                                helperText="Number of concurrent uploads"
                                value={concurrentUploadsLimit}
                                onIonChange={(e) => {
                                    const newConcurrentUploadsLimit = parseInt(
                                        e.detail.value ?? DEFAULT_SETTINGS_VALUES.concurrentUploadsLimit.toString(),
                                    );
                                    setConcurrentUploadsLimit(newConcurrentUploadsLimit);
                                    updateSettings({ ...settings, concurrentUploadsLimit: newConcurrentUploadsLimit });
                                }}
                            ></IonInput>
                        }
                    />
                    {/* Crypto */}
                    <IonRow>
                        <IonCol>
                            <IonLabel>
                                <h2 className="text-lg font-bold">Crypto</h2>
                                <p>Affects the cryptographic operations of Excalibur.</p>
                            </IonLabel>
                        </IonCol>
                    </IonRow>
                    <SettingsItem
                        label={<IonLabel>Key Strength</IonLabel>}
                        input={
                            <IonSelect
                                interface="popover"
                                fill="outline"
                                placeholder="Select key strength"
                                value={cryptoKeyStrength.toString()}
                                onIonChange={(e) => {
                                    const newCryptoKeyStrength = parseInt(e.detail.value) as KeyStrength;
                                    setCryptoKeyStrength(newCryptoKeyStrength);
                                    updateSettings({ ...settings, cryptoKeyStrength: newCryptoKeyStrength });
                                }}
                            >
                                <IonSelectOption value="128">128 bits (Strong, Fastest)</IonSelectOption>
                                <IonSelectOption value="192">192 bits (Stronger, Faster)</IonSelectOption>
                                <IonSelectOption value="256">256 bits (Strongest, Fast)</IonSelectOption>
                            </IonSelect>
                        }
                    />
                    <SettingsItem
                        label={<IonLabel>Chunk Size</IonLabel>}
                        input={
                            <IonSelect
                                interface="popover"
                                fill="outline"
                                placeholder="Select chunk size"
                                value={cryptoChunkSizeExponent.toString()}
                                onIonChange={(e) => {
                                    const newCryptoChunkSizeExponent = parseInt(
                                        e.detail.value,
                                    ) as CryptoChunkSizeExponent;
                                    setCryptoChunkSizeExponent(newCryptoChunkSizeExponent);
                                    updateSettings({
                                        ...settings,
                                        cryptoChunkSizeExponent: newCryptoChunkSizeExponent,
                                    });
                                }}
                            >
                                <IonSelectOption value="14">16 KiB</IonSelectOption>
                                <IonSelectOption value="15">32 KiB</IonSelectOption>
                                <IonSelectOption value="16">64 KiB</IonSelectOption>
                                <IonSelectOption value="17">128 KiB</IonSelectOption>
                                <IonSelectOption value="18">256 KiB</IonSelectOption>
                                <IonSelectOption value="19">512 KiB</IonSelectOption>
                                <IonSelectOption value="20">1 MiB</IonSelectOption>
                                <IonSelectOption value="21">2 MiB</IonSelectOption>
                                <IonSelectOption value="22">4 MiB</IonSelectOption>
                            </IonSelect>
                        }
                    />
                    {/* Previews */}
                    <IonRow>
                        <IonCol>
                            <IonLabel>
                                <h2 className="text-lg font-bold">Previews</h2>
                                <p>Affects file previews' behaviour.</p>
                            </IonLabel>
                        </IonCol>
                    </IonRow>
                    <SettingsItem
                        label={<IonLabel>Auto-Load Images Up To</IonLabel>}
                        input={
                            <IonSelect
                                id="preview-image-auto-load-limit"
                                interface="popover"
                                fill="outline"
                                placeholder="Select size"
                                value={previewImageAutoLoadLimit.toString()}
                                onIonChange={(e) => {
                                    const newLimit = parseInt(e.detail.value) as PreviewImageAutoLoadLimit;
                                    setPreviewImageAutoLoadLimit(newLimit);
                                    updateSettings({ ...settings, previewImageAutoLoadLimit: newLimit });
                                }}
                            >
                                <IonSelectOption value="0">Off (Always Ask)</IonSelectOption>
                                <IonSelectOption value="5242880">5 MiB</IonSelectOption>
                                <IonSelectOption value="10485760">10 MiB</IonSelectOption>
                                <IonSelectOption value="20971520">20 MiB</IonSelectOption>
                                <IonSelectOption value="52428800">50 MiB</IonSelectOption>
                                <IonSelectOption value="104857600">100 MiB</IonSelectOption>
                            </IonSelect>
                        }
                    />
                    <SettingsItem
                        label={<IonLabel>Fully Load Un-streamable Audio Up To</IonLabel>}
                        input={
                            <IonSelect
                                id="preview-audio-full-load-limit"
                                interface="popover"
                                fill="outline"
                                placeholder="Select size"
                                value={previewAudioFullLoadLimit.toString()}
                                onIonChange={(e) => {
                                    const newLimit = parseInt(e.detail.value) as PreviewAudioFullLoadLimit;
                                    setPreviewAudioFullLoadLimit(newLimit);
                                    updateSettings({ ...settings, previewAudioFullLoadLimit: newLimit });
                                }}
                            >
                                <IonSelectOption value="0">Off (Always Ask)</IonSelectOption>
                                <IonSelectOption value="5242880">5 MiB</IonSelectOption>
                                <IonSelectOption value="10485760">10 MiB</IonSelectOption>
                                <IonSelectOption value="20971520">20 MiB</IonSelectOption>
                                <IonSelectOption value="52428800">50 MiB</IonSelectOption>
                                <IonSelectOption value="104857600">100 MiB</IonSelectOption>
                            </IonSelect>
                        }
                    />
                    <SettingsItem
                        label={<IonLabel>Fully Load Un-streamable Videos Up To</IonLabel>}
                        input={
                            <IonSelect
                                id="preview-video-full-load-limit"
                                interface="popover"
                                fill="outline"
                                placeholder="Select size"
                                value={previewVideoFullLoadLimit.toString()}
                                onIonChange={(e) => {
                                    const newLimit = parseInt(e.detail.value) as PreviewVideoFullLoadLimit;
                                    setPreviewVideoFullLoadLimit(newLimit);
                                    updateSettings({ ...settings, previewVideoFullLoadLimit: newLimit });
                                }}
                            >
                                <IonSelectOption value="0">Off (Always Ask)</IonSelectOption>
                                <IonSelectOption value="20971520">20 MiB</IonSelectOption>
                                <IonSelectOption value="52428800">50 MiB</IonSelectOption>
                                <IonSelectOption value="104857600">100 MiB</IonSelectOption>
                                <IonSelectOption value="262144000">250 MiB</IonSelectOption>
                            </IonSelect>
                        }
                    />
                    <SettingsItem
                        label={<IonLabel>Fully Load Un-streamable PDFs Up To</IonLabel>}
                        input={
                            <IonSelect
                                id="preview-pdf-full-load-limit"
                                interface="popover"
                                fill="outline"
                                placeholder="Select size"
                                value={previewPDFFullLoadLimit.toString()}
                                onIonChange={(e) => {
                                    const newLimit = parseInt(e.detail.value) as PreviewPDFFullLoadLimit;
                                    setPreviewPDFFullLoadLimit(newLimit);
                                    updateSettings({ ...settings, previewPDFFullLoadLimit: newLimit });
                                }}
                            >
                                <IonSelectOption value="0">Off (Always Ask)</IonSelectOption>
                                <IonSelectOption value="5242880">5 MiB</IonSelectOption>
                                <IonSelectOption value="10485760">10 MiB</IonSelectOption>
                                <IonSelectOption value="20971520">20 MiB</IonSelectOption>
                                <IonSelectOption value="52428800">50 MiB</IonSelectOption>
                                <IonSelectOption value="104857600">100 MiB</IonSelectOption>
                            </IonSelect>
                        }
                    />
                    <SettingsItem
                        label={<IonLabel>Text Preview Length</IonLabel>}
                        input={
                            <IonSelect
                                id="preview-text-snippet-size"
                                interface="popover"
                                fill="outline"
                                placeholder="Select size"
                                value={previewTextSnippetSize.toString()}
                                onIonChange={(e) => {
                                    const newSize = parseInt(e.detail.value) as PreviewTextSnippetSize;
                                    setPreviewTextSnippetSize(newSize);
                                    updateSettings({ ...settings, previewTextSnippetSize: newSize });
                                }}
                            >
                                <IonSelectOption value="16384">16 KiB</IonSelectOption>
                                <IonSelectOption value="65536">64 KiB</IonSelectOption>
                                <IonSelectOption value="262144">256 KiB</IonSelectOption>
                            </IonSelect>
                        }
                    />
                </IonGrid>
            </IonContent>
        </IonPage>
    );
};

export default OperationsSettings;
