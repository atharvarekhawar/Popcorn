# Popcorn 🍿

Private watch parties for friends on YouTube, Netflix and Prime Video: synced playback, chat and a video call.
See [plan.md](plan.md) for the full design.

## Layout

```
extension/   Chrome MV3 extension (TypeScript, built with Vite as IIFE bundles)
web/         Sidebar web app (React + Tailwind), framed by the extension; later hosted on Firebase
shared/      protocol.ts: every cross-boundary message type + validators
keys/        popcorn.pem: extension private key (git-ignored; keep a backup, it fixes the extension ID)
```

## Setup

```sh
npm install
npm run ext:key        # once: creates keys/popcorn.pem, writes manifest "key", sets VITE_EXTENSION_ID in .env.local
```

`.env.local` (repo root, git-ignored) holds all config. See `.env.example`.

## Dev loop

```sh
npm run dev:web        # web app on http://localhost:5173
npm run build:ext      # or: npm run watch:ext
```

Then go to `chrome://extensions`, turn on Developer mode, click **Load unpacked** and pick `extension/dist`.
The extension ID should match `VITE_EXTENSION_ID`. After rebuilding, click reload on the extension card and refresh the video tab.

## Tests

```sh
npm test               # unit tests (vitest)
npm run typecheck
```
