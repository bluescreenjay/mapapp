# 00 — Overview & Architecture

A private, map-first journal for places you've been or want to go. You can enrich each place with photos, notes, a rating and tags, then export lists. Later phases add weekly visual recaps and a "hidden gem" discovery layer built from Reddit, blogs and Google signals.

## Spec index

| # | Spec | Phase |
|---|------|-------|
| 00 | Overview & architecture (this file) | all |
| 01 | [Data model](01-data-model.md) | 1 (with hooks for 2 and 3) |
| 02 | [Auth & app shell](02-auth-and-shell.md) | 1 |
| 03 | [Map interface](03-map-interface.md) | 1 |
| 04 | [Place entry & metadata](04-place-entry.md) | 1 |
| 05 | [Photos & media pipeline](05-photos.md) | 1 |
| 06 | [Filtering](06-filtering.md) | 1 |
| 07 | [Export & share links](07-export.md) | 1 |
| 08 | [Weekly recap grid](08-weekly-recap.md) | 2 |
| 09 | [Discovery engine](09-discovery-engine.md) | 3 |
| 10 | [Visual design](10-visual-design.md) | all |
| 11 | [Place enrichment](11-place-enrichment.md) | 4 |
| 12 | [Visited vs want-to-go & Taste Match](12-taste-match.md) | 4 |
| 13 | [AI crawls](13-ai-crawls.md) | 4 |
| 14 | [Ask your map](14-ask-your-map.md) | 5 (later) |

## Stack decisions

| Concern | Choice | Why |
|---|---|---|
| Framework | Next.js (App Router) + TypeScript | Server routes for export, OG image generation and share pages in one deploy |
| Styling/UI | Tailwind CSS + shadcn/ui (Radix) + `vaul` for mobile drawers | Minimal, accessible primitives; bottom-sheet behaviour on mobile |
| Map renderer | **MapLibre GL JS** via `react-map-gl/maplibre` | Open source, WebGL, no per-load Mapbox billing; easy to swap in Mapbox styles later |
| Tiles & geocoding | MapTiler (vector tiles + Geocoding API), free tier | One vendor for both; autocomplete; POI results |
| Optional POI enrichment | Google Places API (New): Autocomplete + Place Details (Essentials fields) | Only used to fetch `google_place_id` / canonical name / address. See ToS notes in 01 and 09 |
| Backend | Supabase: Postgres + **PostGIS**, Auth, Storage, Edge Functions, `pg_cron` | Row-level security for per-user privacy; geospatial queries; storage for photos |
| Client data | TanStack Query + Supabase JS; `zustand` for map/UI state; `nuqs` for URL-synced filters | Cache + optimistic updates; filters shareable/bookmarkable |
| Forms/validation | `react-hook-form` + `zod` (schemas shared client/server) | One source of truth for field limits |
| Image processing | `browser-image-compression` on the client (WebP); `exifr` for EXIF | No server CPU; uploads stay small |
| Recap PNG | `next/og` (`ImageResponse`, Satori) server route | Same PNG on every device, and no canvas CORS tainting |
| Phase 3 jobs | Supabase Edge Functions + `pg_cron` (or a small worker on Railway/Fly if jobs grow) | Scheduled ingestion close to the DB |
| Phase 4 AI (enrichment, Match, crawls) | **OpenRouter** (OpenAI-compatible), free models set by env: `LLM_MODEL` = Nemotron 3 Ultra, `LLM_FALLBACK_MODELS` = Inkling 2 Small. Server-side only. JSON via `response_format` when the provider supports it, otherwise prompt + zod with one repair retry. Web search via Tavily or Brave (`SEARCH_PROVIDER`) | Free tier, and models can be swapped without code changes. Free models vary more in quality, so 12 gates Match on an accuracy test |
| Phase 3 NLP | Claude API (`claude-haiku-5-5` for bulk extraction/sentiment, `claude-sonnet-5-5` for disambiguation edge cases) | Structured output for place-mention extraction |
| Hosting | Vercel (web) + Supabase (managed) | Zero-ops |

## High-level architecture

```
┌────────────────────────── Browser (Next.js client) ──────────────────────────┐
│  MapCanvas (MapLibre)  ← GeoJSON from places_geojson RPC                     │
│  Floating UI: SearchBar · FilterBar · PlaceDrawer · ExportMenu · RecapPanel  │
│  Image compression → direct upload to Supabase Storage (RLS-scoped path)     │
└───────────────┬──────────────────────────────────────────┬───────────────────┘
                │ supabase-js (RLS, user JWT)               │ fetch
                ▼                                           ▼
┌───────────── Supabase ─────────────┐        ┌──────── Next.js server ───────┐
│ Postgres + PostGIS (RLS on all)    │◄───────│ /api/export   /s/[token]      │
│ Storage: place-photos (private)    │        │ /api/recap/png (next/og)      │
│ Edge Fns (Phase 3 ingestion)       │        │ /api/geocode proxy (key hide) │
│ pg_cron (Phase 3 schedules)        │        └───────────────────────────────┘
└────────────────────────────────────┘
          ▲  Phase 3: Reddit API · RSS/blog fetch · Google Places · Claude API
```

## Cross-cutting principles

- **Private by default.** Every user-owned table has RLS `user_id = auth.uid()`. Nothing is public unless it goes out through a share token (07).
- **Map-first UI.** The map is always mounted, full-bleed. Everything else is a floating panel: a right-side panel on desktop (≥768px) and a bottom sheet on mobile.
- **Phase-safe schema.** Phase 2 and 3 only *add* tables and columns. No Phase 1 column changes meaning (see 01).
- **Personal scale.** Design for ≤5,000 places per user. Load all of a user's pins at once and filter on the client. Only the Phase 3 discovery layer is queried by bounding box.

## Milestones

| M | Deliverable | Specs |
|---|---|---|
| M1 | Supabase project, migrations, RLS, generated types, seed script | 01 |
| M2 | Auth (magic link), app shell, full-screen map with style + geolocate | 02, 03 |
| M3 | Search → drop pin → create place (no photos); pin rendering + clustering | 03, 04 |
| M4 | Edit drawer: notes, rating, tags, visit status/date; tag manager | 04 |
| M5 | Photo upload pipeline (compress, upload, reorder, delete) | 05 |
| M6 | Filter bar + URL state + list view | 06 |
| M7 | Export (MD/CSV/JSON/GeoJSON) + share links | 07 |
| M8 | Phase 2: weekly recap + PNG | 08 |
| M9 | Phase 3: ingestion → resolution → scoring → discovery layer | 09 |
| M10 | Phase 4: enrichment pipeline (resolve → Google facts → search + LLM research) + panel section | 11 |
| M11 | Rating-requires-visit rule; Taste Match (eval gate first, then UI) | 12 |
| M12 | AI crawls: parse → candidates → plan → validate; map route + edit + export | 13 |
| M13 | Phase 5: Ask your map | 14 |

## Non-goals (all phases)

- Social features (followers, feeds, comments).
- Turn-by-turn routing.
- Offline-first sync. A PWA app shell is fine, but there is no offline editing in v1.
- Native mobile apps. Responsive web only.
