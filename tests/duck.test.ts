import { beforeEach, describe, expect, it, vi } from "vitest";
import { Ducker, DUCK_RESTORE_MS, DUCK_START_MS, FADE_MS } from "../web/src/lib/duck";

describe("Ducker (lower movie when friends talk)", () => {
  let vols: number[];
  let d: Ducker;
  beforeEach(() => {
    vi.useFakeTimers();
    vols = [];
    d = new Ducker({
      setVolume: (v) => vols.push(v),
      now: () => Date.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    });
    d.onVolume(0.8);
  });

  it("does nothing while switched off", () => {
    d.onSpeaking(true);
    vi.advanceTimersByTime(2000);
    expect(vols).toEqual([]);
  });

  it("fades to 50% while a friend talks and back 1 s after", () => {
    d.setEnabled(true);
    d.onSpeaking(true);
    vi.advanceTimersByTime(DUCK_START_MS + FADE_MS);
    expect(vols.at(-1)).toBeCloseTo(0.4);
    d.onSpeaking(false);
    vi.advanceTimersByTime(DUCK_RESTORE_MS - 10);
    expect(vols.at(-1)).toBeCloseTo(0.4);
    vi.advanceTimersByTime(10 + FADE_MS);
    expect(vols.at(-1)).toBeCloseTo(0.8);
  });

  it("ignores very brief noises", () => {
    d.setEnabled(true);
    d.onSpeaking(true);
    vi.advanceTimersByTime(DUCK_START_MS - 100);
    d.onSpeaking(false);
    vi.advanceTimersByTime(3000);
    expect(vols).toEqual([]);
  });

  it("never overwrites a volume the viewer changed meanwhile", () => {
    d.setEnabled(true);
    d.onSpeaking(true);
    vi.advanceTimersByTime(DUCK_START_MS + FADE_MS + 1500);
    d.onVolume(0.5); // viewer moved the slider
    d.onSpeaking(false);
    vi.advanceTimersByTime(3000);
    expect(vols.at(-1)).toBeCloseTo(0.4); // not restored to 0.8
  });

  it("a lagging volume report right after our change isn't mistaken for the viewer", () => {
    d.setEnabled(true);
    d.onSpeaking(true);
    vi.advanceTimersByTime(DUCK_START_MS + FADE_MS);
    d.onVolume(0.8); // stale report
    d.onSpeaking(false);
    vi.advanceTimersByTime(DUCK_RESTORE_MS + FADE_MS);
    expect(vols.at(-1)).toBeCloseTo(0.8);
  });

  it("switching off while lowered puts the movie back", () => {
    d.setEnabled(true);
    d.onSpeaking(true);
    vi.advanceTimersByTime(DUCK_START_MS + FADE_MS);
    d.setEnabled(false);
    vi.advanceTimersByTime(FADE_MS);
    expect(vols.at(-1)).toBeCloseTo(0.8);
  });
});
