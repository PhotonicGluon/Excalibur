import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp, IonLabel, IonList, IonText } from "@ionic/react";

import SettingsItem from "./SettingsItem";

describe("<SettingsItem />", () => {
    function renderComponent(props: { label: React.ReactNode; input: React.ReactNode }) {
        return render(
            <IonApp>
                <IonList>
                    <SettingsItem id="settings-item" {...props} />
                </IonList>
            </IonApp>,
        );
    }

    it("renders correctly using text", async () => {
        await renderComponent({ label: "Test Label", input: "Test Input" });
        await expect.element(page.getByCss("#settings-item")).toBeInTheDocument();
    });

    it("renders correctly using nodes", async () => {
        await renderComponent({ label: <IonLabel>Test Label</IonLabel>, input: <IonText>Test Input</IonText> });
        await expect.element(page.getByCss("#settings-item")).toBeInTheDocument();
        await expect.element(page.getByCss("ion-label")).toBeInTheDocument();
        await expect.element(page.getByCss("ion-label")).toHaveTextContent("Test Label");
        await expect.element(page.getByCss("ion-text")).toBeInTheDocument();
        await expect.element(page.getByCss("ion-text")).toHaveTextContent("Test Input");
    });
});
