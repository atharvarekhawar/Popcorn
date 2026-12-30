// Chat state for one room: messages, who's typing, floating reactions, unread count while collapsed.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { send } from "../lib/bridge";
import { createTypingReporter, sendMessage, subscribeMessages, subscribeTyping, type ChatMessage } from "../lib/chat";
import { db, serverNow } from "../lib/firebase";
import type { Who } from "../lib/rooms";

export interface Floater {
  id: string;
  emoji: string;
  name: string;
  left: number; // % across the panel
}

const FLOAT_MS = 2600;
const REACTION_GAP_MS = 250;

export function useChat(roomCode: string, who: Who, collapsed: boolean) {
  const database = db!;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [typingUids, setTypingUids] = useState<string[]>([]);
  const [floaters, setFloaters] = useState<Floater[]>([]);
  const [unread, setUnread] = useState(0);
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;
  const lastReaction = useRef(0);

  const reporter = useMemo(() => createTypingReporter(database, roomCode, who.uid), [database, roomCode, who.uid]);
  useEffect(() => () => reporter.stop(), [reporter]);

  useEffect(() => {
    setMessages([]);
    const offMsgs = subscribeMessages(database, roomCode, serverNow, (m, live) => {
      if (m.type === "reaction") {
        if (!live) return; // old reactions aren't shown again
        const f: Floater = { id: m.id, emoji: m.text, name: m.name, left: 10 + Math.random() * 70 };
        setFloaters((fs) => [...fs.slice(-15), f]);
        setTimeout(() => setFloaters((fs) => fs.filter((x) => x.id !== f.id)), FLOAT_MS);
        return;
      }
      setMessages((ms) => (ms.some((x) => x.id === m.id) ? ms : [...ms, m]));
      if (live && collapsedRef.current && m.uid !== who.uid && m.type === "text") setUnread((n) => n + 1);
    });
    const offTyping = subscribeTyping(database, roomCode, setTypingUids);
    return () => {
      offMsgs();
      offTyping();
    };
  }, [database, roomCode, who.uid]);

  // Unread badge on the collapsed tab; cleared when the panel opens.
  useEffect(() => {
    if (!collapsed) setUnread(0);
  }, [collapsed]);
  useEffect(() => {
    send({ type: "set-badge", count: Math.min(unread, 999) });
  }, [unread]);
  useEffect(() => () => send({ type: "set-badge", count: 0 }), []);

  const sendText = useCallback(
    (text: string) => {
      reporter.stop();
      return sendMessage(database, roomCode, who, "text", text);
    },
    [database, roomCode, who, reporter],
  );

  const react = useCallback(
    (emoji: string) => {
      const now = Date.now();
      if (now - lastReaction.current < REACTION_GAP_MS) return;
      lastReaction.current = now;
      void sendMessage(database, roomCode, who, "reaction", emoji).catch(() => {});
    },
    [database, roomCode, who],
  );

  const othersTyping = typingUids.filter((u) => u !== who.uid);

  return { messages, othersTyping, floaters, sendText, react, onKeystroke: reporter.keystroke, unread };
}
