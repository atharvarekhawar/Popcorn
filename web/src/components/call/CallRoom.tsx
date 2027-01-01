// The in-call view (video grid, controls, remote audio). Split out of CallPanel so the Daily SDK
// is only downloaded when someone actually joins a call.
import type { DailyCall } from "@daily-co/daily-js";
import {
  DailyProvider, useDaily, useDailyError, useDailyEvent, useDevices, useLocalSessionId, useMediaTrack, useParticipantIds,
} from "@daily-co/daily-react";
import { useCallback, useEffect, useState } from "react";
import { loadCallPrefs, saveCallPrefs, type CallPrefs } from "../../lib/callPrefs";
import { CallTile } from "./CallTile";
import { DeviceMenu } from "./DeviceMenu";
import { Tip } from "../ui";
import { CamIcon, CamOffIcon, EyeIcon, EyeOffIcon, GearIcon, MicIcon, MicOffIcon, PhoneDownIcon, VolumeIcon } from "./Icons";
import { RemoteAudio } from "./RemoteAudio";
import { SpeakingReporter, useMovieDucking } from "./useMovieDucking";
import type { CallMember } from "./CallPanel";

export default function CallRoom(props: {
  call: DailyCall; onLeave: () => void; members?: CallMember[]; myUid: string; onInCall?: (v: boolean) => void; lowerMovie: boolean;
}) {
  const { call, ...rest } = props;
  return (
    <DailyProvider callObject={call}>
      <InCall {...rest} />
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
