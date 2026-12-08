import { useState } from "react";

import {
    IonButton,
    IonButtons,
    IonContent,
    IonGrid,
    IonHeader,
    IonIcon,
    IonPage,
    IonText,
    IonTitle,
    IonToolbar,
    useIonAlert,
    useIonRouter,
    useIonToast,
    useIonViewWillEnter,
} from "@ionic/react";
import { arrowBack, copyOutline } from "ionicons/icons";

import { toMnemonic } from "@lib/auth/bip39";
import { verifyVaultIntegrity } from "@lib/merkle";
import { timestampToDateString } from "@lib/util/date";

import { useAuth } from "@components/auth/context";
import BIP39MnemonicInput from "@components/inputs/BIP39MnemonicInput";
import { useMerkle } from "@components/merkle/context";

const DataPreferences: React.FC = () => {
    // Contexts
    const router = useIonRouter();
    const auth = useAuth();
    const merkle = useMerkle();

    const [presentAlert] = useIonAlert();
    const [presentToast] = useIonToast();

    // States
    const [checkingIntegrity, setCheckingIntegrity] = useState(false);
    const [lastChecked, setLastChecked] = useState<number | null>(merkle.lastSyncedAt); // In seconds

    // Effects
    useIonViewWillEnter(() => {
        // Make sure we have the latest Merkle tree information
        merkle.refresh();
    }, [auth]);

    // Functions
    /**
     * Checks the integrity of the entire vault against its trusted, self-signed Merkle root.
     */
    async function checkDataIntegrity() {
        setCheckingIntegrity(true);
        try {
            const result = await verifyVaultIntegrity(auth);
            if (!result.success) {
                presentAlert({
                    header: "Could Not Check Integrity",
                    message: result.error,
                    buttons: ["OK"],
                });
                return;
            }

            setLastChecked(Date.now() / 1e3);
            if (result.verified) {
                presentToast({ message: "Vault verified; no tampering detected", duration: 2500, color: "success" });
            } else {
                presentAlert({
                    header: "Integrity Check Failed",
                    message:
                        result.details ??
                        "The vault's data does not match its trusted record. It may have been tampered with while stored on the server.",
                    buttons: ["OK"],
                });
            }
        } finally {
            setCheckingIntegrity(false);
            await merkle.refresh();
        }
    }

    // Render
    const localVaultKeyMnemonic = auth.vaultInfo ? toMnemonic(auth.vaultInfo!.key) : undefined;
    return (
        <IonPage>
            {/* Header content */}
            <IonHeader>
                <IonToolbar className="[&::part(container)]:min-h-16">
                    <IonButtons slot="start">
                        <IonButton id="data-preferences-back" onClick={() => router.goBack()}>
                            <IonIcon className="size-6" slot="icon-only" icon={arrowBack} />
                        </IonButton>
                    </IonButtons>
                    <IonTitle>Data Preferences</IonTitle>
                </IonToolbar>
            </IonHeader>

            {/* Body content */}
            <IonContent fullscreen>
                {/* Data integrity */}
                <div className="ion-padding-horizontal mt-2">
                    <h2 className="m-0">Data Integrity</h2>
                    <IonText className="text-justify">
                        <p className="text-sm leading-none md:text-base">
                            Verify that your vault's data hasn't been tampered with while stored on the server.
                        </p>
                    </IonText>
                    <div className="ion-margin-top flex items-center gap-3">
                        <IonButton
                            disabled={merkle.status !== "active" || checkingIntegrity}
                            onClick={checkDataIntegrity}
                        >
                            {checkingIntegrity ? "Checking..." : "Check Now"}
                        </IonButton>
                        {merkle.status !== "active" && (
                            <IonText color="medium">
                                <p className="m-0 text-sm">Complete the vault security upgrade first.</p>
                            </IonText>
                        )}
                        {merkle.status === "active" && lastChecked && (
                            <IonText color="medium">
                                <p className="m-0 text-sm">Last checked {timestampToDateString(lastChecked)}</p>
                            </IonText>
                        )}
                    </div>
                    {merkle.status === "active" && merkle.generation !== null && (
                        <IonText color="medium">
                            <p className="text-sm leading-none md:text-base">
                                Merkle Tree generation: {merkle.generation}
                            </p>
                        </IonText>
                    )}
                </div>
                <IonGrid className="ion-padding-horizontal">
                    <hr />
                </IonGrid>

                {/* Vault key */}
                <div className="ion-padding-horizontal">
                    <h2 className="m-0">Vault Key</h2>
                    <IonText className="text-justify" color="danger">
                        <p className="text-sm leading-none md:text-base">
                            <span className="font-bold">Warning</span>: this vault key is used to encrypt and decrypt
                            all data stored in the vault. It is critical to keep this key secret.
                        </p>
                    </IonText>
                    <details className="ion-margin-top" style={{ outline: "none" }}>
                        <summary className="ion-text-wrap" style={{ cursor: "pointer", userSelect: "none" }}>
                            Reveal vault key
                        </summary>
                        <div className="ion-padding-start ion-padding-end mt-1 flex gap-1">
                            <IonText className="text-justify" color="warning">
                                <p className="m-0 flex h-12 items-center text-sm leading-none md:text-base">
                                    Consider saving a copy of the vault key, storing it in a secure location.
                                </p>
                            </IonText>
                            <IonButton
                                className="m-0 size-12"
                                style={{ "--color": "none" }}
                                fill="clear"
                                onClick={() =>
                                    navigator.clipboard.writeText(
                                        localVaultKeyMnemonic ? localVaultKeyMnemonic.join(" ") : "",
                                    )
                                }
                            >
                                <IonIcon slot="icon-only" icon={copyOutline} />
                            </IonButton>
                        </div>

                        <BIP39MnemonicInput
                            className="xl:grid-cols-4"
                            numWords={24}
                            initialWords={localVaultKeyMnemonic}
                            maxSuggestions={5}
                            onEntropy={() => {}}
                            onError={() => {}}
                            disabled={true}
                        />
                    </details>
                </div>
            </IonContent>
        </IonPage>
    );
};

export default DataPreferences;
