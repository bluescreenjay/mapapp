/** Pure helpers for resolving a saved place to a Google POI (specs/11 → resolve). */

const STOPWORDS = new Set(["the", "a", "an", "and", "&", "le", "la", "el", "il"]);

export function normalizeName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // strip diacritics (café → cafe)
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOPWORDS.has(w))
    .join(" ");
}

function trigrams(s: string): Set<string> {
  const out = new Set<string>();
  for (const word of s.split(" ").filter(Boolean)) {
    const padded = `  ${word} `; // same padding as pg_trgm
    for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3));
  }
  return out;
}

/** pg_trgm-style similarity on normalised names, 0..1. */
export function nameSimilarity(a: string, b: string): number {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = trigrams(na);
  const tb = trigrams(nb);
  let shared = 0;
  ta.forEach((t) => tb.has(t) && shared++);
  return shared / (ta.size + tb.size - shared);
}

export function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Google types that mean "this is an address, not a venue" — never research these. */
const RESIDENTIAL = new Set(["street_address", "premise", "subpremise", "route", "postal_code", "plus_code"]);
export const isResidential = (types: string[] | undefined) => !!types?.some((t) => RESIDENTIAL.has(t));

export interface GoogleCandidate {
  id: string;
  name: string;
  lat: number;
  lng: number;
  types?: string[];
  businessStatus?: string;
}

export const MATCH_MIN_SIMILARITY = 0.75;
export const MATCH_MAX_DISTANCE_M = 150;

/** Best candidate that clears both thresholds, or null. */
export function pickMatch(
  place: { name: string; lat: number; lng: number },
  candidates: GoogleCandidate[],
): { candidate: GoogleCandidate; similarity: number; distanceM: number } | null {
  let best: { candidate: GoogleCandidate; similarity: number; distanceM: number } | null = null;
  for (const c of candidates) {
    const similarity = nameSimilarity(place.name, c.name);
    const distanceM = haversineM(place, c);
    if (similarity < MATCH_MIN_SIMILARITY || distanceM > MATCH_MAX_DISTANCE_M) continue;
    if (!best || similarity > best.similarity || (similarity === best.similarity && distanceM < best.distanceM)) {
      best = { candidate: c, similarity, distanceM };
    }
  }
  return best;
}

const PRICE: Record<string, number> = {
  PRICE_LEVEL_FREE: 0,
  PRICE_LEVEL_INEXPENSIVE: 1,
  PRICE_LEVEL_MODERATE: 2,
  PRICE_LEVEL_EXPENSIVE: 3,
  PRICE_LEVEL_VERY_EXPENSIVE: 4,
};
export const priceLevelToNum = (p: string | undefined): number | null => (p && p in PRICE ? PRICE[p] : null);
