import React from "react";

import { IonContent, IonPage } from "@ionic/react";

import { File } from "@lib/files/structures";

import { AuthProvider, authContext } from "@components/auth/context";
import { explorerContext } from "@components/explorer/context";
import { Job } from "@components/explorer/jobs";
import { jobsContext } from "@components/explorer/jobs/context";
import PreviewModal from "@components/explorer/preview/PreviewModal";
import { settingsContext } from "@components/settings/context";

function makeFile(name: string, size: number = 1234): File {
    return {
        id: "file-uuid",
        parent_id: null,
        name,
        creation_time: 1577934245,
        fullpath: `/folder/${name}`,
        type: "file",
        size,
    };
}

const TestPage: React.FC = () => {
    // Render
    const file = makeFile("Test File 1.txt");
    return (
        <IonPage>
            <IonContent className="ion-padding">
                <h1>Test Page</h1>
                <hr />
                <authContext.Provider value={{ authInfo: null, vaultInfo: null } as unknown as AuthProvider}>
                    <settingsContext.Provider
                        value={{
                            theme: "dark",
                            iconStyle: "default",
                            rowAlternatingColours: "normal",
                            fileSizeUnits: "si",
                            fileReadChunkSize: 262144,
                            concurrentUploadsLimit: 8,
                            cryptoKeyStrength: 128,
                            cryptoChunkSizeExponent: 16,
                            change: () => {},
                            save: () => Promise.resolve(),
                            checkUpdate: false,
                            checkUpdateInterval: 0,
                        }}
                    >
                        <jobsContext.Provider
                            value={{
                                jobs: new Map(),
                                addJob: (_id: string, _job: Job) => {},
                                getJob: (_id: string) => ({
                                    id: _id,
                                    name: "",
                                    description: "",
                                    progress: 0,
                                    direction: "download",
                                }),
                                updateJob: () => {},
                                updateProgress: () => {},
                                cancelJob: () => {},
                                deleteJob: () => {},
                                clearComplete: () => {},
                            }}
                        >
                            <explorerContext.Provider
                                value={{
                                    path: "/",
                                    onRename: () => Promise.resolve(),
                                    onMove: () => Promise.resolve(),
                                    onDelete: () => Promise.resolve(),
                                    openPreview: () => {},
                                    presentAlert: () => Promise.resolve(),
                                    dismissAlert: () => Promise.resolve(),
                                    presentSnackbar: () => Promise.resolve(),
                                    updateBlocking: () => {},
                                }}
                            >
                                <PreviewModal file={file} isOpen={true} onClose={() => {}} onDidDismiss={() => {}} />
                            </explorerContext.Provider>
                        </jobsContext.Provider>
                    </settingsContext.Provider>
                </authContext.Provider>
            </IonContent>
        </IonPage>
    );
};

export default TestPage;
