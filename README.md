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

## Firebase

The Firebase CLI is a dev dependency, so use it through `npx`:

```sh
npx firebase login
npx firebase use --add          # pick your project; writes .firebaserc
npx firebase deploy --only database   # publish database.rules.json
```

Room config lives in the database (never in git): `config/<ACCESS_CODE>/dailyRooms/party1..party4 = "https://DOMAIN.daily.co/partyN"`.

## Tests

```sh
npm test               # unit tests (vitest): protocol, sync engine
npm run test:rules     # room code + database.rules.json against the Firebase emulators (needs Java)
npm run typecheck
```

## Deploy (web app on Firebase Hosting)

```
npm run deploy      # builds with .env.hosted, then: firebase deploy --only hosting,database
```

- The web app goes to `https://popcorn-e6097.web.app` (set in `.env.hosted`). It holds no secrets: the Firebase web config is public by design, the database rules do the protecting, and the access code is only ever typed by you.
- Hosted builds go to `extension/dist-hosted`; your dev build in `extension/dist` keeps pointing at `localhost:5173`.

## Share the extension with friends

```
npm run package     # -> popcorn-extension-<version>.zip (refuses a localhost build or a .pem)
```

Send the zip. Each friend:

1. Unzips it to a folder they'll keep (Chrome loads it from there; don't delete it).
2. Opens `chrome://extensions`, turns on **Developer mode** (top right), clicks **Load unpacked**, and picks the unzipped folder.
3. Pins 🍿 from the puzzle-piece menu, then opens your invite link. They only need a name and avatar; the access code is only for starting parties.

Updates: send a new zip; they replace the folder's contents and click ↻ on the Popcorn card.

Everyone gets the same extension ID (from the `key` in the manifest), which the web app checks. The dev and hosted builds share that ID, so one Chrome profile can only have one of them loaded at a time.
