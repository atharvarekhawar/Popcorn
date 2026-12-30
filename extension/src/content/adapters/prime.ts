// Prime Video (primevideo.com and amazon.* /gp/video). Undocumented player, so:
//  - pick the visible main-title <video> inside the player (ignore trailers/previews), re-checked every second;
//  - video ID = title ID (URL or page) + episode (from the player's subtitle), since the URL often doesn't
//    change when playback starts or moves to the next episode;
//  - video.currentTime can include a stream offset and differ between viewers, so positions are corrected
//    by the offset to the on-screen time indicator (median of recent samples);
//  - ads inside the stream are detected and reported, so sync pauses for that viewer and resyncs after.
import type { PlayerErrorCode } from "../../../../shared/protocol";
import { VideoElementAdapter, largestVisibleVideo } from "./base";
import { OffsetEstimator, primeEpisodeKey, primeTitleIdFromUrl, primeVideoId } from "./parse";

// Player containers seen on Prime's web player (several generations); first match wins.
const PLAYER_ROOTS = ["#dv-web-player", ".webPlayerSDKContainer", ".webPlayerContainer", "[class*='webPlayerSDKContainer']"];
const TIME_SEL = ".atvwebplayersdk-timeindicator-text, [class*='timeindicator-text']";
const TITLE_SEL = ".atvwebplayersdk-title-text, [class*='atvwebplayersdk-title-text']";
const SUBTITLE_SEL = ".atvwebplayersdk-subtitle-text, [class*='atvwebplayersdk-subtitle-text']";
const AD_SEL = "[class*='atvwebplayersdk-ad-timer'], [class*='adtimeindicator'], [class*='ad-timer-text'], [class*='atvwebplayersdk-ad-indicator']";
const SAMPLE_MS = 250;
const MAX_OFFSET_S = 86400;

export class PrimeAdapter extends VideoElementAdapter {
  readonly name = "prime";
  private offset = new OffsetEstimator();
  private sampler: number;
  private lastId = "";

  constructor() {
    super();
    // The on-screen clock changes once a second; sampling at 4 Hz pins down when it changes (±0.25 s).
    this.sampler = window.setInterval(() => this.sampleOffset(), SAMPLE_MS);
  }

  private root(): Element | null {
    for (const s of PLAYER_ROOTS) {
      const el = document.querySelector(s);
      if (el) return el;
    }
    return null;
  }

  private text(sel: string) {
    return (this.root()?.querySelector(sel) ?? document.querySelector(sel))?.textContent?.trim() ?? "";
  }

  private sampleOffset() {
    const v = this.video;
    if (!v || v.paused || v.seeking || this.readAd()) return;
    this.offset.sample(v.currentTime, this.text(TIME_SEL));
  }

  private offsetSeconds() {
    const o = this.offset.estimate();
    return o !== null && Math.abs(o) < MAX_OFFSET_S ? o : 0;
  }

  // ---- site specifics --------------------------------------------------------------------------------
  protected findVideo() {
    const root = this.root();
    if (!root) return null; // player not open (detail page with only a trailer)
    const r = root.getBoundingClientRect();
    if (r.width < 200 || r.height < 120) return null; // player collapsed/closed
    const vids = Array.from(root.querySelectorAll<HTMLVideoElement>("video")).filter((v) => v.readyState > 0 || v.src.startsWith("blob:"));
    return largestVisibleVideo(vids);
  }

  protected readVideoId() {
    if (!this.video) return this.lastId; // keep the ID while the player is briefly hidden
    const urlId = primeTitleIdFromUrl(location.href);
    const fromPage = document.querySelector("[data-asin]")?.getAttribute("data-asin") ?? "";
    // Last resort: a hash of the title text (so two viewers on the same title still match).
    const title = this.text(TITLE_SEL);
    let titleId = urlId || fromPage;
    if (!titleId && title) {
      let h = 0;
      for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      titleId = `t${h.toString(36)}`;
    }
    const id = titleId ? primeVideoId(titleId, primeEpisodeKey(this.text(SUBTITLE_SEL))) : "";
    if (id !== this.lastId) this.offset.reset(); // new stream: new offset
    this.lastId = id;
    return id;
  }

  protected readAd() {
    const el = this.root()?.querySelector<HTMLElement>(AD_SEL);
    return !!el && el.offsetParent !== null && !!el.textContent?.trim();
  }

  protected readPosition(v: HTMLVideoElement) {
    return v.currentTime - this.offsetSeconds();
  }

  protected readDuration(v: HTMLVideoElement) {
    return v.duration - this.offsetSeconds();
  }

  protected writeSeek(v: HTMLVideoElement, seconds: number) {
    const target = Math.max(0, seconds) + this.offsetSeconds();
    const max = Number.isFinite(v.duration) ? v.duration : target;
    v.currentTime = Math.min(target, max);
  }

  protected debugInfo() {
    const root = this.root();
    const rootName = root ? (root.id ? `#${root.id}` : `.${(root.className.toString().split(/\s+/)[0] || "?")}`) : "none";
    const vids = root ? root.querySelectorAll("video").length : 0;
    const allVids = document.querySelectorAll("video").length;
    const shown = this.text(TIME_SEL);
    const o = this.offset.estimate();
    const ct = this.video?.currentTime;
    return `root=${rootName} videos=${vids}/${allVids} ct=${ct?.toFixed(1) ?? "-"} offset=${o === null ? "none" : o.toFixed(2)} shown="${shown.slice(0, 40)}"${this.readAd() ? " AD" : ""}`;
  }

  problem(): { code: PlayerErrorCode; text: string } | null {
    if (this.video) return null;
    if (primeTitleIdFromUrl(location.href) || this.root()) {
      return { code: "no-video", text: "Press play on the title to open the Prime Video player. If it says the title isn't available, it may not be in your country or plan." };
    }
    return null;
  }

  destroy() {
    clearInterval(this.sampler);
    super.destroy();
  }
}
