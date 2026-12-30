// Shared machinery for adapters built on a page's <video> element: finding it, listening to it,
// deriving buffering, and noticing video/ad changes. Sites override only what differs.
import type { PlayerErrorCode, PlayerEvent, PlayerState } from "../../../../shared/protocol";
import { clampTime, emptyState, type PlayerAdapter } from "./types";

export abstract class VideoElementAdapter implements PlayerAdapter {
  abstract readonly name: string;
  protected video: HTMLVideoElement | null = null;
  private videoId = "";
  private buffering = false;
  private ad = false;
  private subs = new Set<(e: PlayerEvent) => void>();
  private detachVideo: (() => void) | null = null;
  private timer: number | undefined;
  private started = false;

  // ---- what each site provides -------------------------------------------------------------------
  /** The main title's <video>, or null (player closed, only previews on the page). */
  protected abstract findVideo(): HTMLVideoElement | null;
  /** Stable ID of what's playing ("" if unknown). */
  protected abstract readVideoId(): string;
  /** Is an ad showing right now? */
  protected abstract readAd(): boolean;

  protected readPosition(v: HTMLVideoElement): number {
    return v.currentTime;
  }
  protected readDuration(v: HTMLVideoElement): number {
    return v.duration;
  }
  protected writeSeek(v: HTMLVideoElement, seconds: number): void {
    const max = Number.isFinite(v.duration) ? v.duration : seconds;
    v.currentTime = Math.max(0, Math.min(seconds, max));
  }
  protected async doPlay(v: HTMLVideoElement): Promise<void> {
    await v.play(); // rejects with NotAllowedError if autoplay is blocked
  }
  protected doPause(v: HTMLVideoElement): void {
    v.pause();
  }
  protected readVolume(v: HTMLVideoElement): number {
    return v.volume;
  }
  protected writeVolume(v: HTMLVideoElement, vol: number): void {
    v.volume = vol;
  }
  /** Called on every check, after the common work (e.g. Prime's time-offset sampling). */
  protected onCheck(): void {}
  /** Diagnostics for the Player (dev) tab. */
  protected debugInfo(): string | undefined {
    return undefined;
  }
  problem(): { code: PlayerErrorCode; text: string } | null {
    return null;
  }

  // ---- lifecycle -----------------------------------------------------------------------------------
  /** Call once after construction (subclass fields must exist before the first check). */
  start(pollMs = 1000) {
    if (this.started) return;
    this.started = true;
    this.check();
    this.timer = window.setInterval(() => this.check(), pollMs);
  }

  destroy() {
    clearInterval(this.timer);
    this.detachVideo?.();
    this.subs.clear();
    this.video = null;
  }

  protected emit(e: PlayerEvent) {
    for (const s of this.subs) s(e);
  }

  /** Re-find the video and notice changes. Sites are single-page apps that swap players. */
  protected check() {
    const v = this.findVideo();
    if (v !== this.video) this.bind(v);

    const id = this.readVideoId();
    if (id !== this.videoId) {
      this.videoId = id;
      this.emit("videochange");
    }

    const ad = !!this.video && this.readAd();
    if (ad !== this.ad) {
      this.ad = ad;
      this.emit("ad");
    }
    this.updateBuffering();
    this.onCheck();
  }

  /**
   * Buffering = trying to play but not enough data. Derived from the element itself (not tracked from
   * individual events), so a missed "playing" event can never leave us stuck as buffering.
   */
  private updateBuffering() {
    const v = this.video;
    const b = !!v && !v.paused && !v.ended && v.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
    if (b === this.buffering) return;
    this.buffering = b;
    this.emit("buffering");
  }

  private bind(v: HTMLVideoElement | null) {
    this.detachVideo?.();
    this.detachVideo = null;
    this.video = v;
    this.updateBuffering();
    if (!v) return;
    const upd = () => this.updateBuffering();
    const handlers: [string, () => void][] = [
      ["play", () => { this.emit("play"); upd(); }],
      ["pause", () => { upd(); this.emit("pause"); }],
      ["seeked", () => { upd(); this.emit("seek"); }],
      ["waiting", upd],
      ["playing", upd],
      ["canplay", upd],
      ["canplaythrough", upd],
      ["emptied", upd],
      ["loadeddata", upd],
      ["loadedmetadata", () => this.check()],
    ];
    for (const [t, h] of handlers) v.addEventListener(t, h);
    this.detachVideo = () => { for (const [t, h] of handlers) v.removeEventListener(t, h); };
  }

  // ---- PlayerAdapter -------------------------------------------------------------------------------
  getState(): PlayerState {
    const v = this.video;
    const debug = this.debugInfo()?.slice(0, 400);
    if (!v) return { ...emptyState(), videoId: this.videoId, ...(debug ? { debug } : {}) };
    return {
      attached: true,
      videoId: this.videoId,
      playing: !v.paused && !v.ended,
      position: clampTime(this.readPosition(v)),
      duration: clampTime(this.readDuration(v)),
      buffering: this.buffering,
      ad: this.ad,
      volume: Math.max(0, Math.min(1, this.readVolume(v))),
      at: Date.now(),
      ...(debug ? { debug } : {}),
    };
  }

  async play() {
    if (!this.video) throw new Error(`No ${this.name} video found on this page`);
    await this.doPlay(this.video);
  }

  pause() {
    if (this.video) this.doPause(this.video);
  }

  seek(seconds: number) {
    if (this.video) this.writeSeek(this.video, seconds);
  }

  getVolume() {
    return this.video ? this.readVolume(this.video) : 1;
  }

  setVolume(vol: number) {
    if (this.video) this.writeVolume(this.video, Math.max(0, Math.min(1, vol)));
  }

  onChange(cb: (e: PlayerEvent) => void) {
    this.subs.add(cb);
    return () => void this.subs.delete(cb);
  }
}

/** Largest visible, non-tiny <video> among the candidates (ignores hidden previews/thumbnails). */
export function largestVisibleVideo(candidates: Iterable<HTMLVideoElement>, minArea = 200 * 120): HTMLVideoElement | null {
  let best: HTMLVideoElement | null = null;
  let bestArea = minArea;
  for (const v of candidates) {
    const r = v.getBoundingClientRect();
    const area = r.width * r.height;
    if (area < bestArea) continue;
    const st = getComputedStyle(v);
    if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) continue;
    best = v;
    bestArea = area;
  }
  return best;
}
