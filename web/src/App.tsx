import { useEffect, useState } from "react";
import type { ExtToWeb } from "../../shared/protocol";
import { EXT_ORIGIN, announceReady, isFramed, onExtMessage, send } from "./lib/bridge";
import SpikeCall from "./components/SpikeCall";
import PlayerDebug from "./components/PlayerDebug";

type Hello = Extract<ExtToWeb, { type: "hello" }>;

const params = new URLSearchParams(location.search);
const isCallWindow = params.get("mode") === "call";
const initialDaily = params.get("daily") ?? "";

export default function App() {
  const [hello, setHello] = useState<Hello | null>(null);
  const [tab, setTab] = useState<"player" | "call">(isCallWindow ? "call" : "player");

  useEffect(() => {
    const off = onExtMessage((m) => {
      if (m.type === "hello") setHello(m);
    });
    announceReady();
    return () => void off();
  }, []);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-white/5 px-3 py-2.5">
        <span aria-hidden="true" className="text-xl">🍿</span>
        <h1 className="text-base font-semibold">Popcorn</h1>
        <span className="ml-1 rounded bg-raised px-1.5 py-0.5 text-[11px] text-muted">dev</span>
        {!isCallWindow && isFramed && (
          <button
            className="ml-auto rounded-md px-2 py-1 text-muted hover:bg-raised hover:text-text"
            aria-label="Collapse sidebar"
            title="Collapse"
            onClick={() => send({ type: "set-collapsed", collapsed: true })}
          >
            ✕
          </button>
        )}
      </header>

      <section className="space-y-1 border-b border-white/5 px-3 py-2 text-xs text-muted">
        <Row label="Extension link">
          {!isFramed ? (
            <span className="text-danger">not framed (opened directly)</span>
          ) : !EXT_ORIGIN ? (
            <span className="text-danger">VITE_EXTENSION_ID missing</span>
          ) : hello ? (
            <span className="text-emerald-400">connected · v{hello.extVersion} · {hello.mode}</span>
          ) : (
            <span>waiting for extension…</span>
          )}
        </Row>
        {hello && hello.mode === "panel" && (
          <>
            <Row label="Service">{hello.service}</Row>
            <Row label="Page">
              <span className="block truncate" title={hello.pageUrl}>{hello.pageUrl || "—"}</span>
            </Row>
          </>
        )}
      </section>

      {!isCallWindow && (
        <nav className="flex gap-1 border-b border-white/5 px-3 pt-2" role="tablist">
          {(["player", "call"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`rounded-t-md px-3 py-1.5 text-xs ${tab === t ? "bg-raised text-text" : "text-muted hover:text-text"}`}
            >
              {t === "player" ? "Player" : "Call test"}
            </button>
          ))}
        </nav>
      )}

      {/* Keep both mounted so switching tabs doesn't drop a call or the event log. */}
      <div className={tab === "player" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        <PlayerDebug />
      </div>
      <div className={tab === "call" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        <SpikeCall initialUrl={initialDaily} isCallWindow={isCallWindow} canPopOut={isFramed && !isCallWindow && !!hello} />
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <span className="w-24 shrink-0">{label}</span>
      <span className="min-w-0 flex-1 text-text">{children}</span>
    </div>
  );
}
