import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";

import { KeyGenAlgorithm } from "@lib/crypto/keygen";
import { NameKeys } from "@lib/files/names/keys";
import { MerkleStatus } from "@lib/merkle";
import { MerkleKeys } from "@lib/merkle/keys";

import { authContext } from "@components/auth/context";
import { merkleContext } from "@components/merkle/context";

import VaultMigrationBanner from "./VaultMigrationBanner";
import { namesMigrationContext } from "./context";

interface RenderOptions {
    /** Status of the Merkle tree */
    status: MerkleStatus;
    /** Whether names still need encrypting */
    namesPending?: boolean;
    /** Called as the Merkle migration progresses */
    merkleSpy?: ((migratedCount: number, totalCount: number) => void) | null;
    /** Called as the names migration progresses */
    namesSpy?: ((migratedCount: number, totalCount: number) => void) | null;
    /** Called when the Merkle tree is synced */
    syncSpy?: (() => void) | null;
    merkleShouldFail?: boolean;
    namesShouldFail?: boolean;
}

describe("<VaultMigrationBanner />", () => {
    function renderComponent(options: RenderOptions) {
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
                            merkleKeys: new MerkleKeys(Buffer.alloc(0), Buffer.alloc(0)),
                            nameKeys: new NameKeys(Buffer.alloc(0), Buffer.alloc(0)),
                            info: { obfuscatedNames: false },
                        },
                        noc: null,
                        getToken: () => null,
                        setAuthInfo: () => {},
                        setServerInfo: () => {},
                        setVaultInfo: () => {},
                        logout: () => Promise.resolve(),
                    }}
                >
                    <merkleContext.Provider
                        value={{
                            status: options.status,
                            generation: null,
                            busy: false,
                            lastSyncedAt: null,
                            refresh: async () => {},
                            triggerSync: async () => {
                                options.syncSpy?.();
                                return { success: true };
                            },
                            migrate: async () => {
                                options.merkleSpy?.(1, 2);

                                if (options.merkleShouldFail) {
                                    return { success: false };
                                }

                                options.merkleSpy?.(3, 4);
                                return { success: true };
                            },
                        }}
                    >
                        <namesMigrationContext.Provider
                            value={{
                                pending: options.namesPending ?? false,
                                refreshPending: async () => {},
                                migrate: async () => {
                                    options.namesSpy?.(1, 2);

                                    if (options.namesShouldFail) {
                                        return { success: false, error: "Names failed" };
                                    }

                                    options.namesSpy?.(2, 2);
                                    return { success: true };
                                },
                            }}
                        >
                            <VaultMigrationBanner />
                        </namesMigrationContext.Provider>
                    </merkleContext.Provider>
                </authContext.Provider>
            </IonApp>,
        );
    }

    const card = () => page.getByCss("ion-card");
    const button = (text: string) => page.getByCss("ion-button").filter({ hasText: text });

    it("renders normally when only the Merkle tree needs upgrading", async () => {
        await renderComponent({ status: "none" });

        await expect.element(card()).toBeInTheDocument();
        await expect.element(card()).toMatchTextContent("data integrity verification");
        await expect.element(card()).not.toMatchTextContent("encrypt the names");
        await expect.element(button("Later")).toBeInTheDocument();
        await expect.element(button("Start Now")).toBeInTheDocument();
    });

    it("renders normally when only names need upgrading", async () => {
        await renderComponent({ status: "active", namesPending: true });

        await expect.element(card()).toBeInTheDocument();
        await expect.element(card()).toMatchTextContent("encrypt the names");
        await expect.element(card()).not.toMatchTextContent("data integrity verification");
    });

    it("mentions both upgrades if both are needed", async () => {
        await renderComponent({ status: "none", namesPending: true });

        await expect.element(card()).toMatchTextContent("encrypt the names");
        await expect.element(card()).toMatchTextContent("data integrity verification");
    });

    it('should alert that migration was interrupted if status is "migrating"', async () => {
        await renderComponent({ status: "migrating" });

        await expect.element(card()).toBeInTheDocument();
        await expect.element(card()).toMatchTextContent("interrupted");
    });

    it("should not appear if nothing needs upgrading", async () => {
        await renderComponent({ status: "active", namesPending: false });

        await expect.element(card()).not.toBeInTheDocument();
    });

    it("should not appear if the Merkle status is not known and names do not need upgrading", async () => {
        await renderComponent({ status: null as unknown as MerkleStatus });

        await expect.element(card()).not.toBeInTheDocument();
    });

    it('dismisses when "Later" is selected', async () => {
        await renderComponent({ status: "none" });

        await expect.element(card()).toBeInTheDocument();
        await button("Later").click();
        await expect.element(card()).not.toBeInTheDocument();
    });

    it('should only migrate the Merkle tree when "Start Now" is selected and only it is needed', async () => {
        const merkleSpy = vi.fn();
        const namesSpy = vi.fn();
        await renderComponent({ status: "none", merkleSpy, namesSpy });

        await button("Start Now").click();
        await expect.poll(() => merkleSpy).toHaveBeenCalledWith(1, 2);
        await expect.poll(() => merkleSpy).toHaveBeenCalledWith(3, 4);
        expect(namesSpy).not.toHaveBeenCalled();
    });

    it("should only migrate names, then sync, if the Merkle tree is already active", async () => {
        const merkleSpy = vi.fn();
        const namesSpy = vi.fn();
        const syncSpy = vi.fn();
        await renderComponent({ status: "active", namesPending: true, merkleSpy, namesSpy, syncSpy });

        await button("Start Now").click();
        await expect.poll(() => namesSpy).toHaveBeenCalledWith(2, 2);
        await expect.poll(() => syncSpy).toHaveBeenCalled();
        expect(merkleSpy).not.toHaveBeenCalled();
    });

    it("should migrate names before the Merkle tree if both are needed", async () => {
        const merkleSpy = vi.fn();
        const namesSpy = vi.fn();
        await renderComponent({ status: "none", namesPending: true, merkleSpy, namesSpy });

        await button("Start Now").click();
        await expect.poll(() => namesSpy).toHaveBeenCalledWith(2, 2);
        await expect.poll(() => merkleSpy).toHaveBeenCalledWith(3, 4);
        expect(namesSpy.mock.invocationCallOrder[0]).toBeLessThan(merkleSpy.mock.invocationCallOrder[0]);
    });

    it("should show an error and skip the Merkle tree if names fail", async () => {
        const merkleSpy = vi.fn();
        await renderComponent({ status: "none", namesPending: true, merkleSpy, namesShouldFail: true });

        await button("Start Now").click();
        await expect.element(card()).toMatchTextContent("Names failed");
        await expect.element(button("Retry")).toBeInTheDocument();
        expect(merkleSpy).not.toHaveBeenCalled();
    });

    it("should show error if migration fails", async () => {
        const merkleSpy = vi.fn();
        await renderComponent({ status: "none", merkleSpy, merkleShouldFail: true });

        await button("Start Now").click();
        await expect.poll(() => merkleSpy).toHaveBeenCalledWith(1, 2);
        await expect.element(card()).toMatchTextContent("Migration failed");
        expect(merkleSpy).not.toHaveBeenCalledWith(3, 4);
    });
});
