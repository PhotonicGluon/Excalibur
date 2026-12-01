import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";

import DirectoryBreadcrumbs from "./DirectoryBreadcrumbs";

describe("<DirectoryBreadcrumbs />", () => {
    const breadcrumbs = () => page.getByCss("#directory-breadcrumbs ion-breadcrumb");

    function renderComponent(path = ".") {
        return render(
            <IonApp>
                <DirectoryBreadcrumbs id="directory-breadcrumbs" path={path} />
            </IonApp>,
        );
    }

    it("renders correctly", async () => {
        await renderComponent();

        // Check if main parts are there
        await expect.element(page.getByCss("#directory-breadcrumbs")).toBeInTheDocument();
        await expect.poll(() => breadcrumbs().elements().length).toBe(1);

        // Check if the URL is correct
        await expect.element(breadcrumbs().nth(0)).toHaveAttribute("router-link", "/files/");
    });

    it("renders correctly for path", async () => {
        await renderComponent("some/path");

        // Check if breadcrumbs are there
        await expect.poll(() => breadcrumbs().elements().length).toBe(3);
        await expect.element(breadcrumbs().nth(1)).toMatchTextContent("some");
        await expect.element(breadcrumbs().nth(2)).toMatchTextContent("path");

        // Check if each breadcrumb's URL is correct
        await expect.element(breadcrumbs().nth(0)).toHaveAttribute("router-link", "/files/");
        await expect.element(breadcrumbs().nth(1)).toHaveAttribute("router-link", "/files/some");
        await expect.element(breadcrumbs().nth(2)).toHaveAttribute("router-link", "/files/some/path");
    });
});
