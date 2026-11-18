export const APP_NAME = "Spotted";

export type Status = "want_to_go" | "visited";
export type RatingStyle = "stars" | "tiers";

export interface Tag {
  id: string;
  name: string;
  color: string;
  icon: string | null;
}

export interface Photo {
  id: string;
  place_id: string;
  storage_path: string;
  thumb_path: string;
  width: number;
  height: number;
  position: number;
  taken_at: string | null;
}

export interface Place {
  id: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  google_place_id: string | null;
  status: Status;
  rating: number | null;
  note: string | null;
  primary_tag_id: string | null;
  cover_photo_id: string | null;
  /** specs/11: per-place opt-out of lookups; venue link set by the enrichment worker */
  enrich?: boolean;
  external_place_id?: string | null;
  created_at: string;
  updated_at: string;
  /** ordered; first is usually primary */
  tag_ids: string[];
  /** ISO dates, newest first */
  visit_dates: string[];
  /** ordered by position */
  photos: Photo[];
}

export interface Profile {
  id: string;
  rating_style: RatingStyle;
  week_starts_on: number;
  home_city: string | null;
  enrichment_enabled?: boolean;
}

export interface ShareLink {
  id: string;
  token: string;
  title: string | null;
  filter: unknown;
  include_notes: boolean;
  include_photos: boolean;
  expires_at: string | null;
  revoked_at: string | null;
  view_count: number;
  created_at: string;
}

/** A location chosen on the map that is not yet saved. */
export interface Draft {
  lat: number;
  lng: number;
  name: string;
  address: string | null;
  geocoder_ref?: string | null;
}

export const TIER_LABELS: Record<number, string> = {
  5: "Obsessed",
  4: "Would return",
  3: "Solid",
  2: "Meh",
  1: "Never again",
};

export const TAG_PALETTE = [
  "#FF5A36", "#FFB627", "#A8D672", "#4F7F52", "#7CC6F2", "#2F5BEA",
  "#B79CF2", "#FF8FC7", "#8A5A44", "#FBE38E", "#7FE0C2", "#1C1B19",
];

export const PLACE_SELECT =
  "id,name,address,lat,lng,google_place_id,status,rating,note,primary_tag_id,cover_photo_id,enrich,external_place_id,created_at,updated_at," +
  "place_tags(tag_id,position),visits(visited_on),photos!photos_place_id_fkey(id,place_id,storage_path,thumb_path,width,height,position,taken_at)";

interface RawPlace extends Omit<Place, "tag_ids" | "visit_dates" | "photos"> {
  place_tags: { tag_id: string; position: number }[] | null;
  visits: { visited_on: string }[] | null;
  photos: Photo[] | null;
}

export function normalizePlace(r: RawPlace): Place {
  const { place_tags, visits, photos, ...rest } = r;
  return {
    ...rest,
    tag_ids: [...(place_tags ?? [])].sort((a, b) => a.position - b.position).map((t) => t.tag_id),
    visit_dates: (visits ?? []).map((v) => v.visited_on).sort().reverse(),
    photos: [...(photos ?? [])].sort((a, b) => a.position - b.position),
  };
}

export function coverPhoto(p: Place): Photo | undefined {
  return p.photos.find((ph) => ph.id === p.cover_photo_id) ?? p.photos[0];
}

export function primaryTag(p: Place, tagsById: Map<string, Tag>): Tag | undefined {
  const id = p.primary_tag_id ?? p.tag_ids[0];
  return id ? tagsById.get(id) : undefined;
}

/**
 * A place can be rated only once it has been visited (specs/12, Part A).
 * `status === "visited"` on a place with no visits yet counts, because saving it writes the first visit.
 */
// ───── enrichment (specs/11) ─────

export type EnrichStage = "resolve" | "signals" | "research" | "done" | "skipped" | "failed";

export interface EnrichmentView {
  external_place_id: string | null;
  job: { stage: EnrichStage; last_error: string | null; updated_at: string } | null;
  enrichment: {
    summary: string | null;
    what_to_order: { item: string; note?: string }[];
    tips: string[];
    vibe_tags: string[];
    category: string | null;
    price_hint: number | null;
    sources: { url: string; title: string; publisher: string; quote: string; published_at: string | null }[];
    enriched_at: string;
  } | null;
  signals: {
    rating: number | null;
    rating_count: number | null;
    price_level: number | null;
    business_status: string | null;
    opening_hours: import("./enrichment/hours").HoursPeriod[] | null;
    utc_offset_min: number | null;
    website_uri: string | null;
    google_maps_uri: string | null;
    fetched_at: string;
  } | null;
}

export const isEnrichPending = (v: EnrichmentView | null) =>
  !!v?.job && ["resolve", "signals", "research"].includes(v.job.stage);

export function canRate(status: Status, visitCount: number): boolean {
  return visitCount > 0 || status === "visited";
}

export function ratingLabel(rating: number | null, style: RatingStyle): string {
  if (!rating) return "";
  return style === "tiers" ? TIER_LABELS[rating] : "★".repeat(rating) + "☆".repeat(5 - rating);
}
