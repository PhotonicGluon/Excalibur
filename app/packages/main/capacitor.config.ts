import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
    appId: "dev.photonic.excalibur",
    appName: "Excalibur",
    webDir: "dist",
    android: {
        path: "../android",
    },
    server: {
        androidScheme: "http",
    },
    plugins: {
        Keyboard: {
            resizeOnFullScreen: false,
        },
        SystemBars: {
            insetsHandling: "disable",
        },
    },
};

export default config;
