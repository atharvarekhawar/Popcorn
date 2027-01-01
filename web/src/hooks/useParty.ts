// Everything about the room we're in: live meta/state/members, the sync engine, presence and heartbeat.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { onValue, ref } from "firebase/database";
import type { PlayerState } from "../../../shared/protocol";
import { onExtMessage, send } from "../lib/bridge";
import { sendMessage } from "../lib/chat";
import { formatTime } from "../lib/format";
import { db, serverNow } from "../lib/firebase";
import {
  addMember, clearReadyCheck, endBreak, heartbeatSlot, leaveParty, maybeTakeOverHost, setBuffering, setControlMode, setReady,
  setVideo, startCountdown, startReadyCheck, takeBreak, writeState, type Who,
} from "../lib/rooms";
import { DRIFT_CHECK_MS, SyncEngine, type SyncStatus } from "../lib/sync";
import {
  COUNTDOWN_MS, SLOT_HEARTBEAT_MS, type BreakEntry, type ControlMode, type Member, type ReadyCheck, type RoomMeta, type RoomState,
} from "../lib/types";

export function useParty(roomCode: string, who: Who, accessCode: string, pageUrl: string, onLeft: () => void) {
  const database = db!;
  const [meta, setMeta] = useState<RoomMeta | null>(null);
  const [members, setMembers] = useState<Record<string, Member>>({});
  const [status, setStatus] = useState<SyncStatus>({ kind: "idle" });
  const [ended, setEnded] = useState(false);
  const [roomVideoId, setRoomVideoId] = useState("");
  const [ready, setReadyCheck] = useState<ReadyCheck | null>(null);
  const [breaks, setBreaks] = useState<Record<string, BreakEntry>>({});
  const engineRef = useRef<SyncEngine | null>(null);
  const metaRef = useRef<RoomMeta | null>(null);
  const playerRef = useRef<PlayerState | null>(null);

  const isHost = !!meta && meta.hostUid === who.uid;
  const canControl = !!meta && (meta.controlMode === "anyone" || isHost);

  // Sync engine, wired to the extension and the database.
  useEffect(() => {
    const engine = new SyncEngine({
      uid: who.uid,
      serverNow,
      now: Date.now,
      sendCommand: (command) => send({ type: "player-command", command }),
      writeState: (s) => writeState(database, roomCode, who.uid, s),
      setBuffering: (b) => void setBuffering(database, roomCode, who.uid, b).catch(() => {}),
      onBroadcast: (action, pos) => {
        const t = formatTime(pos);
        const text = {
          play: `${who.name} played from ${t}`,
          pause: `${who.name} paused at ${t}`,
          seek: `${who.name} jumped to ${t}`,
          video: `${who.name} switched to a new video`,
        }[action];
        void sendMessage(database, roomCode, who, "system", text).catch(() => {});
      },
      onStatus: setStatus,
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (t) => window.clearTimeout(t as number),
    });
    engineRef.current = engine;

    const offExt = onExtMessage((m) => {
      if (m.type === "player-state") {
        playerRef.current = m.state;
        engine.onPlayerState(m.state);
      } else if (m.type === "player-event") {
        playerRef.current = m.state;
        engine.onPlayerEvent(m.event, m.cause, m.state);
      } else if (m.type === "player-error" && m.text.startsWith("autoplay-blocked")) {
        engine.onAutoplayBlocked();
      }
    });
    send({ type: "player-command", command: { cmd: "get-state" } });

    const offState = onValue(ref(database, `rooms/${roomCode}/state`), (s) => {
      const st = s.val() as RoomState | null;
      setRoomVideoId(st?.videoId ?? "");
      engine.onRoomState(st);
    });
    const tick = window.setInterval(() => engine.tick(), DRIFT_CHECK_MS);

    return () => {
      offExt();
      offState();
      clearInterval(tick);
      engine.destroy();
      engineRef.current = null;
    };
  }, [database, roomCode, who]);

  // The engine moves the party's state to the host's new video; the host then updates meta (used by
  // invite and "go to the party's video" links) once the page URL matches that video.
  useEffect(() => {
    if (!isHost || !meta || !roomVideoId || meta.videoId === roomVideoId) return;
    if (!pageUrl.includes(roomVideoId)) return; // URL not updated yet: re-runs when it is
    void setVideo(database, roomCode, roomVideoId, pageUrl).catch(() => {});
  }, [database, roomCode, isHost, meta, roomVideoId, pageUrl]);

  // Meta and members.
  useEffect(() => {
    const offMeta = onValue(ref(database, `rooms/${roomCode}/meta`), (s) => {
      const m = s.val() as RoomMeta | null;
      metaRef.current = m;
      setMeta(m);
      if (!m) {
        setEnded(true);
        send({ type: "room-joined", roomCode: null }); // stop this tab rejoining a party that's gone
      }
    });
    const offMembers = onValue(ref(database, `rooms/${roomCode}/members`), (s) => setMembers((s.val() ?? {}) as Record<string, Member>));
    const offReady = onValue(ref(database, `rooms/${roomCode}/ready`), (s) => setReadyCheck(s.val() as ReadyCheck | null));
    const offBreaks = onValue(ref(database, `rooms/${roomCode}/breaks`), (s) => setBreaks((s.val() ?? {}) as Record<string, BreakEntry>));
    return () => {
      offMeta();
      offMembers();
      offReady();
      offBreaks();
    };
  }, [database, roomCode]);

  // Re-add ourselves after a connection drop (onDisconnect removed our member entry).
  useEffect(() => {
    let first = true;
    return onValue(ref(database, ".info/connected"), (s) => {
      if (s.val() !== true) return;
      if (first) { first = false; return; } // initial join already added us
      void addMember(database, roomCode, who).catch(() => {});
    });
  }, [database, roomCode, who]);

  // Feed the engine: control rights and who's buffering.
  useEffect(() => {
    engineRef.current?.setCanControl(canControl);
  }, [canControl]);
  useEffect(() => {
    engineRef.current?.setIsHost(isHost);
  }, [isHost]);
  useEffect(() => {
    const names = Object.entries(members).filter(([uid, m]) => uid !== who.uid && m.buffering).map(([, m]) => m.name);
    engineRef.current?.setWaitingFor(names);
  }, [members, who.uid]);

  // Breaks: everyone holds paused while any exist.
  useEffect(() => {
    engineRef.current?.setBreaks(Object.values(breaks).map((b) => b.name), !!breaks[who.uid]);
  }, [breaks, who.uid]);

  // Ready check. One client drives it: whoever started it, or the host if they've left.
  const readyWriter = ready ? (members[ready.by] ? ready.by : meta?.hostUid) : undefined;
  const iDriveReady = readyWriter === who.uid;
  useEffect(() => {
    if (!ready || ready.goAt || !iDriveReady) return;
    const uids = Object.keys(members);
    if (uids.length && uids.every((u) => ready.uids?.[u])) {
      void startCountdown(database, roomCode, serverNow() + COUNTDOWN_MS).catch(() => {});
    }
  }, [database, roomCode, ready, members, iDriveReady]);
  const playedAt = useRef<number | null>(null);
  useEffect(() => {
    const goAt = ready?.goAt;
    if (!goAt || playedAt.current === goAt) return;
    if (serverNow() - goAt > 3000) {
      // A finished check nobody cleared (its driver left or refreshed): tidy up, don't replay.
      if (iDriveReady) void clearReadyCheck(database, roomCode).catch(() => {});
      return;
    }
    const t = window.setTimeout(() => {
      playedAt.current = goAt;
      engineRef.current?.countdownPlay(iDriveReady);
      if (iDriveReady) window.setTimeout(() => void clearReadyCheck(database, roomCode).catch(() => {}), 1500);
    }, Math.max(0, goAt - serverNow()));
    return () => clearTimeout(t);
  }, [database, roomCode, ready?.goAt, iDriveReady]);

  // Host handover if the host left.
  useEffect(() => {
    if (meta && Object.keys(members).length) void maybeTakeOverHost(database, roomCode, meta, members, who.uid).catch(() => {});
  }, [database, roomCode, meta, members, who.uid]);

  // Host keeps the slot alive (needs the access code, so only hosts who have it).
  useEffect(() => {
    if (!isHost || !accessCode || !meta) return;
    const beat = () => void heartbeatSlot(database, accessCode, meta.slotId, roomCode).catch(() => {});
    beat();
    const t = window.setInterval(beat, SLOT_HEARTBEAT_MS);
    return () => clearInterval(t);
  }, [database, isHost, accessCode, meta?.slotId, roomCode]); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = useCallback(async () => {
    const slotId = metaRef.current?.slotId;
    await leaveParty(database, roomCode, who, accessCode && slotId ? { accessCode, slotId } : undefined).catch(() => {});
    send({ type: "room-joined", roomCode: null });
    onLeft();
  }, [database, roomCode, who, accessCode, onLeft]);

  const setMode = useCallback((m: ControlMode) => void setControlMode(database, roomCode, m), [database, roomCode]);
  const resync = useCallback(() => {
    engineRef.current?.resync();
  }, []);
  const syncMe = useCallback(() => engineRef.current?.syncMe(), []);
  const breakActions = useMemo(() => ({
    take: () => void takeBreak(database, roomCode, who).catch(() => {}),
    end: () => void endBreak(database, roomCode, who).catch(() => {}),
  }), [database, roomCode, who]);
  const readyActions = useMemo(() => ({
    start: async () => {
      try {
        await startReadyCheck(database, roomCode, who);
        engineRef.current?.pauseForReadyCheck();
      } catch { /* one is already running, or we may not control */ }
    },
    cancel: () => void clearReadyCheck(database, roomCode).catch(() => {}),
    mark: (v: boolean) => void setReady(database, roomCode, who.uid, v).catch(() => {}),
  }), [database, roomCode, who]);

  const memberList = useMemo(
    () => Object.entries(members).map(([uid, m]) => ({ uid, ...m })).sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0)),
    [members],
  );

  const onBreak = !!breaks[who.uid];
  return {
    meta, members: memberList, status, isHost, canControl, ended, leave, setMode, resync, syncMe,
    ready, readyActions, onBreak, breakActions,
  };
}
