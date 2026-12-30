// Netflix: events come from the <video> element (reading it is safe); every control (play, pause, seek,
// volume) goes through Netflix's own player API via the main-world bridge (netflix-main.ts), because
// setting video.currentTime breaks Netflix playback. API times are milliseconds.
import type { PlayerErrorCode } from "../../../../shared/protocol";
import { VideoElementAdapter, largestVisibleVideo } from "./base";
import { netflixVideoId } from "./parse";

const NSB = "popcorn-nf";
const ACK_TIMEOUT_MS = 2000;
const FRESH_MS = 1500;
const API_GRACE_MS = 5000; // how long the API may be missing on a /watch page before we report it

// Ad breaks (ad-supported plans). Netflix doesn't document these; verified/extended on the live site.
const AD_SELECTORS = ['[data-uia="ads-info-container"]', '[data-uia*="ad-break"]', '[data-uia="ads-info-text"]', ".watch-video--ads-info"];

type ApiState = { t: number; d: number; paused: boolean; volume: number; at: number };

export class NetflixAdapter extends VideoElementAdapter {
  readonly name = "netflix";
  private api: ApiState | null = null;
  private apiOkAt = 0;
  private watchSince = 0;
  private nextId = 1;
  private pending = new Map<number, (ok: boolean) => void>();
  private onMessage = (e: MessageEvent) => {
    if (e.source !== window) return;
    const m = e.data as Record<string, unknown> | null;
    if (!m || m.ns !== NSB || m.dir !== "to-content") return;
    if (m.type === "state") {
      if (m.ok === true && typeof m.t === "number" && Number.isFinite(m.t)) {
        this.api = { t: m.t, d: Number(m.d) || 0, paused: m.paused === true, volume: Number(m.volume) || 0, at: Date.now() };
        this.apiOkAt = Date.now();
      } else {
        this.api = null;
      }
    } else if (m.type === "ack" && typeof m.id === "number") {
      this.pending.get(m.id)?.(m.ok === true);
      this.pending.delete(m.id);
    }
  };

  constructor() {
    super();
    window.addEventListener("message", this.onMessage);
    this.toPage({ cmd: "start" });
  }

  private toPage(msg: Record<string, unknown>) {
    window.postMessage({ ns: NSB, dir: "to-page", ...msg }, location.origin);
  }

  /** Sends a command to Netflix's API; resolves true if it was applied. */
  private command(cmd: string, extra: Record<string, unknown> = {}): Promise<boolean> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        this.pending.delete(id);
        resolve(false);
      }, ACK_TIMEOUT_MS);
      this.pending.set(id, (ok) => {
        clearTimeout(t);
        resolve(ok);
      });
      this.toPage({ cmd, id, ...extra });
    });
  }

  private apiFresh() {
    return !!this.api && Date.now() - this.api.at < FRESH_MS;
  }

  // ---- site specifics --------------------------------------------------------------------------------
  protected findVideo() {
    if (!netflixVideoId(location.href)) return null; // only the /watch player, never browse-page previews
    return document.querySelector<HTMLVideoElement>(".watch-video video") ?? largestVisibleVideo(document.querySelectorAll("video"));
  }

  protected readVideoId() {
    return netflixVideoId(location.href);
  }

  protected readAd() {
    return AD_SELECTORS.some((s) => {
      const el = document.querySelector<HTMLElement>(s);
      return !!el && el.offsetParent !== null;
    });
  }

  protected onCheck() {
    if (netflixVideoId(location.href)) this.watchSince ||= Date.now();
    else this.watchSince = 0;
  }

  protected readPosition(v: HTMLVideoElement) {
    if (!this.apiFresh()) return v.currentTime;
    const a = this.api!;
    const drift = a.paused ? 0 : (Date.now() - a.at) / 1000;
    return a.t / 1000 + drift;
  }

  protected readDuration(v: HTMLVideoElement) {
    return this.apiFresh() && this.api!.d > 0 ? this.api!.d / 1000 : v.duration;
  }

  protected writeSeek(_v: HTMLVideoElement, seconds: number) {
    // Never touch currentTime on Netflix.
    void this.command("seek", { ms: Math.max(0, seconds) * 1000 });
  }

  protected async doPlay(v: HTMLVideoElement) {
    if (await this.command("play")) return;
    await v.play(); // API unavailable: the element's play() is safe on Netflix
  }

  protected doPause(v: HTMLVideoElement) {
    void this.command("pause").then((ok) => {
      if (!ok) v.pause();
    });
  }

  protected readVolume(v: HTMLVideoElement) {
    return this.apiFresh() ? this.api!.volume : v.volume;
  }

  protected writeVolume(_v: HTMLVideoElement, vol: number) {
    void this.command("volume", { v: vol });
  }

  protected debugInfo() {
    const a = this.api;
    return `api=${a ? `ok t=${(a.t / 1000).toFixed(1)}s age=${Date.now() - a.at}ms` : "none"} ct=${this.video?.currentTime.toFixed(1) ?? "-"}`;
  }

  problem(): { code: PlayerErrorCode; text: string } | null {
    if (!this.watchSince || !this.video) return null;
    const missingFor = Date.now() - Math.max(this.apiOkAt, this.watchSince);
    if (missingFor > API_GRACE_MS) {
      return {
        code: "api-missing",
        text: "Netflix's player controls can't be reached (Netflix may have changed something). Sync can't control this video right now; try refreshing the page.",
      };
    }
    return null;
  }

  destroy() {
    this.toPage({ cmd: "stop" });
    window.removeEventListener("message", this.onMessage);
    for (const r of this.pending.values()) r(false);
    this.pending.clear();
    super.destroy();
  }
}
