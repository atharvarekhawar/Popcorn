// Live view of the page's player, fed by the extension, plus a way to send it commands.
import { useCallback, useEffect, useState } from "react";
import type { EventCause, PlayerCommand, PlayerErrorCode, PlayerEvent, PlayerState } from "../../../shared/protocol";
import { onExtMessage, send } from "../lib/bridge";

export type PlayerLogEntry =
  | { kind: "event"; at: number; event: PlayerEvent; cause: EventCause; state: PlayerState }
  | { kind: "error"; at: number; code: PlayerErrorCode; text: string }
  | { kind: "command"; at: number; command: PlayerCommand }
  | { kind: "link"; at: number; connected: boolean };

const MAX_LOG = 100;

export function usePlayer() {
  const [state, setState] = useState<PlayerState | null>(null);
  const [linked, setLinked] = useState(false);
  const [error, setError] = useState<{ code: PlayerErrorCode; text: string } | null>(null);
  const [log, setLog] = useState<PlayerLogEntry[]>([]);

  const push = useCallback((e: PlayerLogEntry) => setLog((l) => [...l.slice(-(MAX_LOG - 1)), e]), []);

  useEffect(() => {
    const off = onExtMessage((m) => {
      switch (m.type) {
        case "link":
          setLinked(m.content);
          push({ kind: "link", at: Date.now(), connected: m.content });
          break;
        case "player-state":
          setLinked(true);
          setState(m.state);
          break;
        case "player-event":
          setLinked(true);
          setState(m.state);
          setError(null);
          push({ kind: "event", at: Date.now(), event: m.event, cause: m.cause, state: m.state });
          break;
        case "player-error":
          setError({ code: m.code, text: m.text });
          push({ kind: "error", at: Date.now(), code: m.code, text: m.text });
          break;
      }
    });
    return () => void off();
  }, [push]);

  const command = useCallback(
    (c: PlayerCommand) => {
      if (c.cmd !== "get-state") push({ kind: "command", at: Date.now(), command: c });
      send({ type: "player-command", command: c, asUser: true }); // on-screen control = the viewer's own action
    },
    [push],
  );

  const clearLog = useCallback(() => setLog([]), []);

  return { state, linked, error, log, command, clearLog };
}

/** Position extrapolated to "now" while playing (the state is sampled at `state.at`). */
export function livePosition(s: PlayerState, now = Date.now()) {
  return s.playing && !s.buffering && !s.ad ? s.position + (now - s.at) / 1000 : s.position;
}

export function formatTime(sec: number) {
  const t = Math.max(0, Math.floor(sec));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? h + ":" : ""}${mm}:${String(s).padStart(2, "0")}`;
}
