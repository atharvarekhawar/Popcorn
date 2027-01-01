# Popcorn 🍿 milestones

Progress tracker for the build plan in [plan.md](plan.md) (section 11). Each milestone ends with a manual test and sign-off before the next one starts.

| #   | Milestone                                       | Status                                    |
| --- | ----------------------------------------------- | ----------------------------------------- |
| 0   | Spike: nested iframe + Daily camera/mic         | ✅ Done (Netflix call not yet tested)     |
| 1   | YouTube adapter and messaging                   | ✅ Done                                   |
| 2   | Firebase auth, rooms, invite link, sync         | ✅ Done                                   |
| 3   | Chat, presence, typing, reactions               | ✅ Done                                   |
| 4   | Video call                                      | ✅ Done                                   |
| 5   | Netflix adapter                                 | ✅ Done                                   |
| 6   | Prime Video adapter                             | ✅ Done                                   |
| 7   | Extras: Sync me, ready check, break, auto-lower | ✅ Done                                   |
| 8   | UI polish and error states                      | ✅ Done                                   |
| 9   | Deploy and package                              | 🧪 Ready to deploy                        |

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

## 3. Chat, presence, typing, reactions ✅

**Built**
- Room clean-up: the last person to leave deletes the room (meta, state, chat); reusing a slot sweeps its old empty room. Rule: a room can only be deleted whole, and only when nobody is in it.
- Text chat in Firebase (`rooms/{room}/messages`): plain text only, 500-char limit, last 100 messages loaded, incremental updates.
- Grouped messages (same person within 5 min), 14px text, 12px timestamps; system lines for joined/left and playback ("Asha paused at 12:04", "played from", "jumped to", "switched to a new video"), posted only after the change is accepted.
- Smart auto-scroll with a "N new messages ↓" button; failed sends are put back in the box.
- Typing indicator (writes only on start/stop, clears after 4 s or on disconnect); typing dots on member chips.
- Reactions: quick row of 6 (😂 ❤️ 😮 😢 👏 🔥). Full WhatsApp-style picker (emoji-picker-react: search, categories, recents, skin tones; native emoji, no network, loaded on first open) in the message box. Reactions float up for everyone (fade only with reduced motion); max 16 chars, enforced by rules.
- Unread badge on the collapsed 🍿 tab.
- Compact party header: invite/leave, sync status, member chips, control-mode toggle.

**Polish after testing:** WhatsApp-style ↓ jump button whenever scrolled up (with new-message count and "Scroll to bottom" tooltip); slimmer reaction bar; typing line overlaid so it takes no space; centred composer with a divider after the emoji button; hand cursor on all clickables.

**Tested (two Chrome profiles):** chat both ways, grouping, scroll/jump button, typing indicator, reactions, emoji in messages, unread badge, playback system lines, room deleted when the last person leaves.

## 4. Video call ✅

**Built**
- Real call in the party screen with `@daily-co/daily-react`, using the party's `meta.dailyUrl`. The call object is created only on "Start call"/"Join call" (camera and mic start then, never at load).
- Before joining: who's already in the call ("🦊 Asha is in the call"); 🎥 on member chips (`inCall` presence, self-healing after reconnects).
- 2x2 grid: mirrored self view, speaking outline from audio levels (ignores quiet noise, no flicker), avatar/initials when the camera is off, muted badge.
- WhatsApp-style round controls: mic, camera (light circle when off), red leave; hide-video toggle (compact avatar row); devices menu (camera, mic, speaker).
- Volume: "Friends" slider for all voices plus a per-person slider on each tile; each remote voice on its own `<audio>`; saved locally, keyed by party uid. Never changes the movie volume.
- States: camera/mic blocked (how to fix), device in use, call errors, audio autoplay blocked ("Click to hear your friends").
- Removed the "Call test" spike tab.

**Tested:** start/join the call from both profiles; mute/camera toggles seen by the other; speaking outline; hide video; device menu; Friends and per-person volume; leave and rejoin; block camera in site settings and check the message.

## 5. Netflix adapter ✅

