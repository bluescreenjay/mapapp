import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { applyFilter, FilterState } from "./filter";
import { PHOTO_BUCKET } from "./supabase/env";
import { supabaseAdmin } from "./supabase/server";
import { normalizePlace, PLACE_SELECT, type Place, type Profile, type ShareLink, type Tag } from "./types";

export async function loadUserData(sb: SupabaseClient, userId?: string) {
  let places = sb.from("places").select(PLACE_SELECT);
  let tags = sb.from("tags").select("id,name,color,icon");
  let profile = sb.from("profiles").select("id,rating_style,week_starts_on,home_city,enrichment_enabled");
  if (userId) {
    // service-role reads must be scoped explicitly (RLS is bypassed)
    places = places.eq("user_id", userId);
    tags = tags.eq("user_id", userId);
    profile = profile.eq("id", userId);
  }
  const [p, t, pr] = await Promise.all([places, tags, profile.maybeSingle()]);
  if (p.error) throw p.error;
  if (t.error) throw t.error;
  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    places: (p.data as any[]).map(normalizePlace) as Place[],
    tags: t.data as Tag[],
    profile: (pr.data as Profile | null) ?? null,
  };
}

export async function signPhotoUrls(sb: SupabaseClient, paths: string[], ttl: number): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!paths.length) return out;
  const { data } = await sb.storage.from(PHOTO_BUCKET).createSignedUrls(paths, ttl);
  data?.forEach((d) => d.path && d.signedUrl && out.set(d.path, d.signedUrl));
  return out;
}

export interface SharedView {
  link: Pick<ShareLink, "title" | "include_notes" | "include_photos" | "created_at">;
  places: Place[];
  tags: Tag[];
  ratingStyle: Profile["rating_style"];
}

/**
 * Validates a share token and returns ONLY what the link exposes (specs/07).
 * Notes and photos are stripped server-side, so they never reach the client payload.
 */
export async function loadShare(token: string, opts: { countView?: boolean } = {}): Promise<
  (SharedView & { userId: string; linkId: string }) | null
> {
  if (!/^[0-9A-Za-z]{20,64}$/.test(token)) return null;
  const admin = supabaseAdmin();
  const { data: link } = await admin
    .from("share_links")
    .select("id,user_id,title,filter,include_notes,include_photos,expires_at,revoked_at,view_count,created_at")
    .eq("token", token)
    .maybeSingle();
  if (!link || link.revoked_at || (link.expires_at && new Date(link.expires_at) < new Date())) return null;

  const { places, tags, profile } = await loadUserData(admin, link.user_id);
  const parsed = FilterState.safeParse(link.filter ?? {});
  const filter = parsed.success ? parsed.data : FilterState.parse({});
  const tagsById = new Map(tags.map((t) => [t.id, t]));
  const visible = applyFilter(places, filter, { tagsById }).map((p) => ({
    ...p,
    note: link.include_notes ? p.note : null,
    photos: link.include_photos ? p.photos : [],
    google_place_id: p.google_place_id,
  }));
  const usedTagIds = new Set(visible.flatMap((p) => p.tag_ids));

  if (opts.countView) {
    await admin.from("share_links").update({ view_count: (link.view_count ?? 0) + 1 }).eq("id", link.id);
  }

  return {
    userId: link.user_id,
    linkId: link.id,
    link: {
      title: link.title,
      include_notes: link.include_notes,
      include_photos: link.include_photos,
      created_at: link.created_at,
    },
    places: visible,
    tags: tags.filter((t) => usedTagIds.has(t.id)),
    ratingStyle: profile?.rating_style ?? "stars",
  };
}
