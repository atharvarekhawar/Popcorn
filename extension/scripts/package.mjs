// Zips extension/dist-hosted (npm run build:hosted) for friends (chrome://extensions > Developer mode > Load unpacked).
// Refuses a build that still points at localhost, so a dev build is never shared by mistake.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const extDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(extDir, "..");
const dist = join(extDir, "dist-hosted");
const manifest = JSON.parse(readFileSync(join(dist, "manifest.json"), "utf8"));

const relay = readFileSync(join(dist, "relay.js"), "utf8");
if (relay.includes("localhost")) throw new Error("extension/dist-hosted points at localhost: check VITE_WEB_ORIGIN in .env.hosted");
for (const f of readdirSync(dist, { recursive: true })) {
  if (String(f).endsWith(".pem")) throw new Error(`refusing to package a private key: ${f}`);
}

const out = join(root, `popcorn-extension-${manifest.version}.zip`);
if (existsSync(out)) rmSync(out);
execFileSync("zip", ["-r", "-q", "-X", out, "."], { cwd: dist, stdio: "inherit" });
console.log(`[popcorn] packaged ${out}`);
