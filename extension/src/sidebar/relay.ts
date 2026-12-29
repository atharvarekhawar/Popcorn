// sidebar.html: an extension page that only relays. It frames the hosted web app and passes
// validated messages between it (postMessage, exact origin) and the content script (port via background).
import {
  NS, PROTOCOL_VERSION, isContentToRelay, isWebToExt,
  type ExtToWeb, type ServiceId, type RelayToContent,
} from "../../../shared/protocol";

const WEB_ORIGIN = __WEB_ORIGIN__;
const params = new URLSearchParams(location.search);
const mode: "panel" | "call-window" = params.get("mode") === "call" ? "call-window" : "panel";
const channel = params.get("ch") ?? "";
const daily = params.get("daily") ?? "";

let service: ServiceId = "unknown";
let pageUrl = "";
let webReady = false;
let port: chrome.runtime.Port | null = null;

const appUrl = new URL(WEB_ORIGIN + "/");
appUrl.searchParams.set("mode", mode === "call-window" ? "call" : "panel");
if (daily) appUrl.searchParams.set("daily", daily);

const frame = document.createElement("iframe");
frame.allow = "camera; microphone; autoplay";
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
  frame.contentWindow?.postMessage(msg, WEB_ORIGIN);
}

function sendHello() {
  if (!webReady) return;
  toWeb({ ns: NS, type: "hello", protocol: PROTOCOL_VERSION, extVersion: chrome.runtime.getManifest().version, service, pageUrl, mode });
}

function toContent(msg: RelayToContent) {
  port?.postMessage(msg);
}

function connect() {
  if (mode !== "panel" || !/^[A-Za-z0-9_-]{16,64}$/.test(channel)) return;
  try {
    port = chrome.runtime.connect({ name: `relay:${channel}` });
  } catch {
    return;
  }
  port.onMessage.addListener((msg: unknown) => {
    if (isContentToRelay(msg)) {
      service = msg.service;
      pageUrl = msg.pageUrl;
      sendHello();
    }
  });
  port.onDisconnect.addListener(() => {
    port = null;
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
      sendHello();
      break;
    case "open-call-window":
      chrome.runtime.sendMessage({ ns: NS, type: "open-call-window", dailyUrl: msg.dailyUrl });
      break;
    case "set-collapsed":
      toContent({ ns: NS, type: "set-collapsed", collapsed: msg.collapsed });
      break;
    case "log":
      console[msg.level]("[popcorn web]", msg.text);
      break;
  }
});

connect();
