// Small shared building blocks (Tailwind).
import type { ButtonHTMLAttributes, ReactNode } from "react";

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost" };

export function Button({ variant = "secondary", className = "", ...rest }: BtnProps) {
  const v = {
    primary: "bg-accent text-white hover:brightness-110",
    secondary: "bg-raised text-text hover:brightness-125",
    danger: "bg-raised text-danger hover:brightness-125",
    ghost: "text-muted hover:bg-raised hover:text-text",
  }[variant];
  return <button className={`rounded-md px-3 py-2 font-medium disabled:cursor-not-allowed disabled:opacity-50 ${v} ${className}`} {...rest} />;
}

export function Screen({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      {title && <h2 className="text-base font-semibold">{title}</h2>}
      {children}
    </main>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error"; children: ReactNode }) {
  const c = { info: "bg-raised text-text", warn: "bg-amber-500/15 text-amber-200", error: "bg-danger/15 text-red-200" }[tone];
  return <div role={tone === "error" ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-sm ${c}`}>{children}</div>;
}

export function Spinner({ label }: { label: string }) {
  return (
    <div className="flex flex-1 items-center justify-center gap-2 text-muted" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-muted border-t-transparent motion-reduce:animate-none" aria-hidden="true" />
      {label}
    </div>
  );
}

/**
 * Small tooltip shown on hover and keyboard focus. Wraps one clickable.
 * side: where it opens (use "bottom" near the top of the panel); align: keep it inside the panel at the edges.
 */
export function Tip({ label, side = "top", align = "center", className = "", children }: {
  label: string;
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
  className?: string;
  children: ReactNode;
}) {
  const pos = side === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5";
  const al = align === "center" ? "left-1/2 -translate-x-1/2" : align === "start" ? "left-0" : "right-0";
  return (
    <span className={`group/tip relative inline-flex ${className}`}>
      {children}
      <span role="tooltip"
        className={`pointer-events-none absolute z-50 ${pos} ${al} whitespace-nowrap rounded bg-black/90 px-2 py-1 text-[11px] font-normal leading-tight text-text opacity-0 shadow-lg transition-opacity delay-0 group-hover/tip:opacity-100 group-hover/tip:delay-300 group-focus-within/tip:opacity-100 motion-reduce:transition-none`}>
        {label}
      </span>
    </span>
  );
}
