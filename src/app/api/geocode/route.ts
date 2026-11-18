import { NextResponse, type NextRequest } from "next/server";

/**
 * Geocoding proxy (specs/03). Uses Photon (OSM, no key) by default.
 * Swap in MapTiler/Google here without touching the client.
 */
export interface GeoResult {
  id: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  category: string | null;
}

const PHOTON = "https://photon.komoot.io";
const UA = "Spotted/0.1 (personal place journal)";

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: Record<string, string | undefined>;
}

function normalize(f: PhotonFeature): GeoResult {
  const p = f.properties;
  const street = [p.housenumber, p.street].filter(Boolean).join(" ");
  const name = p.name ?? (street || p.city || p.county || "Dropped pin");
  const addressParts = [street !== name ? street : null, p.district ?? p.locality, p.city, p.state, p.country]
    .filter((x, i, arr) => x && arr.indexOf(x) === i && x !== name);
  return {
    id: `${p.osm_type}${p.osm_id}`,
    name: name!,
    address: addressParts.length ? addressParts.join(", ") : null,
    lat: f.geometry.coordinates[1],
    lng: f.geometry.coordinates[0],
    category: p.osm_value && p.osm_value !== "yes" ? p.osm_value.replace(/_/g, " ") : null,
  };
}

// minimal per-instance rate limit: 60 req / min / client
const hits = new Map<string, number[]>();
function limited(key: string): boolean {
  const now = Date.now();
  const arr = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  arr.push(now);
  hits.set(key, arr);
  return arr.length > 60;
}

export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0] ?? "local";
  if (limited(ip)) return NextResponse.json({ error: "slow down" }, { status: 429 });

  const sp = req.nextUrl.searchParams;
  const reverse = sp.get("reverse");
  let url: string;

  if (reverse) {
    const [lng, lat] = reverse.split(",").map(Number);
    if (!isFinite(lat) || !isFinite(lng)) return NextResponse.json({ error: "bad coords" }, { status: 400 });
    url = `${PHOTON}/reverse?lat=${lat}&lon=${lng}&limit=1&lang=en`;
  } else {
    const q = sp.get("q")?.trim();
    if (!q || q.length < 2) return NextResponse.json({ results: [] });
    const lat = Number(sp.get("lat"));
    const lng = Number(sp.get("lng"));
    url = `${PHOTON}/api/?q=${encodeURIComponent(q.slice(0, 120))}&limit=8&lang=en`;
    if (isFinite(lat) && isFinite(lng) && sp.get("lat")) url += `&lat=${lat}&lon=${lng}&zoom=12&location_bias_scale=0.3`;
  }

  try {
    const res = await fetch(url, { headers: { "User-Agent": UA }, next: { revalidate: 3600 } });
    if (!res.ok) throw new Error(String(res.status));
    const json = (await res.json()) as { features: PhotonFeature[] };
    const results = json.features.map(normalize);
    return NextResponse.json({ results });
  } catch {
    return NextResponse.json({ results: [], error: "geocoder unavailable" }, { status: 502 });
  }
}
