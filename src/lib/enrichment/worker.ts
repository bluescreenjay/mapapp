import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { llmConfigured, RetryableLLMError } from "../ai/llm";
import { searchConfigured } from "../ai/search";
import { googleConfigured, placeDetails, textSearch } from "./google";
import { isResidential, pickMatch } from "./match";
import { researchVenue } from "./research";

/** Job runner for specs/11. Uses the service-role client, so every query is scoped by id explicitly. */

export const DAILY_RESEARCH_CAP = Number(process.env.ENRICH_DAILY_CAP ?? 50);
const MAX_ATTEMPTS = 6;
const FRESH_MS = 90 * 864e5;

type Stage = "resolve" | "signals" | "research" | "done" | "skipped" | "failed";

interface Job {
  id: string;
  place_id: string;
  user_id: string;
  stage: Stage;
  force_research: boolean;
  attempts: number;
}

interface PlaceRow {
  id: string;
  user_id: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  google_place_id: string | null;
  external_place_id: string | null;
  enrich: boolean;
}

export type StepOutcome =
  | { kind: "next"; stage: Stage }
  | { kind: "wait"; reason: string; minutes: number }
  | { kind: "end"; stage: "done" | "skipped" };

export interface JobReport {
  job_id: string;
  place_id: string;
  stages: string[];
  final: string;
  error?: string;
}

const minutesFromNow = (m: number) => new Date(Date.now() + m * 60000).toISOString();

async function logRun(sb: SupabaseClient, job: Job, stage: string, ok: boolean, started: number, extra: Record<string, unknown> = {}) {
  await sb.from("enrichment_runs").insert({
    job_id: job.id,
    user_id: job.user_id,
    stage,
    ok,
    duration_ms: Date.now() - started,
    ...extra,
  });
}

async function linkExternal(sb: SupabaseClient, place: PlaceRow, externalId: string, googleId: string | null) {
  const patch: Record<string, unknown> = { external_place_id: externalId };
  if (googleId && !place.google_place_id) patch.google_place_id = googleId;
  let { error } = await sb.from("places").update(patch).eq("id", place.id);
  // unique (user_id, google_place_id): the user already saved this POI as another pin → link only
  if (error?.code === "23505") ({ error } = await sb.from("places").update({ external_place_id: externalId }).eq("id", place.id));
  if (error) throw error;
  place.external_place_id = externalId;
}

async function resolve(sb: SupabaseClient, place: PlaceRow): Promise<StepOutcome> {
  if (place.external_place_id) return { kind: "next", stage: "signals" };

  if (googleConfigured()) {
    let googleId = place.google_place_id;
    let name = place.name;
    let lat = place.lat;
    let lng = place.lng;
    let types: string[] | undefined;

    if (!googleId) {
      const match = pickMatch(place, await textSearch(place.name, place.lat, place.lng));
      if (match) ({ id: googleId, name, lat, lng, types } = match.candidate);
    }
    if (googleId) {
      if (isResidential(types)) return { kind: "end", stage: "skipped" };
      const { data, error } = await sb
        .from("external_places")
        .upsert({ google_place_id: googleId, name, lat, lng }, { onConflict: "google_place_id" })
        .select("id")
        .single();
      if (error) throw error;
      await linkExternal(sb, place, data.id, googleId);
      return { kind: "next", stage: "signals" };
    }
  }

  // No confident Google match: a private venue row (only this user can read it, see RLS).
  const { data, error } = await sb
    .from("external_places")
    .insert({ name: place.name, lat: place.lat, lng: place.lng })
    .select("id")
    .single();
  if (error) throw error;
  await linkExternal(sb, place, data.id, null);
  return { kind: "next", stage: "research" };
}

async function signals(sb: SupabaseClient, place: PlaceRow): Promise<StepOutcome> {
  const { data: ext } = await sb.from("external_places").select("google_place_id").eq("id", place.external_place_id!).single();
  if (!googleConfigured() || !ext?.google_place_id) return { kind: "next", stage: "research" };

  const d = await placeDetails(ext.google_place_id);
  if (isResidential(d.candidate.types)) return { kind: "end", stage: "skipped" };
  const { error } = await sb
    .from("place_signals")
    .upsert({ external_place_id: place.external_place_id, ...d.signals, fetched_at: new Date().toISOString() });
  if (error) throw error;
  if (d.signals.business_status === "CLOSED_PERMANENTLY") return { kind: "end", stage: "done" };
  return { kind: "next", stage: "research" };
}

