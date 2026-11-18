# 13 — AI Crawls (Phase 4)

## Goal
Type what kind of outing you want, e.g. *"lazy Saturday in Williamsburg, coffee then a bookstore then natural wine, ~4 hours, walking, one place I haven't been"*. Spotted builds an ordered route **from your own places**, draws it on the map, and lets you tweak it.

## What the user sees

1. **Entry.** A `✦ Crawl` button in the toolbar opens a panel with a single prompt box, an example placeholder, and three optional chips: *Start time* (default: now, rounded up to the next 15 min), *Mode* (walk · transit · drive), *Start from* (map centre / my location / one of my places).
2. **Generating** takes ~5–15 s. While it runs, the panel shows "Reading your places…" → "Planning the route…".
3. **Result:** a stop list on the left/bottom sheet, with the map showing numbered pins joined by a dashed line.
   ```
   Saturday in Williamsburg · 3h50 · 2.4 km
   1  Devoción          11:00 · 45 min   ★5 you loved it
      "Start with the best flat white you've rated."
        ↓ 9 min walk
   2  Spoonbill & Sugartown  11:54 · 40 min   Match 4.4 · new
      "You flagged this one; bookstores are your #2 tag."
        ↓ 12 min walk
   3  …
   ```
   Each stop shows your rating, or the Match (12) for want-to-go places, plus a one-line reason. If hours are known, a warning shows when a stop might be closed at its arrival time.
4. **Editing:** drag to reorder (legs recompute instantly in code), ✕ removes a stop, **Swap** shows that stop's 2 alternates (generated in the same call), and **"Change…"** takes a follow-up instruction ("swap the bar for something cheaper") and replans with the current crawl as context.
5. **Actions:**
   - **Save** stores it under "Crawls" in the list view.
   - **Open in Google Maps** builds a `https://www.google.com/maps/dir/?api=1&origin=…&destination=…&waypoints=…&travelmode=walking` URL (≤9 waypoints, which the planner respects).
   - **Share** reuses the share-link page (07) with a crawl view.

## Pipeline

```
prompt ──► ① parse (LLM, JSON) ──► constraints
                                              │
           ② candidates (code: SQL + filter) ◄┘
                                              │
           ③ plan (LLM, JSON) ──► ordered stop ids + alternates + reasons
                                              │
           ④ validate & time (code) ──► ok? ─── no → one repair round with errors → ③
                                              │ yes
                                              ▼
                                         crawl + stops
```

### ① Parse
`LLM_MODEL` via `chatJson` (11), JSON shape:
```ts
{ area: { kind: "near_point" | "named"; name?: string; radius_m: number };   // default 1500 walk / 5000 transit / 15000 drive
  start_at?: string; duration_min: number;        // default 180
  mode: "walk" | "transit" | "drive";
  stop_count: { min: number; max: number };       // default 3–5, max 9
  wants: string[];                                // ordered themes: ["coffee","bookstore","natural wine"]
  include_tag_names: string[]; exclude_tag_names: string[];
  new_vs_known: "any" | "mostly_new" | "mostly_known" | { new_count: number };
  budget?: 1 | 2 | 3 | 4;
  must_include_names: string[]; }
```
A named `area` is geocoded via the existing `/api/geocode` proxy. Chips the user set explicitly override the parsed values.

### ② Candidates (deterministic, no LLM)
- The user's places (visited **and** want-to-go) inside the area radius. Exclude places marked Closed (11).
- Hard filters: `exclude_tag_names`. If `opening_hours` is known (11) and the place is closed for the whole window, drop it.
- Rank by: theme match (tags + enrichment category/vibe tags vs `wants`), then your rating (visited) or Match (want-to-go), then distance from start. Keep the top **60**.
- **Fewer than `stop_count.min` candidates:** don't call the planner. Say so plainly ("Only 2 of your places are near Williamsburg") and offer to widen the radius. Once 09 ships, also offer to include Discover suggestions.

### ③ Plan
`LLM_MODEL` via `chatJson` (11).
- **Input:** parsed constraints, start point, and the candidate list as compact lines: `id · name · category · your tags · vibe tags · ★rating or Match · lat,lng · hours summary for that day`. Notes are included (truncated to 120 chars) because they often carry intent ("go at sunset").
- **Output:**
```ts
{ title: string;                                   // ≤60 chars
  stops: Array<{ place_id: string; dwell_min: number; reason: string /* ≤140 */;
                 alternates: string[] /* ≤2 candidate ids */ }>;
  notes?: string; }                                // ≤200, e.g. "Bar opens at 5 so it's last"
```
- The prompt rules: use only listed ids; follow the order of `wants` unless hours force otherwise; respect `new_vs_known`; avoid backtracking; reasons should refer to the user's own history.

### ④ Validate & time (code)
- Every id must be in the candidate set, with no duplicates, and the stop count within bounds. Invalid alternates are dropped silently.
- **Leg times** come from straight-line distance × detour factor ÷ speed: walk 1.3 / 80 m/min, transit 1.5 / 250 m/min + 8 min wait, drive 1.4 / 400 m/min + 5 min parking. Always label them "~" (turn-by-turn routing is a non-goal; see 00).
- Compute `arrive_at` per stop. Flag a stop if it arrives outside known hours, or if the total exceeds `duration_min` by more than 20%.
- If anything is flagged, run **one** repair call: resend ③ with a system message listing the violations. If issues remain, show the plan anyway, with the warnings attached to the stops.
- Reorder/remove/swap in the UI re-runs ④ only, with no LLM call.

## Data model (`0032_crawls.sql`)
```sql
create table crawls (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users on delete cascade,
  title         text not null check (char_length(title) <= 60),
  prompt        text not null check (char_length(prompt) <= 500),
  constraints   jsonb not null,               -- parsed ① output after chip overrides
  mode          text not null check (mode in ('walk','transit','drive')),
  start_at      timestamptz,
  start_lat     double precision not null,
  start_lng     double precision not null,
  total_min     int,
  saved         boolean not null default false,   -- unsaved drafts purged after 7 days
  created_at    timestamptz not null default now()
);

create table crawl_stops (
  crawl_id      uuid not null references crawls on delete cascade,
  position      smallint not null,
  place_id      uuid not null references places on delete cascade,
  user_id       uuid not null default auth.uid() references auth.users on delete cascade,
  dwell_min     smallint not null,
  leg_min       smallint,                         -- from previous stop
  reason        text check (char_length(reason) <= 140),
  alternates    uuid[] not null default '{}',
  primary key (crawl_id, position)
);
```
RLS: own rows, plus the cross-ownership guard from 01 on `crawl_stops.place_id`. Sharing: `share_links` gains a nullable `crawl_id`. The share page renders the stop list and route without notes when `include_notes = false`.

## Cost & limits
- 20 crawl generations per user per day. "Change…" replans count as generations, but in-UI edits don't.
- Two to three LLM calls per crawl (parse, plan, optional repair). Log tokens per crawl.

## Acceptance criteria
- [ ] Given the seed data (20 places / 3 cities), the prompt "coffee then a bar near <seed city>, 2 hours" returns 2–4 stops, all in that city and all from the user's own places, in <15 s p50.
- [ ] No crawl ever contains an id outside its candidate set (validator unit test with an injected bad id).
- [ ] Too few candidates produces the "only N places" message with no planner call.
- [ ] Reordering stops updates leg times and the map line without a network call.
- [ ] A bar with known hours opening at 17:00 is never placed at 11:00 without a visible warning.
- [ ] "Open in Google Maps" opens the stops in order with the chosen travel mode.
- [ ] Saved crawls survive reload. Unsaved drafts disappear after 7 days.
