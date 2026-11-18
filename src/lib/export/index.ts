import Papa from "papaparse";
import { primaryTag, ratingLabel, TIER_LABELS, type Place, type RatingStyle, type Tag } from "../types";

export type ExportFormat = "md" | "csv" | "json" | "geojson";

export interface ExportOptions {
  title: string;
  includeNotes: boolean;
  ratingStyle: RatingStyle;
  groupBy: "none" | "tag" | "status";
  exportedAt?: Date;
  /** filter used, echoed into JSON */
  filter?: unknown;
}

export interface ExportPlace {
  id: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  status: "visited" | "want_to_go";
  rating: number | null;
  rating_label: string;
  tags: string[];
  primary_tag: string | null;
  primary_tag_icon: string | null;
  visits: string[];
  note: string | null;
  google_place_id: string | null;
  google_maps_url: string;
  photo_urls: string[];
}

export function mapsUrl(p: { lat: number; lng: number; google_place_id: string | null }): string {
  const u = new URL("https://www.google.com/maps/search/");
  u.searchParams.set("api", "1");
  u.searchParams.set("query", `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`);
  if (p.google_place_id) u.searchParams.set("query_place_id", p.google_place_id);
  return u.toString();
}

export function toExportPlaces(
  places: Place[],
  tagsById: Map<string, Tag>,
  opts: { includeNotes: boolean; photoUrl?: (path: string) => string | undefined },
): ExportPlace[] {
  return places.map((p) => {
    const pt = primaryTag(p, tagsById);
    return {
      id: p.id,
      name: p.name,
      address: p.address,
      lat: p.lat,
      lng: p.lng,
      status: p.status,
      rating: p.rating,
      rating_label: p.rating ? TIER_LABELS[p.rating] : "",
      tags: p.tag_ids.map((id) => tagsById.get(id)?.name).filter((n): n is string => !!n),
      primary_tag: pt?.name ?? null,
      primary_tag_icon: pt?.icon ?? null,
      visits: p.visit_dates,
      note: opts.includeNotes ? p.note : null,
      google_place_id: p.google_place_id,
      google_maps_url: mapsUrl(p),
      photo_urls: opts.photoUrl
        ? p.photos.map((ph) => opts.photoUrl!(ph.storage_path)).filter((u): u is string => !!u)
        : [],
    };
  });
}

const fmtDate = (iso: string) =>
  new Date(iso + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function mdPlace(p: ExportPlace, o: ExportOptions): string {
  const rating = p.rating ? " " + ratingLabel(p.rating, o.ratingStyle) : "";
  const lines = [`### ${p.name}${rating}`];
  lines.push(`📍 ${p.address ? p.address + " · " : ""}[Map](${p.google_maps_url})`);
  const meta: string[] = [];
  if (p.tags.length) meta.push("🏷 " + p.tags.map((t) => `#${t}`).join(" "));
  meta.push(
    p.status === "visited"
      ? `✅ Visited ${p.visits[0] ? fmtDate(p.visits[0]) : ""}${p.visits.length > 1 ? ` (${p.visits.length}×)` : ""}`.trim()
      : "🔖 Want to go",
  );
  lines.push(meta.join(" · "));
  if (p.note) lines.push(`> ${p.note.replace(/\n/g, "\n> ")}`);
  if (p.photo_urls.length) lines.push(p.photo_urls.map((u, i) => `[photo ${i + 1}](${u})`).join(" · "));
  return lines.join("\n");
}

export function toMarkdown(places: ExportPlace[], o: ExportOptions): string {
  const at = (o.exportedAt ?? new Date()).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const head = `# ${o.title}\n_Exported ${at} · ${places.length} place${places.length === 1 ? "" : "s"}_\n`;
  if (o.groupBy === "none") return head + "\n" + places.map((p) => mdPlace(p, o)).join("\n\n") + "\n";

  const groups = new Map<string, ExportPlace[]>();
  for (const p of places) {
    const key =
      o.groupBy === "tag"
        ? p.primary_tag ? `${p.primary_tag_icon ? p.primary_tag_icon + " " : ""}${p.primary_tag}` : "untagged"
        : p.status === "visited" ? "Been there" : "On the list";
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const body = [...groups.entries()]
    .map(([k, ps]) => `## ${k}\n\n` + ps.map((p) => mdPlace(p, o)).join("\n\n"))
    .join("\n\n");
  return head + "\n" + body + "\n";
}

export const CSV_COLUMNS = [
  "id", "name", "address", "lat", "lng", "status", "rating", "rating_label", "tags", "primary_tag",
  "last_visited_on", "visit_count", "note", "google_place_id", "google_maps_url", "photo_urls",
] as const;

export function toCsv(places: ExportPlace[]): string {
  const rows = places.map((p) => ({
    id: p.id,
    name: p.name,
    address: p.address ?? "",
    lat: p.lat,
    lng: p.lng,
    status: p.status,
    rating: p.rating ?? "",
    rating_label: p.rating_label,
    tags: p.tags.join(";"),
    primary_tag: p.primary_tag ?? "",
    last_visited_on: p.visits[0] ?? "",
    visit_count: p.visits.length,
    note: p.note ?? "",
    google_place_id: p.google_place_id ?? "",
    google_maps_url: p.google_maps_url,
    photo_urls: p.photo_urls.join("|"),
  }));
  return "﻿" + Papa.unparse({ fields: [...CSV_COLUMNS], data: rows.map((r) => CSV_COLUMNS.map((c) => r[c])) });
}

export function toJson(places: ExportPlace[], o: ExportOptions): string {
  return JSON.stringify(
    {
      schema: "spotted.places/v1",
      exported_at: (o.exportedAt ?? new Date()).toISOString(),
      filter: o.filter ?? {},
      places: places.map(({ primary_tag_icon: _i, rating_label: _r, ...p }) => p),
    },
    null,
    2,
  );
}

export function toGeoJson(places: ExportPlace[]): string {
  return JSON.stringify(
    {
      type: "FeatureCollection",
      features: places.map(({ lat, lng, photo_urls: _p, primary_tag_icon: _i, ...props }) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [lng, lat] },
        properties: { ...props, tags: props.tags.join(", "), visits: props.visits.join(", ") },
      })),
    },
    null,
    2,
  );
}

export const FORMAT_META: Record<ExportFormat, { ext: string; mime: string; label: string }> = {
  md: { ext: "md", mime: "text/markdown; charset=utf-8", label: "Markdown" },
  csv: { ext: "csv", mime: "text/csv; charset=utf-8", label: "CSV" },
  json: { ext: "json", mime: "application/json", label: "JSON" },
  geojson: { ext: "geojson", mime: "application/geo+json", label: "GeoJSON" },
};

export function render(format: ExportFormat, places: ExportPlace[], o: ExportOptions): string {
  switch (format) {
    case "md": return toMarkdown(places, o);
    case "csv": return toCsv(places);
    case "json": return toJson(places, o);
    case "geojson": return toGeoJson(places);
  }
}

export function filterTitle(f: { tags?: string[]; minRating?: number; status?: string }, tagsById: Map<string, Tag>): string {
  const bits: string[] = [];
  if (f.tags?.length) bits.push(f.tags.map((id) => `#${tagsById.get(id)?.name ?? "?"}`).join(", "));
  if (f.minRating) bits.push(`★${f.minRating}+`);
  if (f.status === "visited") bits.push("been there");
  if (f.status === "want_to_go") bits.push("on the list");
  return bits.length ? `My places — ${bits.join(" · ")}` : "My places";
}

