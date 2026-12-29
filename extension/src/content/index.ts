// Content script (isolated world, document_start).
import { NS, detectService, isRelayToContent, type ContentToRelay } from "../../../shared/protocol";
import { Sidebar } from "./sidebar";

const INVITE_PARAM = "popcorn";
const INVITE_KEY = "popcorn:invite";

// 1. Grab the invite code before the site's router rewrites the URL.
try {
  const code = new URL(location.href).searchParams.get(INVITE_PARAM);
  if (code && /^[A-Za-z0-9_-]{16,64}$/.test(code)) sessionStorage.setItem(INVITE_KEY, code);
} catch {
  /* ignore */
}

const channel = randomId(24);
let sidebar: Sidebar | null = null;
let port: chrome.runtime.Port | null = null;
let lastUrl = location.href;

function randomId(len: number) {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => abc[b % abc.length]).join("");
}

function log(...a: unknown[]) {
  console.log("%c[popcorn]", "color:#7C5CFF;font-weight:bold", ...a);
}

function pageInfo(): ContentToRelay {
  return { ns: NS, type: "page-info", service: detectService(location.href), pageUrl: location.href };
}

function connect() {
  if (port) return;
  try {
    port = chrome.runtime.connect({ name: `content:${channel}` });
  } catch (e) {
    log("extension context gone (reloaded?)", e);
    return;
  }
  port.onMessage.addListener((msg: unknown) => {
    const m = msg as { ns?: string; type?: string };
    if (m?.ns !== NS) return;
    if (m.type === "peer-ready") port?.postMessage(pageInfo());
    else if (isRelayToContent(msg) && msg.type === "set-collapsed") sidebar?.setCollapsed(msg.collapsed);
  });
  port.onDisconnect.addListener(() => {
    port = null;
    // Service worker was stopped or restarted: reconnect shortly (only while the panel is open).
    if (sidebar?.mounted) setTimeout(connect, 500);
  });
}

function openSidebar() {
  const service = detectService(location.href);
  if (service === "unknown") return { ok: false, reason: "unsupported" as const };
  if (!sidebar) sidebar = new Sidebar(service, channel, () => {});
  const start = () => {
    sidebar!.mount();
    connect();
  };
  if (document.documentElement) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
  return { ok: true as const };
}

function closeSidebar() {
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
  if (sidebar?.mounted) port?.postMessage(pageInfo());
}
setInterval(checkUrl, 500);
window.addEventListener("popstate", checkUrl);

// Auto-open when arriving from an invite link.
if (sessionStorage.getItem(INVITE_KEY) && detectService(location.href) !== "unknown") {
  document.addEventListener("DOMContentLoaded", () => openSidebar(), { once: true });
}

log("content script loaded on", detectService(location.href));
