// Every message that crosses a boundary (page <-> content <-> background <-> sidebar relay <-> web app)
// is defined here. Each one carries `ns: "popcorn"` so we can ignore unrelated postMessage traffic.

export const NS = "popcorn" as const;
export const PROTOCOL_VERSION = 1;

export type ServiceId = "youtube" | "netflix" | "prime" | "unknown";

// ---- Relay (sidebar.html) -> web app ------------------------------------------------------------
export type ExtToWeb =
  | { ns: typeof NS; type: "hello"; protocol: number; extVersion: string; service: ServiceId; pageUrl: string; mode: "panel" | "call-window" }
  | { ns: typeof NS; type: "panel"; collapsed: boolean };

// ---- Web app -> relay ---------------------------------------------------------------------------
export type WebToExt =
  | { ns: typeof NS; type: "web-ready"; protocol: number }
  | { ns: typeof NS; type: "open-call-window"; dailyUrl: string }
  | { ns: typeof NS; type: "set-collapsed"; collapsed: boolean }
  | { ns: typeof NS; type: "log"; level: "info" | "warn" | "error"; text: string };

// ---- Content script <-> relay (via chrome.runtime ports through the background) ------------------
export type ContentToRelay =
  | { ns: typeof NS; type: "page-info"; service: ServiceId; pageUrl: string };

export type RelayToContent =
  | { ns: typeof NS; type: "set-collapsed"; collapsed: boolean };

// ---- Validation ---------------------------------------------------------------------------------
type AnyMsg = { ns: unknown; type: unknown };

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function base(v: unknown): v is AnyMsg {
  return isObj(v) && v.ns === NS && typeof v.type === "string";
}

const SERVICES: readonly ServiceId[] = ["youtube", "netflix", "prime", "unknown"];
const isStr = (v: unknown, max = 2048): v is string => typeof v === "string" && v.length <= max;
const isBool = (v: unknown): v is boolean => typeof v === "boolean";

export function isExtToWeb(v: unknown): v is ExtToWeb {
  if (!base(v)) return false;
  const m = v as Record<string, unknown>;
  switch (m.type) {
    case "hello":
      return (
        typeof m.protocol === "number" &&
        isStr(m.extVersion, 32) &&
        SERVICES.includes(m.service as ServiceId) &&
        isStr(m.pageUrl) &&
        (m.mode === "panel" || m.mode === "call-window")
      );
    case "panel":
      return isBool(m.collapsed);
    default:
      return false;
  }
}

export function isWebToExt(v: unknown): v is WebToExt {
  if (!base(v)) return false;
  const m = v as Record<string, unknown>;
  switch (m.type) {
    case "web-ready":
      return typeof m.protocol === "number";
    case "open-call-window":
      return isStr(m.dailyUrl, 512) && /^https:\/\/[a-z0-9-]+\.daily\.co\/[A-Za-z0-9_-]+$/.test(m.dailyUrl);
    case "set-collapsed":
      return isBool(m.collapsed);
    case "log":
      return (m.level === "info" || m.level === "warn" || m.level === "error") && isStr(m.text, 2000);
    default:
      return false;
  }
}

export function isContentToRelay(v: unknown): v is ContentToRelay {
  if (!base(v)) return false;
  const m = v as Record<string, unknown>;
  return m.type === "page-info" && SERVICES.includes(m.service as ServiceId) && isStr(m.pageUrl);
}

export function isRelayToContent(v: unknown): v is RelayToContent {
  if (!base(v)) return false;
  const m = v as Record<string, unknown>;
  return m.type === "set-collapsed" && isBool(m.collapsed);
}

export function detectService(url: string): ServiceId {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "unknown";
  }
  const h = u.hostname;
  if (h === "youtube.com" || h.endsWith(".youtube.com")) return "youtube";
  if (h === "netflix.com" || h.endsWith(".netflix.com")) return "netflix";
  if (h === "primevideo.com" || h.endsWith(".primevideo.com")) return "prime";
  if (/(^|\.)amazon\.(com|in)$/.test(h) && u.pathname.includes("/gp/video/")) return "prime";
  return "unknown";
}
