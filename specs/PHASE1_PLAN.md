# Phase 1 Implementation Plan

## Choices made for the first build (deviations from specs noted)
- **No API keys needed to run.** Tiles come from OpenFreeMap and geocoding from Photon (komoot, OSM-based), proxied via `/api/geocode`. MapTiler or Google can be swapped in later behind the same proxy.
- **Map:** `maplibre-gl` used directly (one `MapCanvas` component, imperative) instead of `react-map-gl`, to keep the dependency surface small.
- **State:** a single `zustand` store holds places, tags, filters and UI. A small URL-sync hook stands in for `nuqs`, and the store plus optimistic updates stand in for TanStack Query. Both libraries can be added later if needed.
- **Panels:** custom responsive panel (desktop column, mobile bottom sheet) instead of `vaul`.
- **Location columns:** clients write `lat`/`lng`, and `location geography` is a *generated* column (the inverse of 01). This makes inserts trivial and keeps PostGIS indexing.
- **Share pages:** read on the server with the service-role key, plus the shared TypeScript `applyFilter`. This replaces a `security definer` RPC, so filter semantics can't drift and an anon caller can never hit an RPC that returns unfiltered data.
- **Tag icons are emoji** (per 10).

## Milestones → files

| M | What | Key files |
|---|---|---|
| M1 | Schema, RLS, triggers, `save_place` RPC, storage bucket + policies, seed | `supabase/migrations/0001_init.sql`, `supabase/seed.sql` |
| M2 | Next.js scaffold, design tokens, fonts, auth (magic link), middleware | `src/app/layout.tsx`, `globals.css`, `src/lib/supabase/*`, `middleware.ts`, `src/app/login`, `src/app/auth/callback` |
| M3 | Map: custom style, sticker pins, clusters, search, long-press / POI-tap draft pins | `src/lib/map/{style,pins}.ts`, `src/components/map/*`, `src/app/api/geocode` |
| M4 | Place drawer: view / create / edit, rating, tags, status/visits, notes, delete+undo | `src/components/place/*`, `src/lib/store.ts`, `src/lib/data.ts` |
| M5 | Photos: compress → upload → reorder/cover/delete | `src/components/place/PhotoStrip.tsx`, `src/lib/photos.ts` |
| M6 | Filters + list view, URL-synced | `src/lib/filter.ts`, `src/components/filters/*`, `src/components/ListPanel.tsx` |
| M7 | Export (MD/CSV/JSON/GeoJSON) + share links + `/s/[token]` | `src/lib/export/*`, `src/app/api/export`, `src/app/s/[token]` |
| ✓ | Unit tests for `applyFilter` + formatters, typecheck, `next build` | `src/**/*.test.ts` |

## Out of Phase 1 first pass (tracked)
Duplicate fuzzy-match warning (only the exact `google_place_id`/same-name-within-30 m check ships), EXIF "move pin" hint, tag merge, storage GC cron, JSON import, saved views, account deletion.
