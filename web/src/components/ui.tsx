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
