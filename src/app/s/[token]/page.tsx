import type { Metadata } from "next";
import { notFound } from "next/navigation";
import SharedView from "@/components/SharedView";
import { loadShare } from "@/lib/server-data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const share = await loadShare(token, { countView: true });
  if (!share) notFound();
  // never send owner ids to the client
  const { userId: _u, linkId: _l, ...view } = share;
  return <SharedView token={token} view={view} />;
}
