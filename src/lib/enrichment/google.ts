import "server-only";
import type { HoursPeriod } from "./hours";
import { type GoogleCandidate, priceLevelToNum } from "./match";

/** Google Places API (New). Key: GOOGLE_PLACES_API_KEY. Field masks keep calls in the cheaper SKUs. */

export const googleConfigured = () => !!process.env.GOOGLE_PLACES_API_KEY;

const headers = (fieldMask: string) => ({
  "Content-Type": "application/json",
  "X-Goog-Api-Key": process.env.GOOGLE_PLACES_API_KEY!,
  "X-Goog-FieldMask": fieldMask,
});

interface GPlace {
  id: string;
  displayName?: { text: string };
  location?: { latitude: number; longitude: number };
  types?: string[];
  businessStatus?: string;
  rating?: number;
  userRatingCount?: number;
  priceLevel?: string;
  regularOpeningHours?: { periods?: HoursPeriod[] };
  utcOffsetMinutes?: number;
  websiteUri?: string;
  primaryType?: string;
  googleMapsUri?: string;
}

const toCandidate = (p: GPlace): GoogleCandidate => ({
  id: p.id,
  name: p.displayName?.text ?? "",
  lat: p.location?.latitude ?? 0,
  lng: p.location?.longitude ?? 0,
  types: p.types,
  businessStatus: p.businessStatus,
});

async function call<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`google_${res.status}: ${body.slice(0, 200)}`);
  }
  return res.json() as Promise<T>;
}

export async function textSearch(name: string, lat: number, lng: number): Promise<GoogleCandidate[]> {
  const json = await call<{ places?: GPlace[] }>("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: headers("places.id,places.displayName,places.location,places.types,places.businessStatus"),
    body: JSON.stringify({
      textQuery: name,
      maxResultCount: 5,
      locationBias: { circle: { center: { latitude: lat, longitude: lng }, radius: 150 } },
    }),
  });
  return (json.places ?? []).map(toCandidate);
}

export interface PlaceDetails {
  candidate: GoogleCandidate;
  signals: {
    rating: number | null;
    rating_count: number | null;
    price_level: number | null;
    business_status: string | null;
    opening_hours: HoursPeriod[] | null;
    utc_offset_min: number | null;
    website_uri: string | null;
    primary_type: string | null;
    google_maps_uri: string | null;
  };
}

export async function placeDetails(placeId: string): Promise<PlaceDetails> {
  const p = await call<GPlace>(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
    headers: headers(
      "id,displayName,location,types,businessStatus,rating,userRatingCount,priceLevel," +
        "regularOpeningHours,utcOffsetMinutes,websiteUri,primaryType,googleMapsUri",
    ),
  });
  return {
    candidate: toCandidate(p),
    signals: {
      rating: p.rating ?? null,
      rating_count: p.userRatingCount ?? null,
      price_level: priceLevelToNum(p.priceLevel),
      business_status: p.businessStatus ?? null,
      opening_hours: p.regularOpeningHours?.periods ?? null,
      utc_offset_min: p.utcOffsetMinutes ?? null,
      website_uri: p.websiteUri ?? null,
      primary_type: p.primaryType ?? null,
      google_maps_uri: p.googleMapsUri ?? null,
    },
  };
}
