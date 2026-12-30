// Every message that crosses a boundary (page <-> content <-> background <-> sidebar relay <-> web app)
// is defined here. Each one carries `ns: "popcorn"` so we can ignore unrelated postMessage traffic.

export const NS = "popcorn" as const;
export const PROTOCOL_VERSION = 3;

/** Room codes: 16+ random URL-safe characters. */
export const ROOM_CODE_RE = /^[A-Za-z0-9_-]{16,64}$/;

export type ServiceId = "youtube" | "netflix" | "prime" | "unknown";

// ---- Profile (stored in chrome.storage.local so it is shared across sites) ------------------------
export const AVATARS = ["🍿", "🎬", "🦊", "🐼", "🐸", "🐙", "🦄", "🐯", "🐵", "🐧", "🌵", "🍕"] as const;
export const ACCESS_CODE_RE = /^[A-Za-z0-9_-]{20,128}$/;

export interface Profile {
  name: string; // 1..32 chars
  avatar: string; // one of AVATARS
  accessCode: string; // "" if not set; only needed to create a party
}

// ---- Player ------------------------------------------------------------------------------------
export type PlayerEvent = "play" | "pause" | "seek" | "buffering" | "videochange" | "ad";

export interface PlayerState {
  attached: boolean; // a main <video> was found
  videoId: string; // "" when not on a playable title
  playing: boolean;
  position: number; // seconds
  duration: number; // seconds, 0 if unknown
  buffering: boolean;
  ad: boolean; // an ad is showing: don't broadcast or apply sync
  volume: number; // 0..1, local only, never synced
  at: number; // Date.now() when sampled
  debug?: string; // adapter diagnostics, shown in the Player (dev) tab only
}

export type PlayerCommand =
  | { cmd: "play" }
  | { cmd: "pause" }
  | { cmd: "seek"; seconds: number }
  | { cmd: "set-volume"; volume: number }
  | { cmd: "get-state" };

/** "user" = caused by the viewer on the page; "command" = an echo of a command we applied. */
export type EventCause = "user" | "command";

export type PlayerErrorCode = "no-adapter" | "no-video" | "api-missing" | "command-failed";

// ---- Relay (sidebar.html) -> web app ------------------------------------------------------------
export type ExtToWeb =
  | { ns: typeof NS; type: "hello"; protocol: number; extVersion: string; service: ServiceId; pageUrl: string; mode: "panel" | "call-window"; invite: string | null; profile: Profile | null }
  | { ns: typeof NS; type: "link"; content: boolean } // is the page's content script currently connected?
  | { ns: typeof NS; type: "panel"; collapsed: boolean } // sidebar collapsed to the small tab?
  | { ns: typeof NS; type: "player-event"; event: PlayerEvent; cause: EventCause; state: PlayerState }
  | { ns: typeof NS; type: "player-state"; state: PlayerState }
  | { ns: typeof NS; type: "player-error"; code: PlayerErrorCode; text: string };

// ---- Web app -> relay ---------------------------------------------------------------------------
export type WebToExt =
  | { ns: typeof NS; type: "web-ready"; protocol: number }
  | { ns: typeof NS; type: "open-call-window"; dailyUrl: string }
  | { ns: typeof NS; type: "set-collapsed"; collapsed: boolean }
  // asUser: treat the resulting player events as the viewer's own actions (shared with the party),
  // instead of echoes of a sync command. Used by on-screen controls.
  | { ns: typeof NS; type: "player-command"; command: PlayerCommand; asUser?: boolean }
  | { ns: typeof NS; type: "room-joined"; roomCode: string | null } // remembered by the tab so a refresh rejoins
  | { ns: typeof NS; type: "save-profile"; profile: Profile }
  | { ns: typeof NS; type: "set-badge"; count: number } // unread count on the collapsed tab
  | { ns: typeof NS; type: "log"; level: "info" | "warn" | "error"; text: string };

// ---- Content script <-> relay (ports, routed by the background) ---------------------------------
export type ContentToRelay =
  | { ns: typeof NS; type: "page-info"; service: ServiceId; pageUrl: string; invite: string | null }
  | { ns: typeof NS; type: "panel"; collapsed: boolean }
  | { ns: typeof NS; type: "player-event"; event: PlayerEvent; cause: EventCause; state: PlayerState }
  | { ns: typeof NS; type: "player-state"; state: PlayerState }
  | { ns: typeof NS; type: "player-error"; code: PlayerErrorCode; text: string };

export type RelayToContent =
  | { ns: typeof NS; type: "set-collapsed"; collapsed: boolean }
  | { ns: typeof NS; type: "player-command"; command: PlayerCommand; asUser?: boolean }
  | { ns: typeof NS; type: "room-joined"; roomCode: string | null }
  | { ns: typeof NS; type: "set-badge"; count: number };

// ---- Background -> either port end ---------------------------------------------------------------
export type PortControl =
  | { ns: typeof NS; type: "peer-ready" } // the other end is connected (resend your state)
  | { ns: typeof NS; type: "peer-waiting" } // you're connected, the other end isn't yet
  | { ns: typeof NS; type: "peer-gone" }; // the other end disconnected

// ---- Validation ---------------------------------------------------------------------------------
function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function base(v: unknown): v is Record<string, unknown> & { type: string } {
  return isObj(v) && v.ns === NS && typeof v.type === "string";
}

const SERVICES: readonly ServiceId[] = ["youtube", "netflix", "prime", "unknown"];
const EVENTS: readonly PlayerEvent[] = ["play", "pause", "seek", "buffering", "videochange", "ad"];
const ERRORS: readonly PlayerErrorCode[] = ["no-adapter", "no-video", "api-missing", "command-failed"];
const MAX_SECONDS = 60 * 60 * 24; // 24 h

