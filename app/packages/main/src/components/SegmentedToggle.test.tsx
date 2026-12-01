import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";

import SegmentedToggle from "./SegmentedToggle";

type MyTestType = "alpha" | "bravo";

describe("<SegmentedToggle />", () => {
    function renderComponent(
        props: Partial<{
            defaultValue: MyTestType;
            onChange: (value: MyTestType) => void;
        }> = {
            defaultValue: "alpha",
            onChange: (_) => {},
        },
    ) {
        return render(
            <IonApp>
                <SegmentedToggle<MyTestType>
                    values={["alpha", "bravo"]}
                    displayNodes={[<span>1</span>, <span>2</span>]}
                    defaultValue={props.defaultValue!}
                    onChange={props.onChange!}
                />
            </IonApp>,
        );
    }

    it("renders correctly", async () => {
        await renderComponent();

        await expect.poll(() => page.getByCss("button").elements().length).toBe(2);
        await expect.element(page.getByCss("button").first()).toHaveAttribute("aria-selected", "true"); // First should be selected by default
        await expect.element(page.getByCss("button").last()).toHaveAttribute("aria-selected", "false"); // Second should not be selected by default
    });

    it("renders with default value", async () => {
        await renderComponent({ defaultValue: "bravo" });

        await expect.poll(() => page.getByCss("button").elements().length).toBe(2);
        await expect.element(page.getByCss("button").first()).toHaveAttribute("aria-selected", "false"); // First should not be selected
        await expect.element(page.getByCss("button").last()).toHaveAttribute("aria-selected", "true"); // Second should be selected by default
    });

    it("calls onChange when value is changed", async () => {
        const onChange = vi.fn();
        await renderComponent({ onChange });

        await page.getByCss("button").first().click();
        await expect.element(page.getByCss("button").first()).toHaveAttribute("aria-selected", "true");
        await expect.element(page.getByCss("button").last()).toHaveAttribute("aria-selected", "false");
        await expect.poll(() => onChange).toHaveBeenCalledWith("alpha");

        await page.getByCss("button").last().click();
        await expect.element(page.getByCss("button").first()).toHaveAttribute("aria-selected", "false");
        await expect.element(page.getByCss("button").last()).toHaveAttribute("aria-selected", "true");
        await expect.poll(() => onChange).toHaveBeenCalledWith("bravo");
    });
});
