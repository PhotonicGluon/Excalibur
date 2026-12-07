import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

import PasswordInput from "./PasswordInput";

describe("<PasswordInput />", () => {
    describe("single mode", () => {
        it("renders with a placeholder", async () => {
            await render(<PasswordInput />);
            await expect
                .element(page.getByCss("ion-input input"))
                .toHaveAttribute("placeholder", "My secure password!");
        });

        it("renders with initial value", async () => {
            await render(<PasswordInput value="initial" />);
            await expect.element(page.getByCss("ion-input input")).toHaveValue("initial");
        });

        it("triggers onPasswordChange when password is changed", async () => {
            const PASSWORD = "Password!";

            const onPasswordChange = vi.fn();
            await render(<PasswordInput onPasswordChange={onPasswordChange} />);
            await userEvent.type(page.getByCss("ion-input input"), PASSWORD);

            for (let i = 1; i <= PASSWORD.length; i++) {
                await expect.poll(() => onPasswordChange).toHaveBeenCalledWith(PASSWORD.substring(0, i));
            }
        });
    });

    describe("confirmation mode", () => {
        it("renders two password fields", async () => {
            await render(<PasswordInput confirmation />);
            await expect.poll(() => page.getByCss("ion-input").elements().length).toBe(2);
        });

        it("renders with initial values", async () => {
            await render(<PasswordInput confirmation value="initial" />);
            await expect.element(page.getByCss("ion-input input").nth(0)).toHaveValue("initial");
            await expect.element(page.getByCss("ion-input input").nth(1)).toHaveValue("initial");
        });

        it("warns if passwords do not match", async () => {
            await render(<PasswordInput confirmation />);
            await userEvent.type(page.getByCss("ion-input input").nth(0), "A");
            await userEvent.type(page.getByCss("ion-input input").nth(1), "B");

            await expect.element(page.getByCss("ion-label")).toMatchTextContent("Passwords do not match!");
        });

        it("always triggers onPasswordChange if first password is visible", async () => {
            const PASSWORD = "Password!";

            const onPasswordChange = vi.fn();
            await render(<PasswordInput confirmation onPasswordChange={onPasswordChange} />);
            await page.getByCss("ion-input").nth(0).getByCss("ion-input-password-toggle").click();
            await userEvent.type(page.getByCss("ion-input input").nth(0), PASSWORD);

            for (let i = 1; i <= PASSWORD.length; i++) {
                await expect.poll(() => onPasswordChange).toHaveBeenCalledWith(PASSWORD.substring(0, i));
            }
        });

        it("triggers onPasswordChange only when password matches", async () => {
            const PASSWORD = "Password!";

            const onPasswordChange = vi.fn();
            await render(<PasswordInput confirmation onPasswordChange={onPasswordChange} />);
            await userEvent.type(page.getByCss("ion-input input").nth(0), PASSWORD);
            await userEvent.type(page.getByCss("ion-input input").nth(1), PASSWORD);

            await expect.poll(() => onPasswordChange).toHaveBeenCalledWith(PASSWORD);
            for (let i = 1; i <= PASSWORD.length - 1; i++) {
                expect(onPasswordChange).not.toHaveBeenCalledWith(PASSWORD.substring(0, i));
            }
        });
    });
});
