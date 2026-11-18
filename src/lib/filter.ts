import { z } from "zod";
import type { Place, Tag } from "./types";

export const FilterState = z.object({
  q: z.string().max(100).optional(),
  tags: z.array(z.string()).optional(),
  tagMode: z.enum(["any", "all"]).default("any"),
  status: z.enum(["all", "visited", "want_to_go"]).default("all"),
  minRating: z.number().int().min(1).max(5).optional(),
  unrated: z.boolean().optional(),
  visitedFrom: z.string().optional(),
  visitedTo: z.string().optional(),
  sort: z.enum(["recent", "rating", "name", "visited"]).default("recent"),
});
export type FilterState = z.infer<typeof FilterState>;

export const EMPTY_FILTER: FilterState = FilterState.parse({});

export interface FilterContext {
  tagsById: Map<string, Tag>;
  /** [west, south, east, north] — when set, restrict to these bounds */
  bounds?: [number, number, number, number];
}

function haystack(p: Place, tagsById: Map<string, Tag>): string {
  const tagNames = p.tag_ids.map((id) => tagsById.get(id)?.name ?? "").join(" ");
  return `${p.name} ${p.address ?? ""} ${p.note ?? ""} ${tagNames}`.toLowerCase();
}

export function matches(p: Place, f: FilterState, ctx: FilterContext): boolean {
  if (f.status !== "all" && p.status !== f.status) return false;

  if (f.minRating) {
    if (p.rating == null) {
      if (!f.unrated) return false;
    } else if (p.rating < f.minRating) return false;
  }

  if (f.tags?.length) {
    const has = new Set(p.tag_ids);
    const ok = f.tagMode === "all" ? f.tags.every((t) => has.has(t)) : f.tags.some((t) => has.has(t));
    if (!ok) return false;
  }

  if (f.visitedFrom || f.visitedTo) {
    const from = f.visitedFrom ?? "0000-01-01";
    const to = f.visitedTo ?? "9999-12-31";
    if (!p.visit_dates.some((d) => d >= from && d <= to)) return false;
  }

  if (f.q?.trim()) {
    const terms = f.q.toLowerCase().trim().replace(/#/g, "").split(/\s+/);
    const h = haystack(p, ctx.tagsById);
    if (!terms.every((t) => h.includes(t))) return false;
  }

  if (ctx.bounds) {
    const [w, s, e, n] = ctx.bounds;
    if (p.lat < s || p.lat > n) return false;
    if (w <= e ? p.lng < w || p.lng > e : p.lng < w && p.lng > e) return false;
  }
  return true;
}

export function sortPlaces(places: Place[], sort: FilterState["sort"]): Place[] {
  const out = [...places];
  switch (sort) {
    case "name":
      return out.sort((a, b) => a.name.localeCompare(b.name));
    case "rating":
      return out.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.name.localeCompare(b.name));
    case "visited":
      return out.sort((a, b) => (b.visit_dates[0] ?? "").localeCompare(a.visit_dates[0] ?? ""));
    default:
      return out.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }
}

export function applyFilter(places: Place[], f: FilterState, ctx: FilterContext): Place[] {
  return sortPlaces(places.filter((p) => matches(p, f, ctx)), f.sort);
}

export function activeFilterCount(f: FilterState): number {
  return [
    f.q?.trim(),
    f.tags?.length,
    f.status !== "all",
    f.minRating,
    f.visitedFrom || f.visitedTo,
  ].filter(Boolean).length;
}

// ───── URL <-> FilterState ─────

export function filterToParams(f: FilterState, params = new URLSearchParams()): URLSearchParams {
  const set = (k: string, v: string | undefined) => (v ? params.set(k, v) : params.delete(k));
  set("q", f.q?.trim() || undefined);
  set("tags", f.tags?.length ? f.tags.join(",") : undefined);
  set("mode", f.tagMode === "all" ? "all" : undefined);
  set("status", f.status !== "all" ? f.status : undefined);
  set("r", f.minRating ? String(f.minRating) : undefined);
  set("from", f.visitedFrom);
  set("to", f.visitedTo);
  set("sort", f.sort !== "recent" ? f.sort : undefined);
  return params;
}

export function paramsToFilter(params: URLSearchParams): FilterState {
  const r = Number(params.get("r"));
  const parsed = FilterState.safeParse({
    q: params.get("q") ?? undefined,
    tags: params.get("tags")?.split(",").filter(Boolean),
    tagMode: params.get("mode") ?? undefined,
    status: params.get("status") ?? undefined,
    minRating: r >= 1 && r <= 5 ? r : undefined,
    visitedFrom: params.get("from") ?? undefined,
    visitedTo: params.get("to") ?? undefined,
    sort: params.get("sort") ?? undefined,
  });
  return parsed.success ? parsed.data : EMPTY_FILTER;
}

// ───── date presets ─────

export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function weekRange(today: Date, weekStartsOn: number): [string, string] {
  const start = new Date(today);
  start.setDate(today.getDate() - ((today.getDay() - weekStartsOn + 7) % 7));
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return [isoDate(start), isoDate(end)];
}
