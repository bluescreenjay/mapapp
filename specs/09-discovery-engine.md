# 09 — Niche Discovery & Multi-Source Aggregation (Phase 3)

## Goal
Find places that indie sources (Reddit, local blogs, newsletters, editorial) love but that have relatively low mainstream review volume. Show them as a toggleable "Discover" layer on the user's map, so a discovery can be saved into the personal map with one tap.

## Compliance constraints (design around these first)

| Source | Constraint | Design consequence |
|---|---|---|
| Google Places API | Only `place_id` may be stored indefinitely. Other content (rating, review count, etc.) may be cached for up to 30 days. No scraping of Maps. **"Popular times" is not available in the official API.** | `place_signals` rows carry `fetched_at`, and a daily job purges or refreshes anything older than 30 days. Drop popular times from scope (or revisit if an official field appears). |
| Reddit Data API | OAuth app required. Free tier is rate-limited (~100 QPM) and for non-commercial use. Commercial use needs an agreement. Deleted content must be removed. | Store post id, permalink, a short snippet (≤300 chars) and the extracted mention. Do not mirror full threads. A weekly re-check purges deleted posts. |
| Blogs / editorial (Eater, Infatuation, Substack, zines) | Copyright and site ToS. Respect `robots.txt`. | Prefer **RSS/Atom feeds**. Store URL, title, published date, extracted place mentions and a ≤300-char snippet. Never republish full text. Maintain a per-source allowlist. |

## Pipeline

```
          ┌────────────┐  ┌────────────┐  ┌────────────┐
 pg_cron→ │ Reddit     │  │ RSS/Blogs  │  │ (manual    │
 (hourly/ │ collector  │  │ collector  │  │  URL add)  │
  daily)  └─────┬──────┘  └─────┬──────┘  └─────┬──────┘
                └────────► source_documents ◄───┘   (dedupe by url hash)
                                │
                     ┌──────────▼───────────┐
                     │ Extractor (Claude)   │  → candidate mentions: name, city/neighbourhood,
                     │ structured output    │    category, sentiment −1..1, quote, confidence
                     └──────────┬───────────┘
                     ┌──────────▼───────────┐
                     │ Resolver             │  → Google Text Search (bias to city bbox)
                     │ (entity resolution)  │  → match score; link to external_places
                     └──────────┬───────────┘
                     ┌──────────▼───────────┐
                     │ Signal refresher     │  → Place Details: rating, userRatingCount
                     └──────────┬───────────┘
                     ┌──────────▼───────────┐
                     │ Scorer               │  → niche_scores (SQL function, nightly)
                     └──────────┬───────────┘
                                ▼
                 /api/discover?bbox=… → map "Discover" layer
```

Each stage is an idempotent Supabase Edge Function that processes a batch of rows in state `pending` and moves them to the next state. Retries use exponential backoff, and `attempts` / `last_error` columns are stored for observability. If job volume outgrows Edge Function limits, move the same functions to a Node worker on Fly/Railway with the same code.

## Sources (config table `discovery_sources`)
```sql
create table discovery_sources (
  id        text primary key,               -- 'reddit:r/FoodNYC', 'rss:eater-ny'
  kind      text not null check (kind in ('reddit','rss','manual')),
  region    text not null,                  -- 'nyc', 'sf', …
  config    jsonb not null,                 -- { subreddit, query_terms[] } | { feed_url }
  weight    real not null default 1.0,      -- source trust multiplier
  enabled   boolean not null default true,
  last_run_at timestamptz
);
```
Starter set for one city (e.g. NYC). Reddit: `r/FoodNYC`, `r/AskNYC` (searches: "hidden gem", "underrated", "best coffee"), `r/nyc`, `r/coffee` (with "nyc" query). RSS: Eater NY, Grub Street, The Infatuation NY, 3–5 local Substacks. Start with a **single region**. Region follows `profiles.home_city`, plus any city where the user has ≥10 places.

