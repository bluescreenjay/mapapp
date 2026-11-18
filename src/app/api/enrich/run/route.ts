import { NextResponse } from "next/server";
import { runDueJobs } from "@/lib/enrichment/worker";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";

/**
 * Signed-in user nudges their own due enrichment jobs (called after save and while a panel is
 * waiting). Ownership comes from the session; the work runs with the service role (specs/11).
 */
export const maxDuration = 120;

export async function POST() {
  const sb = await supabaseServer();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const reports = await runDueJobs(supabaseAdmin(), { userId: auth.user.id, limit: 3 });
    return NextResponse.json({ reports });
  } catch (e) {
    console.error("enrich/run", e);
    return NextResponse.json({ error: "enrichment_failed" }, { status: 500 });
  }
}
