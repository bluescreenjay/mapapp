"use client";
import { z } from "zod";
import { supabaseBrowser } from "./supabase/client";
import { PHOTO_BUCKET } from "./supabase/env";
import { normalizePlace, PLACE_SELECT, type EnrichmentView, type Place, type Profile, type ShareLink, type Status, type Tag } from "./types";

const sb = () => supabaseBrowser();

export const PlaceInput = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1, "Give it a name").max(200),
  address: z.string().max(300).nullable(),
  lat: z.number().gte(-90).lte(90),
  lng: z.number().gte(-180).lte(180),
  google_place_id: z.string().nullable().optional(),
  geocoder_ref: z.string().nullable().optional(),
  status: z.enum(["want_to_go", "visited"]),
  visited_on: z.string().nullable(),
  rating: z.number().int().min(1).max(5).nullable(),
  note: z.string().max(500).nullable(),
  tag_names: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/, "Tags: lowercase letters, numbers, dashes")).max(10),
  primary_tag: z.string().nullable(),
});
export type PlaceInput = z.infer<typeof PlaceInput>;

export async function loadAll(): Promise<{ places: Place[]; tags: Tag[]; profile: Profile | null }> {
  const [places, tags, profile] = await Promise.all([
    sb().from("places").select(PLACE_SELECT).order("updated_at", { ascending: false }),
    sb().from("tags").select("id,name,color,icon").order("name"),
    sb().from("profiles").select("id,rating_style,week_starts_on,home_city,enrichment_enabled").maybeSingle(),
  ]);
  if (places.error) throw places.error;
  if (tags.error) throw tags.error;
  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    places: (places.data as any[]).map(normalizePlace),
    tags: tags.data as Tag[],
    profile: (profile.data as Profile) ?? null,
  };
}

export async function fetchPlace(id: string): Promise<Place> {
  const { data, error } = await sb().from("places").select(PLACE_SELECT).eq("id", id).single();
  if (error) throw error;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return normalizePlace(data as any);
}

export async function fetchTags(): Promise<Tag[]> {
  const { data, error } = await sb().from("tags").select("id,name,color,icon").order("name");
  if (error) throw error;
  return data as Tag[];
}

export async function savePlace(input: PlaceInput): Promise<{ place: Place; tags: Tag[] }> {
  const payload = PlaceInput.parse(input);
  const { error } = await sb().rpc("save_place", { payload });
  if (error) {
    if (error.code === "23505") throw new Error("You've already saved this place.");
    if (error.message === "rating_requires_visit") throw new Error("Log a visit before rating it.");
    throw error;
  }
  kickEnrichment();
  const [place, tags] = await Promise.all([fetchPlace(payload.id), fetchTags()]);
  return { place, tags };
}

export async function setStatus(id: string, status: Status) {
  const { error } = await sb().from("places").update({ status }).eq("id", id);
  if (error) throw error;
}

export async function addVisit(placeId: string, date: string) {
  const { error } = await sb().from("visits").insert({ place_id: placeId, visited_on: date });
  if (error && error.code !== "23505") throw error;
}

export async function deleteVisit(placeId: string, date: string) {
  const { error } = await sb().from("visits").delete().eq("place_id", placeId).eq("visited_on", date);
  if (error) throw error;
}

export async function deletePlace(place: Place) {
  const paths = place.photos.flatMap((p) => [p.storage_path, p.thumb_path]);
  const { error } = await sb().from("places").delete().eq("id", place.id);
  if (error) throw error;
  if (paths.length) await sb().storage.from(PHOTO_BUCKET).remove(paths);
}

