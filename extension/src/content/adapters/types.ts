import type { PlayerErrorCode, PlayerEvent, PlayerState } from "../../../../shared/protocol";

/** One per streaming site. Reads and controls that site's player. */
export interface PlayerAdapter {
  readonly name: string;
  getState(): PlayerState;
  play(): Promise<void>;
  pause(): void;
  seek(seconds: number): void;
  getVolume(): number; // 0..1
  setVolume(v: number): void; // local only, never synced
  onChange(cb: (e: PlayerEvent) => void): () => void;
  /** A problem the viewer should see (e.g. Netflix API missing), or null. */
  problem(): { code: PlayerErrorCode; text: string } | null;
  destroy(): void;
}

export const emptyState = (): PlayerState => ({
  attached: false, videoId: "", playing: false, position: 0, duration: 0, buffering: false, ad: false, volume: 1, at: Date.now(),
});

export const clampTime = (n: number) => (Number.isFinite(n) && n > 0 ? Math.min(n, 86400) : 0);
