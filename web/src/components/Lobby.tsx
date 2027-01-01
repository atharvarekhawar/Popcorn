// Not in a party yet: start one, or join from an invite link.
import { useEffect, useRef, useState } from "react";
import type { PlayerState, Profile, ServiceId } from "../../../shared/protocol";
import { onExtMessage, send } from "../lib/bridge";
import { usePlayerProblem } from "../hooks/usePlayerProblem";
import { db, isPermissionDenied, serverNow } from "../lib/firebase";
import { createParty, joinParty, type BusyParty, type Who } from "../lib/rooms";
import { localPosition } from "../lib/sync";
import { Button, Notice, Screen, Spinner, Tip } from "./ui";

const SERVICE_NAMES: Record<ServiceId, string> = { youtube: "YouTube", netflix: "Netflix", prime: "Prime Video", unknown: "this site" };

const ERRORS: Record<string, string> = {
  "bad-code": "That access code isn't recognised. Check it in your profile.",
  "not-found": "This party has ended, or the link is wrong. Ask for a new invite.",
  full: "This party is full (4 people max).",
};

/** Plain-language version of a database/network error. */
function friendly(e: unknown, doing: "join" | "start"): string {
  const msg = String((e as Error)?.message ?? e);
  if (isPermissionDenied(e)) {
    return doing === "join"
      ? "You don't have access to this party. The link may be from a party that ended: ask for a new invite."
      : "The party server refused. Check the access code in your profile, or ask the person who set up Popcorn.";
  }
  if (/network|offline|disconnect|timeout/i.test(msg)) return "Can't reach the party server. Check your internet connection and try again.";
  return `Couldn't ${doing === "join" ? "join" : "start"} the party: ${msg}`;
}

export default function Lobby(props: {
  who: Who;
  profile: Profile;
  service: ServiceId;
  pageUrl: string;
  invite: string | null;
  onJoined: (roomCode: string) => void;
  onEditProfile: () => void;
}) {
  const { who, profile, service, pageUrl, invite, onJoined } = props;
  const [player, setPlayer] = useState<PlayerState | null>(null);
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyParties, setBusyParties] = useState<BusyParty[]>([]);
  const triedInvite = useRef<string | null>(null);
  const problem = usePlayerProblem();

  useEffect(() => {
    const off = onExtMessage((m) => {
      if (m.type === "player-state" || m.type === "player-event") setPlayer(m.state);
    });
    send({ type: "player-command", command: { cmd: "get-state" } });
    return () => void off();
  }, []);

  const join = async (code: string) => {
    setBusy("join");
    setError(null);
    setBusyParties([]);
    try {
      let r;
      try {
        r = await joinParty(db!, code, who);
      } catch (e) {
        // A just-signed-in connection can briefly look anonymous to the server: retry once.
        if (!isPermissionDenied(e)) throw e;
        await new Promise((res) => setTimeout(res, 1500));
        r = await joinParty(db!, code, who);
      }
      if (r.ok) onJoined(code);
      else setError(ERRORS[r.error]);
    } catch (e) {
      console.error("[popcorn] join failed", e);
      setError(friendly(e, "join"));
    } finally {
      setBusy(null);
    }
  };

  // Arrived via an invite link (or refreshed while in a party): join automatically, once.
  useEffect(() => {
    if (invite && triedInvite.current !== invite) {
      triedInvite.current = invite;
      void join(invite);
    }
  }, [invite]); // eslint-disable-line react-hooks/exhaustive-deps

  const canCreate = service !== "unknown" && !!player?.attached && !!player.videoId && !!profile.accessCode;

  const create = async () => {
    if (!player || service === "unknown") return;
    setBusy("create");
    setError(null);
    setBusyParties([]);
    try {
      const r = await createParty(db!, {
        who,
        accessCode: profile.accessCode,
        service,
        videoId: player.videoId,
        pageUrl,
        initial: { playing: player.playing, position: localPosition(player, Date.now()) },
        serverNow,
      });
      if (r.ok) onJoined(r.roomCode);
      else if (r.error === "all-busy") {
        setBusyParties(r.parties);
        setError(r.parties.length > 1 ? "Every party room is in use:" : "Your party room is in use:");
      } else setError(ERRORS[r.error]);
    } catch (e) {
      console.error("[popcorn] create failed", e);
      setError(friendly(e, "start"));
    } finally {
      setBusy(null);
    }
  };

  if (busy === "join") return <Spinner label="Joining party…" />;

  if (service === "unknown" && !invite) {
    return (
      <Screen>
        <div className="space-y-2 rounded-lg bg-raised p-4 text-center">
          <div className="text-3xl" aria-hidden="true">📺</div>
          <p className="font-medium">Popcorn doesn't work on this page</p>
          <p className="text-xs text-muted">
            Open a video on YouTube, Netflix or Prime Video, then click the 🍿 Popcorn button in the toolbar and choose "Start party".
          </p>
        </div>
      </Screen>
    );
  }

  return (
    <Screen>
      <div className="flex items-center gap-2 rounded-lg bg-raised p-3">
        <span className="text-2xl" aria-hidden="true">{profile.avatar}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{profile.name}</div>
          <Tip label="Change your name, avatar or access code" side="bottom" align="start">
            <button className="text-xs text-muted underline-offset-2 hover:text-text hover:underline" onClick={props.onEditProfile}>Edit profile</button>
          </Tip>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {busyParties.length > 0 && (
        <ul className="space-y-2">
          {busyParties.map((p) => (
            <li key={p.roomCode} className="flex items-center gap-2 rounded-lg bg-raised p-2.5 text-sm">
              <div className="min-w-0 flex-1">
                <div className="truncate">
                  {p.names.length ? p.names.join(", ") : "A party that is just starting"}
                  {p.service ? <span className="text-muted"> · {SERVICE_NAMES[p.service]}</span> : null}
                </div>
                <div className="text-xs text-muted">
                  {p.includesMe
                    ? "That's you, in another tab. Leave it there first."
                    : p.names.length ? "Ask them to leave, or join them." : "Try again in a few seconds."}
                </div>
              </div>
              {p.names.length > 0 && !p.includesMe && (
                <Tip label="Join this party instead" side="bottom" align="end">
                  <Button onClick={() => join(p.roomCode)}>Join</Button>
                </Tip>
              )}
            </li>
          ))}
        </ul>
      )}
      {problem && <Notice tone={problem.code === "api-missing" ? "error" : "warn"}>{problem.text}</Notice>}

      {invite && error && <Button onClick={() => join(invite)}>Try joining again</Button>}

      <div className="space-y-2">
        <Tip label="Create a party for this video and get an invite link" side="bottom" className="flex w-full">
          <Button variant="primary" className="w-full py-2.5" disabled={!canCreate || busy !== null} onClick={create}>
            {busy === "create" ? "Starting…" : "Start a party"}
          </Button>
        </Tip>
        {!profile.accessCode ? (
          <p className="text-xs text-muted">Starting a party needs the access code. Add it in <button className="underline" onClick={props.onEditProfile}>your profile</button>. To join a friend, open their invite link.</p>
        ) : !player?.attached || !player.videoId ? (
          <p className="text-xs text-muted">Open a video on {SERVICE_NAMES[service]} to start a party.</p>
        ) : (
          <p className="text-xs text-muted">You'll get an invite link to share with up to 3 friends.</p>
        )}
      </div>
    </Screen>
  );
}
