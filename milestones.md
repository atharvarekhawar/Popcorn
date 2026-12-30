# Popcorn 🍿 milestones

Progress tracker for the build plan in [plan.md](plan.md) (section 11). Each milestone ends with a manual test and sign-off before the next one starts.

| #   | Milestone                                       | Status                                    |
| --- | ----------------------------------------------- | ----------------------------------------- |
| 0   | Spike: nested iframe + Daily camera/mic         | ✅ Done (Netflix call not yet tested)     |
| 1   | YouTube adapter and messaging                   | ✅ Done                                   |
| 2   | Firebase auth, rooms, invite link, sync         | ✅ Done                                   |
| 3   | Chat, presence, typing, reactions               | 🧪 Built, ready to test                   |
| 4   | Video call                                      | ⬜ Not started                            |
| 5   | Netflix adapter                                 | ⬜ Not started                            |
| 6   | Prime Video adapter                             | ⬜ Not started                            |
| 7   | Extras: Sync me, ready check, break, auto-lower | ⬜ Not started                            |
| 8   | UI polish and error states                      | ⬜ Not started                            |
| 9   | Deploy and package                              | ⬜ Not started                            |

---

## 0. Spike ✅

**Goal:** prove the hosted web app can run a Daily call inside the sidebar on each streaming site.

**Built**
- MV3 extension: content script injects a 340px right panel (shadow DOM, collapsible), which frames `sidebar.html`, which frames the web app. `allow="camera; microphone; autoplay"` at both levels.
- Background worker pairs the page's port with the sidebar's port by a random channel ID; both reconnect if the worker restarts.
- Web app spike: join a Daily room by URL, 2x2 tiles, mute/camera/leave, diagnostics log.
- Fallback: "Open in window" opens the call in a popup window via `chrome.windows.create`.
- Stable extension ID from a generated key (`npm run ext:key`), original popcorn icons (`npm run icons`).

**Result:** camera and mic work in the panel on YouTube and Prime Video. Netflix still to check.

## 1. YouTube adapter and messaging ✅

**Goal:** read and control the YouTube player, and move events/commands reliably between page and sidebar.

**Built**
- `PlayerAdapter` interface; YouTube adapter on the main `<video>`: play, pause, seek, buffering, ads, video changes, volume.
- All messages typed and validated in `shared/protocol.ts`; exact-origin `postMessage`, never `*`.
- Echo tagging: events caused by our own commands are marked `command`, so sync won't re-broadcast them.
- Relay caches state so the app recovers after a worker restart or app reload.
- "Player (dev)" tab: live state, event log, Play/Pause/−10s/+30s.

**Tested:** events and commands both ways, video changes, worker restart recovery.

## 2. Firebase, rooms, invite link, sync ✅

**Goal:** two people in different Chrome profiles watch in sync.

**Built**
- Anonymous auth, Realtime Database, `database.rules.json` (validation, host-only mode, host handover).
- Profile (name, avatar, access code) stored in the extension, so it's entered once for all sites.
- Start a party: access code check, slot claimed with a transaction, invite link (`?popcorn=ROOMCODE`).
- Join from the invite link; 4-person limit; refresh rejoins; Leave frees the slot when the last person leaves.
- Sync engine: shared state with server time and `seq`, 1 s drift threshold checked every 5 s, 250 ms seek debounce, late join, buffering pause ("waiting for NAME"), ads ignored, "Click to sync" when autoplay is blocked.
- Control mode: anyone / only host (enforced by rules). Host's video change moves the party.
- Tests: sync engine unit tests (`npm test`), room code + rules against the emulator (`npm run test:rules`).

**Fixed during testing**
- First join could be refused before the sign-in token reached the database → database now opens after sign-in, plus one retry.
- Dev-tab buttons didn't sync (treated as echoes) → on-screen controls now count as the viewer's own actions.
- Slots stayed busy for 2 min after a party ended → freed at once on Leave, otherwise after 20 s once the room is empty.
- Buffering flag got stuck after a video change (guests paused, "waiting for host") → buffering now derived from the video element, and the engine re-checks it on every update.
- Host saw "different video" after changing video (one-shot adoption missed by pre-roll ads) → the party now follows the host's video continuously once any ad ends.

**Tested (two Chrome profiles):** start, invite, join; play/pause/seek both ways (page controls and dev buttons); only-host mode; refresh; host changes video; host leaves (handover); new party right after leaving.

