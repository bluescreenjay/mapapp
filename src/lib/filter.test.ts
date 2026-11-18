import { describe, expect, it } from "vitest";
import { applyFilter, EMPTY_FILTER, filterToParams, FilterState, paramsToFilter, weekRange } from "./filter";
import type { Place, Tag } from "./types";

const tags: Tag[] = [
  { id: "t-coffee", name: "coffee", color: "#8A5A44", icon: "☕" },
  { id: "t-work", name: "work-friendly", color: "#7CC6F2", icon: "💻" },
  { id: "t-food", name: "food", color: "#FF5A36", icon: "🍜" },
];
const tagsById = new Map(tags.map((t) => [t.id, t]));

const mk = (o: Partial<Place> & { id: string }): Place => ({
  name: o.id, address: null, lat: 40.7, lng: -73.9, google_place_id: null, status: "visited", rating: null,
  note: null, primary_tag_id: null, cover_photo_id: null, created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z", tag_ids: [], visit_dates: [], photos: [], ...o,
});

const places = [
  mk({ id: "a", name: "Devoción", rating: 5, tag_ids: ["t-coffee", "t-work"], visit_dates: ["2026-11-10"], updated_at: "2026-11-10" }),
  mk({ id: "b", name: "Sey", rating: 4, tag_ids: ["t-coffee"], visit_dates: ["2026-11-11", "2026-10-01"], updated_at: "2026-11-11" }),
  mk({ id: "c", name: "Russ & Daughters", rating: 3, tag_ids: ["t-food"], note: "everything bagel", visit_dates: ["2026-09-01"] }),
  mk({ id: "d", name: "Attaboy", status: "want_to_go", tag_ids: [], lat: 51.5, lng: -0.1 }),
];

const ids = (f: Partial<FilterState>, bounds?: [number, number, number, number]) =>
  applyFilter(places, { ...EMPTY_FILTER, ...f }, { tagsById, bounds }).map((p) => p.id);

describe("applyFilter", () => {
  it("returns everything with the empty filter", () => {
    expect(ids({}).sort()).toEqual(["a", "b", "c", "d"]);
  });
  it("filters by status", () => {
    expect(ids({ status: "want_to_go" })).toEqual(["d"]);
    expect(ids({ status: "visited" })).not.toContain("d");
  });
  it("tags: any vs all", () => {
    expect(ids({ tags: ["t-coffee", "t-work"], tagMode: "any" }).sort()).toEqual(["a", "b"]);
    expect(ids({ tags: ["t-coffee", "t-work"], tagMode: "all" })).toEqual(["a"]);
  });
  it("minRating excludes unrated unless asked", () => {
    expect(ids({ minRating: 4 }).sort()).toEqual(["a", "b"]);
    expect(ids({ minRating: 4, unrated: true }).sort()).toEqual(["a", "b", "d"]);
  });
  it("date range matches any visit in range", () => {
    expect(ids({ visitedFrom: "2026-10-01", visitedTo: "2026-10-31" })).toEqual(["b"]);
    expect(ids({ visitedFrom: "2026-11-01" }).sort()).toEqual(["a", "b"]);
  });
  it("text search covers name, note and tag names; '#' is ignored", () => {
    expect(ids({ q: "bagel" })).toEqual(["c"]);
    expect(ids({ q: "#coffee" }).sort()).toEqual(["a", "b"]);
    expect(ids({ q: "devo" })).toEqual(["a"]);
  });
  it("combines filters with AND", () => {
    expect(ids({ tags: ["t-coffee"], minRating: 5, status: "visited" })).toEqual(["a"]);
  });
  it("bounds", () => {
    expect(ids({}, [-1, 51, 1, 52])).toEqual(["d"]);
  });
  it("sorts", () => {
    expect(ids({ sort: "rating" }).slice(0, 3)).toEqual(["a", "b", "c"]);
    expect(ids({ sort: "visited" })[0]).toBe("b");
    expect(ids({ sort: "name" })[0]).toBe("d");
  });
});

describe("URL round-trip", () => {
  it("serialises and parses", () => {
    const f: FilterState = { ...EMPTY_FILTER, tags: ["x", "y"], tagMode: "all", status: "visited", minRating: 4, sort: "rating" };
    expect(paramsToFilter(filterToParams(f))).toEqual(f);
  });
  it("defaults are not written", () => {
    expect(filterToParams(EMPTY_FILTER).toString()).toBe("");
  });
  it("ignores junk", () => {
    expect(paramsToFilter(new URLSearchParams("r=99&status=nope"))).toEqual(EMPTY_FILTER);
  });
});

describe("weekRange", () => {
  it("monday start", () => {
    expect(weekRange(new Date(2026, 10, 13), 1)).toEqual(["2026-11-09", "2026-11-15"]); // Fri 13 Nov 2026
  });
  it("sunday start", () => {
    expect(weekRange(new Date(2026, 10, 13), 0)).toEqual(["2026-11-08", "2026-11-14"]);
  });
});
