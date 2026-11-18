# 04 — Place Entry & Metadata

## Goal
Create and edit a place, with all of its personal context, in one drawer, in under 20 seconds.

## Fields

| Field | Type / limit | Required | UI control | Notes |
|---|---|---|---|---|
| Name | 1–200 chars | ✓ | text input, prefilled from search | |
| Address | free text | – | text, prefilled; "Refresh from map" button | |
| Location | lng/lat | ✓ | from search/draft pin; "Move pin" mode | |
| Google Place ID | text | – | hidden; set when chosen from Google results | used for dedupe + Phase 3 linking |
| Status | `want_to_go` / `visited` | ✓ (default want_to_go) | segmented toggle | |
| Visit date | date | when visited | date picker, defaults to today; quick chips "Today / Yesterday / Pick…" | writes a `visits` row |
| Rating | 1–5 | – (visited only) | 5 tappable stars **or** 5 tier pills, per profile setting; tap again to clear | hidden for never-visited places, see [12](12-taste-match.md) |
| Tags | 0–10 tags | – | combobox: type to filter, Enter creates `#new-tag`; chips show tag colour | |
| Primary tag | one of the selected tags | auto | first tag added is primary; long-press/⋯ on a chip → "Make primary" | drives pin colour/icon |
| Note | ≤500 chars | – | autosizing textarea with counter (amber at 280, red at 500) | microjournal |
| Photos | 0–5 | – | see [05](05-photos.md) | |

## Panel states

1. **Create** (from a draft pin): the top section shows name, address, a mini static map thumbnail, then the fields above, then **Save** (sticky footer). Escape/close discards the draft after a confirm if any field was touched.
2. **View** (tapping a saved pin): a read-first layout. Photo carousel (cover first), name, rating, tags, last-visited date ("Visited 3 Oct 2026 · 2 visits"), note. Actions: Edit · Mark visited / Log another visit · Directions (opens `https://www.google.com/maps/dir/?api=1&destination=lat,lng` or `geo:` on Android) · Share (copies the link) · Delete.
3. **Edit**: the same form as Create, prefilled. Autosaves per field with a 600 ms debounce and an inline "Saved ✓" indicator. Edit has no Save button, but Create does.

## Save path
- Use one RPC, `save_place(payload)`, defined in 01. It is transactional: upsert the place, sync `place_tags`, set `primary_tag_id`, and insert a visit if `status = visited` and a `visited_on` was provided with no existing visit on that date.
- The client sends a zod-validated payload:
```ts
const PlaceInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(200),
  address: z.string().max(300).nullable(),
  lng: z.number().gte(-180).lte(180),
  lat: z.number().gte(-90).lte(90),
  google_place_id: z.string().nullable(),
  status: z.enum(['want_to_go','visited']),
  visited_on: z.string().date().nullable(),
  rating: z.number().int().min(1).max(5).nullable(),
  note: z.string().max(500).nullable(),
  tag_names: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/)).max(10),
  primary_tag: z.string().nullable(),
});
```
- `tag_names` are upserted into `tags` by name inside the RPC, so new tags are created implicitly.
- Optimistic update: patch the `['places']` cache immediately and roll back on error with a toast.

## Duplicate detection
Before Create opens:
- If `google_place_id` matches an existing place, open that place's View instead and show a "You already saved this" banner.
- Otherwise, if a saved place is within 30 m with trigram name similarity >0.5, show a warning: "Looks like *Café X* (saved). Open it / Save anyway".

## Visits
- In the MVP UI, "Mark visited" sets status and writes a visit for the chosen date. "Log another visit" adds a new date.
- The visit list in View is a small collapsible list of dates. Each row can be deleted. Deleting the last visit does not auto-revert status (the user decides).
- "Want to go back": a button on visited places sets `status = want_to_go` without deleting visits. The pin becomes hollow but keeps its rating size.

## Tag manager (Settings → Tags)
- List of tags with usage count, colour swatch (12-colour preset palette + hex), icon picker (curated ~60 Lucide icons: coffee, utensils, wine, book, trees, camera, …).
- Rename: validate unique and update in place. The id is stable, so nothing else breaks.
- Merge: pick a target tag. Its place_tags are re-pointed, duplicates are dropped, and the source tag is deleted.
- Delete: confirm with "used by N places". Places with this primary tag get `primary_tag_id = null`; the next tag in their list does **not** auto-promote.
- Seed defaults for new users: `coffee, food, drinks, hidden-gem, date-night, work-friendly, outdoors, shop`.

## Delete place
Confirm dialog. The DB cascade removes visits, tags and photo rows. A DB trigger or the Edge Function `on_photo_delete` removes storage objects (see 05). Offer an "Undo" toast for 5 s: soft-delete client-side and send the delete when the toast expires.

## Acceptance criteria
- [ ] Search → select POI → tap ★★★★ → type `#cof` → Enter → Save creates the place in ≤4 interactions after search, and the pin appears instantly with the coffee colour/icon.
- [ ] Selecting a POI already saved opens the existing place instead of a duplicate.
- [ ] Changing the primary tag immediately recolours the pin.
- [ ] Note input blocks at 500 chars and shows the counter state.
- [ ] Logging a second visit on a different date shows "2 visits", and Phase 2 queries see both.
- [ ] Renaming `#coffee` → `#cafe` updates all chips and filters without reload.
