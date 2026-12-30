// Runs in the page's MAIN world on netflix.com (manifest "world": "MAIN"), where Netflix's own player
// API is reachable. Never sets video.currentTime: Netflix rejects that (playback error M7375).
// Talks to the content script through window.postMessage on this same window only.
//
// The API is undocumented: netflix.appContext.state.playerApp.getAPI().videoPlayer. Everything is guarded.

const NSB = "popcorn-nf";

type NetflixPlayer = {
  play?(): void;
  pause?(): void;
  seek?(ms: number): void;
  getCurrentTime?(): number; // ms
  getDuration?(): number; // ms
  isPaused?(): boolean;
  getVolume?(): number; // 0..1
  setVolume?(v: number): void;
};
type VideoPlayerApi = {
  getAllPlayerSessionIds?(): string[];
  getVideoPlayerBySessionId?(id: string): NetflixPlayer | undefined;
};
type NetflixGlobal = { appContext?: { state?: { playerApp?: { getAPI?(): { videoPlayer?: VideoPlayerApi } } } } };

function player(): NetflixPlayer | null {
  try {
    const nf = (window as unknown as { netflix?: NetflixGlobal }).netflix;
    const vp = nf?.appContext?.state?.playerApp?.getAPI?.().videoPlayer;
    const ids = vp?.getAllPlayerSessionIds?.() ?? [];
    // The main title's session is named "watch-…"; previews/billboards use other names.
    const id = ids.find((i) => i.startsWith("watch")) ?? ids[ids.length - 1];
    return (id && vp?.getVideoPlayerBySessionId?.(id)) || null;
  } catch {
    return null;
  }
}

function reply(msg: Record<string, unknown>) {
  window.postMessage({ ns: NSB, dir: "to-content", ...msg }, location.origin);
}

function pushState() {
  const p = player();
  if (!p?.getCurrentTime) return reply({ type: "state", ok: false });
  try {
    reply({
      type: "state",
      ok: true,
      t: Number(p.getCurrentTime()) || 0,
      d: Number(p.getDuration?.()) || 0,
      paused: !!p.isPaused?.(),
      volume: typeof p.getVolume?.() === "number" ? p.getVolume!() : 1,
    });
  } catch {
    reply({ type: "state", ok: false });
  }
}

let timer: number | undefined;

window.addEventListener("message", (e) => {
  if (e.source !== window) return;
  const m = e.data as { ns?: unknown; dir?: unknown; id?: unknown; cmd?: unknown; ms?: unknown; v?: unknown };
  if (!m || m.ns !== NSB || m.dir !== "to-page" || typeof m.cmd !== "string") return;
  const id = typeof m.id === "number" ? m.id : 0;

  if (m.cmd === "start") {
    clearInterval(timer);
    timer = window.setInterval(pushState, 500); // only while the Popcorn sidebar is open
    pushState();
    return;
  }
  if (m.cmd === "stop") {
    clearInterval(timer);
    timer = undefined;
    return;
  }

  const p = player();
  const ack = (ok: boolean, error?: string) => reply({ type: "ack", id, ok, error });
  if (!p) return ack(false, "api-missing");
  try {
    switch (m.cmd) {
      case "play":
        if (!p.play) return ack(false, "api-missing");
        p.play();
        break;
      case "pause":
        if (!p.pause) return ack(false, "api-missing");
        p.pause();
        break;
      case "seek":
        if (!p.seek || typeof m.ms !== "number" || !Number.isFinite(m.ms) || m.ms < 0) return ack(false, "bad-seek");
        p.seek(Math.round(m.ms));
        break;
      case "volume":
        if (!p.setVolume || typeof m.v !== "number" || m.v < 0 || m.v > 1) return ack(false, "bad-volume");
        p.setVolume(m.v);
        break;
      default:
        return ack(false, "unknown-command");
    }
    ack(true);
    pushState();
  } catch (err) {
    ack(false, String(err));
  }
});
