# Watch party: build plan for Claude Code

App name: **Popcorn 🍿**. Show the popcorn emoji (or a simple original popcorn icon) beside the name in the sidebar header, popup and invite screen, and use it for the extension icon (PNG at 16, 32, 48 and 128 px).

## 0. Instructions for Claude Code

- Build milestone by milestone (section 11). After each one, stop, say how to test it, and wait for my confirmation.
- Verify current SDK and Chrome APIs against official docs before using them. This plan was written in December 2026.
- Never invent keys. Ask me for values and keep them in `.env.local` (git-ignored).
- Do not copy Teleparty's name, logo, icons or assets. Use a similar layout with our own branding.

## 1. Goal and scope

A private Teleparty-style app for friends.

- 3-4 people per room, at most 4 rooms at once
- Desktop Chrome only
- YouTube, Netflix and Amazon Prime Video, all in this version
- Synced play, pause and seek
- Text chat, emoji reactions, nicknames, avatars, typing indicator
- Video and voice with mute and camera toggles
- Invite link, "anyone controls" or "only host controls"
- Each person uses their own streaming account. No bypassing DRM, no capturing or restreaming video
- Cost: $0 within free tiers

## 2. Architecture

| Part        | Tech                                                  | Job                                                |
| ----------- | ----------------------------------------------------- | -------------------------------------------------- |
| Extension   | Manifest V3, TypeScript, Vite                         | Reads and controls the player, injects the sidebar |
| Sidebar app | React, TypeScript, Vite, Firebase Hosting             | All UI, chat, sync logic, video                    |
| Data        | Firebase Realtime Database + Anonymous Auth           | Rooms, playback state, chat, presence              |
| Video       | Daily (`@daily-co/daily-js`, `@daily-co/daily-react`) | Camera and mic                                     |

No Node server is needed. Node is only the build tool.

**Why the sidebar is a hosted web app:** MV3 forbids remotely loaded code, and daily-js loads code from Daily's servers. So the extension never imports Daily or Firebase. It frames the hosted app.

Message path:

```
netflix/youtube/prime page
  main-world script   (Netflix player API)
  content script      (player events, sidebar injection)
      <-> background service worker
      <-> sidebar.html (extension page, relay only)
      <-> iframe: https://PROJECT.web.app (React app), via postMessage
```

## 3. Accounts and keys (manual steps for me)

### 3.1 Tools

1. Install Node.js LTS from https://nodejs.org
2. Install Git and Chrome
3. `npm i -g firebase-tools`, then `firebase login`

### 3.2 Firebase (https://console.firebase.google.com)

1. Create a project. Analytics off. Stay on the free **Spark** plan.
2. Authentication > Sign-in method > enable **Anonymous**.
3. Realtime Database > Create database > nearest region > **locked mode**.
4. Project settings > Your apps > add a **Web** app. Copy the config values:

```
VITE_FB_API_KEY=
VITE_FB_AUTH_DOMAIN=
VITE_FB_DATABASE_URL=
VITE_FB_PROJECT_ID=
VITE_FB_APP_ID=
```

These are public identifiers. Security comes from database rules.

### 3.3 Daily (https://dashboard.daily.co)

1. Sign up and pick a domain name.
2. Create **4 rooms**: `party1` to `party4`. Privacy public, max participants 4, no expiry.
3. Copy the 4 URLs (`https://DOMAIN.daily.co/party1`, ...).
4. No API key is needed. Never put one in frontend code.
5. Free allowance is 10,000 participant-minutes a month. If the dashboard demands a card, know that usage beyond the allowance is billed. Stop and decide before adding one.

### 3.4 Access code and room config

Pick a long random access code (20+ characters). In the Realtime Database console add:

```
config/<ACCESS_CODE>/dailyRooms/party1 = "https://DOMAIN.daily.co/party1"
... through party4
```

Friends enter the code once. Never commit it.

### 3.5 Stable extension ID

Unpacked extension IDs differ between computers unless the manifest has a `key`. Claude Code: generate a key pair, put the public key in `manifest.json`, keep the private key out of git, and compute the ID. Set it as `VITE_EXTENSION_ID` in the web app. If publishing to the Web Store, use the key and ID the store assigns.

## 4. Repo layout

```
popcorn/
  extension/
    manifest.json
    src/background.ts
    src/content/index.ts
    src/content/adapters/{youtube,netflix,prime}.ts
    src/content/netflix-main.ts
    src/sidebar/{sidebar.html,relay.ts}
    src/popup/
  web/src/{components,hooks,lib,styles}
  shared/protocol.ts
  firebase.json
  database.rules.json
  README.md
```

## 5. Extension details

