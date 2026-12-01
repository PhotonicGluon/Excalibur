import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";

import CircularProgressBar from "./CircularProgressBar";

describe("<CircularProgressBar />", () => {
    function renderComponent(element: React.ReactNode) {
        return render(
            <IonApp>
                <div style={{ width: "50px", height: "50px" }}>{element}</div>
            </IonApp>,
        );
    }

    it("should render an IonSpinner when value is null", async () => {
        await renderComponent(<CircularProgressBar value={null} />);

        // Check for the spinner's visibility
        await expect.element(page.getByCss("ion-spinner")).toBeVisible();
        await expect.element(page.getByCss(".CircularProgressbar")).not.toBeInTheDocument();
    });

    it("should render the circular progress bar when a value is provided", async () => {
        await renderComponent(<CircularProgressBar value={0.75} />);

        // Check for the progress bar's visibility
        await expect.element(page.getByCss(".CircularProgressbar")).toBeVisible();
        await expect.element(page.getByCss("ion-spinner")).not.toBeInTheDocument();

        // Check that progress bar has correct aria value
        await expect.element(page.getByCss(".circular-progress-bar")).toHaveAttribute("aria-valuenow", "75");
    });

    it("should render the spinner with a custom colour", async () => {
        await renderComponent(<CircularProgressBar value={null} colour="danger" />);
        await expect.element(page.getByCss("ion-spinner")).toHaveClass("ion-color-danger");
    });

    it("should apply aria label to the progress bar", async () => {
        await renderComponent(<CircularProgressBar value={0.25} ariaLabel="Loading" />);
        await expect.element(page.getByCss(".circular-progress-bar")).toHaveAttribute("aria-label", "Loading");
    });

    it("should apply custom classes to the spinner", async () => {
        // Indeterminate
        const screen = await renderComponent(<CircularProgressBar value={null} className="my-spinner-class" />);
        await expect.element(page.getByCss(".circular-progress-bar")).toHaveClass("my-spinner-class");
        await screen.unmount();

        // Determinate
        await renderComponent(<CircularProgressBar value={0.25} className="my-progress-class" />);
        await expect.element(page.getByCss(".circular-progress-bar")).toHaveClass("my-progress-class");
    });
});