## Schema (`0020_discovery.sql`)
```sql
create table external_places (
  id              uuid primary key default gen_random_uuid(),
  google_place_id text unique,                   -- storable indefinitely
  name            text not null,
  location        geography(Point,4326) not null,
  region          text not null,
  category        text,                          -- coffee, restaurant, bar, bakery, shop, park…
  created_at      timestamptz not null default now()
);
create index external_places_gix on external_places using gist(location);

create table source_documents (
  id           uuid primary key default gen_random_uuid(),
  source_id    text not null references discovery_sources,
  external_id  text not null,                    -- reddit fullname / url hash
  url          text not null,
  title        text,
  snippet      text check (char_length(snippet) <= 300),
  author_hash  text,                             -- sha256(author) to count unique voices, not identify
  score        int,                              -- reddit upvotes, if any
  published_at timestamptz,
  state        text not null default 'pending',  -- pending|extracted|failed|purged
  attempts     smallint not null default 0,
  last_error   text,
  fetched_at   timestamptz not null default now(),
  unique (source_id, external_id)
);

create table place_mentions (
  id                 uuid primary key default gen_random_uuid(),
  document_id        uuid not null references source_documents on delete cascade,
  raw_name           text not null,
  raw_locality       text,
  external_place_id  uuid references external_places,  -- null until resolved
  sentiment          real check (sentiment between -1 and 1),
  is_recommendation  boolean,
  quote              text check (char_length(quote) <= 300),
  extract_confidence real,
  resolve_confidence real,
  state              text not null default 'unresolved' -- unresolved|resolved|ambiguous|rejected
);
create index place_mentions_ext_idx on place_mentions (external_place_id);

create table place_signals (                           -- Google data, ≤30-day TTL
  external_place_id uuid primary key references external_places on delete cascade,
  rating            real,
  rating_count      int,
  price_level       smallint,
  business_status   text,                              -- skip CLOSED_PERMANENTLY
  fetched_at        timestamptz not null
);

create table niche_scores (
  external_place_id uuid primary key references external_places on delete cascade,
  score             real not null,                     -- 0..100
  indie_signal      real not null,
  mainstream_volume int,
  mention_count     int not null,
  unique_voices     int not null,
  top_quotes        jsonb not null default '[]',       -- [{quote, url, source}]
  computed_at       timestamptz not null default now()
);

create table user_dismissed_discoveries (            -- per-user, RLS
  user_id           uuid not null default auth.uid() references auth.users on delete cascade,
  external_place_id uuid not null references external_places on delete cascade,
  created_at        timestamptz not null default now(),
  primary key (user_id, external_place_id)
);

alter table places add constraint places_external_fk
  foreign key (external_place_id) references external_places on delete set null;
```
RLS: the global tables are `select`-only for `authenticated`, except `source_documents`, which is service-role only. Writes come only from the service role.

## Extraction (Claude)
- Model: `claude-haiku-5-5` for bulk extraction. Escalate to `claude-sonnet-5-5` only for documents with ≥5 mentions or low confidence.
- Use tool-use / structured output with a strict JSON schema:
```ts
{ mentions: Array<{
    name: string; locality?: string; category?: string;
    sentiment: number;            // -1..1 toward this place
    is_recommendation: boolean;   // explicitly recommended vs just mentioned/complained about
    quote: string;                // ≤300 chars verbatim span supporting sentiment
    confidence: number;           // 0..1 that this is a real, specific venue
}>}
```
- Prompt rules: only real venues (not chains unless the city has fewer than 3 locations), ignore sarcasm-only mentions, and give the region hint from the source config.
- Batch Reddit comments by thread, with ≤20 comments per call. Use prompt caching for the system prompt and schema. Budget guard: a monthly token cap per region in config, after which the extractor pauses.

## Entity resolution
1. Normalise the name: lowercase, strip "the", punctuation and "café/cafe" diacritics.
2. Search existing `external_places` in the region: trigram similarity >0.6 and within the locality bbox. If found, link it.
3. Otherwise call Google Places **Text Search** (`"{name} {locality} {region}"`, location bias = region bbox, field mask: id, displayName, location, types, businessStatus).
4. Accept the top result if the name similarity is ≥0.75 **and** its types fit the extracted category. If there are 2+ plausible results, mark the mention `ambiguous`. Ambiguous mentions retry with Sonnet given the thread context, otherwise they are dropped.
5. Skip `CLOSED_PERMANENTLY` places.

