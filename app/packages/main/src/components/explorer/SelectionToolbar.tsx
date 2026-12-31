import { IonButton, IonButtons, IonFooter, IonIcon, IonLabel, IonToolbar } from "@ionic/react";
import { close, downloadOutline, moveOutline, trashOutline } from "ionicons/icons";

import { useExplorerContext } from "@components/explorer/context";
import { useSelectionDownload } from "@components/explorer/download";
import { useSelection } from "@components/explorer/selection/context";

const SelectionToolbar: React.FC = () => {
    // Contexts
    const selection = useSelection();
    const explorerContext = useExplorerContext();

    // Hooks
    const downloadSelection = useSelectionDownload();

    const count = selection.ids.size;
    const allSelected = count > 0 && count === selection.items.length;

    // Functions
    function onDownload() {
        const items = selection.items.filter((item) => selection.ids.has(item.id));
        const ids = items.map((item) => item.id);
        /* async */ downloadSelection(items, () => selection.deselect(ids));
    }

    // Rendering
    if (!selection.enabled) {
        return null;
    }

    return (
        <IonFooter id="selection-toolbar">
            <IonToolbar className="flex min-h-16 items-center">
                <IonButtons slot="end">
                    <IonButton
                        id="selection-download"
                        aria-label="Download Selected"
                        title="Download"
                        disabled={count === 0}
                        onClick={onDownload}
                    >
                        <IonIcon slot="icon-only" icon={downloadOutline} />
                    </IonButton>
                    <IonButton
                        id="selection-move"
                        aria-label="Move Selected"
                        title="Move"
                        disabled={count === 0}
                        onClick={() => explorerContext.onMoveMany([...selection.ids])}
                    >
                        <IonIcon slot="icon-only" icon={moveOutline} />
                    </IonButton>
                    <IonButton
                        id="selection-delete"
                        aria-label="Delete Selected"
                        title="Delete"
                        disabled={count === 0}
                        onClick={() => explorerContext.onDeleteMany([...selection.ids])}
                    >
                        <IonIcon slot="icon-only" icon={trashOutline} />
                    </IonButton>
                </IonButtons>
                <IonButtons slot="start">
                    <IonButton id="selection-cancel" aria-label="Cancel selection" onClick={() => selection.exit()}>
                        <IonIcon slot="icon-only" icon={close} />
                    </IonButton>
                </IonButtons>
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                    <IonLabel id="selection-count">{count} selected</IonLabel>
                    <IonButtons>
                        <IonButton
                            id="selection-select-all"
                            disabled={selection.items.length === 0}
                            onClick={() => (allSelected ? selection.clear() : selection.selectAll())}
                        >
                            {allSelected ? "Select none" : "Select all"}
                        </IonButton>
                    </IonButtons>
                </div>
            </IonToolbar>
        </IonFooter>
    );
};

export default SelectionToolbar;
