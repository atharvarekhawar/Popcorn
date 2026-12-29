// Builds each extension entry as a self-contained IIFE (content scripts can't be ES modules),
// then copies manifest + HTML. Reads VITE_WEB_ORIGIN from the repo-root .env.local.
import { build, loadEnv } from "vite";
import { copyFileSync, mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const extDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(extDir, "..");
const dist = join(extDir, "dist");
const watch = process.argv.includes("--watch");
const mode = watch ? "development" : "production";

const env = loadEnv(mode, root, "VITE_");
const webOrigin = (env.VITE_WEB_ORIGIN || "http://localhost:5173").replace(/\/$/, "");
if (!/^https?:\/\/[^/]+$/.test(webOrigin)) throw new Error(`VITE_WEB_ORIGIN must be an origin, got ${webOrigin}`);
console.log(`[popcorn] web origin: ${webOrigin}`);

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const entries = {
  background: "src/background.ts",
  content: "src/content/index.ts",
  "netflix-main": "src/content/netflix-main.ts",
  relay: "src/sidebar/relay.ts",
  popup: "src/popup/popup.ts",
};

for (const [name, entry] of Object.entries(entries)) {
  await build({
    configFile: false,
    root: extDir,
    mode,
    publicDir: name === "background" ? join(extDir, "public") : false,
    logLevel: "warn",
    define: { __WEB_ORIGIN__: JSON.stringify(webOrigin) },
    build: {
      outDir: dist,
      emptyOutDir: false,
      sourcemap: watch ? "inline" : false,
      minify: !watch,
      target: "chrome116",
      lib: { entry: join(extDir, entry), formats: ["iife"], name: `popcorn_${name.replace(/-/g, "_")}`, fileName: () => `${name}.js` },
      watch: watch ? {} : null,
    },
  });
}

const copy = (from, to) => copyFileSync(join(extDir, from), join(dist, to));
copy("src/sidebar/sidebar.html", "sidebar.html");
copy("src/popup/popup.html", "popup.html");
copy("src/popup/popup.css", "popup.css");
const manifest = JSON.parse(readFileSync(join(extDir, "manifest.json"), "utf8"));
writeFileSync(join(dist, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`[popcorn] extension built to ${dist}${watch ? " (watching TS; re-run for HTML/manifest changes)" : ""}`);
