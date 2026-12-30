// YouTube: drives the page's main <video> element directly (YouTube tolerates currentTime/play/pause).
import type { PlayerEvent, PlayerState } from "../../../../shared/protocol";
import { clampTime, emptyState, type PlayerAdapter } from "./types";

const PLAYER_SEL = "#movie_player";
const VIDEO_SEL = "#movie_player video.html5-main-video";
const SHORTS_VIDEO_SEL = "#shorts-player video.html5-main-video";

/** Video ID from the URL: /watch?v=ID, /shorts/ID, /live/ID. "" elsewhere (home, search, channel pages). */
export function youtubeVideoId(href: string): string {
  try {
    const u = new URL(href);
    if (u.pathname === "/watch") return (u.searchParams.get("v") ?? "").slice(0, 32);
    const m = /^\/(shorts|live)\/([A-Za-z0-9_-]{6,32})/.exec(u.pathname);
    return m ? m[2] : "";
  } catch {
    return "";
  }
}

export class YouTubeAdapter implements PlayerAdapter {
  readonly name = "youtube";
  private video: HTMLVideoElement | null = null;
  private videoId = "";
  private buffering = false;
  private ad = false;
  private subs = new Set<(e: PlayerEvent) => void>();
  private detachVideo: (() => void) | null = null;
  private timer: number;
  private onNavigate = () => this.check();

  constructor() {
    this.check();
    // Re-find the video, notice URL/ad changes. YouTube is a single-page app and swaps players.
    this.timer = window.setInterval(() => this.check(), 1000);
    document.addEventListener("yt-navigate-finish", this.onNavigate);
  }

  private emit(e: PlayerEvent) {
    for (const s of this.subs) s(e);
  }

  private findVideo(): HTMLVideoElement | null {
    const sel = location.pathname.startsWith("/shorts/") ? SHORTS_VIDEO_SEL : VIDEO_SEL;
    return document.querySelector<HTMLVideoElement>(sel);
  }

  private check() {
    const v = this.findVideo();
    if (v !== this.video) this.bind(v);

    const id = youtubeVideoId(location.href);
    if (id !== this.videoId) {
      this.videoId = id;
      this.emit("videochange");
    }
    this.updateBuffering();

    const player = document.querySelector(PLAYER_SEL);
    const ad = !!player && (player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting"));
    if (ad !== this.ad) {
      this.ad = ad;
      this.emit("ad");
    }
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

  getState(): PlayerState {
    const v = this.video;
    if (!v) return { ...emptyState(), videoId: this.videoId };
    return {
      attached: true,
      videoId: this.videoId,
      playing: !v.paused && !v.ended,
      position: clampTime(v.currentTime),
      duration: clampTime(v.duration),
      buffering: this.buffering,
      ad: this.ad,
      volume: v.volume,
      at: Date.now(),
    };
  }

  async play() {
    if (!this.video) throw new Error("No YouTube video found on this page");
    await this.video.play(); // rejects with NotAllowedError if autoplay is blocked
  }

  pause() {
    this.video?.pause();
  }

  seek(seconds: number) {
    if (!this.video) return;
    const max = Number.isFinite(this.video.duration) ? this.video.duration : seconds;
    this.video.currentTime = Math.max(0, Math.min(seconds, max));
  }

  getVolume() {
    return this.video?.volume ?? 1;
  }

  // Milestone 7 may switch this to YouTube's own player API so its volume slider stays in step.
  setVolume(vol: number) {
    if (this.video) this.video.volume = Math.max(0, Math.min(1, vol));
  }

  onChange(cb: (e: PlayerEvent) => void) {
    this.subs.add(cb);
    return () => void this.subs.delete(cb);
  }

  destroy() {
    clearInterval(this.timer);
    document.removeEventListener("yt-navigate-finish", this.onNavigate);
    this.detachVideo?.();
    this.subs.clear();
    this.video = null;
  }
}
