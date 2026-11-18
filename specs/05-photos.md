# 05 — Photos & Media Pipeline

## Goal
Attach 1–5 photos to each place. Keep them small, fast and private, and keep enough metadata for the Phase 2 recap grid.

## Storage layout
- Supabase Storage bucket `place-photos`, **private**.
- Path: `{user_id}/{place_id}/{photo_id}.webp`, plus thumbnail `{photo_id}_t.webp`.
- Storage RLS policy: `bucket_id = 'place-photos' and (storage.foldername(name))[1] = auth.uid()::text` for select/insert/delete.
- Reads use **signed URLs** (`createSignedUrls`, batched, 1 h TTL), cached in TanStack Query with `staleTime` 50 min.
  - Optional optimisation: Supabase image transformations (`/render/image/sign/...?width=`) instead of a stored thumb. The spec stores a thumbnail anyway, so the app works on the free tier.

## Client pipeline (per file)

```
File (HEIC/JPEG/PNG/WebP)
 → reject if > 25 MB or not image/*
 → exifr.parse → { DateTimeOriginal, GPSLatitude/Longitude, Orientation }
 → HEIC? decode via `heic2any` (lazy-loaded)
 → browser-image-compression:
     full:  maxWidthOrHeight 1600, fileType 'image/webp', initialQuality 0.8, ~≤350 KB target
     thumb: maxWidthOrHeight 400,  fileType 'image/webp', initialQuality 0.7
   (EXIF stripped by re-encode → removes GPS from stored file, good for privacy)
 → blurhash from thumb (encode in a Web Worker, 4×3 components)
 → upload both to Storage (upsert:false) with progress
 → insert photos row { id, place_id, storage_path, thumb_path, width, height, bytes, blurhash, taken_at, position }
```

- Run up to 3 uploads concurrently, each with a per-file progress ring on its tile.
- If the row insert fails (e.g. `photo_limit_reached`), delete the uploaded objects as a compensating action.
- **Create flow:** photos can be added before the place exists. The client pre-generates the `place_id` (uuid v4) and passes it to `save_place`, so paths are final from the start.

## EXIF niceties
- If the place is new (draft) and the first photo has GPS more than 200 m from the draft pin, show a hint: "Photo was taken somewhere else. Move pin there?"
- If `status = visited` and no visit date is set yet, default the visit date to the earliest `taken_at`.

## UI
- Photo strip at the top of the drawer: 1 large tile plus up to 4 small ones. An "+ Add" tile is shown while there are fewer than 5. Mobile uses `accept="image/*"` with `multiple` (camera roll + camera).
- Drag to reorder (`@dnd-kit/sortable`) updates `position` in one batched update. The first photo becomes `places.cover_photo_id` automatically, unless the user sets the cover explicitly via "Set as cover".
- Tap a photo to open a full-screen lightbox with swipe and a delete action.
- Show the blurhash placeholder until the signed image loads.

## Deletion & cleanup
- Deleting a photo row deletes both storage objects. The client deletes them right after the row delete succeeds.
- Safety net: a daily `pg_cron` job calls Edge Function `storage-gc`. It lists objects under each user prefix that have no matching `photos` row and are older than 24 h, and deletes them. This also cleans up after cascade deletes when a place is deleted.

## Limits & errors

| Case | Behaviour |
|---|---|
| >5 selected | Take the first N that fit and toast "Max 5 photos per place" |
| Non-image / >25 MB | Reject with an inline error on the tile |
| HEIC decode failure | Error tile with "Try exporting as JPEG" |
| Upload network error | Tile shows retry. Other tiles continue |
| Storage quota (per user soft cap 1 GB) | Check `sum(bytes)` before upload and block with a message |

## Phase 2 hook
`photos.taken_at`, `width/height` (for aspect-aware bento cells) and the cover photo are what the recap generator uses (08).

## Acceptance criteria
- [ ] A 4 MB iPhone HEIC uploads as ≤400 KB WebP, plus a ≤40 KB thumb. The stored file has no GPS EXIF.
- [ ] User B cannot fetch user A's photo path, even with a guessed URL (signed URL generation fails under RLS).
- [ ] Reordering persists after reload, and the first photo shows as the cover in the drawer and in the list view.
- [ ] Deleting a place leaves zero orphaned objects after the GC run.
