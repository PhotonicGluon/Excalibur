import { playwright } from "@vitest/browser-playwright";
import { mergeConfig } from "vite";
import { defineConfig } from "vitest/config";

import { viteConfig } from "./vite.config.ts";

export default mergeConfig(
    viteConfig,
    defineConfig({
        test: {
            globals: true,
            projects: [
                {
                    extends: true,
                    test: {
                        name: "unit",
                        include: ["src/**/*.test.ts"],
                        environment: "node",
                    },
                },
                {
                    extends: true,
                    optimizeDeps: {
                        include: [
                            "@capacitor/privacy-screen",
                            "@ionic/core/components",
                            "immer",
                            "pdfjs-dist/legacy/build/pdf.mjs",
                            "pdfjs-dist/legacy/web/pdf_viewer.mjs",
                            "react-dom/client",
                            "react-router-dom",
                            "semver-parser",
                        ],
                    },
                    test: {
                        name: "component",
                        include: ["src/**/*.test.tsx"],
                        setupFiles: ["./src/test/setup-component.ts"],
                        browser: {
                            enabled: true,
                            headless: true,
                            provider: playwright({
                                // Override timezone to UTC for consistent date testing
                                contextOptions: { timezoneId: "UTC" },
                            }),
                            instances: [{ browser: "chromium" }],
                        },
                    },
                },
            ],
        },
    }),
);
