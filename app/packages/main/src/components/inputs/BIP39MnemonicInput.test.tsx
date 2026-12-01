import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

import BIP39MnemonicInput from "./BIP39MnemonicInput";

describe("<BIP39MnemonicInput />", () => {
    const MNEMONIC_VALID = "vessel ladder alter error federal sibling chat ability sun glass valve picture".split(" ");
    const MNEMONIC_INVALID = "vessel ladder alter error federal sibling chat ability sun glass valve all".split(" ");

    const inputs = () => page.getByCss("input");

    it("renders the correct number of inputs and the confirm button", async () => {
        await render(<BIP39MnemonicInput numWords={12} maxSuggestions={5} onEntropy={() => {}} onError={() => {}} />);

        await expect.poll(() => inputs().elements().length).toBe(12);
        await expect.element(page.getByText("Confirm")).toBeVisible();
    });

    it("displays the initial words when provided", async () => {
        await render(
            <BIP39MnemonicInput
                numWords={12}
                initialWords={MNEMONIC_VALID}
                maxSuggestions={5}
                onEntropy={() => {}}
                onError={() => {}}
            />,
        );

        for (let i = 0; i < MNEMONIC_VALID.length; i++) {
            await expect.element(inputs().nth(i)).toHaveValue(MNEMONIC_VALID[i]);
        }
    });

    it("handles disabled property", async () => {
        await render(
            <BIP39MnemonicInput numWords={12} maxSuggestions={5} onEntropy={() => {}} onError={() => {}} disabled />,
        );

        await expect.poll(() => inputs().elements().length).toBe(12);
        for (const input of inputs().elements()) {
            expect(input).toBeDisabled();
        }
        await expect.element(page.getByText("Confirm")).not.toBeInTheDocument();
    });

    it("allows the user to input words", async () => {
        await render(<BIP39MnemonicInput numWords={12} maxSuggestions={5} onEntropy={() => {}} onError={() => {}} />);

        for (let i = 0; i < MNEMONIC_VALID.length; i++) {
            await userEvent.type(inputs().nth(i), MNEMONIC_VALID[i]);
        }

        for (let i = 0; i < MNEMONIC_VALID.length; i++) {
            await expect.element(inputs().nth(i)).toHaveValue(MNEMONIC_VALID[i]);
        }
    });

    it("calls onEntropy with the generated entropy for a valid mnemonic", async () => {
        const onEntropy = vi.fn();
        await render(
            <BIP39MnemonicInput
                numWords={12}
                maxSuggestions={5}
                onEntropy={onEntropy}
                onError={() => {}}
                initialWords={MNEMONIC_VALID}
            />,
        );

        await page.getByText("Confirm").click();

        await expect.poll(() => onEntropy).toHaveBeenCalledOnce();
    });

    it("calls onError when not all words are filled in", async () => {
        const onError = vi.fn();
        await render(
            <BIP39MnemonicInput
                numWords={12}
                maxSuggestions={5}
                onEntropy={() => {}}
                onError={onError}
                initialWords={[...MNEMONIC_VALID.slice(0, 11), ""]} // Last word is empty
            />,
        );

        await page.getByText("Confirm").click();

        await expect
            .poll(() => onError)
            .toHaveBeenCalledWith(expect.objectContaining({ message: "All words must be present" }));
    });

    it("calls onError for a mnemonic with an invalid checksum", async () => {
        const onError = vi.fn();
        await render(
            <BIP39MnemonicInput
                numWords={12}
                maxSuggestions={5}
                onEntropy={() => {}}
                onError={onError}
                initialWords={MNEMONIC_INVALID}
            />,
        );

        await page.getByText("Confirm").click();

        await expect
            .poll(() => onError)
            .toHaveBeenCalledWith(expect.objectContaining({ message: "Invalid checksum for mnemonic" }));
    });
});
