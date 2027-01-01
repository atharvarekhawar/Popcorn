// Playback sync (plan section 8). Pure logic: no Firebase, no DOM, so it can be unit tested.
// The engine is fed the room's shared state and this viewer's player, and decides which
// commands to send to the player and which states to write to the room.
import type { EventCause, PlayerCommand, PlayerEvent, PlayerState } from "../../../shared/protocol";
import type { RoomState } from "./types";

export const DRIFT_THRESHOLD_S = 1;
export const DRIFT_CHECK_MS = 5000;
export const SEEK_DEBOUNCE_MS = 250;
export const BUFFER_REPORT_MS = 2000;
/** "Sync me" lines up more tightly than the automatic drift check. */
export const SYNC_ME_THRESHOLD_S = 0.3;

/** Where the shared timeline is "now". */
export function targetPosition(s: Pick<RoomState, "playing" | "position" | "updatedAt">, serverNow: number): number {
  if (!s.playing) return s.position;
  return Math.max(0, s.position + Math.max(0, serverNow - s.updatedAt) / 1000);
}

/** The local player's position extrapolated to now (state is sampled at `at`, local clock). */
export function localPosition(p: PlayerState, now: number): number {
  return p.playing && !p.buffering && !p.ad ? p.position + Math.max(0, now - p.at) / 1000 : p.position;
}

/** Commands needed to bring the local player to the target. */
export function reconcile(local: { playing: boolean; position: number }, target: { playing: boolean; position: number }, threshold = DRIFT_THRESHOLD_S): PlayerCommand[] {
  const cmds: PlayerCommand[] = [];
  if (Math.abs(local.position - target.position) > threshold) cmds.push({ cmd: "seek", seconds: target.position });
  if (local.playing !== target.playing) cmds.push({ cmd: target.playing ? "play" : "pause" });
  return cmds;
}

export type SyncStatus =
  | { kind: "idle" } // no room state yet
  | { kind: "synced" }
  | { kind: "no-video" } // player not ready
  | { kind: "video-mismatch"; roomVideoId: string }
  | { kind: "ad" }
  | { kind: "waiting"; names: string[] } // someone is buffering: everyone paused
  | { kind: "break"; names: string[]; mine: boolean } // someone is taking a break: everyone paused
  | { kind: "autoplay-blocked" }
  | { kind: "not-allowed" }; // host-only mode and we're not the host

export interface SyncDeps {
  uid: string;
  serverNow(): number;
  now(): number;
  sendCommand(c: PlayerCommand): void;
  /** Writes a new room state; resolves false/rejects if refused. */
  writeState(s: { playing: boolean; position: number; videoId: string }): Promise<boolean>;
  setBuffering(b: boolean): void;
  /** A local action was shared with the party (for "Asha paused at 12:04" lines). */
  onBroadcast?(action: "play" | "pause" | "seek" | "video", position: number): void;
  onStatus(s: SyncStatus): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(t: unknown): void;
}

export class SyncEngine {
  private room: RoomState | null = null;
  private player: PlayerState | null = null;
  private canControl = true;
  private isHost = false;
  private waitingFor: string[] = [];
  private onBreak: string[] = [];
  private myBreak = false;
  private autoplayBlocked = false;
  private notAllowedUntil = 0;
  private seekTimer: unknown = null;
  private bufferTimer: unknown = null;
  private reportedBuffering = false;
  private status: SyncStatus = { kind: "idle" };

  constructor(private d: SyncDeps) {}

  // ---- inputs -----------------------------------------------------------------------------------
  setCanControl(v: boolean) {
    this.canControl = v;
  }

  /** The host's video is the party's video: when the host moves to another one, the party follows. */
  setIsHost(v: boolean) {
    this.isHost = v;
    if (this.maybeFreeze()) return;
    this.maybeAdopt();
  }

  /** Names of other members buffering for 2 s+. Non-empty pauses everyone. */
  setWaitingFor(names: string[]) {
    const was = this.waitingFor.length > 0;
    this.waitingFor = names;
    if (was !== names.length > 0) this.apply();
    else this.updateStatus();
  }

  /**
   * Names of members on a break (`mine` if we are one of them). While anyone is on a break everyone
   * stays paused, even in host-only mode; the host also freezes the shared timeline, so nothing
   * jumps ahead or auto-plays when the break ends.
   */
  setBreaks(names: string[], mine: boolean) {
    const was = this.onBreak.length > 0;
    this.onBreak = names;
    this.myBreak = mine;
    if (this.maybeFreeze()) return;
    if (was !== names.length > 0) this.apply();
    else this.updateStatus();
  }

