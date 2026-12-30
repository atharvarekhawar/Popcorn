import type { Floater } from "../hooks/useChat";

/** Reactions drift up over the chat for a moment (just fade with reduced motion). */
export default function FloatingReactions({ floaters }: { floaters: Floater[] }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-live="polite">
      {floaters.map((f) => (
        <div key={f.id} className="popcorn-float absolute bottom-2 flex flex-col items-center" style={{ left: `${f.left}%` }}>
          <span className="text-3xl drop-shadow" role="img" aria-label={`${f.name} reacted ${f.emoji}`}>{f.emoji}</span>
          <span className="mt-0.5 max-w-20 truncate rounded bg-black/50 px-1 text-[10px] text-text/80">{f.name}</span>
        </div>
      ))}
    </div>
  );
}