const isStr = (v: unknown, max = 2048): v is string => typeof v === "string" && v.length <= max;
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isNum = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const isInvite = (v: unknown): v is string | null => v === null || (typeof v === "string" && ROOM_CODE_RE.test(v));
const isVideoId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9._:-]{0,128}$/.test(v);

export function isProfile(v: unknown): v is Profile {
  return (
    isObj(v) &&
    typeof v.name === "string" && v.name.trim().length >= 1 && v.name.length <= 32 &&
    (AVATARS as readonly string[]).includes(v.avatar as string) &&
    typeof v.accessCode === "string" && (v.accessCode === "" || ACCESS_CODE_RE.test(v.accessCode))
  );
}

export function isPlayerState(v: unknown): v is PlayerState {
  return (
    isObj(v) &&
    isBool(v.attached) &&
    isVideoId(v.videoId) &&
    isBool(v.playing) &&
    isNum(v.position, 0, MAX_SECONDS) &&
    isNum(v.duration, 0, MAX_SECONDS) &&
    isBool(v.buffering) &&
    isBool(v.ad) &&
    isNum(v.volume, 0, 1) &&
    isNum(v.at, 0, Number.MAX_SAFE_INTEGER) &&
    (v.debug === undefined || isStr(v.debug, 400))
  );
}

export function isPlayerCommand(v: unknown): v is PlayerCommand {
  if (!isObj(v)) return false;
  switch (v.cmd) {
    case "play":
    case "pause":
    case "get-state":
      return true;
    case "seek":
      return isNum(v.seconds, 0, MAX_SECONDS);
    case "set-volume":
      return isNum(v.volume, 0, 1);
    default:
      return false;
  }
}

const isEvent = (v: unknown): v is PlayerEvent => EVENTS.includes(v as PlayerEvent);
const isCause = (v: unknown): v is EventCause => v === "user" || v === "command";

// Shared by ContentToRelay and ExtToWeb, which carry the same player messages.
function isPlayerMsg(m: Record<string, unknown> & { type: string }): boolean {
  switch (m.type) {
    case "player-event":
      return isEvent(m.event) && isCause(m.cause) && isPlayerState(m.state);
    case "player-state":
      return isPlayerState(m.state);
    case "player-error":
      return ERRORS.includes(m.code as PlayerErrorCode) && isStr(m.text, 500);
    default:
      return false;
  }
}

export function isExtToWeb(v: unknown): v is ExtToWeb {
  if (!base(v)) return false;
  switch (v.type) {
    case "hello":
      return (
        typeof v.protocol === "number" &&
        isStr(v.extVersion, 32) &&
        SERVICES.includes(v.service as ServiceId) &&
        isStr(v.pageUrl) &&
        (v.mode === "panel" || v.mode === "call-window") &&
        isInvite(v.invite) &&
        (v.profile === null || isProfile(v.profile))
      );
    case "link":
      return isBool(v.content);
    case "panel":
      return isBool(v.collapsed);
    default:
      return isPlayerMsg(v);
  }
}

export function isWebToExt(v: unknown): v is WebToExt {
  if (!base(v)) return false;
  switch (v.type) {
    case "web-ready":
      return typeof v.protocol === "number";
    case "open-call-window":
      return isStr(v.dailyUrl, 512) && /^https:\/\/[a-z0-9-]+\.daily\.co\/[A-Za-z0-9_-]+$/.test(v.dailyUrl);
    case "set-collapsed":
      return isBool(v.collapsed);
    case "player-command":
      return isPlayerCommand(v.command) && (v.asUser === undefined || isBool(v.asUser));
    case "room-joined":
      return isInvite(v.roomCode);
    case "save-profile":
      return isProfile(v.profile);
    case "set-badge":
      return isNum(v.count, 0, 999) && Number.isInteger(v.count);
    case "log":
      return (v.level === "info" || v.level === "warn" || v.level === "error") && isStr(v.text, 2000);
    default:
      return false;
  }
}

export function isContentToRelay(v: unknown): v is ContentToRelay {
  if (!base(v)) return false;
  if (v.type === "page-info") return SERVICES.includes(v.service as ServiceId) && isStr(v.pageUrl) && isInvite(v.invite);
  if (v.type === "panel") return isBool(v.collapsed);
  return isPlayerMsg(v);
}

export function isRelayToContent(v: unknown): v is RelayToContent {
  if (!base(v)) return false;
  if (v.type === "set-collapsed") return isBool(v.collapsed);
  if (v.type === "player-command") return isPlayerCommand(v.command) && (v.asUser === undefined || isBool(v.asUser));
  if (v.type === "room-joined") return isInvite(v.roomCode);
  if (v.type === "set-badge") return isNum(v.count, 0, 999) && Number.isInteger(v.count);
  return false;
}

export function isPortControl(v: unknown): v is PortControl {
  return base(v) && (v.type === "peer-ready" || v.type === "peer-waiting" || v.type === "peer-gone");
}

/** The page URL with our invite parameter removed (what we share and compare). */
export function stripInvite(url: string): string {
  try {
    const u = new URL(url);
    u.searchParams.delete("popcorn");
    return u.toString();
  } catch {
    return url;
  }
}

export function inviteLink(pageUrl: string, roomCode: string): string {
  const u = new URL(stripInvite(pageUrl));
  u.searchParams.set("popcorn", roomCode);
  return u.toString();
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
