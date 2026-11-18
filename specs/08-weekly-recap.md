# 08 — Weekly Recap Grid (Phase 2)

## Goal
Turn any 7-day window into a good-looking photo grid of the places you visited. You can curate it in a few taps, export it as a PNG, or share it by link.

## Inputs
- Data: `places_in_week(start date)`, which returns places with ≥1 visit in `[start, start+6]`. For each place it returns name, rating, primary tag (name/colour/icon), visit dates in the window, cover photo, and all photos with `taken_at`, width and height.
- `profiles.week_starts_on` sets the default week start. A week picker allows any 7-day window (arbitrary start date), so "trip recaps" also work.

## Selection & ordering
1. Candidates are all places visited in the window.
2. Auto-select up to 9 places in this order:
   1. places with ≥1 photo before places without
   2. rating desc (nulls last)
   3. earliest visit date in the window (chronological)
3. Photo per place: prefer a photo whose `taken_at` falls in the window, then the cover, then the first photo. Places without a photo render a **tag-colour tile** with the tag icon (no broken images).
4. The user can toggle places in or out, drag to reorder, and pick a different photo per place (tap the cell → photo chooser). The curated result is saved to `recaps(place_ids, layout)`, keyed by `(user_id, week_start)`.

## Layouts
Choose automatically based on the count (`n`). The user can override from the options valid for that `n`.

| n | Default | Alternatives |
|---|---|---|
| 1 | `hero` (single full-bleed) | — |
| 2 | `split` | `stack` |
| 3 | `bento-3` (1 large left, 2 stacked right) | `row-3` |
| 4 | `2x2` | `bento-4` (1 large + 3) |
| 5 | `bento-5` (2 large top, 3 small bottom) | — |
| 6 | `3x2` | `bento-6` |
| 7–9 | `3x3` (empty cells → tag-colour tiles or stats tile) | `bento-7` |
| >9 | `3x3` with the top 9 and a "+N more" stat in the footer | — |

- The highest-rated place gets the largest bento cell.
- Layouts are defined as data in `src/lib/recap/layouts.ts`, as an array of `{x,y,w,h}` cells on a 6×6 unit grid. Both the React preview and the PNG renderer use these definitions, so there is no duplicated CSS.

## Cell anatomy
```
┌──────────────────────────┐
│ [☕ coffee]        ★ 5   │  ← primary tag pill (tag colour), rating badge (stars or tier)
│                          │
│        (photo, cover)    │
│                          │
│ Sightglass Coffee        │  ← name, 1–2 lines, bottom gradient scrim
│ Tue                      │  ← weekday of visit (optional toggle)
└──────────────────────────┘
```
Canvas header/footer: "Week of 3–9 Nov 2026" · "12 places · 4 new" · optional username. The footer shows a small mapapp wordmark, which can be turned off.

## Output formats
- **PNG sizes:** Square 1080×1080, Portrait 1080×1350 (default), Story 1080×1920.
- **Renderer:** `GET /api/recap/png?week=2026-11-03&size=portrait&layout=bento-5` uses `next/og` `ImageResponse` (Satori), which supports flexbox only, so layouts are absolute-positioned boxes computed from the 6×6 grid.
  - Photos are fetched server-side via signed URLs and inlined. Rendering on the server avoids canvas taint and gives identical output on iOS Safari.
  - Fonts: bundle Inter (or the chosen display font) TTF files in the route.
  - Cache: render once, store at `place-photos/{user_id}/recaps/{week_start}-{hash}.png`, and save the path in `recaps.png_path`. The `hash` covers `(place_ids, photo choices, layout, size, theme)`. Re-renders happen only when the hash changes.
- **Client:** the preview is an HTML/CSS version using the same layout data, so it is instant. "Download PNG" calls the route. On mobile it uses the Web Share API with the file when `navigator.canShare({ files })` is true, and otherwise downloads.
- **Share link:** `/r/[token]` is a public page showing the PNG plus a list of places. It has the same privacy rules as 07 (no notes by default).

## Entry points
- The `Recap` button in the map toolbar opens the Recap panel for the current week.
- An auto-nudge on the week's start day (in-app banner only, no email in v2): "Your week: 6 places. Make a recap?"
- From the filter bar, the "This week" preset shows a "Make recap from these" action.

## Edge cases
- 0 visits that week: an empty state with a "Pick another week" button and a list of the last 4 weeks that had visits.
- Portrait photos in landscape cells use `object-fit: cover` with a focal point at the image centre. (Phase 2.1 could store a focal point per photo.)
- Very long names are clamped to 2 lines with an ellipsis. Satori needs an explicit `lineClamp`.
- Mixed rating styles: follow `profiles.rating_style`.

## Acceptance criteria
- [ ] A seeded week with 5 visited places (3 with photos) auto-picks `bento-5`, and the highest rating gets the big cell.
- [ ] The PNG matches the preview (visual snapshot test with Playwright, pixel diff below threshold).
- [ ] The PNG renders in <2 s cold, and a cached re-request returns in <200 ms.
- [ ] Download works on iOS Safari (via the share sheet) and desktop Chrome.
- [ ] Curating (removing a place, swapping a photo) persists. Reopening the same week restores it.
