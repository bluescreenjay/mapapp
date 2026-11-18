import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { runDueJobs } from "@/lib/enrichment/worker";
import { supabaseAdmin } from "@/lib/supabase/server";

/**
 * Backlog runner for all users: `Authorization: Bearer $CRON_SECRET` (Vercel Cron / pg_cron + pg_net).
 * Also purges Google signals older than 30 days (specs/11 Compliance).
 */
export const maxDuration = 300;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!secret || secret.length < 16) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handle(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sb = supabaseAdmin();
  const { data: purged } = await sb.rpc("purge_stale_signals");
  const reports = await runDueJobs(sb, { userId: null, limit: 10 });
  return NextResponse.json({ purged, reports });
}

export const GET = handle; // Vercel Cron uses GET
export const POST = handle;
