// Milestone 0 spike: join a Daily room from inside the nested iframe and check camera + mic.
// Uses daily-js directly; Milestone 4 replaces this with the real call UI (daily-react).
import Daily, { type DailyCall, type DailyParticipant } from "@daily-co/daily-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { send } from "../lib/bridge";

const URL_RE = /^https:\/\/[a-z0-9-]+\.daily\.co\/[A-Za-z0-9_-]+$/;
const LS_KEY = "popcorn:spike-daily-url";

type LogLine = { at: string; level: "info" | "warn" | "error"; text: string };

export default function SpikeCall({ initialUrl, isCallWindow, canPopOut }: { initialUrl: string; isCallWindow: boolean; canPopOut: boolean }) {
  const [url, setUrl] = useState(initialUrl || localStorage.getItem(LS_KEY) || "");
  const [call, setCall] = useState<DailyCall | null>(null);
  const [state, setState] = useState<"idle" | "joining" | "joined" | "error">("idle");
  const [participants, setParticipants] = useState<DailyParticipant[]>([]);
  const [log, setLog] = useState<LogLine[]>([]);
  const [perms, setPerms] = useState("");

  const addLog = useCallback((level: LogLine["level"], text: string) => {
    setLog((l) => [...l.slice(-60), { at: new Date().toLocaleTimeString(), level, text }]);
    send({ type: "log", level, text });
  }, []);

  // Diagnostics: is camera/mic allowed in this frame by Permissions Policy, and what's the permission state?
  useEffect(() => {
    (async () => {
      const policy = (document as unknown as { permissionsPolicy?: { allowsFeature(f: string): boolean }; featurePolicy?: { allowsFeature(f: string): boolean } });
      const fp = policy.permissionsPolicy ?? policy.featurePolicy;
      const allowed = fp ? `policy cam=${fp.allowsFeature("camera")} mic=${fp.allowsFeature("microphone")}` : "policy n/a";
      const q = async (name: string) => {
        try {
          return (await navigator.permissions.query({ name: name as PermissionName })).state;
        } catch {
          return "?";
        }
      };
      setPerms(`${allowed} · permission cam=${await q("camera")} mic=${await q("microphone")}`);
    })();
  }, [state]);

  const refresh = useCallback((c: DailyCall) => setParticipants(Object.values(c.participants())), []);

  const join = async () => {
    if (!URL_RE.test(url)) return addLog("error", "Enter a room URL like https://DOMAIN.daily.co/party1");
    localStorage.setItem(LS_KEY, url);
    setState("joining");
    // Camera and mic start only on this click.
    const c = Daily.createCallObject({ subscribeToTracksAutomatically: true });
    const upd = () => refresh(c);
    c.on("joined-meeting", () => { addLog("info", "joined meeting"); upd(); })
      .on("participant-joined", (e) => { addLog("info", `participant joined: ${e?.participant.user_name || e?.participant.session_id}`); upd(); })
      .on("participant-updated", upd)
      .on("participant-left", (e) => { addLog("info", `participant left: ${e?.participant.user_name}`); upd(); })
      .on("track-started", upd)
      .on("track-stopped", upd)
      .on("camera-error", (e) => addLog("error", `camera-error: ${e?.error?.type ?? ""} ${e?.errorMsg?.errorMsg ?? ""}`))
      .on("error", (e) => { addLog("error", `fatal: ${e?.errorMsg}`); setState("error"); })
      .on("nonfatal-error", (e) => addLog("warn", `nonfatal: ${e?.type} ${e?.errorMsg}`))
      .on("left-meeting", () => { addLog("info", "left meeting"); setParticipants([]); });
    setCall(c);
    try {
      await c.join({ url, userName: isCallWindow ? "Spike (window)" : "Spike (panel)" });
      setState("joined");
    } catch (e) {
      addLog("error", `join failed: ${String(e)}`);
      setState("error");
    }
  };

  const leave = async () => {
    if (!call) return;
    await call.leave();
    await call.destroy();
    setCall(null);
    setState("idle");
  };

  useEffect(() => () => void call?.destroy(), [call]);

  const local = participants.find((p) => p.local);
  const micOn = local?.tracks.audio.state === "playable" || local?.tracks.audio.state === "loading";
  const camOn = local?.tracks.video.state === "playable" || local?.tracks.video.state === "loading";

  return (
    <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
      {state !== "joined" ? (
        <div className="space-y-2">
          <label className="block text-xs text-muted" htmlFor="daily-url">Daily room URL</label>
          <input
            id="daily-url"
            className="w-full rounded-md bg-raised px-3 py-2 text-text placeholder:text-muted/60"
            placeholder="https://DOMAIN.daily.co/party1"
            value={url}
            onChange={(e) => setUrl(e.target.value.trim())}
          />
          <div className="flex gap-2">
            <button className="flex-1 rounded-md bg-accent px-3 py-2 font-semibold text-white hover:brightness-110 disabled:opacity-50" disabled={state === "joining"} onClick={join}>
              {state === "joining" ? "Joining…" : "Join call"}
            </button>
            {canPopOut && (
              <button
                className="rounded-md bg-raised px-3 py-2 hover:brightness-125"
                title="Fallback if camera/mic don't work in the panel"
                onClick={() => URL_RE.test(url) ? send({ type: "open-call-window", dailyUrl: url }) : addLog("error", "Enter a valid room URL first")}
              >
                Open in window
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            {participants.slice(0, 4).map((p) => <Tile key={p.session_id} p={p} />)}
          </div>
          <div className="flex gap-2">
            <button className={`flex-1 rounded-md px-3 py-2 ${micOn ? "bg-raised" : "bg-danger text-white"}`} aria-pressed={!micOn} onClick={() => call?.setLocalAudio(!micOn)}>
              {micOn ? "Mute" : "Unmute"}
            </button>
            <button className={`flex-1 rounded-md px-3 py-2 ${camOn ? "bg-raised" : "bg-danger text-white"}`} aria-pressed={!camOn} onClick={() => call?.setLocalVideo(!camOn)}>
              {camOn ? "Camera off" : "Camera on"}
            </button>
            <button className="rounded-md bg-raised px-3 py-2 text-danger" onClick={leave}>Leave</button>
          </div>
        </>
      )}

      <div className="text-[11px] text-muted">{perms}</div>
      <ol className="space-y-0.5 font-mono text-[11px]" aria-label="Diagnostics log">
        {log.map((l, i) => (
          <li key={i} className={l.level === "error" ? "text-danger" : l.level === "warn" ? "text-amber-400" : "text-muted"}>
            {l.at} {l.text}
          </li>
        ))}
      </ol>
    </main>
  );
}

function Tile({ p }: { p: DailyParticipant }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const v = p.tracks.video.persistentTrack;
  const a = p.tracks.audio.persistentTrack;
  const camOn = p.tracks.video.state === "playable";

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = v ? new MediaStream([v]) : null;
  }, [v]);
  useEffect(() => {
    if (!p.local && audioRef.current) audioRef.current.srcObject = a ? new MediaStream([a]) : null;
  }, [a, p.local]);

  const name = p.user_name || "Guest";
  return (
    <div className="relative aspect-video overflow-hidden rounded-lg bg-raised">
      <video ref={videoRef} autoPlay playsInline muted className={`h-full w-full object-cover ${p.local ? "-scale-x-100" : ""} ${camOn ? "" : "invisible"}`} />
      {!camOn && (
        <div className="absolute inset-0 grid place-items-center text-lg font-semibold text-muted">
          {name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
        </div>
      )}
      {!p.local && <audio ref={audioRef} autoPlay />}
      <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[11px]">{name}{p.local ? " (you)" : ""}</span>
    </div>
  );
}
