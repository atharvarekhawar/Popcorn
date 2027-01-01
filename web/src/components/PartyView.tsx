// In a party: invite + leave, sync status, who's here, control mode, then chat with reactions.
import { useCallback, useEffect, useState } from "react";
import { inviteLink } from "../../../shared/protocol";
import { useChat } from "../hooks/useChat";
import { usePlayerProblem } from "../hooks/usePlayerProblem";
import type { useParty } from "../hooks/useParty";
import { loadLowerMovie, saveLowerMovie } from "../lib/callPrefs";
import { db, serverNow } from "../lib/firebase";
import { setInCall, type Who } from "../lib/rooms";
import CallPanel from "./call/CallPanel";
import type { SyncStatus } from "../lib/sync";
import type { ReadyCheck } from "../lib/types";
import Chat from "./Chat";
import FloatingReactions from "./FloatingReactions";
import ReactionBar from "./ReactionBar";
import { Button, Tip } from "./ui";

type Party = ReturnType<typeof useParty>;

export default function PartyView({ party, roomCode, who, collapsed }: { party: Party; roomCode: string; who: Who; collapsed: boolean }) {
  const { meta, members, status, isHost, canControl } = party;
  const chat = useChat(roomCode, who, collapsed);
  const problem = usePlayerProblem();
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  const [lowerMovie, setLowerMovie] = useState(loadLowerMovie);
  const onInCall = useCallback((v: boolean) => void setInCall(db!, roomCode, who.uid, v).catch(() => {}), [roomCode, who.uid]);
  if (!meta) return null;
  const link = inviteLink(meta.pageUrl, roomCode);
  const typing = new Set(chat.othersTyping);
  const typingNames = members.filter((m) => typing.has(m.uid)).map((m) => m.name);
  const meInCall = !!members.find((m) => m.uid === who.uid)?.inCall;
  const playerLoaded = !["idle", "no-video", "video-mismatch", "ad"].includes(status.kind);
  const toggleLower = () => setLowerMovie((v) => {
    saveLowerMovie(!v);
    return !v;
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    setTimeout(() => setCopied(null), 4000);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 border-b border-white/5 p-3">
        {meInCall && (
          <Tip label="Lowers the movie to half volume while a friend speaks, then brings it back. Only for you." side="bottom" className="flex w-full">
            <label className="flex flex-1 cursor-pointer items-center justify-between gap-2 rounded-md bg-raised px-2.5 py-1.5 text-xs">
              <span>Lower movie when friends talk</span>
              <button role="switch" aria-checked={lowerMovie} onClick={toggleLower}
                className={`relative h-4 w-7 shrink-0 rounded-full transition motion-reduce:transition-none ${lowerMovie ? "bg-accent" : "bg-white/20"}`}>
                <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all motion-reduce:transition-none ${lowerMovie ? "left-3.5" : "left-0.5"}`} />
              </button>
            </label>
          </Tip>
        )}
        <div className="flex gap-2">
          <Tip label="Copy a link friends can open to join this party" side="bottom" align="start" className="flex flex-1">
            <Button variant="primary" className="flex-1 py-1.5" onClick={copy}>{copied === "ok" ? "Link copied ✓" : "Copy invite link"}</Button>
          </Tip>
          <Tip label="Leave the party" side="bottom" align="end">
            <Button variant="danger" className="py-1.5" onClick={party.leave}>Leave</Button>
          </Tip>
        </div>
        {copied === "fail" && (
          <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link (copy it)"
            className="w-full rounded-md bg-raised px-2 py-1.5 text-xs" />
        )}

        {problem ? (
          <p role="alert" className={`rounded-md px-2.5 py-1.5 text-xs ${problem.code === "api-missing" ? "bg-danger/15 text-red-200" : "bg-amber-500/15 text-amber-200"}`}>
            {problem.text}
          </p>
        ) : (
          <StatusBanner status={status} onResync={party.resync} partyUrl={link} canControl={canControl} onBack={party.breakActions.end} />
        )}

        {party.ready ? (
          <ReadyPanel ready={party.ready} members={members} myUid={who.uid} canControl={canControl} playerLoaded={playerLoaded}
            onMark={party.readyActions.mark} onCancel={party.readyActions.cancel} />
        ) : (
          <div className="flex gap-1.5 text-xs">
            <Tip label="Jump to where the party is, just for you" side="bottom" align="start" className="flex flex-1">
              <Button className="flex-1 px-2 py-1" onClick={party.syncMe} disabled={!playerLoaded}>⟳ Sync me</Button>
            </Tip>
            <Tip label={canControl ? "Pause, and play for everyone once all are ready" : "Only the host can start a ready check"} side="bottom" className="flex flex-1">
              <Button className="flex-1 px-2 py-1" onClick={() => void party.readyActions.start()} disabled={!canControl}>✋ Ready check</Button>
            </Tip>
            <Tip label={party.onBreak ? "You're on a break" : "Pause for everyone until you're back"} side="bottom" align="end" className="flex flex-1">
              <Button className="flex-1 px-2 py-1" onClick={party.breakActions.take} disabled={party.onBreak}>☕ Break</Button>
            </Tip>
          </div>
        )}

        <ul className="flex flex-wrap gap-1.5" aria-label={`In this party: ${members.length} of 4`}>
          {members.map((m) => (
            <li key={m.uid} className="flex items-center gap-1 rounded-full bg-raised py-0.5 pl-1.5 pr-2 text-xs"
              title={m.uid === meta.hostUid ? `${m.name} (host)` : m.name}>
              <span aria-hidden="true">{m.avatar}</span>
              <span className="max-w-24 truncate">{m.name}{m.uid === who.uid ? " (you)" : ""}</span>
              {m.uid === meta.hostUid && <span className="text-[10px] font-semibold text-accent">HOST</span>}
              {m.buffering && <span className="text-[10px] text-amber-300">loading</span>}
              {m.inCall && <span className="text-[10px]" title="In the call" aria-label="in the call">🎥</span>}
              {typing.has(m.uid) && <span className="text-muted" aria-label="typing">…</span>}
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-2 text-[11px] text-muted">
          <span>Controls:</span>
          <div className="flex rounded-md bg-raised" role="radiogroup" aria-label="Who can play, pause and seek">
            {(["anyone", "host"] as const).map((m) => (
              <Tip key={m} side="bottom" align={m === "anyone" ? "start" : "end"}
                label={!isHost ? "Only the host can change this" : m === "anyone" ? "Everyone can play, pause and seek" : "Only you (the host) can play, pause and seek"}>
                <button role="radio" aria-checked={meta.controlMode === m} disabled={!isHost} onClick={() => party.setMode(m)}
                  className={`px-2 py-0.5 ${m === "anyone" ? "rounded-l-md" : "rounded-r-md"} ${meta.controlMode === m ? "bg-accent/30 text-text" : ""} ${isHost ? "hover:text-text" : ""}`}>
                  {m === "anyone" ? "Anyone" : "Only host"}
                </button>
              </Tip>
            ))}
          </div>
        </div>
      </div>

      <CallPanel dailyUrl={meta.dailyUrl} me={who} members={members} onInCall={onInCall} lowerMovie={lowerMovie} />

      <Chat
        messages={chat.messages}
        myUid={who.uid}
        typingNames={typingNames}
        onSend={chat.sendText}
        onKeystroke={chat.onKeystroke}
        overlay={<FloatingReactions floaters={chat.floaters} />}
        toolbar={<ReactionBar onReact={chat.react} />}
      />
    </div>
  );
}

function StatusBanner({ status, onResync, partyUrl, canControl, onBack }: {
  status: SyncStatus; onResync: () => void; partyUrl: string; canControl: boolean; onBack: () => void;
}) {
  const base = "rounded-md px-2.5 py-1.5 text-xs";
  const warn = `${base} bg-amber-500/15 text-amber-200`;
  switch (status.kind) {
    case "synced":
      return <p role="status" className={`${base} bg-emerald-500/10 text-emerald-300`}>✓ In sync{canControl ? "" : " · the host controls playback"}</p>;
    case "idle":
      return <p role="status" className={`${base} bg-raised text-muted`}>Connecting to the party…</p>;
    case "no-video":
      return <p role="status" className={warn}>Waiting for the video player. If it doesn't appear, press play once.</p>;
    case "video-mismatch":
      return (
        <p role="status" className={warn}>
          You're on a different video than the party.{" "}
          <Tip label="Open the video the party is watching">
            <a className="font-semibold underline" href={partyUrl} target="_top">Go to the party's video</a>
          </Tip>
        </p>
      );
    case "ad":
      return <p role="status" className={warn}>Ad playing. You'll be synced when it ends.</p>;
    case "break": {
      const others = status.names.length - (status.mine ? 1 : 0);
      return (
        <div role="status" className={`${warn} flex items-center gap-2`}>
          <span className="flex-1">
            ☕ {status.mine ? (others ? `You and ${others} other${others > 1 ? "s" : ""} are on a break.` : "You're on a break. The party is paused.") : `Paused: ${status.names.join(", ")} ${status.names.length > 1 ? "are" : "is"} taking a break.`}
          </span>
          {status.mine && (
            <Tip label="End your break (playback stays paused until someone presses play)" align="end">
              <button className="shrink-0 rounded bg-accent px-2 py-0.5 font-semibold text-white" onClick={onBack}>I'm back</button>
            </Tip>
          )}
        </div>
      );
    }
    case "waiting":
      return <p role="status" className={warn}>Paused: waiting for {status.names.join(", ")} to load…</p>;
    case "autoplay-blocked":
      return (
        <p role="status" className={warn}>
          Your browser blocked autoplay.{" "}
          <Tip label="Start playing in sync with the party">
            <button className="ml-1 rounded bg-accent px-2 py-0.5 font-semibold text-white" onClick={onResync}>Click to sync</button>
          </Tip>
        </p>
      );
    case "not-allowed":
      return <p role="status" className={warn}>Only the host can control playback in this party.</p>;
  }
}

function ReadyPanel({ ready, members, myUid, canControl, playerLoaded, onMark, onCancel }: {
  ready: ReadyCheck;
  members: { uid: string; name: string; avatar: string }[];
  myUid: string;
  canControl: boolean;
  playerLoaded: boolean;
  onMark: (v: boolean) => void;
  onCancel: () => void;
}) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!ready.goAt) return setLeft(null);
    const goAt = ready.goAt;
    const update = () => setLeft(Math.max(0, Math.ceil((goAt - serverNow()) / 1000)));
    update();
    const t = window.setInterval(update, 100);
    return () => clearInterval(t);
  }, [ready.goAt]);
  const mine = !!ready.uids?.[myUid];
  const count = members.filter((m) => ready.uids?.[m.uid]).length;

  return (
    <section aria-label="Ready check" className="space-y-2 rounded-md bg-raised p-2.5 text-xs">
      {left !== null ? (
        <p role="status" aria-live="assertive" className="text-center text-2xl font-bold tabular-nums text-accent">
          {left > 0 ? left : "▶ Go!"}
        </p>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <span className="font-semibold">Ready check · {count}/{members.length}</span>
            {canControl && (
              <Tip label="Stop the ready check" align="end">
                <button className="text-muted hover:text-text" onClick={onCancel}>Cancel</button>
              </Tip>
            )}
          </div>
          <ul className="flex flex-wrap gap-1.5">
            {members.map((m) => (
              <li key={m.uid} className={`rounded-full px-2 py-0.5 ${ready.uids?.[m.uid] ? "bg-emerald-500/20 text-emerald-200" : "bg-white/5 text-muted"}`}>
                {m.avatar} {m.name} {ready.uids?.[m.uid] ? "✓" : "…"}
              </li>
            ))}
          </ul>
          <Tip label={!playerLoaded ? "Wait for your video to load first" : mine ? "Not ready after all" : "Tell everyone you're ready to watch"} className="flex w-full">
            <Button variant={mine ? "secondary" : "primary"} className="flex-1 py-1.5" disabled={!playerLoaded && !mine} onClick={() => onMark(!mine)}>
              {mine ? "✓ Ready (tap to undo)" : "I'm ready"}
            </Button>
          </Tip>
        </>
      )}
    </section>
  );
}
