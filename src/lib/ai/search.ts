import "server-only";
import type { SourceDoc } from "../enrichment/schema";

/**
 * Web search for enrichment (specs/11). Provider via SEARCH_PROVIDER = "tavily" | "brave",
 * key in SEARCH_API_KEY. We keep only short snippets / extracted text, never full pages.
 */

/** Sites whose ToS forbid reuse of their content, or that are just aggregators of it. */
const BLOCKED_HOSTS = ["google.", "yelp.", "tripadvisor.", "facebook.com", "instagram.com", "tiktok.com", "foursquare.com"];

export function searchConfigured(): boolean {
  const p = process.env.SEARCH_PROVIDER;
  return !!process.env.SEARCH_API_KEY && (p === "tavily" || p === "brave");
}

export function hostOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

export function isAllowedSource(url: string): boolean {
  const host = hostOf(url);
  return !!host && !BLOCKED_HOSTS.some((b) => host.includes(b));
}

/** "r/FoodNYC" for reddit threads, otherwise the bare host. */
export function publisherOf(url: string): string {
  const host = hostOf(url) ?? url;
  if (host.endsWith("reddit.com")) {
    const m = url.match(/reddit\.com\/r\/([^/]+)/i);
    if (m) return `r/${m[1]}`;
  }
  return host;
}

const MAX_TEXT = 1500;

async function tavily(query: string, max: number): Promise<SourceDoc[]> {
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.SEARCH_API_KEY}` },
    body: JSON.stringify({ query, max_results: max, search_depth: "advanced" }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`search_${res.status}`);
  const json = (await res.json()) as { results?: { url: string; title?: string; content?: string; published_date?: string }[] };
  return (json.results ?? []).map((r) => ({
    url: r.url,
    title: r.title ?? r.url,
    publisher: publisherOf(r.url),
    text: (r.content ?? "").slice(0, MAX_TEXT),
    published_at: r.published_date ?? null,
  }));
}

async function brave(query: string, max: number): Promise<SourceDoc[]> {
  const u = new URL("https://api.search.brave.com/res/v1/web/search");
  u.searchParams.set("q", query);
  u.searchParams.set("count", String(max));
  const res = await fetch(u, {
    headers: { Accept: "application/json", "X-Subscription-Token": process.env.SEARCH_API_KEY! },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`search_${res.status}`);
  const json = (await res.json()) as {
    web?: { results?: { url: string; title?: string; description?: string; extra_snippets?: string[]; page_age?: string }[] };
  };
  const strip = (s: string) => s.replace(/<[^>]+>/g, "");
  return (json.web?.results ?? []).map((r) => ({
    url: r.url,
    title: strip(r.title ?? r.url),
    publisher: publisherOf(r.url),
    text: strip([r.description ?? "", ...(r.extra_snippets ?? [])].join(" … ")).slice(0, MAX_TEXT),
    published_at: r.page_age ?? null,
  }));
}

/** Run several queries, drop blocked/duplicate/empty results, cap the total. */
export async function searchSources(queries: string[], maxTotal = 8): Promise<{ docs: SourceDoc[]; calls: number }> {
  const run = process.env.SEARCH_PROVIDER === "brave" ? brave : tavily;
  const seen = new Set<string>();
  const docs: SourceDoc[] = [];
  let calls = 0;
  for (const q of queries) {
    calls++;
    for (const d of await run(q, 6)) {
      const key = d.url.replace(/[#?].*$/, "").replace(/\/$/, "");
      if (seen.has(key) || !isAllowedSource(d.url) || d.text.trim().length < 40) continue;
      seen.add(key);
      docs.push(d);
    }
    if (docs.length >= maxTotal) break;
  }
  return { docs: docs.slice(0, maxTotal), calls };
}
