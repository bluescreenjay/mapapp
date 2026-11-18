import Link from "next/link";
import { Wordmark } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="card max-w-sm rotate-1 p-7 text-center">
        <p className="kicker">404 · Nothing here</p>
        <p className="mt-3 font-display text-3xl italic leading-tight">This spot has been unpinned.</p>
        <p className="mt-2 text-sm text-ink-2">The link may have expired or been revoked.</p>
        <Link href="/" className="mt-5 inline-block"><Wordmark /></Link>
      </div>
    </main>
  );
}