  onRoomState(s: RoomState | null) {
    const first = this.room === null;
    this.room = s;
    if (this.maybeFreeze()) return;
    // Our own writes are already reflected locally; applying them could undo a newer local action.
    // (Except the first state we see, e.g. after a page refresh.)
    if (s && s.byUid === this.d.uid && !first) return this.updateStatus();
    if (this.maybeAdopt()) return;
    this.apply();
  }

  onPlayerState(p: PlayerState) {
    const wasReady = this.isReady();
    this.player = p;
    this.syncBuffering(p);
    if (this.maybeAdopt()) return;
    if (!wasReady && this.isReady()) this.apply(); // late join / player just appeared / ad ended
    else this.updateStatus();
  }

  onPlayerEvent(event: PlayerEvent, cause: EventCause, p: PlayerState) {
    const wasReady = this.isReady();
    this.player = p;

    if (event === "buffering") return this.onBuffering(p.buffering);
    this.syncBuffering(p); // every state carries the buffering flag: never miss the end of buffering
    if (event === "ad" || event === "videochange") {
      if (this.maybeAdopt()) return;
      if (!wasReady && this.isReady()) this.apply();
      else this.updateStatus();
      return;
    }
    if (cause === "command" || !this.isReady()) return this.updateStatus();

    // A real user action on the page: play / pause / seek.
    if (event === "play" && this.onBreak.length) {
      this.apply(); // no playing during a break: snap back to paused
      return;
    }
    if (!this.canControl) {
      this.notAllowedUntil = this.d.now() + 3000;
      this.apply(); // snap back to the shared state
      return;
    }
    if (event === "play") this.autoplayBlocked = false;
    if (event === "seek") {
      // Scrubbing fires many seeks: write once it settles.
      if (this.seekTimer) this.d.clearTimeout(this.seekTimer);
      this.seekTimer = this.d.setTimeout(() => {
        this.seekTimer = null;
        this.broadcast("seek");
      }, SEEK_DEBOUNCE_MS);
      return;
    }
    if (this.seekTimer) {
      this.d.clearTimeout(this.seekTimer);
      this.seekTimer = null;
    }
    this.broadcast(event === "play" ? "play" : "pause");
  }

  onAutoplayBlocked() {
    this.autoplayBlocked = true;
    this.updateStatus();
  }

  /** Called every DRIFT_CHECK_MS, and by "Click to sync". */
  tick() {
    if (this.maybeAdopt()) return;
    this.apply();
  }

  resync() {
    this.autoplayBlocked = false;
    this.apply();
  }

  /** "Sync me": move only this viewer to the shared position and play state. Writes nothing. */
  syncMe() {
    this.autoplayBlocked = false;
    this.notAllowedUntil = 0;
    this.apply(SYNC_ME_THRESHOLD_S);
  }

  /** Ready check started: pause the party where it is (only called for someone allowed to control). */
  pauseForReadyCheck() {
    const r = this.room;
    if (!r || !r.playing) return;
    this.write({ playing: false, position: targetPosition(r, this.d.serverNow()), videoId: r.videoId ?? this.player?.videoId ?? "" }, null);
  }

  /**
   * The ready-check countdown hit zero: everyone plays from the shared position at once; one client
   * (`write`) also records it, so the drift check agrees.
   */
  countdownPlay(write: boolean) {
    const r = this.room, p = this.player;
    if (!r || !p || !this.isReady()) return;
    const position = targetPosition(r, this.d.serverNow());
    if (Math.abs(localPosition(p, this.d.now()) - position) > SYNC_ME_THRESHOLD_S) this.d.sendCommand({ cmd: "seek", seconds: position });
    if (write) this.write({ playing: true, position, videoId: r.videoId ?? p.videoId }, "play");
    else this.room = { ...r, playing: true, position, updatedAt: this.d.serverNow() }; // until the write arrives
    if (!p.playing) this.d.sendCommand({ cmd: "play" });
    this.updateStatus();
  }

  destroy() {
    if (this.seekTimer) this.d.clearTimeout(this.seekTimer);
    if (this.bufferTimer) this.d.clearTimeout(this.bufferTimer);
  }

  getStatus() {
    return this.status;
  }

