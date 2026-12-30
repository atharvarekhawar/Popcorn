import { useAudioLevelObserver } from "@daily-co/daily-react";
import { useRef, useState } from "react";

const THRESHOLD = 0.04; // ignore very quiet background noise
const HOLD_MS = 400; // keep the outline briefly so it doesn't flicker between words

/** True while this participant is audibly speaking (from Daily's audio level observer). */
export function useSpeaking(sessionId: string) {
  const [speaking, setSpeaking] = useState(false);
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useAudioLevelObserver(sessionId, (level) => {
    if (level < THRESHOLD) return;
    last.current = Date.now();
    setSpeaking(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSpeaking(Date.now() - last.current < HOLD_MS), HOLD_MS);
  });
  return speaking;
}
