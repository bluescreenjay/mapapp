# Phase 4 Implementation Plan — Enrichment, Taste Match, Crawls

Specs: [11](11-place-enrichment.md), [12](12-taste-match.md), [13](13-ai-crawls.md). [14](14-ask-your-map.md) is Phase 5.
Phase 4 does **not** depend on Phase 2 (recap) or Phase 3 (discovery). 11 creates `external_places` / `place_signals`, and 09 later reuses them.

## Build order & why
1. **12A rating rule.** It's small, needs no keys, and Match (12B) and crawls (13) both assume "rating ⇒ visited".
2. **11 enrichment.** It provides categories, vibe tags and hours, which 12B and 13 both use.
3. **12B Taste Match.** The eval gate comes before the UI.
4. **13 crawls.**

## Keys needed (none set yet; see `.env.example`)
| Var | Used by | Notes |
|---|---|---|
| `OPENROUTER_API_KEY`, `LLM_MODEL`, `LLM_FALLBACK_MODELS` | 11 research, 12B, 13 | Nemotron 3 Ultra (free) with Inkling 2 Small (free) as fallback. Check each model's data policy on OpenRouter, since prompts include notes in 12/13 |
| `SEARCH_PROVIDER`, `SEARCH_API_KEY` | 11 research | `tavily` or `brave` |
| `GOOGLE_PLACES_API_KEY` | 11 resolve + signals | Places API (New): Text Search + Place Details |
| `CRON_SECRET` | `/api/enrich/cron` | ≥16 chars |

Without keys, lookups wait at `research` with `waiting_for_keys` and the panel says so. Without Google, pins link to a private venue row and Google facts are skipped.

## Tasks

### M10a — 12A: rating requires a visit
- [x] Migration `20261118000000_rating_requires_visit.sql`
  - [x] Backfill: give a visit dated `created_at::date` to any place that has a rating but no visits (lossless, spec 12 default)
  - [x] Trigger `places_rating_requires_visit` (raise `rating_requires_visit`)
  - [x] Trigger: deleting the last visit sets `rating = null` and `status = 'want_to_go'`
  - [x] `save_place`: writes the rating *after* the visit insert
- [x] SQL tests: `supabase/tests/rating_rule.sql`, 7 checks, run as an authenticated user under RLS and rolled back
      `docker exec -i supabase_db_mapapp psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/rating_rule.sql`
- [x] `PlaceForm`: hide Verdict unless visited, clear it when switching to want-to-go, undo toast
- [x] `PlaceView`: after the first visit is logged, toast "Rate it?", which opens Edit
- [x] `canRate(status, visitCount)` helper in `types.ts` (zod alone can't see existing visits, i.e. the "want to go back" case) + `types.test.ts`
- [x] `save_place` error `rating_requires_visit` mapped to a friendly message
- [x] typecheck, 25/25 unit tests, `next build`

### M10b — 11: enrichment
- [x] Migration `20261118010000_enrichment.sql`: `external_places`, `place_signals` (+ hours), `place_enrichments`, `enrichment_jobs` (lease + force flag), `enrichment_runs` log, profile/place flags, enqueue trigger, `request_enrichment_refresh`, `claim_enrichment_jobs`, `purge_stale_signals`, RLS (unmatched venues private to their owner)
- [x] SQL tests `supabase/tests/enrichment.sql`: 13 checks (queueing, Dropped pin, note edit vs move, Hide, profile opt-out, refresh rate limit, claim locked to service role, cross-user privacy)
- [x] `src/lib/enrichment/match.ts`: name normalisation, trigram similarity, 150 m / 0.75 match rule, residential filter, price map (tested)
- [x] `src/lib/enrichment/hours.ts`: open-at + "Open now · closes 6pm" labels incl. midnight / week wrap / 24-7 (tested)
- [x] `src/lib/enrichment/schema.ts`: model output schema + **verbatim-quote source validation** + JSON extraction (tested)
- [x] `src/lib/ai/llm.ts` (OpenRouter `chatJson`: env models + fallbacks, response_format with prompt-only fallback, zod repair retry)
- [x] `src/lib/ai/search.ts` (Tavily / Brave, blocked hosts, dedupe)
- [x] `src/lib/enrichment/google.ts` (Text Search, Place Details)
- [x] `src/lib/enrichment/worker.ts`: resolve → signals → research, backoff, daily cap, waits for keys
- [x] Routes: `/api/enrich/run` (user session) and `/api/enrich/cron` (bearer secret, also purges >30-day Google data)
- [x] Panel section (`EnrichmentSection.tsx`): Google facts + attribution, summary/order/tips, vibe-tag suggestions → one-tap tag, sources with quotes, Refresh / Hide, polling while pending
- [x] Settings toggle `enrichment_enabled` with privacy line
- [x] Worker smoke test against local DB with no keys: resolve → private venue → `waiting_for_keys`
- [ ] **Needs keys:** live run on the 20-venue check from spec 11 acceptance criteria; tune the prompt for Nemotron if quotes keep failing verification
- [ ] Schedule `/api/enrich/cron` (Vercel Cron, or pg_cron + pg_net) once deployed
- [ ] Backfill: enqueue existing places, 50/day, newest first (spec 11 open Q2)

### M11 — 12B: Taste Match
- [ ] Migration: `place_predictions`, `prediction_outcomes`; `places_geojson` fields
- [ ] Taste profile serialiser (stable ordering + hash), unit-tested
- [ ] Predict call (structured output) + validator
- [ ] `scripts/eval-taste.ts` leave-one-out. **Gate: MAE ≤ 0.8 and ≥15% better than the category-average baseline**
- [ ] Batch recompute (debounced) + single-place path
- [ ] UI: Match chip + reason links, unlock prompt, list sort/filter, "we guessed X · you gave Y"

### M12 — 13: AI crawls
- [ ] Migration: `crawls`, `crawl_stops`, `share_links.crawl_id`
- [ ] Parse call + candidate ranking (pure fn, unit-tested) + plan call + validate/time (pure fn, unit-tested) + repair loop
- [ ] Crawl panel, numbered route layer on the map, reorder/swap/remove, Google Maps export, save/share

## Open decisions (from specs)
- Backfill choice for rated-but-unvisited places. Applied the spec default (add a visit). Local seed had 0 such rows.
- Google content in AI features. Kept out for now (11 Open Q1).
- LLM provider switched from Claude to OpenRouter free models (user decision, 2026-11-18). Phase 3 (09) still names Claude models and should be revisited when it's built.
