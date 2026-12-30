const QUICK = ["😂", "❤️", "😮", "😢", "👏", "🔥"];

export default function ReactionBar({ onReact }: { onReact: (emoji: string) => void }) {
  return (
    <div className="flex items-center gap-0.5 px-2 pb-1.5" role="toolbar" aria-label="Reactions">
      {QUICK.map((e) => (
        <button key={e} onClick={() => onReact(e)} aria-label={`React ${e}`}
          className="flex-1 rounded-md py-0.5 text-lg leading-none transition-transform hover:scale-125 hover:bg-raised motion-reduce:transition-none motion-reduce:hover:scale-100">
          {e}
        </button>
      ))}
    </div>
  );
}
