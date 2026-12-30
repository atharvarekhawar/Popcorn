// In a party: invite, members, sync status, control mode.
import { useState } from "react";
import { inviteLink } from "../../../shared/protocol";
import type { useParty } from "../hooks/useParty";
import type { SyncStatus } from "../lib/sync";
import { Button, Notice } from "./ui";

type Party = ReturnType<typeof useParty>;

export default function PartyView({ party, roomCode, myUid }: { party: Party; roomCode: string; myUid: string }) {
  const { meta, members, status, isHost, canControl } = party;
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  if (!meta) return null;
  const link = inviteLink(meta.pageUrl, roomCode);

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
    <div className="flex flex-col gap-3 p-3">
      <div className="flex gap-2">
        <Button variant="primary" className="flex-1" onClick={copy}>{copied === "ok" ? "Link copied ✓" : "Copy invite link"}</Button>
        <Button variant="danger" onClick={party.leave}>Leave</Button>
      </div>
      {copied === "fail" && (
        <div className="space-y-1">
          <p className="text-xs text-muted">Couldn't copy automatically. Select and copy:</p>
          <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-md bg-raised px-2 py-1.5 text-xs" aria-label="Invite link" />
        </div>
      )}

      <StatusBanner status={status} onResync={party.resync} pageUrl={inviteLink(meta.pageUrl, roomCode)} canControl={canControl} />

      <section aria-label="People in this party">
        <h2 className="mb-1.5 text-xs font-semibold text-muted">In this party ({members.length}/4)</h2>
        <ul className="space-y-1">
          {members.map((m) => (
            <li key={m.uid} className="flex items-center gap-2 rounded-md bg-raised px-2.5 py-1.5">
              <span className="text-lg" aria-hidden="true">{m.avatar}</span>
              <span className="min-w-0 flex-1 truncate">{m.name}{m.uid === myUid && <span className="text-muted"> (you)</span>}</span>
              {m.buffering && <span className="text-[11px] text-amber-300">buffering…</span>}
              {m.uid === meta.hostUid && <span className="rounded bg-accent/25 px-1.5 text-[11px] text-accent">host</span>}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Who can control playback" className="space-y-1.5">
        <h2 className="text-xs font-semibold text-muted">Who can play, pause and seek</h2>
        <div className="grid grid-cols-2 gap-1.5" role="radiogroup">
          {(["anyone", "host"] as const).map((m) => (
            <button key={m} role="radio" aria-checked={meta.controlMode === m} disabled={!isHost} onClick={() => party.setMode(m)}
              className={`rounded-md px-2 py-1.5 text-xs ${meta.controlMode === m ? "bg-accent/25 text-text ring-1 ring-accent" : "bg-raised text-muted"} ${isHost ? "hover:brightness-125" : "cursor-default"}`}>
              {m === "anyone" ? "Anyone" : "Only host"}
            </button>
          ))}
        </div>
        {!isHost && <p className="text-[11px] text-muted">Only the host can change this.</p>}
      </section>
    </div>
  );
}

function StatusBanner({ status, onResync, pageUrl, canControl }: { status: SyncStatus; onResync: () => void; pageUrl: string; canControl: boolean }) {
  switch (status.kind) {
    case "synced":
      return <Notice>✓ In sync{canControl ? "" : " · the host controls playback"}</Notice>;
    case "idle":
      return <Notice>Connecting to the party…</Notice>;
    case "no-video":
      return <Notice tone="warn">Waiting for the video player. If it doesn't appear, press play on the video once.</Notice>;
    case "video-mismatch":
      return (
        <Notice tone="warn">
          You're on a different video than the party.{" "}
          <a className="font-semibold underline" href={pageUrl} target="_top">Go to the party's video</a>
        </Notice>
      );
    case "ad":
      return <Notice tone="warn">Ad playing. You'll be synced when it ends.</Notice>;
    case "waiting":
      return <Notice tone="warn">Paused: waiting for {status.names.join(", ")} to load…</Notice>;
    case "autoplay-blocked":
      return (
        <Notice tone="warn">
          Your browser blocked autoplay. <Button variant="primary" className="ml-1 px-2 py-1 text-xs" onClick={onResync}>Click to sync</Button>
        </Notice>
      );
    case "not-allowed":
      return <Notice tone="warn">Only the host can control playback in this party.</Notice>;
  }
}
