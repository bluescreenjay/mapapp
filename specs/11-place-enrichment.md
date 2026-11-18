# 11 — Place Enrichment (Phase 4)

## Goal
When you save a place, Spotted fills in the facts (hours, price, website, Google rating) and the word on the street (what to order, tips, the vibe, and links to the articles and threads that say so). You keep writing your own note and rating. Enrichment sits underneath them in the place panel, and it never overwrites anything you typed.

This spec also supplies the place features that [12 Taste match](12-taste-match.md) and [13 AI crawls](13-ai-crawls.md) depend on.

## What the user sees

Place panel (View state, 04), below your note:

```
┌─────────────────────────────────────┐
│ ★★★★☆  your rating · your note …    │  ← unchanged (04)
├─────────────────────────────────────┤
│ Open now · closes 6pm   $$   ↗ site │  ← Google facts (attributed)
│ Google 4.6 (812)                    │
├─────────────────────────────────────┤
│ What people say                     │
│ Tiny natural-wine bar with a rotat… │  ← summary (≤600 chars)
│ Order: anchovy toast · orange wine  │
│ Tip: walk-ins only, go before 7     │
│ #cozy  #date-night  #natural-wine   │  ← vibe tags (suggestions)
│ Sources: Eater NY · r/FoodNYC · +2  │  ← links, each with its quote
│                  ↻ Refresh · Hide   │
└─────────────────────────────────────┘
```

- While a lookup runs, show a skeleton with "Looking this up…". Lookups are async (see Pipeline), so the panel subscribes to the row and fills in when it lands.
- **Vibe tags are suggestions.** Tapping one adds it as a real tag (04). Suggestions never become tags automatically.
- **"Hide"** turns enrichment off for this place (`places.enrich = false`). This is for homes, a friend's flat, or anything private.
- If nothing is found (no Google match and no articles), show nothing. Don't show an empty card.

## Privacy

Enrichment sends a place's **name and approximate location** (never your note, rating or tags) to Google Places and to the web search API (Tavily/Brave). The LLM (OpenRouter) receives the name, your address text and the search snippets.

- `profiles.enrichment_enabled boolean default true`. The toggle lives in Settings with one line of explanation.
- `places.enrich boolean default true` is the per-place opt-out.
- Pins with no name, or named "Dropped pin" (03), are never enriched.
- If Google resolution returns a residential or premise type (`street_address`, `premise`, `subpremise`), stop and don't run web research.

## Data model (`0030_enrichment.sql`)

Enrichment is about the **venue**, not your relationship to it, so it's stored **globally**, keyed on `external_places`. If two users save the same café, it's looked up once. This migration creates `external_places` and `place_signals` if 09 hasn't shipped yet (same DDL as 09), so 09 then only adds its own tables.

```sql
alter table profiles add column enrichment_enabled boolean not null default true;
alter table places   add column enrich boolean not null default true;

-- Google fields (display + deterministic checks only; ≤30-day TTL, see Compliance)
alter table place_signals
  add column opening_hours   jsonb,        -- Places API regularOpeningHours.periods
  add column utc_offset_min  smallint,
  add column website_uri     text,
  add column primary_type    text,
  add column google_maps_uri text;

create table place_enrichments (
  external_place_id uuid primary key references external_places on delete cascade,
  summary        text check (char_length(summary) <= 600),
  what_to_order  jsonb not null default '[]',   -- [{item, note?}] ≤6
  tips           jsonb not null default '[]',   -- [string ≤140] ≤4
  vibe_tags      text[] not null default '{}',  -- same regex as tags.name, ≤6
  category       text,                          -- coffee|restaurant|bar|bakery|shop|museum|park|other
  price_hint     smallint check (price_hint between 1 and 4),  -- from articles, not Google
  sources        jsonb not null default '[]',   -- [{url, title, publisher, quote ≤300, published_at?}] ≤8
  model          text not null,
  enriched_at    timestamptz not null default now(),
  stale_after    timestamptz not null default now() + interval '90 days'
);

create table enrichment_jobs (
  id                uuid primary key default gen_random_uuid(),
  place_id          uuid not null references places on delete cascade,
  user_id           uuid not null references auth.users on delete cascade,
  stage             text not null default 'resolve',  -- resolve|signals|research|done|skipped|failed
  attempts          smallint not null default 0,
  last_error        text,
  run_after         timestamptz not null default now(),
  created_at        timestamptz not null default now(),
  unique (place_id)                                   -- one live job per place
);
```

RLS:
- `external_places`, `place_signals` and `place_enrichments` are `select` for `authenticated`. They hold venue facts and public quotes and contain nothing about any user. Only the service role writes them.
- `enrichment_jobs` is `select` for its owner (the UI reads the stage) and written by the service role.
- `places_geojson()` (01) gains `category` and `vibe_tags` in properties so the map and filters can use them.

## Pipeline

```
save_place ─► trigger: insert enrichment_jobs (if enabled & enrich & name ok)
                    │
pg_cron (1 min) ─► Edge Fn `enrich-worker` (batch of 10, ordered by run_after)
                    │
   resolve ──► signals ──► research ──► done
```

| Stage | What it does |
|---|---|
| **resolve** | If `places.google_place_id` is set, use it. Otherwise call Places **Text Search** with `"{name}"`, location bias = 150 m circle at the pin, field mask `id,displayName,location,types,businessStatus`. Accept the top hit if name similarity is ≥0.75 (normalised as in 09) and it's ≤150 m away. Upsert `external_places` and set `places.external_place_id` + `google_place_id`. If there's no confident match, skip `signals` and go to `research` using name + reverse-geocoded neighbourhood. |
| **signals** | Place Details (field mask: `rating,userRatingCount,priceLevel,regularOpeningHours,utcOffsetMinutes,websiteUri,primaryType,googleMapsUri,businessStatus`) → upsert `place_signals`. If `CLOSED_PERMANENTLY`, mark the place "Closed" in the panel and stop. |
| **research** | Skip if `place_enrichments` exists and isn't stale. Otherwise run the research call below. |

