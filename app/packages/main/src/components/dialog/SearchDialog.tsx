import React, { useState } from "react";

import {
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonIcon,
    IonList,
    IonModal,
    IonSearchbar,
    IonSpinner,
    IonText,
    IonToolbar,
    useIonRouter,
} from "@ionic/react";
import { close, openOutline } from "ionicons/icons";

import { File } from "@lib/files/structures";
import { getParent } from "@lib/util";

import DirectoryItem from "@components/explorer/DirectoryItem";
import { useVaultIndex } from "@components/files/context";

export const DEBOUNCE_TIME = 300; // In ms
export const SEARCH_LIMIT = 5; // Number of results to return
export const SIMILARITY_THRESHOLD = 0.6; // Minimum similarity score for results to be returned

interface SearchDialogProps {
    /** Whether the dialog is open */
    isOpen: boolean;
    /** Callback when the dialog is dismissed */
    onDidDismiss?: () => void;
}

const SearchDialog: React.FC<SearchDialogProps> = (props) => {
    // Contexts
    const router = useIonRouter();
    const vaultIndex = useVaultIndex();

    // States
    const [searchText, setSearchText] = useState("");
    const [searchResults, setSearchResults] = useState<{ file: File; similarity: number }[] | null>([]);

    // Functions
    /**
     * Handles the change event of the input.
     *
     * @param e The event object
     */
    async function handleInputChange(e: CustomEvent) {
        // Update search text
        const newSearchText: string = e.detail.value || "";
        setSearchText(newSearchText);

        // Get query
        const query = newSearchText.trim();
        if (query === "") {
            setSearchResults([]);
            return;
        }

        // Search for files
        setSearchResults(null);
        const searchResponse = await vaultIndex.search(query, SEARCH_LIMIT, SIMILARITY_THRESHOLD);
        if (!searchResponse.success) {
            console.error(searchResponse.error);
            return;
        }
        setSearchResults(searchResponse.results!);
    }

    /**
     * Handles the dismissal of the dialog.
     */
    function handleDismiss() {
        setSearchResults([]);
        setSearchText("");
        props.onDidDismiss?.();
    }

    // Render
    return (
        <IonModal
            className="[--height:min(40rem,80vh)] [--width:min(24rem,90vw)]"
            id="search-modal"
            isOpen={props.isOpen}
            onDidDismiss={handleDismiss}
            backdropDismiss={true}
            handle={false} // Hide drag handle for cleaner look
        >
            <IonContent className="flex h-172 flex-col">
                <IonHeader className="h-14">
                    <IonToolbar className="pt-0">
                        <IonSearchbar
                            value={searchText}
                            placeholder="Enter query here..."
                            onIonInput={handleInputChange}
                            debounce={DEBOUNCE_TIME}
                            disabled={false}
                            showClearButton={"always"}
                        />
                        <IonButtons slot="end">
                            <IonButton id="search-modal-close" onClick={handleDismiss}>
                                <IonIcon size="large" icon={close} slot="icon-only" />
                            </IonButton>
                        </IonButtons>
                    </IonToolbar>
                </IonHeader>

                {/* Items List */}
                <div className="h-[calc(100%-var(--spacing)*14)] w-full overflow-y-scroll">
                    <IonList lines="none" className="bg-transparent">
                        {!searchResults && (
                            <div className="flex h-16 items-center pt-4">
                                <IonSpinner className="mx-auto h-12 w-12" name="circular"></IonSpinner>
                            </div>
                        )}
                        {searchResults && searchResults.length === 0 && (
                            <IonText className="block w-full pt-4 text-center">No results</IonText>
                        )}
                        {searchResults &&
                            searchResults.length > 0 &&
                            searchResults.map(({ file, similarity: _similarity }, idx) => {
                                // Create the directory item
                                return (
                                    <div key={file.id} className="flex max-w-full flex-row">
                                        <div className="min-w-0 grow">
                                            <DirectoryItem
                                                ellipsisMenuEnabled={false}
                                                isGridType={false}
                                                oddRow={idx % 2 === 0} // Treat row 0 as the first odd row
                                                itemUUID={file.id}
                                                parent_id={file.parent_id}
                                                name={file.name}
                                                creation_time={file.creation_time}
                                                fullpath={file.fullpath}
                                                type={file.type}
                                                size={file.type === "file" ? file.size : undefined}
                                            />
                                        </div>
                                        <div className="shrink-0">
                                            {/* Go to folder that contains the item */}
                                            <IonButton
                                                className="mr-4"
                                                fill="clear"
                                                onClick={() => {
                                                    router.push(
                                                        `/files/${getParent(file.fullpath)}#${file.id}`,
                                                        "forward",
                                                        "push",
                                                    );
                                                    handleDismiss();
                                                }}
                                            >
                                                <IonIcon className="size-6" icon={openOutline} slot="icon-only" />
                                            </IonButton>
                                        </div>
                                    </div>
                                );
                            })}
                    </IonList>
                </div>
            </IonContent>
        </IonModal>
    );
};

export default SearchDialog;