export async function updateTag(id: string, patch: Partial<Pick<Tag, "name" | "color" | "icon">>) {
  const { error } = await sb().from("tags").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteTag(id: string) {
  const { error } = await sb().from("tags").delete().eq("id", id);
  if (error) throw error;
}

export async function updateProfile(patch: Partial<Pick<Profile, "rating_style" | "week_starts_on" | "home_city" | "enrichment_enabled">>) {
  const { data: u } = await sb().auth.getUser();
  if (!u.user) throw new Error("not signed in");
  const { error } = await sb().from("profiles").update(patch).eq("id", u.user.id);
  if (error) throw error;
}

// ───── enrichment (specs/11) ─────

/** Ask the server to advance this user's due lookups. Fire-and-forget; failures are harmless. */
export function kickEnrichment(): Promise<void> {
  return fetch("/api/enrich/run", { method: "POST" }).then(() => undefined, () => undefined);
}

export async function fetchEnrichment(placeId: string): Promise<EnrichmentView> {
  const [job, place] = await Promise.all([
    sb().from("enrichment_jobs").select("stage,last_error,updated_at").eq("place_id", placeId).maybeSingle(),
    sb().from("places").select("external_place_id").eq("id", placeId).single(),
  ]);
  const ext = (place.data?.external_place_id as string | null) ?? null;
  if (!ext) return { external_place_id: null, job: job.data ?? null, enrichment: null, signals: null };
  const [enr, sig] = await Promise.all([
    sb().from("place_enrichments")
      .select("summary,what_to_order,tips,vibe_tags,category,price_hint,sources,enriched_at")
      .eq("external_place_id", ext).maybeSingle(),
    sb().from("place_signals")
      .select("rating,rating_count,price_level,business_status,opening_hours,utc_offset_min,website_uri,google_maps_uri,fetched_at")
      .eq("external_place_id", ext).maybeSingle(),
  ]);
  return { external_place_id: ext, job: job.data ?? null, enrichment: enr.data ?? null, signals: sig.data ?? null };
}

export async function requestEnrichmentRefresh(placeId: string): Promise<"queued" | "rate_limited" | "disabled"> {
  const { data, error } = await sb().rpc("request_enrichment_refresh", { p_place_id: placeId });
  if (error) throw error;
  if (data === "queued") void kickEnrichment();
  return data;
}

export async function setPlaceEnrich(placeId: string, enrich: boolean) {
  const { error } = await sb().from("places").update({ enrich }).eq("id", placeId);
  if (error) throw error;
  if (enrich) void kickEnrichment();
}

/** Add one tag (e.g. an accepted vibe suggestion) without re-saving the whole place. */
export async function addTagToPlace(place: Place, name: string) {
  if (place.tag_ids.length >= 10) throw new Error("Ten tags max. Be decisive.");
  const { data: tag, error } = await sb()
    .from("tags")
    .upsert({ name }, { onConflict: "user_id,name", ignoreDuplicates: false })
    .select("id")
    .single();
  if (error) throw error;
  const { error: linkErr } = await sb()
    .from("place_tags")
    .insert({ place_id: place.id, tag_id: tag.id, position: place.tag_ids.length });
  if (linkErr && linkErr.code !== "23505") throw linkErr;
  if (!place.primary_tag_id && place.tag_ids.length === 0) {
    await sb().from("places").update({ primary_tag_id: tag.id }).eq("id", place.id);
  }
}

// ───── share links ─────

function randomToken(): string {
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  const bytes = crypto.getRandomValues(new Uint8Array(22));
  return Array.from(bytes, (b) => alphabet[b % 62]).join("");
}

export async function createShareLink(input: {
  title: string;
  filter: unknown;
  include_notes: boolean;
  include_photos: boolean;
  expires_days: number | null;
}): Promise<ShareLink> {
  const { data, error } = await sb()
    .from("share_links")
    .insert({
      token: randomToken(),
      title: input.title,
      filter: input.filter,
      include_notes: input.include_notes,
      include_photos: input.include_photos,
      expires_at: input.expires_days ? new Date(Date.now() + input.expires_days * 864e5).toISOString() : null,
    })
    .select()
    .single();
  if (error) throw error;
  return data as ShareLink;
}

export async function listShareLinks(): Promise<ShareLink[]> {
  const { data, error } = await sb().from("share_links").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return data as ShareLink[];
}

export async function revokeShareLink(id: string) {
  const { error } = await sb().from("share_links").update({ revoked_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

export async function signOut() {
  await sb().auth.signOut();
  window.location.href = "/login";
}