async function research(sb: SupabaseClient, place: PlaceRow, job: Job): Promise<StepOutcome> {
  const { data: existing } = await sb
    .from("place_enrichments")
    .select("enriched_at, stale_after")
    .eq("external_place_id", place.external_place_id!)
    .maybeSingle();
  if (existing && new Date(existing.stale_after) > new Date() && !job.force_research) return { kind: "end", stage: "done" };

  if (!llmConfigured() || !searchConfigured()) return { kind: "wait", reason: "waiting_for_keys", minutes: 10 };

  const since = new Date(Date.now() - 864e5).toISOString();
  const { count } = await sb
    .from("enrichment_runs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", job.user_id)
    .eq("stage", "research")
    .gte("created_at", since);
  if ((count ?? 0) >= DAILY_RESEARCH_CAP) return { kind: "wait", reason: "daily_cap", minutes: 60 };

  const started = Date.now();
  const r = await researchVenue(place.name, place.address);
  await logRun(sb, job, "research", true, started, {
    input_tokens: r.usage.input_tokens,
    output_tokens: r.usage.output_tokens,
    web_searches: r.usage.searches,
  });

  const now = new Date();
  const { error } = await sb.from("place_enrichments").upsert({
    external_place_id: place.external_place_id,
    summary: r.row?.summary ?? null,
    what_to_order: r.row?.what_to_order ?? [],
    tips: r.row?.tips ?? [],
    vibe_tags: r.row?.vibe_tags ?? [],
    category: r.row?.category ?? null,
    price_hint: r.row?.price_hint ?? null,
    sources: r.row?.sources ?? [],
    model: r.model ?? "none",
    enriched_at: now.toISOString(),
    // nothing found → try again sooner than a successful lookup
    stale_after: new Date(now.getTime() + (r.row ? FRESH_MS : 30 * 864e5)).toISOString(),
  });
  if (error) throw error;
  if (r.row?.category) await sb.from("external_places").update({ category: r.row.category }).eq("id", place.external_place_id!);
  return { kind: "end", stage: "done" };
}

/** Advance one job as far as it can go in this invocation. */
export async function processJob(sb: SupabaseClient, job: Job): Promise<JobReport> {
  const report: JobReport = { job_id: job.id, place_id: job.place_id, stages: [], final: job.stage };
  const save = (patch: Record<string, unknown>) =>
    sb.from("enrichment_jobs").update({ ...patch, locked_until: null, updated_at: new Date().toISOString() }).eq("id", job.id);

  const { data: place } = await sb
    .from("places")
    .select("id,user_id,name,address,lat,lng,google_place_id,external_place_id,enrich")
    .eq("id", job.place_id)
    .maybeSingle<PlaceRow>();
  const { data: profile } = await sb.from("profiles").select("enrichment_enabled").eq("id", job.user_id).maybeSingle();
  if (!place || !place.enrich || profile?.enrichment_enabled === false) {
    await save({ stage: "skipped" });
    return { ...report, final: "skipped" };
  }

  let stage: Stage = job.stage;
  for (let i = 0; i < 4 && (stage === "resolve" || stage === "signals" || stage === "research"); i++) {
    report.stages.push(stage);
    const started = Date.now();
    try {
      const out =
        stage === "resolve" ? await resolve(sb, place) : stage === "signals" ? await signals(sb, place) : await research(sb, place, job);
      if (stage !== "research") await logRun(sb, job, stage, true, started);
      if (out.kind === "wait") {
        await save({ stage, last_error: out.reason, run_after: minutesFromNow(out.minutes) });
        return { ...report, final: stage, error: out.reason };
      }
      stage = out.stage;
      await save({ stage, attempts: 0, last_error: null, ...(stage === "done" ? { force_research: false } : {}) });
    } catch (e) {
      const msg = (e as Error).message.slice(0, 500);
      await logRun(sb, job, stage, false, started, { error: msg });
      const attempts = job.attempts + 1;
      const failed = attempts >= MAX_ATTEMPTS && !(e instanceof RetryableLLMError && msg === "rate_limited");
      await save({
        stage: failed ? "failed" : stage,
        attempts,
        last_error: msg,
        run_after: minutesFromNow(Math.min(2 ** attempts, 120)),
      });
      return { ...report, final: failed ? "failed" : stage, error: msg };
    }
  }
  report.final = stage;
  return report;
}

export async function runDueJobs(sb: SupabaseClient, opts: { userId: string | null; limit: number }): Promise<JobReport[]> {
  const { data, error } = await sb.rpc("claim_enrichment_jobs", { p_user_id: opts.userId, p_limit: opts.limit });
  if (error) throw error;
  const reports: JobReport[] = [];
  for (const job of (data ?? []) as Job[]) reports.push(await processJob(sb, job));
  return reports;
}