**Built** (together with Milestone 6)
- Shared `VideoElementAdapter` base (finding the video, events, derived buffering, ad/video-change checks); YouTube rebuilt on it with unchanged behaviour.
- `netflix-main.ts` (page's MAIN world): bridge to `netflix.appContext.state.playerApp.getAPI().videoPlayer`, picks the `watch-…` session, play/pause/seek(ms)/volume, state pushed every 0.5 s only while the sidebar is open. Never sets `video.currentTime`.
- `adapters/netflix.ts`: events from the `<video>`, positions from the API while fresh (ms → s), all controls through the bridge (play/pause fall back to the element if the API is missing), title ID from `/watch/ID` (next episode = new ID), best-guess ad selectors.
- Clear error after 5 s if the API can't be reached ("Netflix may have changed something").

**Verified on the live site:** API reachable (no red notice); play/pause/seek both ways between two profiles; no M7375 error on seek; next episode moves the party; ad-tier ads detected; sidebar doesn't cover the player; call works in the panel.

## 6. Prime Video adapter ✅

**Built**
- `adapters/prime.ts`: main-title `<video>` = largest visible video inside the player container (trailers/previews ignored), re-checked every second; "press play to open the player" notice when closed.
- Video ID = title ID (URL `/detail/ID`, `/dp/ID`, `gti=`, page `data-asin`, or a title hash) + episode from the player subtitle ("Season 1, Ep. 3" → `s1e3`), because the URL often doesn't change.
- Time offset: on-screen time indicator sampled at 4 Hz, median of recent `currentTime − shown time`; positions and seeks corrected by it, so viewers with different stream clocks still line up. Reset on a new stream.
- Ads detected from the player's ad timer/indicator; sync pauses for that viewer and resyncs after.
- Catalogue note in the notice (title may not be available in your country/plan).
- Parsing helpers unit-tested (`tests/adapters.test.ts`).
- Player (dev) tab shows an adapter diagnostics line (`root/videos/ct/offset/shown`).
- "Rooms busy" now names who holds each party slot, with a Join button (or "that's you, in another tab").

**Verified on the live site:** right video picked (not the trailer); Player (dev) clock matches Prime's on-screen time; play/pause/seek both ways; next episode; ads; sidebar layout.

## 7. Extras ✅

**Built**
- **Sync me** (⟳ under the status): moves only you to the party's position and play state, lining up within 0.3 s (the automatic check allows 1 s). Writes nothing.
- **Ready check** (✋): anyone allowed to control starts it; the party pauses where it is. Everyone taps "I'm ready" (enabled once their video has loaded; tap again to undo). When all current members are ready, a 3-2-1 countdown runs on server time and everyone plays at once. Controllers can cancel; people who leave are dropped. Driven by whoever started it, or the host if they left. Stored at `rooms/{room}/ready` (`by`, `at`, `goAt`, `uids/{uid}`).
- **Break** (☕): pauses everyone, even in host-only mode, and posts "NAME is taking a break". Play is refused while any break is on; the host freezes the shared timeline so nothing jumps ahead. "I'm back" posts "NAME is back" and doesn't auto-play. Stored at `rooms/{room}/breaks/{uid}`.
- **Lower movie when friends talk**: switch at the top of the sidebar while you're in the call; off by default, saved locally, never synced. The movie fades to 50% of its volume after 0.3 s of a friend speaking (short noises ignored) and back 1 s after they stop; if you change the volume meanwhile, it's left alone. Uses each adapter's `setVolume` (Netflix via its player API).
- Rules for `ready` and `breaks` (members only, own entry only, controllers start/cancel/count down); entries removed on leave and `onDisconnect`.
- Tests: engine (break, Sync me, countdown, ready pause), `Ducker`, and 4 new rules tests.

**Tested:** deploy the rules first (`npx firebase deploy --only database`). Sync me after drifting; ready check from both profiles (countdown, cancel, leaving mid-check, host-only mode); break from a guest in host-only mode ("I'm back" doesn't play); lower-movie switch in a call with someone talking (and change the volume while lowered).

## 8. UI polish and error states ✅

**Built**
- **Layout beside the panel** (`layout-main.ts`, page world, all sites): while the panel is open the page is told the window is 340 px narrower (`innerWidth`, `<html>.clientWidth`), so players that size themselves from the window fit left of the panel. Existing per-site CSS stays.
- **Fullscreen**: when the site fullscreens its player and Popcorn is on the page, the whole page goes fullscreen instead and the player is pinned to the left, beside the panel (full width when collapsed; the 🍿 tab stays reachable). The site still sees its own element as fullscreen, so its button and Esc work. The panel is never moved in the DOM any more (moving it reloaded the iframe, which dropped the party and call).
- **Player (dev) tab hidden**: Edit profile → "Show diagnostics tab".
- **States**: unsupported page (what to do instead), offline banner after 3 s without a connection, "page reconnecting…" with a tip, friendly join/start errors (access denied, no internet), party ended with a Back button; rooms busy / party full already covered.
- **Smaller first load**: the Daily SDK and call UI (~330 kB) download only when you join a call.
- Accessibility check: icon buttons labelled, visible focus ring, contrast OK.

**To test:** on each site, open the panel and check the video isn't covered (normal and theatre mode on YouTube); fullscreen with the panel open, collapsed and re-opened, exit with Esc and the site's button; stay in a call while going fullscreen (it must not drop); diagnostics toggle; turn Wi-Fi off for 5 s (offline banner); open the panel on a non-video page.

## 9. Deploy and package 🧪

**Built**
- "Hosted" build mode: `.env.hosted` sets `VITE_WEB_ORIGIN=https://popcorn-e6097.web.app`; hosted extension builds go to `extension/dist-hosted`, so the dev build (`extension/dist`, localhost) is untouched.
- `npm run deploy`: hosted build + `firebase deploy --only hosting,database`.
- `npm run package`: hosted build + `popcorn-extension-<version>.zip`; refuses a localhost build or a `.pem`. Version 0.1.0.
- README: deploy steps and friend install steps (Load unpacked).

**To do:** run `npm run deploy`; in one profile replace the dev extension with `extension/dist-hosted` and test a full party against the hosted app; then share the zip. Optional: Chrome Web Store (unlisted).

---

## Open items

- Sidebar overlap and fullscreen: new approach in Milestone 8, needs checking on all three sites.
- URL change check now runs only while the sidebar is open (was always on supported pages).
- Test the Daily call in the panel on Netflix (Milestone 0 leftover; required by Milestone 5).
- Firebase CLI is pinned to v15 because v16 needs Java 25 (this machine has Java 21).
- The 4-person limit is a soft check: the rules can't count members.
