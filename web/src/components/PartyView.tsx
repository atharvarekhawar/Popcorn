// In a party: invite + leave, sync status, who's here, control mode, then chat with reactions.
import { useCallback, useState } from "react";
import { inviteLink } from "../../../shared/protocol";
import { useChat } from "../hooks/useChat";
import { usePlayerProblem } from "../hooks/usePlayerProblem";
import type { useParty } from "../hooks/useParty";
import { db } from "../lib/firebase";
import { setInCall, type Who } from "../lib/rooms";
import CallPanel from "./call/CallPanel";
import type { SyncStatus } from "../lib/sync";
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
  const onInCall = useCallback((v: boolean) => void setInCall(db!, roomCode, who.uid, v).catch(() => {}), [roomCode, who.uid]);
  if (!meta) return null;
  const link = inviteLink(meta.pageUrl, roomCode);
  const typing = new Set(chat.othersTyping);
  const typingNames = members.filter((m) => typing.has(m.uid)).map((m) => m.name);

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
          <StatusBanner status={status} onResync={party.resync} partyUrl={link} canControl={canControl} />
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

      <CallPanel dailyUrl={meta.dailyUrl} me={who} members={members} onInCall={onInCall} />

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

function StatusBanner({ status, onResync, partyUrl, canControl }: { status: SyncStatus; onResync: () => void; partyUrl: string; canControl: boolean }) {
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
