import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

import BIP39WordInput, { DEBOUNCE_TIME, LOSS_FOCUS_CLEAR_DELAY } from "./BIP39WordInput";

describe("<BIP39WordInput />", () => {
    const searchbarInput = () => page.getByCss("ion-searchbar input");

    /**
     * Installs fake timers. Only the timer functions and `Date` are faked, so that Ionic's
     * animations (which use `requestAnimationFrame`) continue to work.
     */
    function useFakeTimers() {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    }

    /**
     * Removes focus from the searchbar's input.
     */
    function blurInput() {
        (searchbarInput().element() as HTMLInputElement).blur();
    }

    afterEach(() => {
        vi.useRealTimers();
    });

    it("renders with a placeholder", async () => {
        await render(<BIP39WordInput maxSuggestions={5} onWordSelected={() => {}} placeholder="Enter a word" />);
        await expect.element(page.getByCss("ion-searchbar")).toHaveAttribute("placeholder", "Enter a word");
    });

    it("renders with a value", async () => {
        await render(
            <BIP39WordInput maxSuggestions={5} onWordSelected={() => {}} placeholder="Enter a word" value="test" />,
        );
        await expect.element(searchbarInput()).toHaveValue("test");
        await expect.element(page.getByCss("button[aria-label='reset']")).toBeVisible();
    });

    it("handles disabled property", async () => {
        await render(
            <BIP39WordInput
                maxSuggestions={5}
                onWordSelected={() => {}}
                placeholder="Enter a word"
                value="test"
                disabled
            />,
        );
        await expect.element(searchbarInput()).toBeDisabled();
        await expect.element(page.getByCss("button[aria-label='reset']")).not.toBeVisible();
    });

    it("shows suggestions as the user types", async () => {
        await render(<BIP39WordInput maxSuggestions={5} onWordSelected={() => {}} />);
        await userEvent.type(searchbarInput(), "acc");
        await expect.element(page.getByCss("ion-list")).toBeVisible();
        await expect.poll(() => page.getByCss("ion-item").elements().length).toBe(4);
        await expect.element(page.getByCss("ion-item").first()).toMatchTextContent("access");
    });

    it("waits for the debounce time before showing suggestions", async () => {
        useFakeTimers();
        await render(<BIP39WordInput maxSuggestions={5} onWordSelected={() => {}} />);
        await userEvent.type(searchbarInput(), "p");
        await expect.element(page.getByCss("ion-list")).not.toBeInTheDocument();
        vi.advanceTimersByTime(DEBOUNCE_TIME);
        await expect.element(page.getByCss("ion-list")).toBeVisible();
    });

    it("limits the number of suggestions based on maxSuggestions prop", async () => {
        await render(<BIP39WordInput maxSuggestions={2} onWordSelected={() => {}} />);
        await userEvent.type(searchbarInput(), "p");
        await expect.element(page.getByCss("ion-list")).toBeVisible();
        await expect.poll(() => page.getByCss("ion-item").elements().length).toBe(2);
    });

    it("calls onWordSelected with the selected word when a suggestion is clicked", async () => {
        const onWordSelected = vi.fn();
        await render(<BIP39WordInput maxSuggestions={5} onWordSelected={onWordSelected} />);
        await userEvent.type(searchbarInput(), "ban");
        await page.getByCss("ion-item").filter({ hasText: "banana" }).click();
        await expect.poll(() => onWordSelected).toHaveBeenCalledWith("banana");
    });

    it("hides suggestions after a word is selected", async () => {
        await render(<BIP39WordInput maxSuggestions={5} onWordSelected={() => {}} />);
        await userEvent.type(searchbarInput(), "ban");
        await page.getByCss("ion-item").filter({ hasText: "banana" }).click();
        await expect.element(page.getByCss("ion-list")).not.toBeInTheDocument();
    });

    it("clears suggestions and calls onWordSelected with null when input is cleared", async () => {
        const onWordSelected = vi.fn();
        await render(<BIP39WordInput maxSuggestions={5} onWordSelected={onWordSelected} />);
        await userEvent.type(searchbarInput(), "gra");
        await expect.element(page.getByCss("ion-list")).toBeVisible();
        await searchbarInput().clear();
        await expect.poll(() => onWordSelected).toHaveBeenCalledWith(null);
        await expect.element(page.getByCss("ion-list")).not.toBeInTheDocument();
    });

    it('shows "No Matches" when there are no suggestions', async () => {
        await render(<BIP39WordInput maxSuggestions={5} onWordSelected={() => {}} />);
        await userEvent.type(searchbarInput(), "xyz");
        await expect.element(page.getByCss("ion-list")).toBeVisible();
        await expect.element(page.getByCss("ion-item")).toMatchTextContent("No Matches");
    });

    it("keeps the input value if a suggestion was selected", async () => {
        await render(<BIP39WordInput maxSuggestions={5} onWordSelected={() => {}} />);
        await userEvent.type(searchbarInput(), "ora");
        await page.getByCss("ion-item").filter({ hasText: "orange" }).click();
        await expect.element(searchbarInput()).toHaveValue("orange");
    });

    it("clears the input value if text is not a valid word", async () => {
        useFakeTimers();
        const onWordSelected = vi.fn();
        await render(<BIP39WordInput maxSuggestions={5} onWordSelected={onWordSelected} />);
        await userEvent.type(searchbarInput(), "xyz");
        vi.advanceTimersByTime(DEBOUNCE_TIME);
        blurInput();
        await expect.element(searchbarInput()).toHaveValue("");
        await expect.poll(() => onWordSelected).toHaveBeenCalledWith(null);
    });

    it("keeps the input value if text is a valid word even if no suggestion was clicked", async () => {
        useFakeTimers();
        const onWordSelected = vi.fn();
        await render(<BIP39WordInput maxSuggestions={3} onWordSelected={onWordSelected} />);
        await userEvent.type(searchbarInput(), "grape");
        vi.advanceTimersByTime(DEBOUNCE_TIME);
        blurInput();
        vi.advanceTimersByTime(LOSS_FOCUS_CLEAR_DELAY);
        await expect.element(searchbarInput()).toHaveValue("grape");
        await expect.poll(() => onWordSelected).toHaveBeenCalledWith("grape");
    });

    it("hides the suggestions list after a delay", async () => {
        useFakeTimers();
        await render(<BIP39WordInput maxSuggestions={5} onWordSelected={() => {}} />);
        await userEvent.type(searchbarInput(), "pin");
        vi.advanceTimersByTime(DEBOUNCE_TIME);
        await expect.element(page.getByCss("ion-list")).toBeVisible();
        blurInput();
        await expect.element(page.getByCss("ion-list")).toBeVisible();
        vi.advanceTimersByTime(LOSS_FOCUS_CLEAR_DELAY);
        await expect.element(page.getByCss("ion-list")).not.toBeInTheDocument();
    });
});
