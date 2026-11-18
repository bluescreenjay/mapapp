"use client";
import { useStore } from "@/lib/store";

export default function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 md:bottom-6 md:left-6 md:right-auto md:items-start"
    >
      {toasts.map((t) => (
        <div key={t.id} className="anim-toast pointer-events-auto flex items-center gap-3 rounded-full border-[1.5px] border-ink bg-ink px-4 py-2 text-sm text-paper shadow-hard-sm">
          <span>{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="font-display font-semibold italic text-accent underline-offset-2 hover:underline"
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
