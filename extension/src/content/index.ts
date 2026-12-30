// Content script (isolated world, document_start).
// Owns the sidebar, the player adapter, and the port to the sidebar relay (through the background).
import {
  NS, ROOM_CODE_RE, detectService, isPortControl, isRelayToContent, stripInvite,
  type ContentToRelay, type PlayerCommand, type PlayerEvent, type ServiceId,
} from "../../../shared/protocol";
import { Sidebar } from "./sidebar";
import { EchoGuard } from "./echo-guard";
import { YouTubeAdapter } from "./adapters/youtube";
import { NetflixAdapter } from "./adapters/netflix";
import { PrimeAdapter } from "./adapters/prime";
import type { PlayerAdapter } from "./adapters/types";

const INVITE_PARAM = "popcorn";
const INVITE_KEY = "popcorn:invite";

// 1. Grab the invite code before the site's router rewrites the URL.
try {
  const code = new URL(location.href).searchParams.get(INVITE_PARAM);
  if (code && ROOM_CODE_RE.test(code)) sessionStorage.setItem(INVITE_KEY, code);
} catch {
  /* ignore */
}

const channel = randomId(24);
let sidebar: Sidebar | null = null;
let port: chrome.runtime.Port | null = null;
let adapter: PlayerAdapter | null = null;
let unsubAdapter: (() => void) | null = null;
let tickTimer: number | undefined;
let problemTimer: number | undefined;
let urlTimer: number | undefined;
let lastUrl = location.href;
const echo = new EchoGuard();

function randomId(len: number) {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => abc[b % abc.length]).join("");
}

function log(...a: unknown[]) {
  console.log("%c[popcorn]", "color:#7C5CFF;font-weight:bold", ...a);
}

function post(msg: ContentToRelay) {
  try {
    port?.postMessage(msg);
  } catch {
    /* port died; onDisconnect will reconnect */
  }
}

function pageInfo(): ContentToRelay {
  const invite = sessionStorage.getItem(INVITE_KEY);
  return {
    ns: NS, type: "page-info", service: detectService(location.href),
    pageUrl: stripInvite(location.href), invite: invite && ROOM_CODE_RE.test(invite) ? invite : null,
  };
}

function sendState() {
  if (adapter) post({ ns: NS, type: "player-state", state: adapter.getState() });
}

// ---- Player --------------------------------------------------------------------------------------
function createAdapter(service: ServiceId): (PlayerAdapter & { start(): void }) | null {
  switch (service) {
    case "youtube": return new YouTubeAdapter();
    case "netflix": return new NetflixAdapter();
    case "prime": return new PrimeAdapter();
    default: return null;
  }
}

function startAdapter() {
  if (adapter) return;
  const service = detectService(location.href);
  const a = createAdapter(service);
  if (!a) {
    post({ ns: NS, type: "player-error", code: "no-adapter", text: "This page isn't a supported video page." });
    return;
  }
  adapter = a;
  unsubAdapter = a.onChange(onPlayerEvent);
  a.start();
  // Site-specific problems (Netflix API missing, Prime player closed): re-sent every 2 s while they last;
  // the app clears its notice once reports stop arriving.
  problemTimer = window.setInterval(() => {
    const p = adapter?.problem();
    if (p) post({ ns: NS, type: "player-error", code: p.code, text: p.text });
  }, 2000);
  // While the panel is open, stream state every second so the UI clock stays live.
  tickTimer = window.setInterval(() => {
    const s = adapter?.getState();
    if (s?.playing) sendState();
  }, 1000);
  log("adapter started:", adapter.name);
}

function stopAdapter() {
  clearInterval(tickTimer);
  clearInterval(problemTimer);
  unsubAdapter?.();
  adapter?.destroy();
  adapter = null;
  unsubAdapter = null;
}

function onPlayerEvent(event: PlayerEvent) {
  if (!adapter) return;
  const cause = echo.consume(event) ? "command" : "user";
  const state = adapter.getState();
  log("event", event, cause, { playing: state.playing, position: state.position.toFixed(2), videoId: state.videoId, buffering: state.buffering, ad: state.ad });
  post({ ns: NS, type: "player-event", event, cause, state });
}

