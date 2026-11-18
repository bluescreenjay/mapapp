"use client";
import { useState, type ReactNode } from "react";

/** Floating panel: right column on desktop, bottom sheet on mobile (specs/02). */
export default function Panel({ title, kicker, onClose, children, footer }: {
  title?: ReactNode;
  kicker?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const [tall, setTall] = useState(false);
  return (
    <aside
      className={`card anim-panel absolute inset-x-2 bottom-2 z-20 flex flex-col overflow-hidden
        pb-[env(safe-area-inset-bottom)] transition-[max-height] duration-200
        ${tall ? "max-h-[88dvh]" : "max-h-[56dvh]"}
        md:inset-x-auto md:bottom-4 md:right-4 md:top-4 md:max-h-none md:w-[400px]`}
    >
      <button
        type="button"
        aria-label={tall ? "Collapse panel" : "Expand panel"}
        onClick={() => setTall((t) => !t)}
        className="flex justify-center pt-2 md:hidden"
      >
        <span className="h-1.5 w-10 rounded-full bg-ink/25" />
      </button>
      <header className="flex items-start gap-3 px-5 pt-3 md:pt-5">
        <div className="min-w-0 flex-1">
          {kicker && <div className="mb-1">{kicker}</div>}
          {title && <h2 className="font-display text-[28px] leading-[1.02] tracking-[-0.02em]">{title}</h2>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid size-9 shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-paper text-lg leading-none hover:bg-paper-2"
        >
          ×
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 pt-3">{children}</div>
      {footer && <footer className="border-t border-rule bg-paper px-5 py-3">{footer}</footer>}
    </aside>
  );
}
