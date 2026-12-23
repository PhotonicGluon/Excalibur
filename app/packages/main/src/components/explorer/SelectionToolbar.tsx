import { IonButton, IonButtons, IonFooter, IonIcon, IonLabel, IonToolbar } from "@ionic/react";
import { close, moveOutline, trashOutline } from "ionicons/icons";

import { useExplorerContext } from "@components/explorer/context";
import { useSelection } from "@components/explorer/selection/context";

interface ContainerProps {
    isJobsDialogOpen: boolean;
}

const SelectionToolbar: React.FC<ContainerProps> = (props) => {
    // Contexts
    const selection = useSelection();
    const explorerContext = useExplorerContext();

    // Render
    if (!selection.enabled) {
        return null;
    }

    const count = selection.ids.size;
    const allSelected = count > 0 && count === selection.items.length;

    return (
        <IonFooter id="selection-toolbar" className={props.isJobsDialogOpen ? "mb-16" : ""}>
            <IonToolbar>
                <IonButtons slot="end">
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
