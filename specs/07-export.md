# 07 — Export & Share Links

## Goal
One click turns the current filtered set (or everything) into a clean file or a read-only web link.

## Export menu
Opened from the `⇩` button. Header: "Export **37** places (current filters)", with a toggle for "All places (212)".

| Option | Output |
|---|---|
| Markdown | `.md` download, plus a "Copy to clipboard" button |
| CSV | `.csv` download (UTF-8 with BOM, so Excel opens it correctly) |
| JSON | `.json` download, versioned schema |
| GeoJSON | `.geojson`, which imports straight into Google My Maps, QGIS and felt.com |
| Share link | Creates a `share_links` row and copies the URL |

Content options: ☑ Include notes · ☑ Include photo links · Group by: none / primary tag / status / city.

## Where generation runs
- **Server route `POST /api/export`** with body `{ format, filter, options }`. It runs as the user (Supabase server client with the user's cookie, so RLS applies), reuses `applyFilter`, and streams the file with `Content-Disposition: attachment; filename="places-2026-11-13.md"`.
- Why server-side: a single implementation for exports and share pages, and it can mint long-lived signed photo URLs (7 days) without exposing more client logic. The Markdown clipboard copy calls the same route with `?inline=1`.
- Formatters live in `src/lib/export/{markdown,csv,json,geojson}.ts` as pure functions `(places: ExportPlace[], opts) => string`. Each is snapshot-tested.

## Formats

### Markdown
```md
# My Places — #coffee, ★4+
_Exported 13 Nov 2026 · 12 places_

## coffee

### Sightglass Coffee ★★★★★
📍 270 7th St, San Francisco, CA · [Map](https://www.google.com/maps/search/?api=1&query=37.7770,-122.4080&query_place_id=ChIJ…)
🏷 #coffee #work-friendly · ✅ Visited 2 Nov 2026
> Huge space, great pour-over, outlets along the back wall.
```
- Tier style uses labels ("Must Go") instead of stars.
- Want-to-go entries show `🔖 Want to go`.
- Map links use the Google Maps URL scheme with `query_place_id` when it is available, and lat/lng otherwise.

### CSV columns
`id,name,address,lat,lng,status,rating,rating_label,tags,primary_tag,last_visited_on,visit_count,note,google_place_id,google_maps_url,photo_urls,created_at`
- `tags` is `;`-separated. `photo_urls` is `|`-separated. Escaping follows RFC 4180 (use `papaparse.unparse`).

### JSON
```json
{
  "schema": "mapapp.places/v1",
  "exported_at": "2026-11-13T15:30:00Z",
  "filter": { "tags": ["…"], "minRating": 4 },
  "places": [{
    "id": "…", "name": "…", "address": "…", "lat": 0, "lng": 0,
    "status": "visited", "rating": 5, "tags": ["coffee","work-friendly"], "primary_tag": "coffee",
    "visits": ["2026-11-02"], "note": "…", "google_place_id": "…", "photos": [{ "url": "…", "taken_at": "…" }]
  }]
}
```
This doubles as the **backup/import** format. Phase 1.5 import accepts `mapapp.places/v1` and creates places with `origin = 'import'`.

### GeoJSON
A FeatureCollection with Point geometries, using the same properties as the JSON places minus photos.

## Share links

**Create:** the "Share link" option shows a dialog with title (default: a filter summary), include notes, include photos, and expiry (never / 7 days / 30 days). Submitting inserts into `share_links` with `token = base62(crypto.getRandomValues(16 bytes))`. The URL is `https://<host>/s/<token>`.

**Semantics: live filter, not snapshot.** The link always shows the *current* places that match the stored filter. New `#coffee` places show up automatically. (A snapshot can be added later by storing `place_ids` as well.)

**Share page `/s/[token]`:**
- Server component calls `share_view(token)` (`security definer`, see 01). That function validates the token (not revoked, not expired), applies the filter in SQL using the same semantics as `applyFilter` (a parity test runs both on the seed data), strips notes/photos per the flags, and never returns `user_id`, `google_place_id` or internal ids beyond opaque place ids.
- Photos are served through `/s/[token]/photo/[photoId]`, which checks that the token covers that photo's place and then 302s to a short-lived signed URL. Photo URLs in the HTML never outlive the link's revocation.
- UI: a read-only map with pins and a list, using the same styling. No editing, search or filter controls beyond a tag chip filter. The header shows the title and "Shared via mapapp". There is a "Download as Markdown" button.
- `noindex` meta, `Cache-Control: private, max-age=60`. Unknown or revoked tokens get a generic 404, so token existence isn't leaked.
- Basic abuse control: rate-limit the `/s/*` routes per IP.

**Manage (Settings → Share links):** a list with title, created date, views, and expiry, plus Copy, Revoke (sets `revoked_at`) and Delete actions.

## Acceptance criteria
- [ ] Exporting the seed data with `#coffee` + ★4+ produces MD/CSV/JSON/GeoJSON whose place sets are identical to the list view.
- [ ] CSV opens in Excel and Google Sheets with correct columns and non-ASCII names (é, 漢字).
- [ ] A share link opened in a private window shows the map + list without login. Revoking it causes a 404 within 60 s.
- [ ] A share with notes off contains no note text anywhere in the HTML/RSC payload (asserted by a test).
- [ ] The JSON export round-trips through import with no data loss (except photos, which are re-linked by URL in v1.5).
