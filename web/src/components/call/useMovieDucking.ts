// Lowers the movie while any friend in the call speaks (if this viewer switched it on).
import { useAudioLevelObserver } from "@daily-co/daily-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { onExtMessage, send } from "../../lib/bridge";
import { Ducker } from "../../lib/duck";

const THRESHOLD = 0.05;
const HOLD_MS = 400; // gaps between words don't count as silence

export function useMovieDucking(enabled: boolean) {
  const [talking, setTalking] = useState<Record<string, boolean>>({});
  const ducker = useRef<Ducker | null>(null);

  useEffect(() => {
    const d = new Ducker({
      setVolume: (volume) => send({ type: "player-command", command: { cmd: "set-volume", volume } }),
      now: Date.now,
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (t) => window.clearTimeout(t as number),
    });
    ducker.current = d;
    const off = onExtMessage((m) => {
      if (m.type === "player-state" || m.type === "player-event") d.onVolume(m.state.volume);
    });
    send({ type: "player-command", command: { cmd: "get-state" } });
    return () => {
      off();
      d.destroy(); // leaving the call puts the movie back
      ducker.current = null;
    };
  }, []);

  useEffect(() => {
    ducker.current?.setEnabled(enabled);
    if (enabled) send({ type: "player-command", command: { cmd: "get-state" } }); // fresh volume
  }, [enabled]);

  const anyTalking = Object.values(talking).some(Boolean);
  useEffect(() => {
    ducker.current?.onSpeaking(anyTalking);
  }, [anyTalking]);

  /** Reporters call this with each remote participant's speaking state. */
  return useCallback((id: string, on: boolean) => {
    setTalking((t) => (!!t[id] === on ? t : { ...t, [id]: on }));
  }, []);
}

/** Invisible: reports whether one remote participant is speaking. */
export function SpeakingReporter({ sessionId, onChange }: { sessionId: string; onChange: (id: string, on: boolean) => void }) {
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useAudioLevelObserver(sessionId, (level) => {
    if (level < THRESHOLD) return;
    last.current = Date.now();
    onChange(sessionId, true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onChange(sessionId, Date.now() - last.current < HOLD_MS), HOLD_MS);
  });
  useEffect(() => () => {
    clearTimeout(timer.current);
    onChange(sessionId, false); // left the call
  }, [sessionId, onChange]);
  return null;
}
