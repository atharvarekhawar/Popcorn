// Background service worker: pairs each tab's content-script port with its sidebar relay port
// (both connect with the same random channel id) and forwards messages between them.
// It holds no state that matters: if Chrome stops the worker, both sides reconnect and re-pair.
import { NS, isContentToRelay, isRelayToContent } from "../../shared/protocol";

type Pair = { content?: chrome.runtime.Port; relay?: chrome.runtime.Port };
const channels = new Map<string, Pair>();

const CH_RE = /^(content|relay):([A-Za-z0-9_-]{16,64})$/;

chrome.runtime.onConnect.addListener((port) => {
  const m = CH_RE.exec(port.name);
  if (!m) return port.disconnect();
  const [, role, ch] = m as unknown as [string, "content" | "relay", string];
  const pair = channels.get(ch) ?? {};
  pair[role] = port;
  channels.set(ch, pair);

  port.onMessage.addListener((msg: unknown) => {
    const p = channels.get(ch);
    if (role === "content" && isContentToRelay(msg)) p?.relay?.postMessage(msg);
    else if (role === "relay" && isRelayToContent(msg)) p?.content?.postMessage(msg);
  });

  port.onDisconnect.addListener(() => {
    const p = channels.get(ch);
    if (!p) return;
    if (p[role] === port) delete p[role];
    if (!p.content && !p.relay) channels.delete(ch);
    else (role === "content" ? p.relay : p.content)?.postMessage({ ns: NS, type: "peer-gone" });
  });

  // Tell the other side its peer is (re)connected, so it can resend its state.
  const other = role === "content" ? pair.relay : pair.content;
  other?.postMessage({ ns: NS, type: "peer-ready" });
  port.postMessage(other ? { ns: NS, type: "peer-ready" } : { ns: NS, type: "peer-waiting" });
});

// One-off messages from the sidebar relay or the popup.
chrome.runtime.onMessage.addListener((msg: unknown, _sender, sendResponse) => {
  if (typeof msg !== "object" || msg === null || (msg as { ns?: unknown }).ns !== NS) return;
  const m = msg as { type: string; dailyUrl?: string };
  if (m.type === "open-call-window" && typeof m.dailyUrl === "string") {
    const url = chrome.runtime.getURL(`sidebar.html?mode=call&daily=${encodeURIComponent(m.dailyUrl)}`);
    chrome.windows.create({ url, type: "popup", width: 460, height: 760, focused: true }).then(
      () => sendResponse({ ok: true }),
      (e: unknown) => sendResponse({ ok: false, error: String(e) }),
    );
    return true;
  }
});