## Niche Score

For each external place over a rolling 18-month window:

```
indie_signal  = Σ_mentions  w_source × max(sentiment,0) × (is_rec ? 1.5 : 1) × decay(age) × voice_weight
                decay(age) = 0.5^(age_days / 180)
                voice_weight = 1 for the first mention per author_hash per place, 0.25 after (anti-brigading)
                Reddit upvote boost: × (1 + log10(1 + max(score,0)) / 3)

mainstream    = place_signals.rating_count  (0 if unknown)

raw           = ln(1 + indie_signal) − β × ln(1 + mainstream) + γ × (rating − 4.2)   [rating term only if known]
score (0–100) = 100 × percentile_rank(raw) within region
```
Defaults: `β = 0.35`, `γ = 1.0`. These live in a `scoring_params` row so they can be tuned without a deploy.

**Eligibility gates** (a place is excluded if it fails any): fewer than 2 unique voices; mean sentiment ≤0.2; Google rating <4.0 when known; `rating_count > 3000` (not niche, by definition); business status not operational.

Each row stores its components (`indie_signal`, `mainstream_volume`, `mention_count`, `unique_voices`) so the UI can explain the score. Implement this as a SQL function `compute_niche_scores(region)` run nightly by `pg_cron`.

## Discover layer (client)
- Toolbar toggle: `✦ Discover`. When it's on, the client fetches `GET /api/discover?bbox=…&min_score=60&category=` (debounced on `moveend`). The API excludes places the user already saved (via `places.external_place_id` or a `google_place_id` match) and places they dismissed.
- Rendering: a separate GeoJSON source with a distinct style: a small diamond outline in a reserved accent colour, with size by score. Discover pins sit visually *below* personal pins so personal pins always win.
- Tapping a pin opens a **Discovery card** with name, category, score badge ("Niche 87"), the "why" line ("Loved in 6 Reddit threads & 2 blogs · only 140 Google reviews"), the top 2–3 quotes with source links (permalinks), and a Google rating if fresh. Actions:
  - **Save to my map**: opens Create (04) prefilled, with `origin = 'discovery'` and `external_place_id`, status want_to_go, and a suggested tag from the category.
  - **Dismiss**: adds a `user_dismissed_discoveries` row, and the pin disappears.
- Filters inside the Discover panel: min score slider, category chips, "only recommended in last 6 months".
- Personalisation (v3.1): boost categories that match the user's most-used tags and highest-rated primary tags.

## Ops & observability
- `discovery_runs` log table: stage, source, counts in/out, tokens, Google calls, duration, errors.
- An admin page (gated by email allowlist) shows per-stage backlog, recent failures, top-scored places per region, and a manual "re-resolve" action.
- Cost guards: Google calls/day cap, Claude tokens/month cap, Reddit QPM limiter. All caps live in config, and hitting one pauses that stage and logs it.

## Rollout
1. **3a:** Reddit + 3 RSS feeds for one region. Extraction + resolution only, reviewed in the admin page (no user UI).
2. **3b:** Signals + scoring, with manual sanity checks against a hand-labelled list of 30 known "hidden gems" and 30 mainstream spots (target ≥70% of gems scoring above 60, ≤20% of mainstream).
3. **3c:** Discover layer in the user UI, plus save/dismiss.
4. **3d:** More regions, personalisation, and manual "add a source URL".

## Acceptance criteria
- [ ] A Reddit thread "underrated coffee in Brooklyn?" produces resolved mentions for ≥80% of the specific named venues (manual check on 10 threads).
- [ ] No Google rating/count older than 30 days exists in `place_signals` (enforced by the daily job and a test query).
- [ ] Deleting a Reddit post upstream results in its document and mentions being purged within 7 days.
- [ ] The Discover layer never shows a place the user saved or dismissed.
- [ ] Saving a discovery creates a personal place linked via `external_place_id`, and it disappears from the Discover layer.
- [ ] The scoring evaluation set meets the 3b targets before 3c ships.