  // ---- internals --------------------------------------------------------------------------------
  private isReady() {
    const p = this.player;
    return !!p && p.attached && !!p.videoId && !p.ad && (!this.room?.videoId || this.room.videoId === p.videoId);
  }

  /**
   * Host is on a real video (not an ad) that isn't the party's: make it the party's.
   * Checked on every update, so a pre-roll ad or slow load just delays it.
   */
  private maybeAdopt(): boolean {
    const p = this.player, r = this.room;
    if (!this.isHost || !r || !p?.attached || !p.videoId || p.ad) return false;
    if (!r.videoId || r.videoId === p.videoId) return false;
    this.broadcast("video");
    return true;
  }

  private broadcast(action: "play" | "pause" | "seek" | "video") {
    const p = this.player;
    if (!p) return;
    this.write({ playing: p.playing, position: localPosition(p, this.d.now()), videoId: p.videoId }, action);
  }

  private write(next: { playing: boolean; position: number; videoId: string }, action: "play" | "pause" | "seek" | "video" | null) {
    // Reflect it locally at once so the drift check doesn't fight the pending write.
    this.room = { ...next, updatedAt: this.d.serverNow(), byUid: this.d.uid, seq: (this.room?.seq ?? 0) + 1 };
    this.d.writeState(next).then(
      (ok) => { if (!ok) this.refused(); else if (action) this.d.onBroadcast?.(action, next.position); },
      () => this.refused(),
    );
    this.updateStatus();
  }

  /** Host, during a break, while the shared state still says "playing": freeze it. */
  private maybeFreeze(): boolean {
    const r = this.room;
    if (!this.isHost || !this.onBreak.length || !r || !r.playing) return false;
    this.write({ playing: false, position: targetPosition(r, this.d.serverNow()), videoId: r.videoId ?? this.player?.videoId ?? "" }, null);
    this.apply();
    return true;
  }

  private refused() {
    this.notAllowedUntil = this.d.now() + 3000;
    this.updateStatus();
    // The real room state arrives via onRoomState (Firebase reverts the optimistic write).
  }

  private syncBuffering(p: PlayerState) {
    const known = this.bufferTimer !== null || this.reportedBuffering;
    if (p.buffering !== known) this.onBuffering(p.buffering);
  }

  private onBuffering(b: boolean) {
    if (b) {
      if (!this.bufferTimer && !this.reportedBuffering) {
        this.bufferTimer = this.d.setTimeout(() => {
          this.bufferTimer = null;
          this.reportedBuffering = true;
          this.d.setBuffering(true);
        }, BUFFER_REPORT_MS);
      }
    } else {
      if (this.bufferTimer) {
        this.d.clearTimeout(this.bufferTimer);
        this.bufferTimer = null;
      }
      if (this.reportedBuffering) {
        this.reportedBuffering = false;
        this.d.setBuffering(false);
      }
    }
    this.updateStatus();
  }

  private apply(threshold = DRIFT_THRESHOLD_S) {
    const r = this.room, p = this.player;
    if (r && p && this.isReady() && !this.seekTimer) {
      const target = {
        playing: r.playing && this.waitingFor.length === 0 && this.onBreak.length === 0,
        position: targetPosition(r, this.d.serverNow()),
      };
      const local = { playing: p.playing, position: localPosition(p, this.d.now()) };
      // While autoplay is blocked, don't keep retrying play (it needs a click); seeks are fine.
      for (const c of reconcile(local, target, threshold)) {
        if (c.cmd === "play" && this.autoplayBlocked) continue;
        this.d.sendCommand(c);
      }
    }
    this.updateStatus();
  }

  private updateStatus() {
    const p = this.player, r = this.room;
    let s: SyncStatus;
    if (!r) s = { kind: "idle" };
    else if (!p || !p.attached || !p.videoId) s = { kind: "no-video" };
    else if (r.videoId && r.videoId !== p.videoId) s = { kind: "video-mismatch", roomVideoId: r.videoId };
    else if (p.ad) s = { kind: "ad" };
    else if (this.onBreak.length) s = { kind: "break", names: this.onBreak, mine: this.myBreak };
    else if (this.autoplayBlocked) s = { kind: "autoplay-blocked" };
    else if (this.waitingFor.length) s = { kind: "waiting", names: this.waitingFor };
    else if (this.d.now() < this.notAllowedUntil) s = { kind: "not-allowed" };
    else s = { kind: "synced" };
    if (JSON.stringify(s) !== JSON.stringify(this.status)) {
      this.status = s;
      this.d.onStatus(s);
    }
  }
}
