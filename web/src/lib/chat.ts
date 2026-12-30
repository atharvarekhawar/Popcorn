// Chat, reactions, system lines and typing, stored under rooms/{room}/messages and /typing.
import {
  limitToLast, onChildAdded, onValue, push, query, ref, serverTimestamp, set, type Database,
} from "firebase/database";
import type { Who } from "./rooms";

export type MessageType = "text" | "system" | "reaction";

export interface ChatMessage {
  id: string;
  uid: string;
  name: string;
  avatar: string;
  type: MessageType;
  text: string;
  at: number;
}

export const MAX_TEXT = 500;
export const HISTORY_LIMIT = 100;

/** A reaction is a single emoji (possibly with modifiers/ZWJ), never letters or digits. */
export function isEmojiOnly(s: string) {
  return s.length > 0 && s.length <= 16 && /\p{Extended_Pictographic}/u.test(s) && !/[\p{L}\p{N}]/u.test(s.replace(/[\u{1F3FB}-\u{1F3FF}]/gu, ""));
}

export function sendMessage(db: Database, roomCode: string, who: Who, type: MessageType, text: string) {
  const clean = type === "text" ? text.trim().slice(0, MAX_TEXT) : text.slice(0, MAX_TEXT);
  if (!clean) return Promise.resolve();
  if (type === "reaction" && !isEmojiOnly(clean)) return Promise.resolve();
  return set(push(ref(db, `rooms/${roomCode}/messages`)), {
    uid: who.uid, name: who.name, avatar: who.avatar, type, text: clean, at: serverTimestamp(),
  });
}

/**
 * Streams the last HISTORY_LIMIT messages, then each new one (incremental: never re-downloads the list).
 * `live` is false for messages sent before we subscribed (so old reactions don't float up again).
 */
export function subscribeMessages(db: Database, roomCode: string, serverNow: () => number, onMessage: (m: ChatMessage, live: boolean) => void) {
  const since = serverNow() - 1000;
  const q = query(ref(db, `rooms/${roomCode}/messages`), limitToLast(HISTORY_LIMIT));
  return onChildAdded(q, (s) => {
    const v = s.val();
    if (!v || typeof v.text !== "string") return;
    const at = Number(v.at) || serverNow();
    onMessage({ id: s.key!, uid: v.uid, name: v.name, avatar: v.avatar, type: v.type, text: v.text, at }, at >= since);
  });
}

export function subscribeTyping(db: Database, roomCode: string, cb: (uids: string[]) => void) {
  return onValue(ref(db, `rooms/${roomCode}/typing`), (s) => {
    const v = (s.val() ?? {}) as Record<string, boolean>;
    cb(Object.keys(v).filter((k) => v[k]));
  });
}

/** Writes the typing flag only on changes: start typing, then stop after idleMs or on send. */
export function createTypingReporter(db: Database, roomCode: string, uid: string, idleMs = 4000) {
  const r = ref(db, `rooms/${roomCode}/typing/${uid}`);
  let typing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    if (!typing) return;
    typing = false;
    void set(r, null).catch(() => {});
  };
  return {
    keystroke() {
      clearTimeout(timer);
      timer = setTimeout(stop, idleMs);
      if (typing) return;
      typing = true;
      void set(r, true).catch(() => {});
    },
    stop,
  };
}
