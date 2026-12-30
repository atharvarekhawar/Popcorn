// Chat: grouped messages, system lines, smart auto-scroll, typing line, composer with emoji picker.
// Everything is rendered as plain text (React escapes it); no HTML from messages is ever interpreted.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MAX_TEXT, type ChatMessage } from "../lib/chat";
import { clockTime } from "../lib/format";
import EmojiPopover from "./EmojiPopover";

const GROUP_GAP_MS = 5 * 60 * 1000;

type Item =
  | { kind: "system"; m: ChatMessage }
  | { kind: "group"; uid: string; name: string; avatar: string; at: number; msgs: ChatMessage[] };

function groupMessages(messages: ChatMessage[]): Item[] {
  const items: Item[] = [];
  for (const m of messages) {
    if (m.type === "system") {
      items.push({ kind: "system", m });
      continue;
    }
    const last = items[items.length - 1];
    if (last?.kind === "group" && last.uid === m.uid && m.at - last.msgs[last.msgs.length - 1].at < GROUP_GAP_MS) last.msgs.push(m);
    else items.push({ kind: "group", uid: m.uid, name: m.name, avatar: m.avatar, at: m.at, msgs: [m] });
  }
  return items;
}

export default function Chat(props: {
  messages: ChatMessage[];
  myUid: string;
  typingNames: string[];
  onSend: (text: string) => Promise<void> | void;
  onKeystroke: () => void;
  /** Rendered over the message list (floating reactions). */
  overlay?: React.ReactNode;
  /** Rendered between the list and the composer (reaction bar). */
  toolbar?: React.ReactNode;
}) {
  const { messages, myUid, typingNames } = props;
  const items = useMemo(() => groupMessages(messages), [messages]);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [scrolledUp, setScrolledUp] = useState(false);
  const [newCount, setNewCount] = useState(0);
  const seen = useRef(0);

  // Follow new messages unless the user scrolled up to read; then count them on the jump button.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const added = messages.length - seen.current;
    seen.current = messages.length;
    if (added <= 0) return;
    const mine = messages[messages.length - 1]?.uid === myUid;
    if (atBottom.current || mine) {
      el.scrollTop = el.scrollHeight;
      setNewCount(0);
    } else {
      setNewCount((n) => n + added);
    }
  }, [messages, myUid]);

  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    // A few px of slack for fractional scroll positions; any real scroll up counts.
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 4;
    setScrolledUp(!atBottom.current);
    if (atBottom.current) setNewCount(0);
  };

  const jump = () => {
    const el = list.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    setNewCount(0);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* The list gets its own positioned box so the overlay and the jump button sit over it, not over the composer. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={list} onScroll={onScroll} className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2" role="log" aria-label="Chat messages" aria-live="polite">
        {items.length === 0 && <p className="pt-6 text-center text-xs text-muted">No messages yet. Say hi! 👋</p>}
        {items.map((it) =>
          it.kind === "system" ? (
            <p key={it.m.id} className="text-center text-[12px] text-muted">
              {it.m.text} <span className="text-muted/60">· {clockTime(it.m.at)}</span>
            </p>
          ) : (
            <div key={it.msgs[0].id} className="flex gap-2">
              <span className="mt-0.5 text-xl leading-none" aria-hidden="true">{it.avatar}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-1.5">
                  <span className={`truncate text-[13px] font-semibold ${it.uid === myUid ? "text-accent" : "text-text"}`}>
                    {it.name}{it.uid === myUid ? " (you)" : ""}
                  </span>
                  <span className="shrink-0 text-[12px] text-muted">{clockTime(it.at)}</span>
                </div>
                {it.msgs.map((m) => (
                  <p key={m.id} className="whitespace-pre-wrap break-words text-[14px] leading-snug">{m.text}</p>
                ))}
              </div>
            </div>
          ),
        )}
      </div>

      {props.overlay}
      <TypingLine names={typingNames} />

      {/* WhatsApp-style: an arrow whenever you're scrolled up, with a count of new messages. */}
      {scrolledUp && (
        <button
          onClick={jump}
          aria-label={newCount > 0 ? `Jump to latest, ${newCount} new` : "Jump to latest message"}
          className="group absolute bottom-2 right-3 z-20 grid h-8 w-8 place-items-center rounded-full bg-raised text-text shadow-lg ring-1 ring-white/10 hover:brightness-125"
        >
          <span aria-hidden="true">↓</span>
          <span role="tooltip" className="pointer-events-none absolute bottom-full right-0 mb-1.5 whitespace-nowrap rounded bg-black/85 px-2 py-1 text-[11px] text-text opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none">
            Scroll to bottom
          </span>
          {newCount > 0 && (
            <span className="absolute -top-1.5 -left-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">
              {newCount > 99 ? "99+" : newCount}
            </span>
          )}
        </button>
      )}
      </div>

      {props.toolbar}
      <Composer onSend={props.onSend} onKeystroke={props.onKeystroke} />
    </div>
  );
}