## 3. Chat, presence, typing, reactions 🧪

**Built**
- Room clean-up: the last person to leave deletes the room (meta, state, chat); reusing a slot sweeps its old empty room. Rule: a room can only be deleted whole, and only when nobody is in it.
- Text chat in Firebase (`rooms/{room}/messages`): plain text only, 500-char limit, last 100 messages loaded, incremental updates.
- Grouped messages (same person within 5 min), 14px text, 12px timestamps; system lines for joined/left and playback ("Asha paused at 12:04", "played from", "jumped to", "switched to a new video"), posted only after the change is accepted.
- Smart auto-scroll with a "N new messages ↓" button; failed sends are put back in the box.
- Typing indicator (writes only on start/stop, clears after 4 s or on disconnect); typing dots on member chips.
- Reactions: quick row (😂 ❤️ 😮 😢 👏 🔥) plus a full WhatsApp-style picker (emoji-picker-react: search, categories, recents, skin tones; native emoji, no network, loaded on first open). Same picker in the message box. Reactions float up for everyone (fade only with reduced motion); max 16 chars, enforced by rules.
- Unread badge on the collapsed 🍿 tab.
- Compact party header: invite/leave, sync status, member chips, control-mode toggle.

**To test:** send messages both ways; grouping and timestamps; scroll up while the other sends; typing indicator; quick and picker reactions; emoji in messages; collapse the panel and receive messages (badge); playback system lines; last person leaves → room gone from the database.

## 4. Video call

- Replace the call spike with the real call using the party's `meta.dailyUrl` (`@daily-co/daily-react`).
- Camera/mic start only on "Join call"; 2x2 grid, mirrored self view, speaking outline, initials when camera off.
- Mute and camera toggles; `inCall` in presence.
- Each remote voice on its own `<audio>`: "Friends" volume slider plus per-person sliders, saved locally.
- Permission-denied state with how to fix; keep the popup-window fallback.

## 5. Netflix adapter

- Main-world bridge to `netflix.appContext.state.playerApp.getAPI().videoPlayer` (times in ms; never set `video.currentTime`).
- Guard the undocumented API and show a clear error if missing.
- Page layout rules so the panel doesn't cover the video; next-episode handling; check the call in the panel.

## 6. Prime Video adapter

- Pick the visible main-title `<video>` (ignore trailers/previews); re-check when the player opens/closes.
- Read the title ID from the page; ask guests to press play if the player isn't open.
- Find a reliable time offset between `currentTime` and the on-screen time; test with two accounts.
- Detect in-stream ads, pause syncing for that viewer, resync after.
- Clear message when a guest can't play the title (catalogue differences).

## 7. Extras

- **Sync me:** move only this viewer to the shared position; writes nothing.
- **Ready check:** controllers start it, everyone taps Ready, 3-2-1 countdown from server time, cancellable; stored at `rooms/{room}/ready`.
- **Break:** pauses everyone (even in host-only mode) via `rooms/{room}/breaks/{uid}`; "I'm back" posts a message but doesn't auto-play.
- **Auto-lower movie:** fade movie to 30% while friends speak, restore 1 s after; per-person switch, saved locally, off by default; never overwrite a volume the user changed.
- Database rules for `ready` and `breaks`; `onDisconnect` cleanup.

## 8. UI polish and error states

- Final layout from the plan's UI spec (no dev tabs; Player (dev) removed or hidden).
- States: loading, room full, all rooms busy, permission denied, disconnected, unsupported page.
- Fullscreen: keep the panel beside the video, not over it.
- Visible focus, labelled buttons, readable contrast.

## 9. Deploy and package

- `firebase deploy` for Hosting + rules; set `VITE_WEB_ORIGIN` to the hosted URL and rebuild the extension.
- Zip `extension/dist` for friends (Load unpacked).
- Optional: Chrome Web Store (unlisted), with icons, screenshots, privacy policy, permission justifications.

---

## Open items

- Sidebar overlaps part of the YouTube page: page resize rules need fixing (YouTube soon; Netflix/Prime in 5/6; fullscreen in 8).
- Test the Daily call in the panel on Netflix (Milestone 0 leftover; required by Milestone 5).
- Firebase CLI is pinned to v15 because v16 needs Java 25 (this machine has Java 21).
- The 4-person limit is a soft check: the rules can't count members.
