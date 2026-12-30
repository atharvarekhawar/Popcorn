// Pure parsing helpers for the site adapters (no DOM access), so they can be unit tested.

/** Netflix: /watch/80100172?trackId=... -> "80100172" */
export function netflixVideoId(href: string): string {
  try {
    const m = /^\/watch\/(\d{3,20})/.exec(new URL(href).pathname);
    return m ? m[1] : "";
  } catch {
    return "";
  }
}

/**
 * Prime Video title ID from the URL. Handles primevideo.com/detail/ID, /dp/ID, amazon.*\/gp/video/detail/ID,
 * and the gti= parameter. Returns "" if none.
 */
export function primeTitleIdFromUrl(href: string): string {
  try {
    const u = new URL(href);
    const gti = u.searchParams.get("gti");
    if (gti && /^[A-Za-z0-9._-]{4,100}$/.test(gti)) return gti;
    const m = /\/(?:detail|dp)\/([A-Za-z0-9._-]{4,100})/.exec(u.pathname);
    return m ? m[1] : "";
  } catch {
    return "";
  }
}

/**
 * The episode part of Prime's player subtitle, e.g. "Season 1, Ep. 3 The Long Night" -> "s1e3".
 * Falls back to a short hash of the subtitle so different episodes still differ. "" if no subtitle (a film).
 */
export function primeEpisodeKey(subtitle: string): string {
  const s = subtitle.trim();
  if (!s) return "";
  const m = /(\d+)\D{1,12}?(\d+)/.exec(s); // "Season 1, Ep. 3", "S1 E3", "Staffel 1, Folge 3"
  if (m && /season|staffel|saison|temporada|stagione|seizoen|s\s*\d/i.test(s)) return `s${m[1]}e${m[2]}`;
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `x${h.toString(36)}`;
}

/** Combines title and episode into a protocol-safe video ID. */
export function primeVideoId(titleId: string, episodeKey: string): string {
  const id = episodeKey ? `${titleId}:${episodeKey}` : titleId;
  return id.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 128);
}

/** "1:02:05" -> 3725, "12:04" -> 724. NaN if unparseable. */
export function parseClock(s: string): number {
  const t = s.trim().replace(/^-/, "");
  if (!/^\d{1,2}(:\d{2}){1,2}$/.test(t)) return NaN;
  return t.split(":").reduce((acc, p) => acc * 60 + Number(p), 0);
}

/**
 * Prime's on-screen time indicator, e.g. "12:04 / 1:45:00" (elapsed / total) or "12:04 / -1:32:56"
 * (elapsed / remaining). Returns elapsed and total seconds, or null.
 */
export function parsePrimeTimeIndicator(text: string): { elapsed: number; total: number } | null {
  const parts = text.split("/").map((p) => p.trim());
  if (parts.length !== 2) return null;
  const elapsed = parseClock(parts[0]);
  const second = parseClock(parts[1]);
  if (!Number.isFinite(elapsed) || !Number.isFinite(second)) return null;
  const total = parts[1].startsWith("-") ? elapsed + second : second;
  return total >= elapsed ? { elapsed, total } : null;
}

/**
 * Tracks the offset between the <video> clock and the on-screen time (Prime's currentTime can include
 * a stream offset). Samples are only taken when the indicator text changes, which is when it is exact
 * to the second; we keep the median of recent samples to ignore one-off glitches.
 */
export class OffsetEstimator {
  private samples: number[] = [];
  private lastText = "";

  /** Feed the current video time and indicator text. Returns the current estimate (or null). */
  sample(videoTime: number, indicatorText: string): number | null {
    if (indicatorText && indicatorText !== this.lastText) {
      this.lastText = indicatorText;
      const p = parsePrimeTimeIndicator(indicatorText);
      if (p && Number.isFinite(videoTime)) {
        // The indicator shows whole seconds (floored); +0.5 centres the estimate.
        this.samples.push(videoTime - (p.elapsed + 0.5));
        if (this.samples.length > 9) this.samples.shift();
      }
    }
    return this.estimate();
  }

  estimate(): number | null {
    if (!this.samples.length) return null;
    const s = [...this.samples].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  }

  reset() {
    this.samples = [];
    this.lastText = "";
  }
}
