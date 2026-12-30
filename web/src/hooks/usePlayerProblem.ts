// Site problems reported by the extension's adapter (e.g. Netflix API missing, Prime player not open).
// The extension re-sends them every 2 s while they last, so a notice clears itself ~5 s after they stop.
import { useEffect, useRef, useState } from "react";
import type { PlayerErrorCode } from "../../../shared/protocol";
import { onExtMessage } from "../lib/bridge";

const SHOWN: PlayerErrorCode[] = ["api-missing", "no-video", "no-adapter"];

export function usePlayerProblem() {
  const [problem, setProblem] = useState<{ code: PlayerErrorCode; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const off = onExtMessage((m) => {
      if (m.type === "player-error" && SHOWN.includes(m.code)) {
        setProblem({ code: m.code, text: m.text });
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setProblem(null), 5000);
      } else if ((m.type === "player-state" || m.type === "player-event") && m.state.attached && m.state.videoId) {
        // A working player clears "press play" style notices at once.
        setProblem((p) => (p?.code === "no-video" ? null : p));
      }
    });
    return () => {
      off();
      clearTimeout(timer.current);
    };
  }, []);
  return problem;
}
