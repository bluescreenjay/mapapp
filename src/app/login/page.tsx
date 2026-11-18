"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Wordmark } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";

function LoginForm() {
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const failed = params.get("error");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState("sending");
    const next = params.get("next") ?? "/";
    const { error } = await supabaseBrowser().auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (error) {
      setError(error.message);
      setState("error");
    } else setState("sent");
  };

  return (
    <div className="card w-full max-w-sm -rotate-[0.6deg] p-7">
      <Wordmark className="!text-[44px]" />
      <p className="mt-3 font-display text-xl italic leading-snug">Your little black book of places.</p>
      <p className="mt-1 text-sm text-ink-2">Magic link, no password.</p>

      {state === "sent" ? (
        <div className="mt-6 space-y-2">
          <p className="kicker">Check your inbox</p>
          <p className="text-sm">
            We sent a link to <strong>{email}</strong>. It&apos;ll take you straight to your map.
          </p>
          <button type="button" className="btn-ghost" onClick={() => setState("idle")}>Use a different email</button>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-3">
          <label className="kicker block" htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@somewhere.nice"
            className="field"
          />
          <button type="submit" className="btn-primary w-full" disabled={state === "sending"}>
            {state === "sending" ? "Sending…" : "Send me a link"}
          </button>
          {(error || failed) && <p className="text-sm text-accent">{error ?? "That link expired. Try again?"}</p>}
        </form>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden p-4">
      <Doodles />
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}

/** A few scattered sticker pins behind the card. */
function Doodles() {
  const pins = [
    { e: "☕", c: "#8A5A44", x: "12%", y: "18%", r: -8 },
    { e: "🍜", c: "#FF5A36", x: "80%", y: "14%", r: 6 },
    { e: "🌿", c: "#A8D672", x: "18%", y: "78%", r: 10 },
    { e: "🍸", c: "#B79CF2", x: "84%", y: "72%", r: -4 },
    { e: "💎", c: "#7FE0C2", x: "62%", y: "88%", r: 3 },
  ];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <svg className="absolute inset-0 size-full opacity-[0.08]" preserveAspectRatio="none">
        <path d="M-20 200 C 200 120, 380 340, 700 260 S 1200 120, 1600 300" stroke="currentColor" strokeWidth="18" fill="none" />
        <path d="M200 -20 C 260 300, 140 600, 320 1000" stroke="currentColor" strokeWidth="10" fill="none" />
        <path d="M-20 620 C 400 560, 900 720, 1600 600" stroke="currentColor" strokeWidth="12" fill="none" />
      </svg>
      {pins.map((p) => (
        <span
          key={p.e}
          className="absolute grid size-12 place-items-center rounded-[14px] border-2 border-ink text-xl shadow-hard"
          style={{ left: p.x, top: p.y, background: p.c, transform: `rotate(${p.r}deg)` }}
        >
          {p.e}
        </span>
      ))}
    </div>
  );
}