- Permissions: `storage`. Host permissions: `*://*.youtube.com/*`, `*://*.netflix.com/*`, `*://*.primevideo.com/*`, `*://*.amazon.com/*`, `*://*.amazon.in/*`. On Amazon retail domains, activate only on video pages (such as `/gp/video/`).
- `web_accessible_resources`: `sidebar.html`, limited to those sites.
- Content script runs at `document_start` so it can read the invite parameter before the site rewrites the URL.
- `netflix-main.ts` runs with `"world": "MAIN"`.
- Sidebar: fixed right panel, 340px, with the page resized so the video is not covered. Collapsible. Must work in fullscreen (make the page wrapper fullscreen, not only the video).
- Iframes need `allow="camera; microphone; autoplay"` at both levels.
- Keyboard events typed in the sidebar must not trigger player shortcuts.
- Sites are single-page apps: detect URL changes and re-attach to the new `<video>`.
- Keep relay state recoverable, since the service worker can be shut down. Reconnect ports.

### Player adapter interface

```ts
interface PlayerAdapter {
  getState(): { playing: boolean; position: number; videoId: string };
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  onChange(
    cb: (e: "play" | "pause" | "seek" | "buffering" | "videochange") => void,
  ): () => void;
}
```

- YouTube: use the `<video>` element.
- Netflix: never set `video.currentTime`. In the main world use `netflix.appContext.state.playerApp.getAPI().videoPlayer`, then the player for the active session ID. Its times are in milliseconds. This API is undocumented, so guard it and show a clear error if it is missing.
- Prime Video (verify all of this on the live site, as it is undocumented):
  - The page can hold several `<video>` elements (trailers, previews). Pick the visible one playing the main title, and re-check when the player opens or closes.
  - The URL may not change when playback starts. Read the title ID from the page, and ask guests to press play if the player is not open.
  - `video.currentTime` may not match the on-screen timestamp, and can differ between viewers. Find a reliable offset before syncing, and test with two accounts.
  - Ads can appear inside the stream. Detect them, pause syncing for that viewer and resync afterwards.
  - Catalogues differ by country and account. Show a clear message if a guest cannot play the title.

## 6. Messaging and security

- Define every message as a TypeScript union in `shared/protocol.ts`.
- The web app accepts messages only from `chrome-extension://VITE_EXTENSION_ID`, and `sidebar.html` only from the hosted app's origin. Never use `*` as the target origin.
- Validate message shape and ranges.
- Render chat as text only. No `dangerouslySetInnerHTML`.

## 7. Data model

```
config/{accessCode}/dailyRooms/{slotId}: url
slots/{accessCode}/{slotId}: { roomCode, lastSeen }
rooms/{roomCode}/
  meta:     { hostUid, service, videoId, controlMode, slotId, dailyUrl, createdAt }
  state:    { playing, position, updatedAt, byUid, seq }
  members/{uid}:  { name, avatar, joinedAt, buffering, inCall }
  messages/{id}:  { uid, name, avatar, type: "text"|"system"|"reaction", text, at }
  typing/{uid}:   true
```

- `roomCode`: 16+ random characters from `crypto.getRandomValues`.
- Creating a party: claim a free slot with a transaction. A slot is free if empty or `lastSeen` is older than 2 minutes. Occupied rooms refresh it every 30 s. If all 4 are busy, say so.
- Joining: refuse a 5th member.
- Use `onDisconnect()` to remove members and typing flags.

### Database rules (starting point; test in the emulator)

```json
{
  "rules": {
    ".read": false,
    ".write": false,
    "config": { "$code": { ".read": "auth != null" } },
    "slots": {
      "$code": {
        ".read": "auth != null && root.child('config').child($code).exists()",
        ".write": "auth != null && root.child('config').child($code).exists()"
      }
    },
    "rooms": {
      "$room": {
        ".read": "auth != null",
        "meta": {
          ".write": "auth != null && (!data.exists() || data.child('hostUid').val() === auth.uid)"
        },
        "state": {
          ".write": "auth != null && root.child('rooms').child($room).child('members').child(auth.uid).exists() && (root.child('rooms').child($room).child('meta/controlMode').val() !== 'host' || root.child('rooms').child($room).child('meta/hostUid').val() === auth.uid)"
        },
        "members": { "$uid": { ".write": "auth.uid === $uid" } },
        "typing": { "$uid": { ".write": "auth.uid === $uid" } },
        "messages": {
          "$id": {
            ".write": "!data.exists() && root.child('rooms').child($room).child('members').child(auth.uid).exists()",
            ".validate": "newData.child('uid').val() === auth.uid && newData.child('text').isString() && newData.child('text').val().length <= 500"
          }
        }
      }
    }
  }
}
```

## 8. Sync algorithm

1. A local user action writes `state` with `serverTimestamp()` and an incremented `seq`.
2. Others compute the target: `position + (serverNow - updatedAt)` if playing, else `position`. Get `serverNow` from `.info/serverTimeOffset`.
3. Seek only if drift exceeds 1 s. Check drift every 5 s.
4. Suppress echo: ignore player events caused by applying remote state.
5. Newer `seq` wins. Debounce seeks by 250 ms.
6. A late joiner applies the current state after the player is ready.
7. If someone buffers for over 2 s, pause everyone and show who, then resume.
8. Do not broadcast events during ads.
9. If autoplay is blocked, show a "Click to sync" button.

