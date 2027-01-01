import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerCommand, PlayerState } from "../shared/protocol";
import { SyncEngine, reconcile, targetPosition, type SyncStatus } from "../web/src/lib/sync";
import type { RoomState } from "../web/src/lib/types";

describe("drift math", () => {
  it("extrapolates a playing state by server time", () => {
    expect(targetPosition({ playing: true, position: 100, updatedAt: 1_000 }, 4_000)).toBeCloseTo(103);
    expect(targetPosition({ playing: false, position: 100, updatedAt: 1_000 }, 9_000)).toBe(100);
    expect(targetPosition({ playing: true, position: 5, updatedAt: 2_000 }, 1_000)).toBe(5); // clock skew: never go back
  });
  it("seeks only past the 1 s threshold", () => {
    expect(reconcile({ playing: true, position: 10.6 }, { playing: true, position: 10 })).toEqual([]);
    expect(reconcile({ playing: true, position: 11.2 }, { playing: true, position: 10 })).toEqual([{ cmd: "seek", seconds: 10 }]);
    expect(reconcile({ playing: false, position: 10 }, { playing: true, position: 10.2 })).toEqual([{ cmd: "play" }]);
  });
});

describe("SyncEngine", () => {
  let now = 0;
  let cmds: PlayerCommand[];
  let writes: { playing: boolean; position: number; videoId: string }[];
  let statuses: SyncStatus[];
  let buffering: boolean[];
  let writeResult: boolean;
  let engine: SyncEngine;

  const player = (o: Partial<PlayerState> = {}): PlayerState => ({
    attached: true, videoId: "vid1", playing: false, position: 0, duration: 600, buffering: false, ad: false, volume: 1, at: now, ...o,
  });
  const room = (o: Partial<RoomState> = {}): RoomState => ({ playing: false, position: 0, updatedAt: now, byUid: "other", seq: 1, videoId: "vid1", ...o });

  beforeEach(() => {
    vi.useFakeTimers();
    now = 1_000_000;
    vi.setSystemTime(now);
    cmds = []; writes = []; statuses = []; buffering = []; writeResult = true;
    engine = new SyncEngine({
      uid: "me",
      serverNow: () => now,
      now: () => now,
      sendCommand: (c) => cmds.push(c),
      writeState: async (s) => { writes.push(s); return writeResult; },
      setBuffering: (b) => buffering.push(b),
      onStatus: (s) => statuses.push(s),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    });
  });

  it("late joiner jumps to the shared position and plays", () => {
    engine.onRoomState(room({ playing: true, position: 300, updatedAt: now - 10_000 }));
    expect(cmds).toEqual([]); // no player yet
    engine.onPlayerState(player());
    expect(cmds).toEqual([{ cmd: "seek", seconds: 310 }, { cmd: "play" }]);
  });

  it("broadcasts user actions but not echoes of commands", () => {
    engine.onPlayerState(player());
    engine.onRoomState(room());
    engine.onPlayerEvent("play", "command", player({ playing: true }));
    expect(writes).toEqual([]);
    engine.onPlayerEvent("pause", "user", player({ playing: false, position: 42 }));
    expect(writes).toEqual([{ playing: false, position: 42, videoId: "vid1" }]);
  });

  it("debounces seeks while scrubbing", () => {
    engine.onPlayerState(player());
    engine.onRoomState(room());
    for (const pos of [10, 20, 30]) engine.onPlayerEvent("seek", "user", player({ position: pos }));
    expect(writes).toEqual([]);
    vi.advanceTimersByTime(260);
    expect(writes).toEqual([{ playing: false, position: 30, videoId: "vid1" }]);
  });

  it("ignores its own writes coming back from the database", () => {
    engine.onRoomState(room({ seq: 1 }));
    engine.onPlayerState(player({ playing: true, position: 50 }));
    cmds = [];
    engine.onRoomState(room({ byUid: "me", seq: 2, playing: false, position: 10 }));
    expect(cmds).toEqual([]);
  });

  it("snaps back when a guest acts in host-only mode", () => {
    engine.setCanControl(false);
    engine.onRoomState(room({ playing: true, position: 100, updatedAt: now }));
    engine.onPlayerState(player({ playing: true, position: 100 }));
    cmds = [];
    engine.onPlayerEvent("pause", "user", player({ playing: false, position: 100 }));
    expect(writes).toEqual([]);
    expect(cmds).toEqual([{ cmd: "play" }]);
    expect(engine.getStatus().kind).toBe("not-allowed");
  });

  it("pauses everyone while someone buffers, then resumes", () => {
    engine.onRoomState(room({ playing: true, position: 100, updatedAt: now }));
    engine.onPlayerState(player({ playing: true, position: 100 }));
    cmds = [];
    engine.setWaitingFor(["Asha"]);
    expect(cmds).toEqual([{ cmd: "pause" }]);
    expect(engine.getStatus()).toEqual({ kind: "waiting", names: ["Asha"] });
    engine.onPlayerEvent("pause", "command", player({ playing: false, position: 100 }));
    cmds = [];
    engine.setWaitingFor([]);
    expect(cmds).toEqual([{ cmd: "play" }]);
  });

  it("reports own buffering only after 2 s", () => {
    engine.onPlayerState(player({ playing: true }));
    engine.onPlayerEvent("buffering", "user", player({ buffering: true }));
    vi.advanceTimersByTime(1500);
    engine.onPlayerEvent("buffering", "user", player({ buffering: false }));
    expect(buffering).toEqual([]);
    engine.onPlayerEvent("buffering", "user", player({ buffering: true }));
    vi.advanceTimersByTime(2100);
    engine.onPlayerEvent("buffering", "user", player({ buffering: false }));
    expect(buffering).toEqual([true, false]);
  });

  it("clears own buffering from any state update, even if the buffering-end event is missed", () => {
    engine.onPlayerState(player({ playing: true }));
    engine.onPlayerEvent("buffering", "user", player({ playing: true, buffering: true }));
    vi.advanceTimersByTime(2100);
    expect(buffering).toEqual([true]);
    // e.g. the video changed and started playing without a "buffering" event
    engine.onPlayerEvent("videochange", "user", player({ playing: true, buffering: false, videoId: "vid2" }));
    expect(buffering).toEqual([true, false]);
    engine.onPlayerState(player({ playing: true, buffering: false }));
    expect(buffering).toEqual([true, false]); // no duplicate
  });

  it("host moves the party to a new video, but only once any ad is over", () => {
    engine.setIsHost(true);
    engine.onRoomState(room({ playing: true, position: 100 }));
    engine.onPlayerState(player({ playing: true, position: 100 }));
    writes = [];
    engine.onPlayerEvent("videochange", "user", player({ videoId: "vid2", ad: true, playing: true, position: 3 }));
    expect(writes).toEqual([]); // pre-roll ad: wait
    engine.onPlayerEvent("ad", "user", player({ videoId: "vid2", ad: false, playing: true, position: 0 }));
    expect(writes).toEqual([{ playing: true, position: 0, videoId: "vid2" }]);
    expect(engine.getStatus().kind).toBe("synced");
  });

  it("a guest on another video doesn't move the party", () => {
    engine.onRoomState(room({ playing: true, position: 100 }));
    engine.onPlayerState(player({ playing: true, position: 100 }));
    writes = [];
    engine.onPlayerEvent("videochange", "user", player({ videoId: "vid2", playing: true }));
    engine.tick();
    expect(writes).toEqual([]);
    expect(engine.getStatus()).toEqual({ kind: "video-mismatch", roomVideoId: "vid1" });
  });

  it("does nothing during ads or on a different video", () => {
    engine.onRoomState(room({ playing: true, position: 100 }));
    engine.onPlayerState(player({ ad: true }));
    expect(cmds).toEqual([]);
    expect(engine.getStatus().kind).toBe("ad");
    engine.onPlayerState(player({ videoId: "other-video" }));
    expect(cmds).toEqual([]);
    expect(engine.getStatus()).toEqual({ kind: "video-mismatch", roomVideoId: "vid1" });
  });

  it("doesn't retry play while autoplay is blocked, until Click to sync", () => {
    engine.onRoomState(room({ playing: true, position: 0 }));
    engine.onPlayerState(player());
    engine.onAutoplayBlocked();
    cmds = [];
    engine.tick();
    expect(cmds).toEqual([]);
    engine.resync();
    expect(cmds).toEqual([{ cmd: "play" }]);
  });

  it("a break pauses everyone; the host freezes the timeline; play is refused until it ends", async () => {
    engine.setIsHost(true);
    engine.onPlayerState(player({ playing: true, position: 100 }));
    engine.onRoomState(room({ playing: true, position: 100 }));
    cmds = [];
    now += 5000;
    engine.setBreaks(["guest"], false);
    expect(writes.at(-1)).toEqual({ playing: false, position: 105, videoId: "vid1" });
    expect(cmds).toContainEqual({ cmd: "pause" });
    expect(statuses.at(-1)).toEqual({ kind: "break", names: ["guest"], mine: false });
    cmds = [];
    engine.onPlayerEvent("play", "user", player({ playing: true, position: 105 }));
    expect(cmds).toEqual([{ cmd: "pause" }]);
    expect(writes.length).toBe(1);
    engine.setBreaks([], false);
    expect(statuses.at(-1)).toEqual({ kind: "synced" });
    expect(cmds.filter((c) => c.cmd === "play")).toEqual([]); // "I'm back" doesn't auto-play
  });

  it("a guest on a break pauses locally without writing", () => {
    engine.onPlayerState(player({ playing: true, position: 10 }));
    engine.onRoomState(room({ playing: true, position: 10 }));
    cmds = [];
    engine.setBreaks(["me"], true);
    expect(cmds).toEqual([{ cmd: "pause" }]);
    expect(writes).toEqual([]);
    expect(statuses.at(-1)).toEqual({ kind: "break", names: ["me"], mine: true });
  });

  it("Sync me lines up tighter than the drift check and writes nothing", () => {
    engine.onRoomState(room({ playing: false, position: 50 }));
    engine.onPlayerState(player({ position: 50.6 }));
    expect(cmds).toEqual([]); // under 1 s: the automatic check leaves it
    engine.syncMe();
    expect(cmds).toEqual([{ cmd: "seek", seconds: 50 }]);
    expect(writes).toEqual([]);
  });

  it("countdown: everyone plays from the shared position; only the driver writes", () => {
    engine.onRoomState(room({ playing: false, position: 30 }));
    engine.onPlayerState(player({ position: 30 }));
    cmds = [];
    engine.countdownPlay(false);
    expect(cmds).toEqual([{ cmd: "play" }]);
    expect(writes).toEqual([]);
    engine.countdownPlay(true);
    expect(writes).toEqual([{ playing: true, position: 30, videoId: "vid1" }]);
  });

  it("starting a ready check pauses a playing party where it is", () => {
    engine.onPlayerState(player({ playing: true, position: 20 }));
    engine.onRoomState(room({ playing: true, position: 20 }));
    now += 2000;
    engine.pauseForReadyCheck();
    expect(writes).toEqual([{ playing: false, position: 22, videoId: "vid1" }]);
  });
});