async function runCommand(c: PlayerCommand, asUser = false) {
  if (!adapter) {
    post({ ns: NS, type: "player-error", code: "no-adapter", text: "No player on this page yet." });
    return;
  }
  const s = adapter.getState();
  if (!s.attached && c.cmd !== "get-state") {
    post({ ns: NS, type: "player-error", code: "no-video", text: "Open a video first." });
    return;
  }
  log("command", c, asUser ? "(as user)" : "");
  // Commands from on-screen controls should look like the viewer's own actions, so no echo expected.
  const expect = (e: PlayerEvent) => { if (!asUser) echo.expect(e); };
  try {
    switch (c.cmd) {
      case "play":
        if (!s.playing) expect("play");
        await adapter.play();
        break;
      case "pause":
        if (s.playing) expect("pause");
        adapter.pause();
        break;
      case "seek":
        if (Math.abs(s.position - c.seconds) > 0.05) expect("seek");
        adapter.seek(c.seconds);
        break;
      case "set-volume":
        adapter.setVolume(c.volume);
        break;
      case "get-state":
        break;
    }
  } catch (e) {
    const blocked = e instanceof DOMException && e.name === "NotAllowedError";
    post({
      ns: NS, type: "player-error", code: "command-failed",
      text: blocked ? "autoplay-blocked: click the video once, then try again." : `${c.cmd} failed: ${String(e)}`,
    });
  }
  sendState();
}

// ---- Port to the relay ----------------------------------------------------------------------------
function connect() {
  if (port) return;
  try {
    port = chrome.runtime.connect({ name: `content:${channel}` });
  } catch (e) {
    log("extension context gone (reloaded?). Refresh the page.", e);
    return;
  }
  port.onMessage.addListener((msg: unknown) => {
    if (isPortControl(msg)) {
      if (msg.type === "peer-ready") {
        // Relay (re)connected: give it everything it needs to rebuild its view.
        post(pageInfo());
        if (sidebar) post({ ns: NS, type: "panel", collapsed: sidebar.collapsed });
        startAdapter();
        sendState();
      }
      return;
    }
    if (!isRelayToContent(msg)) return;
    if (msg.type === "set-collapsed") sidebar?.setCollapsed(msg.collapsed);
    else if (msg.type === "player-command") void runCommand(msg.command, msg.asUser === true);
    else if (msg.type === "set-badge") sidebar?.setBadge(msg.count);
    else if (msg.type === "room-joined") {
      // Remember the room for this tab so a refresh (or next episode) rejoins it.
      if (msg.roomCode) sessionStorage.setItem(INVITE_KEY, msg.roomCode);
      else sessionStorage.removeItem(INVITE_KEY);
    }
  });
  port.onDisconnect.addListener(() => {
    port = null;
    void chrome.runtime.lastError;
    // Background worker stopped or restarted: reconnect while the panel is open.
    if (sidebar?.mounted) setTimeout(connect, 500);
  });
}

// ---- Sidebar ---------------------------------------------------------------------------------------
function openSidebar() {
  const service = detectService(location.href);
  if (service === "unknown") return { ok: false, reason: "unsupported" as const };
  if (!sidebar) sidebar = new Sidebar(service, channel, (collapsed) => post({ ns: NS, type: "panel", collapsed }));
  const start = () => {
    sidebar!.mount();
    connect();
    urlTimer ??= window.setInterval(checkUrl, 500); // only while the sidebar is open
  };
  if (document.documentElement) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
  return { ok: true as const };
}

function closeSidebar() {
  clearInterval(urlTimer);
  urlTimer = undefined;
  stopAdapter();
  sidebar?.unmount();
  port?.disconnect();
  port = null;
}

// Messages from the toolbar popup.
chrome.runtime.onMessage.addListener((msg: unknown, _sender, sendResponse) => {
  const m = msg as { ns?: string; type?: string };
  if (m?.ns !== NS) return;
  if (m.type === "popup-status") {
    sendResponse({ service: detectService(location.href), open: !!sidebar?.mounted, invite: sessionStorage.getItem(INVITE_KEY) });
  } else if (m.type === "popup-open") {
    sendResponse(openSidebar());
  } else if (m.type === "popup-close") {
    closeSidebar();
    sendResponse({ ok: true });
  }
});

// Keep the panel visible in fullscreen.
document.addEventListener("fullscreenchange", () => sidebar?.attach());

// Single-page apps: watch for URL changes.
function checkUrl() {
  if (location.href === lastUrl) return;
  lastUrl = location.href;
  log("url changed", lastUrl);
  if (sidebar?.mounted) post(pageInfo());
}
window.addEventListener("popstate", checkUrl);

// Auto-open when arriving from an invite link.
if (sessionStorage.getItem(INVITE_KEY) && detectService(location.href) !== "unknown") {
  document.addEventListener("DOMContentLoaded", () => openSidebar(), { once: true });
}

log("content script loaded on", detectService(location.href));
