// Generates a stable extension key pair (once), writes the public key into manifest.json,
// prints the extension ID and stores it in web/.env.local as VITE_EXTENSION_ID.
// The private key stays in keys/popcorn.pem (git-ignored). Keep it safe: it defines the extension ID.
import { generateKeyPairSync, createPublicKey, createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const pemPath = join(root, "keys", "popcorn.pem");
const manifestPath = join(root, "extension", "manifest.json");
const envPath = join(root, ".env.local");

let privatePem;
if (existsSync(pemPath)) {
  privatePem = readFileSync(pemPath, "utf8");
  console.log("Using existing", pemPath);
} else {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  privatePem = privateKey.export({ type: "pkcs8", format: "pem" });
  writeFileSync(pemPath, privatePem, { mode: 0o600 });
  console.log("Created", pemPath);
}

const der = createPublicKey(privatePem).export({ type: "spki", format: "der" });
const key = der.toString("base64");
const id = [...createHash("sha256").update(der).digest("hex").slice(0, 32)]
  .map((c) => String.fromCharCode("a".charCodeAt(0) + parseInt(c, 16)))
  .join("");

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
manifest.key = key;
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

let env = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
env = env.match(/^VITE_EXTENSION_ID=.*$/m)
  ? env.replace(/^VITE_EXTENSION_ID=.*$/m, `VITE_EXTENSION_ID=${id}`)
  : env + (env && !env.endsWith("\n") ? "\n" : "") + `VITE_EXTENSION_ID=${id}\n`;
writeFileSync(envPath, env);

console.log("Extension ID:", id);
