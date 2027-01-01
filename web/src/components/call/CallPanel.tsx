// The party's video call. Camera and mic start only when the viewer clicks "Join call".
import Daily, { type DailyCall } from "@daily-co/daily-js";
import {
  DailyProvider, useDaily, useDailyError, useDailyEvent, useDevices, useLocalSessionId, useMediaTrack, useParticipantIds,
} from "@daily-co/daily-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadCallPrefs, saveCallPrefs, type CallPrefs } from "../../lib/callPrefs";
import { CallTile } from "./CallTile";
import { DeviceMenu } from "./DeviceMenu";
import { Tip } from "../ui";
import { CamIcon, CamOffIcon, EyeIcon, EyeOffIcon, GearIcon, MicIcon, MicOffIcon, PhoneDownIcon, VolumeIcon } from "./Icons";
import { RemoteAudio } from "./RemoteAudio";
import { SpeakingReporter, useMovieDucking } from "./useMovieDucking";

export interface CallMember {
  uid: string;
  name: string;
  avatar: string;
  inCall?: boolean;
}

export default function CallPanel(props: {
  dailyUrl: string;
  me: { uid: string; name: string; avatar: string };
  members?: CallMember[]; // party members (to show who's in the call before joining)
  onInCall?: (inCall: boolean) => void;
  autoJoin?: boolean;
  lowerMovie?: boolean; // fade the movie while friends talk
}) {
  const [call, setCall] = useState<DailyCall | null>(null);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const callRef = useRef<DailyCall | null>(null);
  const { onInCall } = props;

  const leave = useCallback(async () => {
    const c = callRef.current;
    callRef.current = null;
    setCall(null);
    onInCall?.(false);
    if (c) {
      await c.leave().catch(() => {});
      await c.destroy().catch(() => {});
    }
  }, [onInCall]);

  const join = useCallback(async () => {
    if (callRef.current || joining) return;
    setJoining(true);
    setError(null);
    let c: DailyCall | null = null;
    try {
      // Created on click (never at load): Daily allows only one call object per page.
      c = Daily.createCallObject({ subscribeToTracksAutomatically: true });
      callRef.current = c;
      setCall(c);
      await c.join({ url: props.dailyUrl, userName: props.me.name, userData: { uid: props.me.uid, avatar: props.me.avatar } });
      onInCall?.(true);
    } catch (e) {
      setError(`Couldn't join the call: ${String((e as Error)?.message ?? e)}`);
      await leave();
    } finally {
      setJoining(false);
    }
  }, [joining, props.dailyUrl, props.me, onInCall, leave]);

  // Leaving the party (unmount) leaves the call.
  useEffect(() => () => {
    const c = callRef.current;
    callRef.current = null;
    if (c) void c.leave().catch(() => {}).finally(() => c.destroy().catch(() => {}));
  }, []);

  const autoJoined = useRef(false);
  useEffect(() => {
    if (props.autoJoin && !autoJoined.current) {
      autoJoined.current = true;
      void join();
    }
  }, [props.autoJoin, join]);

  if (!call) {
    const inCall = (props.members ?? []).filter((m) => m.inCall && m.uid !== props.me.uid);
    return (
      <section aria-label="Video call" className="space-y-1.5 border-b border-white/5 px-3 py-2">
        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
        <Tip label={inCall.length ? "Turn on your camera and mic and join your friends" : "Start a video call with your party"} className="flex w-full">
          <button onClick={join} disabled={joining}
            className="flex flex-1 items-center justify-center gap-2 rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-60">
            <CamIcon className="h-4 w-4" /> {joining ? "Joining…" : inCall.length ? "Join call" : "Start call"}
          </button>
        </Tip>
        <p className="text-[11px] text-muted">
          {inCall.length
            ? <>{inCall.map((m) => `${m.avatar} ${m.name}`).join(", ")} {inCall.length === 1 ? "is" : "are"} in the call</>
            : "Camera and mic only turn on when you join."}
        </p>
      </section>
    );
  }

  return (
    <DailyProvider callObject={call}>
      <InCall onLeave={leave} members={props.members} myUid={props.me.uid} onInCall={onInCall} lowerMovie={!!props.lowerMovie} />
    </DailyProvider>
  );
}