function TypingLine({ names }: { names: string[] }) {
  const text =
    names.length === 0 ? "" :
    names.length === 1 ? `${names[0]} is typing…` :
    names.length === 2 ? `${names[0]} and ${names[1]} are typing…` :
    "Several people are typing…";
  // Overlaid on the bottom of the message list, so it takes no space when nobody is typing.
  return (
    <div aria-live="polite" className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-panel via-panel/90 to-transparent px-3 pb-1 pt-3 text-[11px] text-muted ${text ? "" : "hidden"}`}>
      {text}
    </div>
  );
}

function Composer({ onSend, onKeystroke }: { onSend: (text: string) => Promise<void> | void; onKeystroke: () => void }) {
  const [text, setText] = useState("");
  const [picker, setPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  // Grow with content up to ~4 lines.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [text]);

  const submit = async () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    setError(null);
    try {
      await onSend(t);
    } catch {
      setText(t); // put it back so nothing is lost
      setError("Couldn't send. Check your connection and try again.");
    }
  };

  const insertEmoji = (emoji: string) => {
    const el = input.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = (text.slice(0, start) + emoji + text.slice(end)).slice(0, MAX_TEXT);
    setText(next);
    onKeystroke();
    requestAnimationFrame(() => {
      el?.focus();
      const pos = Math.min(start + emoji.length, next.length);
      el?.setSelectionRange(pos, pos);
    });
  };

  return (
    <div className="relative border-t border-white/5 px-2 pb-2 pt-1.5">
      {error && <p role="alert" className="mb-1 text-[11px] text-danger">{error}</p>}
      <div className="flex items-center gap-2 rounded-lg bg-raised px-2 py-1.5 focus-within:ring-1 focus-within:ring-accent">
        <button onClick={() => setPicker((p) => !p)} aria-label="Insert emoji" aria-expanded={picker} title="Emoji" className="rounded p-0.5 text-lg leading-none text-muted hover:text-text">
          😊
        </button>
        <span className="h-5 w-px shrink-0 bg-white/15" aria-hidden="true" />
        <textarea
          ref={input}
          rows={1}
          value={text}
          maxLength={MAX_TEXT}
          placeholder="Type a message"
          aria-label="Type a message"
          className="max-h-24 min-h-6 flex-1 resize-none bg-transparent py-0.5 text-[14px] leading-snug outline-none placeholder:text-muted/70"
          onChange={(e) => {
            setText(e.target.value);
            if (e.target.value) onKeystroke();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <button onClick={submit} disabled={!text.trim()} aria-label="Send message"
          className="rounded-md bg-accent px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-40">
          Send
        </button>
      </div>
      {text.length > MAX_TEXT - 100 && <p className="mt-1 text-right text-[11px] text-muted">{text.length}/{MAX_TEXT}</p>}
      {picker && <EmojiPopover label="Insert an emoji" onClose={() => setPicker(false)} onPick={insertEmoji} />}
    </div>
  );
}