Retries use exponential backoff (1 min → 2 → 4 … max 6 attempts), then `failed`, and the panel shows "Couldn't find details · Retry".

**Refresh** (panel button) re-queues the job at `signals` and forces `research` if the enrichment is older than 7 days. It's rate-limited to once per place per day.

### Research call (search + LLM)

Implemented in `src/lib/enrichment/research.ts`. Server-side only, and all keys are server env vars.

1. **Search** (`src/lib/ai/search.ts`, `SEARCH_PROVIDER` = `tavily` | `brave`). Queries are `"{name}" {locality}`, `"{name}" {locality} reddit` and `{name} {locality} what to order`. The locality is the user's address minus the street line. Drop blocked hosts (Google, Yelp, Tripadvisor, Facebook, Instagram, TikTok, Foursquare: their ToS forbid reuse), duplicate URLs and empty snippets. Keep ≤8 sources and ≤1,500 chars of text each.
2. **LLM** (`src/lib/ai/llm.ts`, OpenRouter). The sources go in numbered `[1]…[8]`. The system prompt is static: use only the given sources, set `found: false` if they don't clearly describe this venue, and for each source relied on, copy one passage **word-for-word** with its number. Output is JSON (`ModelEnrichment` in `src/lib/enrichment/schema.ts`). It's sent as `response_format: json_schema` and dropped automatically if the provider rejects it. zod validates the reply, with one repair retry carrying the validation error. `LLM_FALLBACK_MODELS` is passed as OpenRouter's `models` list.
3. **Validation before writing** (`sanitizeEnrichment`, unit-tested):
   1. A source is kept **only if its quote appears verbatim** (ignoring case and whitespace) in the text the search API returned for that URL. This replaces the "URL must appear in tool results" rule from the Claude design, and it's stronger, because every shown link is backed by real text.
   2. If `found` is false or no source survives, store an empty row (`summary = null`, `stale_after` 30 days) so the panel shows only Google facts and the lookup isn't repeated daily.
   3. `vibe_tags` are normalised to the tag regex and invalid ones dropped. Lengths are clipped (summary 600, tips 4×140, order 6, sources 8, quotes 300).
4. **Limits:** `ENRICH_DAILY_CAP` research lookups per user per 24 h (default 50), counted from `enrichment_runs`. When hit, the job waits an hour. A 429 from OpenRouter is retried without counting toward failure.
5. **Missing keys:** if `OPENROUTER_API_KEY`/`LLM_MODEL` or `SEARCH_API_KEY` is unset, research waits (`last_error = 'waiting_for_keys'`, retried every 10 min) instead of failing. Without `GOOGLE_PLACES_API_KEY`, resolve links the pin to a private venue row and skips Google facts.

### Running the worker
- `POST /api/enrich/run`: the signed-in user's own due jobs (≤3). The client calls it after every save and while a panel is waiting (polling every 5 s, up to ~2 min).
- `GET|POST /api/enrich/cron` with `Authorization: Bearer $CRON_SECRET`: the backlog for all users (≤10), plus a purge of `place_signals` older than 30 days. Point Vercel Cron (or `pg_cron` + `pg_net`) at it every few minutes.
- Jobs are claimed atomically (`claim_enrichment_jobs`, `for update skip locked`, 3-min lease), so overlapping calls never double-process a job.
- Unmatched venues are **private**: `external_places` rows without a `google_place_id` are readable only by users who have them on their own map (`can_read_external_place`).

## Compliance

| Source | Rule | Design consequence |
|---|---|---|
| Google Places | Only `place_id` may be stored indefinitely. Other fields may be cached ≤30 days, and content shown must carry Google attribution. | `place_signals.fetched_at` gets a daily purge/refresh job (shared with 09). Show a "Google" attribution next to the facts row. **Google fields are not sent to the LLM and are not used as features in 12.** They're for display and for deterministic checks (e.g. "is it open at 3pm?" in 13). See Open questions. |
| Articles / Reddit | Copyright and ToS | Store a ≤300-char quote + URL per source, never full text. Always link out. |

## Acceptance criteria
- [ ] Saving a named café in a city creates a job that reaches `done` in <90 s p50, and the panel fills without a reload.
- [ ] For a hand-picked set of 20 well-known venues across 2 cities, ≥16 get a summary with ≥2 sources, and every shown source URL opens to a page that mentions the venue (manual check).
- [ ] No stored `sources[].url` is absent from that call's search/fetch results (unit test on the validator with a fabricated URL).
- [ ] A pin named "Dropped pin", a place with `enrich = false`, or a user with `enrichment_enabled = false` never creates a job or an outbound request.
- [ ] Two users saving the same `google_place_id` triggers one research call.
- [ ] No `place_signals` row is older than 30 days (same test query as 09).
- [ ] Enrichment never modifies `places.note`, `rating` or tags.

## Open questions
1. **Google content in AI features.** Google Maps Platform terms restrict using Maps content beyond display (e.g. no building your own dataset from it). This spec keeps Google fields out of prompts and the taste model, which is the conservative choice. Before relaxing that (e.g. feeding Google rating into 12), get a ToS review.
2. Should enrichment run on old places in bulk? Default: when this ships, backfill a user's places at 50/day, newest first.
