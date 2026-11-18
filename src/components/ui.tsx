"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { TIER_LABELS, type RatingStyle, type Tag } from "@/lib/types";

export function Kicker({ n, children }: { n?: number | string; children: ReactNode }) {
  return (
    <div className="kicker flex items-center gap-2">
      {n != null && <span>№ {String(n).padStart(2, "0")}</span>}
      {n != null && <span aria-hidden>·</span>}
      <span>{children}</span>
    </div>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-display text-[22px] italic leading-none tracking-tight ${className}`}>
      Spotted<span className="text-accent not-italic">.</span>
    </span>
  );
}

export function TagChip({ tag, active, onClick, onRemove, small }: {
  tag: Tag;
  active?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
  small?: boolean;
}) {
  const Comp = onClick ? "button" : "span";
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`chip ${active ? "chip-on" : ""} ${small ? "!px-2 !py-0.5 !text-[12px]" : ""}`}
    >
      <span className="inline-block size-2.5 rounded-full border border-ink" style={{ background: tag.color }} />
      {tag.icon && <span aria-hidden>{tag.icon}</span>}
      <span>#{tag.name}</span>
      {onRemove && (
        <span
          role="button"
          aria-label={`Remove ${tag.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="-mr-1 ml-0.5 opacity-60 hover:opacity-100"
        >
          ×
        </span>
      )}
    </Comp>
  );
}

export function RatingBadge({ rating, style }: { rating: number | null; style: RatingStyle }) {
  if (!rating) return <span className="kicker">Unrated</span>;
  if (style === "tiers")
    return (
      <span className="inline-block -rotate-2 rounded-md border-[1.5px] border-ink bg-accent px-2 py-0.5 text-[13px] font-semibold text-accent-ink">
        {TIER_LABELS[rating]}
      </span>
    );
  return (
    <span className="text-[17px] tracking-[0.1em]" aria-label={`${rating} out of 5`}>
      <span className="text-accent">{"★".repeat(rating)}</span>
      <span className="text-ink-2/40">{"★".repeat(5 - rating)}</span>
    </span>
  );
}

export function RatingInput({ value, onChange, style }: {
  value: number | null;
  onChange: (v: number | null) => void;
  style: RatingStyle;
}) {
  if (style === "tiers")
    return (
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Rating">
        {[5, 4, 3, 2, 1].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            onClick={() => onChange(value === n ? null : n)}
            className={`chip ${value === n ? "chip-on" : ""}`}
          >
            {TIER_LABELS[n]}
          </button>
        ))}
      </div>
    );
  return (
    <div className="flex gap-1" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => {
        const on = value != null && n <= value;
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} star${n > 1 ? "s" : ""}`}
            onClick={() => onChange(value === n ? null : n)}
            className={`grid size-10 place-items-center rounded-[10px] border-[1.5px] border-ink text-xl transition-transform active:scale-90
              ${on ? "bg-accent text-accent-ink shadow-hard-sm" : "bg-paper-2 text-ink-2/50"}`}
            style={{ transform: on ? `rotate(${(n % 2 ? -1 : 1) * 4}deg)` : undefined }}
          >
            ★
          </button>
        );
      })}
      {value && <span className="kicker ml-2 self-center">{TIER_LABELS[value]}</span>}
    </div>
  );
}

/** Minimal anchored dropdown. Closes on outside click / Escape. */
export function Popover({ label, active, children, align = "left" }: {
  label: ReactNode;
  active?: boolean;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" className={`chip ${active ? "chip-on" : ""}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {label} <span aria-hidden className="text-[10px] opacity-60">▾</span>
      </button>
      {open && (
        <div className={`card anim-panel fixed z-30 mt-2 max-h-[60dvh] w-64 max-w-[calc(100vw-32px)] overflow-auto p-2 ${align === "right" ? "-translate-x-[calc(100%-6rem)]" : ""}`}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ selected, onClick, children }: { selected?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-paper-2 ${selected ? "font-semibold" : ""}`}
    >
      <span className={`size-1.5 rounded-full ${selected ? "bg-accent" : "bg-transparent"}`} />
      {children}
    </button>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-1.5 text-sm">
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 rounded-full border-[1.5px] border-ink transition-colors ${checked ? "bg-accent" : "bg-paper-2"}`}
      >
        <span
          className={`absolute top-0.5 size-4 rounded-full border-[1.5px] border-ink bg-paper transition-[left] ${checked ? "left-[22px]" : "left-0.5"}`}
        />
      </button>
    </label>
  );
}

export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  return new Date(iso + "T12:00:00").toLocaleDateString("en-GB", opts);
}
