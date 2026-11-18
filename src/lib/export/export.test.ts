import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import type { Place, Tag } from "../types";
import { CSV_COLUMNS, mapsUrl, toCsv, toExportPlaces, toGeoJson, toJson, toMarkdown, type ExportOptions } from "./index";

const tags: Tag[] = [
  { id: "t1", name: "coffee", color: "#8A5A44", icon: "☕" },
  { id: "t2", name: "hidden-gem", color: "#7FE0C2", icon: "💎" },
];
const tagsById = new Map(tags.map((t) => [t.id, t]));
const base: Place = {
  id: "p1", name: "Café Été, \"best\"", address: "1 Rue, Paris", lat: 48.8566, lng: 2.3522, google_place_id: "ChIJ123",
  status: "visited", rating: 5, note: "Line one\nline two, with comma", primary_tag_id: "t1", cover_photo_id: null,
  created_at: "", updated_at: "", tag_ids: ["t1", "t2"], visit_dates: ["2026-11-02", "2026-10-01"], photos: [],
};
const wtg: Place = { ...base, id: "p2", name: "漢字 Bar", status: "want_to_go", rating: null, note: null, tag_ids: [], primary_tag_id: null, visit_dates: [], google_place_id: null };

const opts: ExportOptions = { title: "My places", includeNotes: true, ratingStyle: "stars", groupBy: "none", exportedAt: new Date("2026-11-13T12:00:00Z") };
const rows = toExportPlaces([base, wtg], tagsById, { includeNotes: true });

describe("exports", () => {
  it("maps url uses place id when present", () => {
    expect(mapsUrl(base)).toContain("query_place_id=ChIJ123");
    expect(mapsUrl(wtg)).not.toContain("query_place_id");
  });

  it("markdown", () => {
    const md = toMarkdown(rows, opts);
    expect(md).toContain("# My places");
    expect(md).toContain("_Exported 13 Nov 2026 · 2 places_");
    expect(md).toContain("### Café Été, \"best\" ★★★★★");
    expect(md).toContain("🏷 #coffee #hidden-gem · ✅ Visited 2 Nov 2026 (2×)");
    expect(md).toContain("> Line one\n> line two, with comma");
    expect(md).toContain("🔖 Want to go");
  });

  it("markdown groups by tag and uses tier labels", () => {
    const md = toMarkdown(rows, { ...opts, groupBy: "tag", ratingStyle: "tiers" });
    expect(md).toContain("## ☕ coffee");
    expect(md).toContain("## untagged");
    expect(md).toContain("Obsessed");
  });

  it("csv round-trips through a parser", () => {
    const csv = toCsv(rows);
    expect(csv.startsWith("﻿")).toBe(true);
    const parsed = Papa.parse<string[]>(csv.slice(1)).data;
    expect(parsed[0]).toEqual([...CSV_COLUMNS]);
    const r = Object.fromEntries(CSV_COLUMNS.map((c, i) => [c, parsed[1][i]]));
    expect(r.name).toBe(base.name);
    expect(r.note).toBe(base.note);
    expect(r.tags).toBe("coffee;hidden-gem");
    expect(r.visit_count).toBe("2");
    expect(parsed[2][1]).toBe("漢字 Bar");
  });

  it("notes can be excluded", () => {
    const r = toExportPlaces([base], tagsById, { includeNotes: false });
    expect(toCsv(r)).not.toContain("Line one");
    expect(toMarkdown(r, opts)).not.toContain("Line one");
  });

  it("json is versioned", () => {
    const j = JSON.parse(toJson(rows, opts));
    expect(j.schema).toBe("spotted.places/v1");
    expect(j.places).toHaveLength(2);
    expect(j.places[0].tags).toEqual(["coffee", "hidden-gem"]);
    expect(j.places[0].visits).toEqual(["2026-11-02", "2026-10-01"]);
  });

  it("geojson has lng,lat order", () => {
    const g = JSON.parse(toGeoJson(rows));
    expect(g.features[0].geometry.coordinates).toEqual([2.3522, 48.8566]);
    expect(g.features[0].properties.name).toBe(base.name);
  });
});
