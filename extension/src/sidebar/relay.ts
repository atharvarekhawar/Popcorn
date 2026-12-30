// sidebar.html: an extension page that only relays. It frames the hosted web app and passes
// validated messages between it (postMessage, exact origin) and the content script (port via background).
// It caches the last page info / player state so the web app can be brought up to date after
// a reload of the app or a restart of the background worker.
import {
  NS, PROTOCOL_VERSION, isContentToRelay, isPortControl, isProfile, isWebToExt,
  type ContentToRelay, type ExtToWeb, type Profile, type ServiceId, type RelayToContent,
} from "../../../shared/protocol";

const WEB_ORIGIN = __WEB_ORIGIN__;
const params = new URLSearchParams(location.search);
const mode: "panel" | "call-window" = params.get("mode") === "call" ? "call-window" : "panel";
const channel = params.get("ch") ?? "";
const daily = params.get("daily") ?? "";

let service: ServiceId = "unknown";
let pageUrl = "";
let invite: string | null = null;
let profile: Profile | null = null;
let collapsed = false;
const profileLoaded = chrome.storage.local.get("profile").then((r) => {
  profile = isProfile(r.profile) ? r.profile : null;
});
let webReady = false;
let contentLinked = false;
let lastPlayer: Extract<ContentToRelay, { type: "player-state" | "player-event" }> | null = null;
let port: chrome.runtime.Port | null = null;

const appUrl = new URL(WEB_ORIGIN + "/");
appUrl.searchParams.set("mode", mode === "call-window" ? "call" : "panel");
if (daily) appUrl.searchParams.set("daily", daily);

const frame = document.createElement("iframe");
frame.allow = "camera; microphone; autoplay; clipboard-write";
frame.title = "Popcorn";
frame.src = appUrl.toString();
document.body.appendChild(frame);

const loadTimer = setTimeout(() => {
  if (webReady) return;
  const err = document.getElementById("err")!;
  err.textContent = `Couldn't reach the Popcorn app at ${WEB_ORIGIN}. Is it running?`;
  err.classList.add("show");
}, 8000);

function toWeb(msg: ExtToWeb) {
  if (webReady) frame.contentWindow?.postMessage(msg, WEB_ORIGIN);
}

function syncWeb() {
  if (!webReady) return;
  void profileLoaded.then(sendAll);
}

function sendAll() {
  toWeb({ ns: NS, type: "hello", protocol: PROTOCOL_VERSION, extVersion: chrome.runtime.getManifest().version, service, pageUrl, mode, invite, profile });
  if (mode !== "panel") return;
  toWeb({ ns: NS, type: "link", content: contentLinked });
  toWeb({ ns: NS, type: "panel", collapsed });
  if (lastPlayer) toWeb({ ns: NS, type: "player-state", state: lastPlayer.state });
}

function toContent(msg: RelayToContent) {
  try {
    port?.postMessage(msg);
  } catch {
    /* reconnecting */
  }
}

function setLinked(v: boolean) {
  if (v === contentLinked) return;
  contentLinked = v;
  toWeb({ ns: NS, type: "link", content: v });
}

function connect() {
  if (mode !== "panel" || !/^[A-Za-z0-9_-]{16,64}$/.test(channel)) return;
  try {
    port = chrome.runtime.connect({ name: `relay:${channel}` });
  } catch {
    return;
  }
  port.onMessage.addListener((msg: unknown) => {
    if (isPortControl(msg)) {
      setLinked(msg.type === "peer-ready");
      return;
    }
    if (!isContentToRelay(msg)) return;
    if (msg.type === "page-info") {
      service = msg.service;
      pageUrl = msg.pageUrl;
      invite = msg.invite;
      syncWeb();
      return;
    }
    if (msg.type === "panel") {
      collapsed = msg.collapsed;
      toWeb({ ns: NS, type: "panel", collapsed });
      return;
    }
    if (msg.type === "player-state" || msg.type === "player-event") lastPlayer = msg;
    toWeb(msg); // player-event / player-state / player-error have identical shapes on both sides
  });
  port.onDisconnect.addListener(() => {
    port = null;
    void chrome.runtime.lastError;
    setLinked(false);
    setTimeout(connect, 500); // background worker restarted: re-pair
  });
}

window.addEventListener("message", (e) => {
  if (e.origin !== WEB_ORIGIN || e.source !== frame.contentWindow) return;
  const msg: unknown = e.data;
  if (!isWebToExt(msg)) return console.warn("[popcorn relay] dropped invalid message", msg);
  switch (msg.type) {
    case "web-ready":
      webReady = true;
      clearTimeout(loadTimer);
      document.getElementById("err")?.classList.remove("show");
      syncWeb();
      break;
    case "open-call-window":
      chrome.runtime.sendMessage({ ns: NS, type: "open-call-window", dailyUrl: msg.dailyUrl });
      break;
    case "set-collapsed":
      toContent({ ns: NS, type: "set-collapsed", collapsed: msg.collapsed });
      break;
    case "player-command":
      toContent({ ns: NS, type: "player-command", command: msg.command, asUser: msg.asUser === true });
      break;
    case "set-badge":
      toContent({ ns: NS, type: "set-badge", count: msg.count });
      break;
    case "save-profile":
      profile = msg.profile;
      void chrome.storage.local.set({ profile }).then(syncWeb);
      break;
    case "room-joined":
      invite = msg.roomCode;
      toContent({ ns: NS, type: "room-joined", roomCode: msg.roomCode });
      break;
    case "log":
      console[msg.level]("[popcorn web]", msg.text);
      break;
  }
});

connect();
