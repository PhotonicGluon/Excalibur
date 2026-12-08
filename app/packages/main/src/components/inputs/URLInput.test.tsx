import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

import { IonApp } from "@ionic/react";

import URLInput from "./URLInput";

describe("<URLInput />", () => {
    function renderComponent(props = {}) {
        const defaultProps = {
            label: "Test URL",
            ...props,
        };

        return render(
            <IonApp>
                <URLInput id="url-input" {...defaultProps} />
            </IonApp>,
        );
    }

    /**
     * Triggers the blur event on the URL input, which causes validation to occur.
     */
    async function triggerBlur() {
        const nativeInput = page.getByCss("#url-input .native-input");
        await nativeInput.click();
        (nativeInput.element() as HTMLInputElement).blur();
    }

    it("renders with default props", async () => {
        await renderComponent();

        await expect.element(page.getByCss("#url-input")).toBeInTheDocument();
        await expect.element(page.getByCss("#url-input input")).toHaveAttribute("placeholder", "https://example.com");
        await expect.element(page.getByCss("#url-input input")).toHaveAccessibleName("Test URL");
    });

    it("displays error for invalid URL format", async () => {
        await renderComponent();
        await userEvent.type(page.getByCss("#url-input input"), "not-a-url");

        // Trigger blur to validate
        await triggerBlur();

        await expect.element(page.getByCss("#url-input")).not.toHaveClass("ion-valid");
        await expect.element(page.getByCss("#url-input")).toHaveClass("ion-invalid");
        await expect.element(page.getByCss(".error-text")).toBeVisible();
    });

    it("accepts valid URL format", async () => {
        await renderComponent();
        await userEvent.type(page.getByCss("#url-input input"), "https://example.com");

        // Trigger blur to validate
        await triggerBlur();

        await expect.element(page.getByCss("#url-input")).toHaveClass("ion-valid");
        await expect.element(page.getByCss("#url-input")).not.toHaveClass("ion-invalid");
        await expect.element(page.getByCss(".error-text")).not.toBeVisible();
    });

    it("applies custom class name", async () => {
        await renderComponent({ className: "custom-class" });
        await expect.element(page.getByCss("#url-input")).toHaveClass("custom-class");
    });

    it("calls onKeyDown when provided", async () => {
        const handleKeyDown = vi.fn();

        await renderComponent({ onKeyDown: handleKeyDown });
        await userEvent.type(page.getByCss("#url-input input"), "http://example.com");
        await expect.poll(() => handleKeyDown).toHaveBeenCalled();
    });

    it("respects disabled prop", async () => {
        await renderComponent({ disabled: true });
        await expect.element(page.getByCss("#url-input .native-input")).toBeDisabled();
    });
});
