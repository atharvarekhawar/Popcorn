import { useCallback, useMemo, useState } from "react";
import { EXT_ORIGIN, isFramed, send } from "./lib/bridge";
import { firebaseConfigured } from "./lib/firebase";
import type { Who } from "./lib/rooms";
import { useExtension } from "./hooks/useExtension";
import { useAuth } from "./hooks/useAuth";
import { useParty } from "./hooks/useParty";
import { useConnection } from "./hooks/useConnection";
import { useDiagnostics } from "./lib/diagnostics";
import Onboarding from "./components/Onboarding";
import Lobby from "./components/Lobby";
import PartyView from "./components/PartyView";
import PlayerDebug from "./components/PlayerDebug";
import CallPanel from "./components/call/CallPanel";
import { Button, Notice, Screen, Spinner, Tip } from "./components/ui";

const params = new URLSearchParams(location.search);
const isCallWindow = params.get("mode") === "call";
const callWindowUrl = params.get("daily") ?? "";
const DAILY_URL_RE = /^https:\/\/[a-z0-9-]+\.daily\.co\/[A-Za-z0-9_-]+$/;

type Tab = "party" | "player";

export default function App() {
  const ext = useExtension();
  const auth = useAuth();
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [dismissedInvite, setDismissedInvite] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [tabChoice, setTab] = useState<Tab>("party");
  const diagnostics = useDiagnostics();
  const tab: Tab = diagnostics ? tabChoice : "party";
  const offline = useConnection(!!auth.user && !isCallWindow);

  const onJoined = useCallback((code: string) => {
    setRoomCode(code);
    send({ type: "room-joined", roomCode: code });
  }, []);
  const onLeft = useCallback(() => {
    setDismissedInvite(roomCode);
    setRoomCode(null);
  }, [roomCode]);

  const invite = ext.hello?.invite && ext.hello.invite !== dismissedInvite ? ext.hello.invite : null;
  const profile = ext.profile;
  const uid = auth.user?.uid;
  const who = useMemo<Who | null>(
    () => (uid && profile ? { uid, name: profile.name, avatar: profile.avatar } : null),
    [uid, profile?.name, profile?.avatar], // eslint-disable-line react-hooks/exhaustive-deps
  );

  let main: React.ReactNode;
  if (isCallWindow) {
    // Fallback window: just the call (chat and sync stay in the sidebar).
    main = !DAILY_URL_RE.test(callWindowUrl) ? (
      <Screen><Notice tone="error">This call link is invalid.</Notice></Screen>
    ) : !ext.profileLoaded ? (
      <Spinner label="Loading…" />
    ) : (
      <div className="flex-1 overflow-y-auto">
        <CallPanel dailyUrl={callWindowUrl} me={{ uid: auth.user?.uid ?? "window", name: profile?.name ?? "Guest", avatar: profile?.avatar ?? "🍿" }} autoJoin />
      </div>
    );
  } else if (isFramed && !EXT_ORIGIN) {
    main = <Screen><Notice tone="error">VITE_EXTENSION_ID is missing from .env.local. Run <code>npm run ext:key</code>.</Notice></Screen>;
  } else if (!firebaseConfigured) {
    main = <Screen><Notice tone="error">Firebase isn't configured yet. Add the VITE_FB_* values to .env.local and restart <code>npm run dev:web</code>.</Notice></Screen>;
  } else if (auth.error) {
    main = <Screen><Notice tone="error">Couldn't sign in: {auth.error}. Is Anonymous sign-in enabled in the Firebase console?</Notice></Screen>;
  } else if (!ext.profileLoaded || !auth.user) {
    main = <Spinner label="Loading…" />;
  } else if (!profile || editingProfile) {
    main = (
      <Onboarding
        initial={profile}
        onCancel={profile ? () => setEditingProfile(false) : undefined}
        onSave={(p) => {
          ext.saveProfile(p);
          setEditingProfile(false);
        }}
      />
    );
  } else if (roomCode && who) {
    main = <PartyScreen key={roomCode} roomCode={roomCode} who={who} accessCode={profile.accessCode} pageUrl={ext.hello?.pageUrl ?? ""} collapsed={ext.collapsed} onLeft={onLeft} />;
  } else if (who) {
    main = (
      <Lobby
        who={who}
        profile={profile}
        service={ext.hello?.service ?? "unknown"}
        pageUrl={ext.hello?.pageUrl ?? ""}
        invite={invite}
        onJoined={onJoined}
        onEditProfile={() => setEditingProfile(true)}
      />
    );
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-white/5 px-3 py-2.5">
        <span aria-hidden="true" className="text-xl">🍿</span>
        <h1 className="text-base font-semibold">Popcorn</h1>
        {isFramed && !ext.linked && !isCallWindow && ext.hello && (
          <Tip label="Lost contact with the video page. Reconnecting… If this stays, refresh the page." side="bottom">
            <span role="status" className="rounded bg-danger/20 px-1.5 py-0.5 text-[11px] text-red-200">page reconnecting…</span>
          </Tip>
        )}
        {!isCallWindow && isFramed && (
          <Tip label="Collapse the sidebar (the party keeps running)" side="bottom" align="end" className="ml-auto">
            <button
              className="rounded-md px-2 py-1 text-muted hover:bg-raised hover:text-text"
              aria-label="Collapse sidebar"
              onClick={() => send({ type: "set-collapsed", collapsed: true })}
            >
              ✕
            </button>
          </Tip>
        )}
      </header>

      {offline && (
        <p role="alert" className="border-b border-white/5 bg-amber-500/15 px-3 py-1.5 text-xs text-amber-200">
          You're offline. Reconnecting… Chat and sync will catch up when you're back.
        </p>
      )}

      {!isCallWindow && diagnostics && (
        <nav className="flex gap-1 border-b border-white/5 px-3 pt-2" role="tablist">
          {(["party", "player"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`rounded-t-md px-3 py-1.5 text-xs ${tab === t ? "bg-raised text-text" : "text-muted hover:text-text"}`}
            >
              {t === "party" ? "Party" : "Player (dev)"}
            </button>
          ))}
        </nav>
      )}

      {/* Keep all tabs mounted so switching doesn't drop a call, the party, or the event log. */}
      <div className={tab === "party" ? "flex min-h-0 flex-1 flex-col overflow-hidden" : "hidden"}>{main}</div>
      {!isCallWindow && diagnostics && (
        <div className={tab === "player" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
          <PlayerDebug />
        </div>
      )}
    </div>
  );
}

function PartyScreen(props: { roomCode: string; who: Who; accessCode: string; pageUrl: string; collapsed: boolean; onLeft: () => void }) {
  const party = useParty(props.roomCode, props.who, props.accessCode, props.pageUrl, props.onLeft);
  if (party.ended) {
    return (
      <Screen>
        <Notice tone="error">This party has ended. Everyone left, or the host closed it.</Notice>
        <Button variant="primary" onClick={props.onLeft}>Back</Button>
      </Screen>
    );
  }
  if (!party.meta) return <Spinner label="Loading party…" />;
  return <PartyView party={party} roomCode={props.roomCode} who={props.who} collapsed={props.collapsed} />;
}