function InCall({ onLeave, members, myUid, onInCall, lowerMovie }: {
  onLeave: () => void; members?: CallMember[]; myUid: string; onInCall?: (v: boolean) => void; lowerMovie: boolean;
}) {
  const daily = useDaily();
  const localId = useLocalSessionId();
  const remoteIds = useParticipantIds({ filter: "remote", sort: "joined_at" });
  const mic = useMediaTrack(localId, "audio");
  const cam = useMediaTrack(localId, "video");
  const devices = useDevices();
  const { meetingError } = useDailyError();
  const [prefs, setPrefs] = useState<CallPrefs>(loadCallPrefs);
  const [menu, setMenu] = useState(false);
  const [showVolume, setShowVolume] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const reportSpeaking = useMovieDucking(lowerMovie);

  const updatePrefs = (p: Partial<CallPrefs>) =>
    setPrefs((cur) => {
      const next = { ...cur, ...p };
      saveCallPrefs(next);
      return next;
    });

  // Self-heal presence: if a reconnect re-added our member entry with inCall=false, set it again.
  const me = members?.find((m) => m.uid === myUid);
  useEffect(() => {
    if (me && !me.inCall) onInCall?.(true);
  }, [me, onInCall]);

  useDailyEvent("left-meeting", useCallback(() => onInCall?.(false), [onInCall]));

  const micOn = !mic.isOff;
  const camOn = !cam.isOff;
  const blocked = devices.camState === "blocked" || devices.micState === "blocked";
  const inUse = devices.camState === "in-use" || devices.micState === "in-use";
  const ids = [localId, ...remoteIds].filter(Boolean).slice(0, 4);

  const circle = "grid h-10 w-10 place-items-center rounded-full transition hover:brightness-110 motion-reduce:transition-none";

  return (
    <section aria-label="Video call" className="space-y-2 border-b border-white/5 px-3 py-2">
      {meetingError && <p role="alert" className="text-xs text-danger">Call error: {meetingError.errorMsg}</p>}
      {blocked && (
        <p role="alert" className="rounded-md bg-danger/15 px-2 py-1.5 text-[11px] leading-snug text-red-200">
          {devices.camState === "blocked" && devices.micState === "blocked" ? "Camera and microphone are" : devices.camState === "blocked" ? "Camera is" : "Microphone is"} blocked.
          To fix: click the 🔒 icon at the left of the address bar → Site settings → allow Camera and Microphone, then leave and rejoin the call.
        </p>
      )}
      {inUse && !blocked && (
        <p role="alert" className="rounded-md bg-amber-500/15 px-2 py-1.5 text-[11px] text-amber-200">
          Your camera or mic is being used by another app or tab. Close it, then turn it back on here.
        </p>
      )}
      {audioBlocked && (
        <button onClick={() => { setAudioBlocked(false); document.querySelectorAll("audio").forEach((a) => void a.play().catch(() => {})); }}
          className="w-full rounded-md bg-accent px-2 py-1 text-xs font-semibold text-white">
          Click to hear your friends
        </button>
      )}

      {prefs.hideVideo ? (
        <div className="flex items-center gap-2" aria-label="People in the call">
          {ids.map((id) => (
            <CallTile key={id} sessionId={id} isLocal={id === localId} compact personVolume={1} onPersonVolume={() => {}} />
          ))}
        </div>
      ) : (
        <div className={`grid gap-1.5 ${ids.length > 1 ? "grid-cols-2" : "grid-cols-1 px-10"}`} aria-label="People in the call">
          {ids.map((id) => (
            <CallTile
              key={id}
              sessionId={id}
              isLocal={id === localId}
              compact={false}
              personVolume={volumeFor(id)}
              onPersonVolume={(v) => setPersonVolume(id, v)}
            />
          ))}
        </div>
      )}

      {/* Remote voices: each on its own <audio>, independent of whether tiles are shown. */}
      {remoteIds.map((id) => (
        <RemoteAudio key={id} sessionId={id} friendsVolume={prefs.friendsVolume} perPerson={prefs.perPerson} onPlayFailed={() => setAudioBlocked(true)} />
      ))}
      {lowerMovie && remoteIds.map((id) => <SpeakingReporter key={id} sessionId={id} onChange={reportSpeaking} />)}

      <div className="relative flex items-center justify-center gap-3">
        <Tip label={prefs.hideVideo ? "Show video tiles" : "Hide video tiles (you'll still hear everyone)"} align="start">
          <button onClick={() => updatePrefs({ hideVideo: !prefs.hideVideo })} aria-pressed={prefs.hideVideo}
            aria-label={prefs.hideVideo ? "Show video" : "Hide video"}
            className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-raised hover:text-text">
            {prefs.hideVideo ? <EyeIcon className="h-4 w-4" /> : <EyeOffIcon className="h-4 w-4" />}
          </button>
        </Tip>

        <Tip label={micOn ? "Mute microphone" : "Unmute microphone"}>
          <button onClick={() => daily?.setLocalAudio(!micOn)} aria-pressed={!micOn} aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
            className={`${circle} ${micOn ? "bg-raised text-text" : "bg-text text-panel"}`}>
            {micOn ? <MicIcon /> : <MicOffIcon />}
          </button>
        </Tip>
        <Tip label={camOn ? "Turn camera off" : "Turn camera on"}>
          <button onClick={() => daily?.setLocalVideo(!camOn)} aria-pressed={!camOn} aria-label={camOn ? "Turn camera off" : "Turn camera on"}
            className={`${circle} ${camOn ? "bg-raised text-text" : "bg-text text-panel"}`}>
            {camOn ? <CamIcon /> : <CamOffIcon />}
          </button>
        </Tip>
        <Tip label="Leave call">
          <button onClick={onLeave} aria-label="Leave call" className={`${circle} bg-danger text-white`}>
            <PhoneDownIcon />
          </button>
        </Tip>

        <Tip label={showVolume ? "Hide friends' volume" : "Friends' volume (only for you)"}>
          <button onClick={() => setShowVolume((s) => !s)} aria-expanded={showVolume} aria-label="Friends volume"
            className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-raised hover:text-text">
            <VolumeIcon className="h-4 w-4" />
          </button>
        </Tip>
        <Tip label="Camera, mic and speaker" align="end">
          <button onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label="Camera, mic and speaker settings"
            className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-raised hover:text-text">
            <GearIcon className="h-4 w-4" />
          </button>
        </Tip>
        {menu && <DeviceMenu onClose={() => setMenu(false)} />}
      </div>

      {showVolume && (
        <label className="flex items-center gap-2 text-[11px] text-muted">
          <span className="shrink-0">Friends</span>
          <input type="range" min={0} max={100} value={Math.round(prefs.friendsVolume * 100)}
            onChange={(e) => updatePrefs({ friendsVolume: Number(e.target.value) / 100 })} className="flex-1 accent-accent" />
          <span className="w-8 text-right tabular-nums">{Math.round(prefs.friendsVolume * 100)}%</span>
        </label>
      )}
    </section>
  );

  // Per-person volumes are keyed by party uid (stable across reconnects), read from Daily userData.
  function uidOf(sessionId: string) {
    const p = daily?.participants()?.[sessionId] ?? Object.values(daily?.participants() ?? {}).find((x) => x.session_id === sessionId);
    const d = (p?.userData ?? {}) as { uid?: unknown };
    return typeof d.uid === "string" ? d.uid : sessionId;
  }
  function volumeFor(sessionId: string) {
    return prefs.perPerson[uidOf(sessionId)] ?? 1;
  }
  function setPersonVolume(sessionId: string, v: number) {
    updatePrefs({ perPerson: { ...prefs.perPerson, [uidOf(sessionId)]: v } });
  }
}
