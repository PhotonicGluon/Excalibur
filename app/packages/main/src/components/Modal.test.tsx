import { useState } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp, IonContent } from "@ionic/react";

import Modal from "./Modal";

describe("<Modal />", () => {
    function renderComponent(element: React.ReactNode) {
        return render(
            <IonApp>
                <IonContent>{element}</IonContent>
                <style>
                    {`
                        ion-modal ion-content {
                            min-height: 50vh;
                        }
                    `}
                </style>
            </IonApp>,
        );
    }

    const TestModal = (props: { isShown: boolean; setIsShown: React.Dispatch<React.SetStateAction<boolean>> }) => {
        return (
            <Modal isShown={props.isShown} setIsShown={props.setIsShown} header={<h1 id="header-test">Test Header</h1>}>
                <span id="child-test" style={{ display: "block" }}>
                    Test Child
                </span>
            </Modal>
        );
    };

    it("should render with header and children", async () => {
        await renderComponent(<TestModal isShown={true} setIsShown={() => {}} />);

        await expect.element(page.getByCss("ion-modal")).toBeVisible();
        await expect.element(page.getByCss("#header-test")).toBeVisible();
        await expect.element(page.getByCss("#child-test")).not.toBeInTheDocument();
    });

    it("should toggle expansion when expand button is clicked", async () => {
        await renderComponent(<TestModal isShown={true} setIsShown={() => {}} />);

        // Initially it is semi visible
        await expect.element(page.getByCss("ion-modal")).toBeVisible();
        await expect.element(page.getByCss("#child-test")).not.toBeInTheDocument();

        // Expanding shows the child
        await page.getByCss("ion-button[aria-label='Expand Modal']").click();
        await expect.element(page.getByCss("#child-test")).toBeVisible();

        // Collapsing hides the child
        await page.getByCss("ion-button[aria-label='Collapse Modal']").click(); // It's the same button with a different label
        await expect.element(page.getByCss("#child-test")).not.toBeInTheDocument();
    });

    describe("close button", () => {
        beforeEach(async () => {
            const Wrapper = () => {
                const [shown, setShown] = useState(true);
                return <TestModal isShown={shown} setIsShown={setShown} />;
            };

            await renderComponent(<Wrapper />);

            await expect.element(page.getByCss("ion-modal")).toBeVisible();
        });

        it("should work", async () => {
            await page.getByCss("ion-button[aria-label='Close Modal']").click();
            await expect
                .poll(() =>
                    page
                        .getByCss("ion-modal")
                        .elements()
                        .some((el) => el.checkVisibility()),
                )
                .toBe(false);
        });

        it("should work even when expanded", async () => {
            await page.getByCss("ion-button[aria-label='Expand Modal']").click();
            await page.getByCss("ion-button[aria-label='Close Modal']").click();
            await expect
                .poll(() =>
                    page
                        .getByCss("ion-modal")
                        .elements()
                        .some((el) => el.checkVisibility()),
                )
                .toBe(false);
        });
    });
});
