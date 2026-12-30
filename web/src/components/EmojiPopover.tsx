// Full emoji picker (search, categories, recents, skin tones) in a popover.
// Loaded on first open so it doesn't slow down the sidebar's startup. Native emoji, no network requests.
import { lazy, Suspense, useEffect, useRef } from "react";

const Picker = lazy(() => import("emoji-picker-react"));

// Match Popcorn's palette (variables documented by emoji-picker-react).
const THEME_VARS = {
  "--epr-bg-color": "#23212B",
  "--epr-category-label-bg-color": "#23212B",
  "--epr-text-color": "#F2F0F7",
  "--epr-hover-bg-color": "#2f2c3a",
  "--epr-focus-bg-color": "#3a3548",
  "--epr-highlight-color": "#7C5CFF",
  "--epr-search-input-bg-color": "#17161C",
  "--epr-search-input-bg-color-active": "#17161C",
  "--epr-search-border-color": "#3a3548",
  "--epr-search-border-color-active": "#7C5CFF",
  "--epr-picker-border-color": "#3a3548",
  "--epr-emoji-size": "24px",
} as React.CSSProperties;

export default function EmojiPopover({ onPick, onClose, label }: { onPick: (emoji: string) => void; onClose: () => void; label: string }) {
  const box = useRef<HTMLDivElement>(null);

  // Close on Esc or a click outside.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) onClose(); };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("mousedown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousedown", onDown, true);
    };
  }, [onClose]);

  return (
    <div ref={box} role="dialog" aria-label={label} className="absolute bottom-full right-0 z-30 mb-2 shadow-2xl" style={THEME_VARS}>
      <Suspense fallback={<div className="grid h-[360px] w-[316px] place-items-center rounded-lg bg-raised text-xs text-muted">Loading emoji…</div>}>
        <Picker
          theme={"dark" as never}
          emojiStyle={"native" as never}
          suggestedEmojisMode={"recent" as never}
          width={316}
          height={360}
          lazyLoadEmojis
          autoFocusSearch
          previewConfig={{ showPreview: false }}
          searchPlaceholder="Search emoji"
          onEmojiClick={(d) => onPick(d.emoji)}
        />
      </Suspense>
    </div>
  );
}