### Extra features

- **Auto-lower movie:** when a remote participant speaks, fade this viewer's movie to 30% of its current level, and restore it 1 s after speech stops. A clearly labelled "Lower movie when friends talk" switch sits at the top of the sidebar, under the header, always visible while in the call. Each person sets it for themselves; it is saved locally, never synced, and off by default. Ignore very brief noises, and never overwrite a volume the user changed meanwhile. Add `setVolume`/`getVolume` to each PlayerAdapter (on Netflix use its player API). Volume changes are never synced.
- **Ready check:** anyone allowed to control can start it. Everyone taps "Ready" once their player has loaded. When all are ready, show a 3-2-1 countdown timed from server time, then play. It can be cancelled, and members who leave are dropped. Store it at `rooms/{roomCode}/ready`.
- **Sync me:** a button that moves only this viewer to the shared position and play state. It writes nothing to the room.
- **Break:** a "Take a break" button pauses for everyone and posts "NAME is taking a break". "I'm back" posts a message but does not auto-play. It pauses even in host-only mode, so store it at `rooms/{roomCode}/breaks/{uid}`, which each member can write, and have every client pause while any entry exists.

Add database rules for `ready` and `breaks` (members only; each user writes only their own entry), and remove a user's entries with `onDisconnect()`.

## 9. Invite and join flow

1. On a video page, click the extension icon > "Start party". First run asks for name, avatar and access code.
2. Copy link: the video URL plus `?popcorn=ROOMCODE`.
3. A friend with the extension opens it, picks a name, and joins. The code gives access to that room. The access code is only needed to **create** a party. The host copies the slot’s Daily URL into `meta.dailyUrl`, which guests read.
4. Video is off until the person clicks "Join call". Camera and mic start only on that click.

## 10. UI spec

Familiar watch-party layout: video on the left, dark chat panel on the right.

```
+----------------------------+------------------+
|                            | name   invite  x |
|                            | [cam][cam]       |
|        video player        | [cam][cam]       |
|                            | messages         |
|                            | reactions        |
|                            | [type a message] |
+----------------------------+------------------+
```

- Colors: panel `#17161C`, raised `#23212B`, text `#F2F0F7`, muted `#9C98AB`, accent `#7C5CFF`, danger `#E5484D`.
- Font: system UI stack. 14px messages, 12px timestamps.
- Video: 2x2 grid, mirrored self view, mute and camera buttons, speaking outline, initials when camera is off.
- Chat: group consecutive messages, system lines ("Asha paused at 12:04"), auto-scroll unless the user scrolled up, unread badge when collapsed.
- Volume: a "Friends" slider (0-100%) for all voices, plus a per-person slider on each video tile. It changes only that viewer's playback of the call, not the movie volume. Remember the setting locally. Play each remote participant through its own `<audio>` element so volumes can differ.
- Reactions float up briefly. Respect reduced motion.
- States to design: loading, room full, all rooms busy, permission denied (with how to fix), disconnected, unsupported page.
- Visible focus, labelled buttons, readable contrast.

## 11. Milestones

0. **Spike, do this first.** Inject the nested iframe on Netflix, YouTube and Prime Video, join a Daily room, and confirm camera and mic work. If the page blocks it, open `sidebar.html` in a separate popup window with `chrome.windows.create` for the call (keeping chat and sync in the panel), and tell me.
1. YouTube adapter and messaging, tested with logs.
2. Firebase auth, rooms, invite link, sync. Test with two Chrome profiles.
3. Chat, presence, typing, reactions.
4. Video call.
5. Netflix adapter.
6. Prime Video adapter.
7. Extra features: Sync me, ready check, break, auto-lower movie.
8. UI polish and error states.
9. Deploy and package.

## 12. Testing

- Use two Chrome profiles, then two computers on different networks.
- Cases: play, pause, seek, late join, refresh, next episode, host leaves, 5th person, 5th room, denied camera, network drop, fullscreen.
- Unit test drift math and slot claiming. Test rules with the Firebase emulator.

## 13. Deploy and share

1. `firebase init` (Hosting and Database, public dir `web/dist`, single-page app yes).
2. `npm run build`, then `firebase deploy`.
3. Build the extension. Test through `chrome://extensions` > Developer mode > Load unpacked > `extension/dist`.
4. Share a zip of `dist`. Friends unzip and load it the same way.
5. Optional: Chrome Web Store ($5 once), https://chrome.google.com/webstore/devconsole. Visibility **Unlisted**. Provide icons, screenshots, a privacy policy and permission justifications. Review can take days and is not guaranteed.

## 14. Known limits

- Netflix or Prime Video updates can break their adapters.
- Anyone who gets an invite link can join that room, and Daily room URLs are reused. Fine for friends. Delete and recreate Daily rooms if a URL leaks.
- Use headphones to avoid echo.
