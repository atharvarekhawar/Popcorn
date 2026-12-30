// One participant: video (mirrored for yourself), initials/avatar when the camera is off,
// speaking outline, muted icon, and a per-person volume slider for remote people.
import { DailyVideo, useMediaTrack, useParticipantProperty } from "@daily-co/daily-react";
import { useState } from "react";
import { Tip } from "../ui";
import { MicOffIcon, VolumeIcon } from "./Icons";
import { useSpeaking } from "./useSpeaking";

export function participantInfo(userData: unknown, userName: string) {
  const d = (userData ?? {}) as { uid?: unknown; avatar?: unknown };
  return {
    uid: typeof d.uid === "string" ? d.uid : "",
    avatar: typeof d.avatar === "string" && d.avatar.length <= 16 ? d.avatar : "",
    name: userName || "Guest",
  };
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

export function CallTile(props: { sessionId: string; isLocal: boolean; personVolume: number; onPersonVolume: (v: number) => void; compact: boolean }) {
  const { sessionId, isLocal, compact } = props;
  const [userName, userData] = useParticipantProperty(sessionId, ["user_name", "userData"]) as [string, unknown];
  const { name, avatar } = participantInfo(userData, userName);
  const video = useMediaTrack(sessionId, "video");
  const audio = useMediaTrack(sessionId, "audio");
  const speaking = useSpeaking(sessionId) && !audio.isOff;
  const [showVol, setShowVol] = useState(false);
  const label = `${name}${isLocal ? " (you)" : ""}`;

  if (compact) {
    // "Hide video" mode: just a speaking-aware avatar chip.
    return (
      <div title={label} className={`relative grid h-9 w-9 place-items-center rounded-full bg-raised text-lg ring-2 ${speaking ? "ring-accent" : "ring-transparent"}`}>
        <span aria-hidden="true">{avatar || initials(name)}</span>
        <span className="sr-only">{label}{audio.isOff ? ", muted" : ""}{speaking ? ", speaking" : ""}</span>
        {audio.isOff && <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-danger p-0.5 text-white"><MicOffIcon className="h-2.5 w-2.5" /></span>}
      </div>
    );
  }

  return (
    <div className={`group relative aspect-video overflow-hidden rounded-lg bg-raised ring-2 transition-shadow ${speaking ? "ring-accent" : "ring-transparent"}`}>
      {!video.isOff && <DailyVideo sessionId={sessionId} type="video" automirror fit="cover" className="h-full w-full object-cover" />}
      {video.isOff && (
        <div className="absolute inset-0 grid place-items-center">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-panel text-xl font-semibold text-muted" aria-hidden="true">{avatar || initials(name)}</span>
        </div>
      )}
      <div className="absolute inset-x-1 bottom-1 flex items-center gap-1">
        <span className="min-w-0 truncate rounded bg-black/60 px-1.5 text-[11px]">{label}</span>
        {audio.isOff && <span className="rounded-full bg-danger p-0.5 text-white" aria-label="muted"><MicOffIcon className="h-3 w-3" /></span>}
      </div>
      {speaking && <span className="sr-only">{name} is speaking</span>}

      {!isLocal && (
        <div className="absolute right-1 top-1">
          <Tip label={`${name}'s volume (only for you)`} side="bottom" align="end">
            <button
              onClick={() => setShowVol((s) => !s)}
              aria-label={`Volume for ${name}`}
              aria-expanded={showVol}
              className={`grid h-6 w-6 place-items-center rounded-full bg-black/60 text-text transition-opacity ${showVol ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
            >
              <VolumeIcon className="h-3.5 w-3.5" />
            </button>
          </Tip>
          {showVol && (
            <div className="absolute right-0 top-7 z-10 flex items-center gap-1.5 rounded-md bg-black/85 px-2 py-1.5">
              <input type="range" min={0} max={100} value={Math.round(props.personVolume * 100)} aria-label={`Volume for ${name}`}
                onChange={(e) => props.onPersonVolume(Number(e.target.value) / 100)} className="w-20 accent-accent" />
              <span className="w-7 text-right text-[10px] tabular-nums text-muted">{Math.round(props.personVolume * 100)}%</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
