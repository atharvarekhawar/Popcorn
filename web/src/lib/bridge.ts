// postMessage bridge to the extension's sidebar.html (our parent frame).
// Accepts messages only from chrome-extension://VITE_EXTENSION_ID and never posts to "*".
import { NS, PROTOCOL_VERSION, isExtToWeb, type ExtToWeb, type WebToExt } from "../../../shared/protocol";

const EXT_ID = import.meta.env.VITE_EXTENSION_ID ?? "";
export const EXT_ORIGIN = EXT_ID ? `chrome-extension://${EXT_ID}` : "";
export const isFramed = window.parent !== window;

type Listener = (m: ExtToWeb) => void;
const listeners = new Set<Listener>();

window.addEventListener("message", (e) => {
  if (!EXT_ORIGIN || e.origin !== EXT_ORIGIN || e.source !== window.parent) return;
  if (!isExtToWeb(e.data)) return console.warn("[popcorn] dropped invalid message", e.data);
  for (const l of listeners) l(e.data);
});

// Distributive Omit so each union member keeps its own fields.
type WithoutNs<T> = T extends unknown ? Omit<T, "ns"> : never;

export function send(msg: WithoutNs<WebToExt>) {
  if (!isFramed || !EXT_ORIGIN) return;
  window.parent.postMessage({ ns: NS, ...msg }, EXT_ORIGIN);
}

export function onExtMessage(l: Listener) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function announceReady() {
  send({ type: "web-ready", protocol: PROTOCOL_VERSION });
}
