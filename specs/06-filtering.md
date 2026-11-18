# 06 — Filtering & List View

## Goal
Narrow the map to exactly the set of places you care about right now. The same filter definition drives the map, the list, export (07) and share links.

## FilterState (single shared type)

```ts
export const FilterState = z.object({
  q:        z.string().max(100).optional(),            // text: name/address/note
  tags:     z.array(z.string().uuid()).optional(),     // tag ids
  tagMode:  z.enum(['any','all']).default('any'),
  status:   z.enum(['all','visited','want_to_go']).default('all'),
  minRating:z.number().int().min(1).max(5).optional(),
  unrated:  z.boolean().optional(),                    // include places with null rating
  visitedFrom: z.string().date().optional(),           // last visit ≥
  visitedTo:   z.string().date().optional(),           // last visit ≤
  inView:   z.boolean().optional(),                    // restrict to current map bounds
  sort:     z.enum(['recent','rating','name','visited','distance']).default('recent'),
});
export type FilterState = z.infer<typeof FilterState>;
```

- The state lives in the **URL** via `nuqs` (`?tags=a,b&status=visited&r=4`), so filtered views are bookmarkable and the browser back button works.
- `applyFilter(features, state, ctx)` is a **pure function** in `src/lib/filter.ts`, shared by client (map/list), server (`/api/export`) and the share-page RPC wrapper. Unit-tested.
- Rating semantics: `minRating = 4` → rating ≥ 4. Unrated places are excluded unless `unrated = true`.
- Date range matches if **any** visit falls in the range. `last_visited_on` and `visit_dates[]` both come in `places_geojson` properties.

## UI

**Filter bar (top, under search):** horizontal chip row.
- `Status ▾` (All / Visited / Want to go)
- `Rating ▾` (Any, ★2+, ★3+, ★4+, ★5 / tier names when tier style is on)
- `Tags ▾`: multi-select popover with search, colour dots, usage counts, and an Any/All toggle
- `Date ▾`: presets (This week, Last 30 days, This year, Custom…)
- `In view` toggle
- Active filters show as removable chips. "Clear all" appears when ≥2 filters are active.
- Count badge: "37 of 212 places".

**List view (`≡` button):** a panel showing the filtered places as rows: thumb · name · stars · primary-tag chip · last-visited / "Want to go". It uses the sort control, is virtualised (`@tanstack/react-virtual`), and tapping a row flies the map to the place and opens its drawer. On mobile this is the bottom sheet at the half snap point.

**Map behaviour on filter change:** pins update in place. The camera does **not** move automatically, so the user keeps their spatial context. A "Fit to results" button appears when any results are off-screen.

## Saved views (small, Phase 1.5)
Optional: "Save this view" stores `{ name, filter }` in `profiles.saved_views jsonb[]`. These show as presets at the top of the filter popover. It's cheap to add because FilterState is serialisable.

## Performance
- Precompute per feature: lowercased search string, `tagIdSet`, and `visitDates` as sorted ISO strings at load time.
- Filtering 5k features must take <10 ms. Debounce text search to 150 ms.

## Acceptance criteria
- [ ] `#coffee` + `#work-friendly` with mode **All** shows only places with both tags. Mode **Any** shows the union.
- [ ] ★4+ and Visited combine with AND. The URL reflects them, and reload restores them.
- [ ] "This week" uses `profiles.week_starts_on`.
- [ ] The list view and map always show the same set. The export menu label reads "Export 37 places".
- [ ] `applyFilter` has unit tests for each field and for combinations.
