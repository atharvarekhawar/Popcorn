// "Lower movie when friends talk" (plan section 8, extra features). Pure logic, unit tested.
// While a friend speaks, the movie fades to 50% of its level, and comes back 1 s after they stop.
// It never fights the viewer: if they change the volume while it is lowered, we leave it alone.

export const DUCK_RATIO = 0.5;
export const DUCK_START_MS = 300; // speech must last this long (ignores coughs, clicks)
export const DUCK_RESTORE_MS = 1000;
export const FADE_MS = 300;
const FADE_STEPS = 6;
/** Volume reports this soon after our own change may still show the old value (Netflix lags). */
const SETTLE_MS = 1200;
const TOLERANCE = 0.03;

export interface DuckDeps {
  setVolume(v: number): void;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(t: unknown): void;
}

type Mode = "normal" | "lowered" | "overridden";

export class Ducker {
  private enabled = false;
  private speaking = false;
  private mode: Mode = "normal";
  private volume: number | null = null; // last reported movie volume
  private base = 1; // volume to restore
  private lastSet: number | null = null;
  private lastSetAt = 0;
  private startTimer: unknown = null;
  private restoreTimer: unknown = null;
  private fadeTimers: unknown[] = [];

  constructor(private d: DuckDeps) {}

  setEnabled(on: boolean) {
    if (on === this.enabled) return;
    this.enabled = on;
    if (!on) this.restore();
    else if (this.speaking) this.onSpeaking(true, true);
  }

  /** Movie volume as reported by the player (0..1). */
  onVolume(v: number) {
    this.volume = v;
    if (this.mode !== "lowered" || this.lastSet === null) return;
    if (this.d.now() - this.lastSetAt < SETTLE_MS) return;
    if (Math.abs(v - this.lastSet) > TOLERANCE) {
      // The viewer changed it themselves: theirs now, don't restore over it.
      this.cancelFade();
      this.mode = "overridden";
    }
  }

  /** Whether any friend in the call is speaking right now. */
  onSpeaking(on: boolean, force = false) {
    if (on === this.speaking && !force) return;
    this.speaking = on;
    if (!this.enabled) return;
    if (on) {
      this.clear("restoreTimer");
      if (this.mode === "normal" && !this.startTimer) {
        this.startTimer = this.d.setTimeout(() => {
          this.startTimer = null;
          this.lower();
        }, DUCK_START_MS);
      }
    } else {
      this.clear("startTimer");
      if (this.mode !== "normal" && !this.restoreTimer) {
        this.restoreTimer = this.d.setTimeout(() => {
          this.restoreTimer = null;
          this.restore();
        }, DUCK_RESTORE_MS);
      }
    }
  }

  /** Put the movie back now (call left, switch off, unmount). */
  restore() {
    this.clear("startTimer");
    this.clear("restoreTimer");
    const mode = this.mode;
    this.mode = "normal";
    if (mode !== "lowered") return;
    this.fadeTo(this.base, this.lastSet ?? this.volume ?? this.base);
  }

  destroy() {
    this.restore();
  }

  private lower() {
    if (!this.enabled || !this.speaking || this.mode !== "normal" || this.volume === null) return;
    if (this.volume <= 0.01) return; // muted: nothing to lower
    this.base = this.volume;
    this.mode = "lowered";
    this.fadeTo(this.base * DUCK_RATIO, this.base);
  }

  private fadeTo(target: number, from: number) {
    this.cancelFade();
    for (let i = 1; i <= FADE_STEPS; i++) {
      const v = from + ((target - from) * i) / FADE_STEPS;
      this.fadeTimers.push(this.d.setTimeout(() => this.set(v), (FADE_MS * i) / FADE_STEPS));
    }
  }

  private set(v: number) {
    const clamped = Math.max(0, Math.min(1, Math.round(v * 1000) / 1000));
    this.lastSet = clamped;
    this.lastSetAt = this.d.now();
    this.d.setVolume(clamped);
  }

  private cancelFade() {
    for (const t of this.fadeTimers) this.d.clearTimeout(t);
    this.fadeTimers = [];
  }

  private clear(k: "startTimer" | "restoreTimer") {
    if (this[k]) this.d.clearTimeout(this[k]);
    this[k] = null;
  }
}
