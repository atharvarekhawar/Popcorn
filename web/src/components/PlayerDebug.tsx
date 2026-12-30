// Milestone 1 test panel: shows the page's player state and events, and sends commands.
import { useEffect, useRef, useState } from "react";
import { formatTime, livePosition, usePlayer, type PlayerLogEntry } from "../hooks/usePlayer";

export default function PlayerDebug() {
  const { state, linked, error, log, command, clearLog } = usePlayer();
  const [, setTick] = useState(0);
  const logRef = useRef<HTMLOListElement>(null);

  // Re-render 4x/s so the clock moves smoothly between updates.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [log.length]);

  const pos = state ? livePosition(state) : 0;
  const disabled = !linked || !state?.attached;

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2 p-3" aria-label="Player test">
      <div className="rounded-lg bg-raised p-3">
        <div className="flex items-baseline justify-between">
          <span className="text-2xl font-semibold tabular-nums">{formatTime(pos)}</span>
          <span className="text-xs text-muted tabular-nums">/ {formatTime(state?.duration ?? 0)}</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
          <Badge on={linked} label={linked ? "page linked" : "page not linked"} />
          <Badge on={!!state?.attached} label={state?.attached ? "video found" : "no video"} />
          <Badge on={!!state?.playing} label={state?.playing ? "playing" : "paused"} />
          {state?.buffering && <Badge warn label="buffering" />}
          {state?.ad && <Badge warn label="ad" />}
        </div>
        <div className="mt-2 truncate text-xs text-muted" title={state?.videoId}>
          video id: <span className="text-text">{state?.videoId || "—"}</span>
          {state && <> · vol {Math.round(state.volume * 100)}%</>}
        </div>
        {state?.debug && <p className="mt-2 break-all font-mono text-[10px] leading-snug text-muted">{state.debug}</p>}
        {error && <p role="alert" className="mt-2 text-xs text-danger">{error.text}</p>}
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        <Btn disabled={disabled} onClick={() => command({ cmd: "play" })}>Play</Btn>
        <Btn disabled={disabled} onClick={() => command({ cmd: "pause" })}>Pause</Btn>
        <Btn disabled={disabled} onClick={() => command({ cmd: "seek", seconds: Math.max(0, pos - 10) })} label="Seek back 10 seconds">−10s</Btn>
        <Btn disabled={disabled} onClick={() => command({ cmd: "seek", seconds: pos + 30 })} label="Seek forward 30 seconds">+30s</Btn>
      </div>
      <div className="flex gap-1.5">
        <Btn disabled={!linked} onClick={() => command({ cmd: "get-state" })}>Refresh state</Btn>
        <Btn onClick={clearLog}>Clear log</Btn>
      </div>

      <h2 className="mt-1 text-xs font-semibold text-muted">Event log</h2>
      <ol ref={logRef} className="min-h-24 flex-1 space-y-0.5 overflow-y-auto rounded-lg bg-black/20 p-2 font-mono text-[11px]" aria-live="polite">
        {log.length === 0 && <li className="text-muted">Play, pause or seek the video…</li>}
        {log.map((e, i) => <LogLine key={i} e={e} />)}
      </ol>
    </section>
  );
}

function LogLine({ e }: { e: PlayerLogEntry }) {
  const t = new Date(e.at).toLocaleTimeString([], { hour12: false });
  switch (e.kind) {
    case "event":
      return (
        <li className={e.cause === "command" ? "text-muted" : "text-text"}>
          {t} <b className="text-accent">{e.event}</b> {e.cause === "command" ? "(echo)" : ""} @{e.state.position.toFixed(1)}s
          {e.event === "buffering" ? (e.state.buffering ? " start" : " end") : ""}
          {e.event === "ad" ? (e.state.ad ? " start" : " end") : ""}
          {e.event === "videochange" ? ` → ${e.state.videoId || "none"}` : ""}
        </li>
      );
    case "command":
      return <li className="text-amber-300">{t} → {e.command.cmd}{"seconds" in e.command ? ` ${e.command.seconds.toFixed(1)}s` : ""}</li>;
    case "error":
      return <li className="text-danger">{t} ✕ {e.code}: {e.text}</li>;
    case "link":
      return <li className={e.connected ? "text-emerald-400" : "text-danger"}>{t} page {e.connected ? "linked" : "unlinked (reconnecting…)"}</li>;
  }
}

function Badge({ on, warn, label }: { on?: boolean; warn?: boolean; label: string }) {
  const cls = warn ? "bg-amber-500/20 text-amber-300" : on ? "bg-emerald-500/15 text-emerald-300" : "bg-white/5 text-muted";
  return <span className={`rounded px-1.5 py-0.5 ${cls}`}>{label}</span>;
}

function Btn({ children, onClick, disabled, label }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; label?: string }) {
  return (
    <button
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex-1 rounded-md bg-raised px-2 py-2 text-sm hover:brightness-125 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}
