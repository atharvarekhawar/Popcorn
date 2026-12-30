import { Tip } from "./ui";

const QUICK: [string, string][] = [["😂", "Laugh"], ["❤️", "Love"], ["😮", "Wow"], ["😢", "Sad"], ["👏", "Clap"], ["🔥", "Fire"]];

export default function ReactionBar({ onReact }: { onReact: (emoji: string) => void }) {
  return (
    <div className="flex items-center gap-0.5 px-2 pb-1.5" role="toolbar" aria-label="Reactions">
      {QUICK.map(([e, name], i) => (
        <Tip key={e} label={`React: ${name}`} align={i === 0 ? "start" : i === QUICK.length - 1 ? "end" : "center"} className="flex flex-1">
          <button onClick={() => onReact(e)} aria-label={`React ${name}`}
            className="flex-1 rounded-md py-0.5 text-lg leading-none transition-transform hover:scale-125 hover:bg-raised motion-reduce:transition-none motion-reduce:hover:scale-100">
            {e}
          </button>
        </Tip>
      ))}
    </div>
  );
}
