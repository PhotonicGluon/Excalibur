import React, { useState } from "react";

import { IonButton, IonContent, IonPage } from "@ionic/react";

import VaultKeyDialog from "@components/dialog/VaultKeyDialog";

const ModalPage: React.FC = () => {
    const [isModalShown, setIsModalShown] = useState(false);
    return (
        <IonPage>
            <IonContent className="ion-padding">
                <h1>Vault Key Dialog Page</h1>
                <IonButton onClick={() => setIsModalShown(true)} expand="block">
                    Open Modal
                </IonButton>

                <VaultKeyDialog
                    isOpen={isModalShown}
                    onDidDismiss={() => {
                        setIsModalShown(false);
                    }}
                    vaultKey={Buffer.from("ab".repeat(32), "hex")}
                ></VaultKeyDialog>
            </IonContent>
        </IonPage>
    );
};

export default ModalPage;
