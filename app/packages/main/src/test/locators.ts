import { type Locator, locators } from "vitest/browser";

declare module "vitest/browser" {
    interface LocatorSelectors {
        /**
         * Creates a locator that matches elements using a CSS selector. Open shadow roots are
         * pierced, so this also works for elements inside Ionic components.
         *
         * @param selector the CSS selector to match
         */
        getByCss(selector: string): Locator;
    }
}

locators.extend({
    getByCss(selector: string) {
        return `css=${selector}`;
    },
});
