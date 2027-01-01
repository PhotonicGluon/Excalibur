import React from "react";
import { Navigate, Route } from "react-router";

import { IonPage, IonRouterOutlet } from "@ionic/react";

import { IS_DEV } from "@lib/consts";

import CryptoBenchPage from "./CryptoBenchPage";
import ExEFPage from "./ExEFPage";
import JobsPage from "./JobsPage";
import ModalPage from "./ModalPage";
import TestPage from "./TestPage";
import VaultKeyDialogPage from "./VaultKeyDialogPage";

const DevPages: React.FC = () => {
    if (!IS_DEV) {
        return <Navigate to="/" replace />;
    }

    return (
        <IonPage>
            <IonRouterOutlet>
                <Route path="test" element={<TestPage />} />
                <Route path="exef" element={<ExEFPage />} />
                <Route path="jobs" element={<JobsPage />} />
                <Route path="modal" element={<ModalPage />} />
                <Route path="bench" element={<CryptoBenchPage />} />
                <Route path="vault-key-dialog" element={<VaultKeyDialogPage />} />
            </IonRouterOutlet>
        </IonPage>
    );
};

export default DevPages;
