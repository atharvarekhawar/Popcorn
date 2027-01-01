// "Show diagnostics" (profile setting): reveals the Player (dev) tab for troubleshooting adapters.
// Local to this browser and site; off by default.
import { useSyncExternalStore } from "react";

const KEY = "popcorn:diagnostics";
const listeners = new Set<() => void>();

function read() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setDiagnostics(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* storage blocked */
  }
  listeners.forEach((l) => l());
}

export function useDiagnostics() {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, read);
}
