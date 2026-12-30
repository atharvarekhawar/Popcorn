// YouTube: drives the page's main <video> element directly (YouTube tolerates currentTime/play/pause).
import { VideoElementAdapter } from "./base";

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

export class YouTubeAdapter extends VideoElementAdapter {
  readonly name = "youtube";
  private onNavigate = () => this.check();

  constructor() {
    super();
    // YouTube announces its own page changes; the 1 s check is a safety net.
    document.addEventListener("yt-navigate-finish", this.onNavigate);
  }

  protected findVideo() {
    const sel = location.pathname.startsWith("/shorts/") ? SHORTS_VIDEO_SEL : VIDEO_SEL;
    return document.querySelector<HTMLVideoElement>(sel);
  }

  protected readVideoId() {
    return youtubeVideoId(location.href);
  }

  protected readAd() {
    const player = document.querySelector(PLAYER_SEL);
    return !!player && (player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting"));
  }

  // Milestone 7 may switch volume to YouTube's own player API so its slider stays in step.

  destroy() {
    document.removeEventListener("yt-navigate-finish", this.onNavigate);
    super.destroy();
  }
}
