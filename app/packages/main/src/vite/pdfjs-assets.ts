import fs from "fs";
import { createRequire } from "module";
import path from "path";
import { PluginOption } from "vite";

/** Where the files are served from, relative to the app's base URL */
const PUBLIC_DIR = "pdfjs";

/** Asset folders of `pdfjs-dist` whose files pdf.js needs at runtime */
const ASSET_DIRS = ["cmaps", "standard_fonts", "wasm", "iccs"];

/** Regex of excluded assets from pdf.js */
const EXCLUDED = /^quickjs-eval/; // These are only needed to run the scripts embedded in PDFs

/**
 * Makes the runtime data of pdf.js available under {@link PUBLIC_DIR}.
 */
export function pdfjsAssets(): PluginOption {
    const require = createRequire(import.meta.url);
    const root = path.dirname(require.resolve("pdfjs-dist/package.json"));

    const assets = new Map<string, string>(); // Map of served file to the path of the file on disk
    for (const dir of ASSET_DIRS) {
        for (const name of fs.readdirSync(path.join(root, dir))) {
            if (!EXCLUDED.test(name)) {
                assets.set(`${PUBLIC_DIR}/${dir}/${name}`, path.join(root, dir, name));
            }
        }
    }

    return {
        name: "pdfjs-assets",
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                const file = assets.get((req.url ?? "").split("?")[0].slice(1));
                if (!file) {
                    next();
                    return;
                }

                const type = file.endsWith(".wasm")
                    ? "application/wasm"
                    : file.endsWith(".js")
                      ? "text/javascript"
                      : "application/octet-stream";
                res.setHeader("Content-Type", type);
                fs.createReadStream(file).pipe(res);
            });
        },
        generateBundle() {
            for (const [fileName, file] of assets) {
                this.emitFile({ type: "asset", fileName, source: fs.readFileSync(file) });
            }
        },
    };
}
