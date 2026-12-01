import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";
import packageInfo from "@root/package.json";

import { KeyGenAlgorithm } from "@lib/crypto/keygen";
import { NameKeys } from "@lib/files/names/keys";
import { MerkleKeys } from "@lib/merkle/keys";

import { authContext } from "@components/auth/context";

import Versions from "./Versions";

describe("<Versions />", () => {
    function renderComponent() {
        return render(
            <IonApp>
                <authContext.Provider
                    value={{
                        authInfo: null,
                        serverInfo: {
                            apiURL: "",
                            version: "x.y.z", // Just need this for the test
                        },
                        vaultInfo: {
                            aukSalt: Buffer.alloc(0),
                            encryptedKey: Buffer.alloc(0),
                            key: Buffer.alloc(0),
                            keygenAlgorithm: KeyGenAlgorithm.PBKDF2,
                            nameKeys: new NameKeys(Buffer.alloc(0), Buffer.alloc(0)),
                            merkleKeys: new MerkleKeys(Buffer.alloc(0), Buffer.alloc(0)),
                            info: {},
                        },
                        noc: null,
                        getToken: () => null,
                        setAuthInfo: () => {},
                        setServerInfo: () => {},
                        setVaultInfo: () => {},
                        logout: () => Promise.resolve(),
                    }}
                >
                    <Versions id="versions" />
                </authContext.Provider>
            </IonApp>,
        );
    }

    it("renders correctly", async () => {
        await renderComponent();

        await expect.element(page.getByCss("#versions")).toBeInTheDocument();
        await expect.element(page.getByCss("#versions")).toMatchTextContent(`App version: ${packageInfo.version}`);
        await expect.element(page.getByCss("#versions")).toMatchTextContent("Server version: x.y.z");
    });
});
