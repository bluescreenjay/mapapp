"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "./supabase/client";
import { PHOTO_BUCKET } from "./supabase/env";
import type { Photo } from "./types";

export const MAX_PHOTOS = 5;
const MAX_INPUT_BYTES = 25 * 1024 * 1024;

// ───── signed URL cache ─────
const urlCache = new Map<string, { url: string; exp: number }>();
const TTL = 3600;

export async function signedUrls(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now();
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const p of paths) {
    const c = urlCache.get(p);
    if (c && c.exp > now + 60_000) out[p] = c.url;
    else missing.push(p);
  }
  if (missing.length) {
    const { data } = await supabaseBrowser().storage.from(PHOTO_BUCKET).createSignedUrls(missing, TTL);
    for (const d of data ?? []) {
      if (d.signedUrl && d.path) {
        urlCache.set(d.path, { url: d.signedUrl, exp: now + TTL * 1000 });
        out[d.path] = d.signedUrl;
      }
    }
  }
  return out;
}

export function usePhotoUrls(paths: string[]): Record<string, string> {
  const key = paths.join("|");
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!key) return;
    let live = true;
    signedUrls(key.split("|")).then((u) => live && setUrls(u));
    return () => {
      live = false;
    };
  }, [key]);
  return urls;
}

// ───── upload pipeline (specs/05) ─────

async function compress(file: File, maxSide: number, quality: number): Promise<{ blob: Blob; width: number; height: number }> {
  const { default: imageCompression } = await import("browser-image-compression");
  const out = await imageCompression(file, {
    maxWidthOrHeight: maxSide,
    fileType: "image/webp",
    initialQuality: quality,
    maxSizeMB: maxSide > 1000 ? 0.4 : 0.05,
    useWebWorker: true,
  });
  const bmp = await createImageBitmap(out);
  const dims = { width: bmp.width, height: bmp.height };
  bmp.close();
  return { blob: out, ...dims };
}

async function readTakenAt(file: File): Promise<string | null> {
  try {
    const exifr = (await import("exifr")).default;
    const meta = await exifr.parse(file, ["DateTimeOriginal", "CreateDate"]);
    const d: Date | undefined = meta?.DateTimeOriginal ?? meta?.CreateDate;
    return d instanceof Date && !isNaN(+d) ? d.toISOString() : null;
  } catch {
    return null;
  }
}

export async function uploadPhoto(userId: string, placeId: string, file: File, position: number): Promise<Photo> {
  if (!file.type.startsWith("image/") && !/\.(heic|heif)$/i.test(file.name)) throw new Error("That's not an image.");
  if (file.size > MAX_INPUT_BYTES) throw new Error("Over 25 MB — try a smaller one.");

  // iOS hands over JPEG from the picker; raw HEIC elsewhere fails to decode and surfaces as an error tile.
  const [takenAt, full, thumb] = await Promise.all([
    readTakenAt(file),
    compress(file, 1600, 0.8),
    compress(file, 400, 0.7),
  ]).catch((e) => {
    if (/heic|heif/i.test(file.type || file.name)) throw new Error("Couldn't read that HEIC — try exporting as JPEG.");
    throw e;
  });

  const id = crypto.randomUUID();
  const storage_path = `${userId}/${placeId}/${id}.webp`;
  const thumb_path = `${userId}/${placeId}/${id}_t.webp`;
  const bucket = supabaseBrowser().storage.from(PHOTO_BUCKET);

  const up = await Promise.all([
    bucket.upload(storage_path, full.blob, { contentType: "image/webp", upsert: false }),
    bucket.upload(thumb_path, thumb.blob, { contentType: "image/webp", upsert: false }),
  ]);
  const upErr = up.find((r) => r.error)?.error;
  if (upErr) {
    await bucket.remove([storage_path, thumb_path]);
    throw upErr;
  }

  const row = {
    id, place_id: placeId, storage_path, thumb_path,
    width: full.width, height: full.height, bytes: full.blob.size, taken_at: takenAt, position,
  };
  const { error } = await supabaseBrowser().from("photos").insert(row);
  if (error) {
    await bucket.remove([storage_path, thumb_path]);
    throw new Error(error.message.includes("photo_limit_reached") ? "Five's plenty." : error.message);
  }
  return row;
}

export async function deletePhoto(photo: Photo) {
  const { error } = await supabaseBrowser().from("photos").delete().eq("id", photo.id);
  if (error) throw error;
  await supabaseBrowser().storage.from(PHOTO_BUCKET).remove([photo.storage_path, photo.thumb_path]);
}

export async function reorderPhotos(placeId: string, ordered: Photo[]) {
  const sb = supabaseBrowser();
  await Promise.all(ordered.map((p, i) => sb.from("photos").update({ position: i }).eq("id", p.id)));
  await sb.from("places").update({ cover_photo_id: ordered[0]?.id ?? null }).eq("id", placeId);
}

/** Stable ±2° tilt seeded by id, for polaroid frames. */
export function tiltFor(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return ((Math.abs(h) % 41) - 20) / 10;
}
