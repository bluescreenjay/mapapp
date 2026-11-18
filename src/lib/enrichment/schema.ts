import { z } from "zod";

/** A search result handed to the model, numbered for citation. */
export interface SourceDoc {
  url: string;
  title: string;
  publisher: string;
  text: string; // snippet / extracted content from the search API
  published_at?: string | null;
}

/** What the model must return (specs/11 → research). Quotes cite sources by number. */
export const ModelEnrichment = z.object({
  found: z.boolean(),
  summary: z.string().max(800).nullable(),
  what_to_order: z.array(z.object({ item: z.string().max(80), note: z.string().max(120).nullable() })).max(10),
  tips: z.array(z.string().max(200)).max(8),
  vibe_tags: z.array(z.string().max(40)).max(10),
  category: z.enum(["coffee", "restaurant", "bar", "bakery", "shop", "museum", "park", "other"]).nullable(),
  price_hint: z.number().int().min(1).max(4).nullable(),
  quotes: z.array(z.object({ source: z.number().int().min(1), quote: z.string().max(400) })).max(12),
});
export type ModelEnrichment = z.infer<typeof ModelEnrichment>;

/** Hand-written JSON Schema mirror of ModelEnrichment for `response_format` (keep in sync). */
export const MODEL_ENRICHMENT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["found", "summary", "what_to_order", "tips", "vibe_tags", "category", "price_hint", "quotes"],
  properties: {
    found: { type: "boolean", description: "false if the sources don't clearly describe this specific venue" },
    summary: { type: ["string", "null"], description: "≤600 chars, what this place is like" },
    what_to_order: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["item", "note"],
        properties: { item: { type: "string" }, note: { type: ["string", "null"] } },
      },
    },
    tips: { type: "array", items: { type: "string" } },
    vibe_tags: { type: "array", items: { type: "string" }, description: "lowercase-dashed, e.g. natural-wine" },
    category: { type: ["string", "null"], enum: ["coffee", "restaurant", "bar", "bakery", "shop", "museum", "park", "other", null] },
    price_hint: { type: ["integer", "null"], minimum: 1, maximum: 4 },
    quotes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["source", "quote"],
        properties: {
          source: { type: "integer", description: "the [n] number of the source" },
          quote: { type: "string", description: "copied word-for-word from that source" },
        },
      },
    },
  },
} as const;

/** Row shape written to public.place_enrichments. */
export interface EnrichmentRow {
  summary: string | null;
  what_to_order: { item: string; note?: string }[];
  tips: string[];
  vibe_tags: string[];
  category: string | null;
  price_hint: number | null;
  sources: { url: string; title: string; publisher: string; quote: string; published_at: string | null }[];
}

const TAG_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const squash = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

export function toTagName(raw: string): string | null {
  const t = raw
    .toLowerCase()
    .trim()
    .replace(/^#/, "")
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return TAG_RE.test(t) ? t : null;
}

const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1).trimEnd() + "…");

/**
 * Turn model output into a storable row. The anti-hallucination rule: a source is kept only if the
 * model quoted it **verbatim** (whitespace/case-insensitive) — so every link we show is backed by
 * text that really appears in what the search API returned for that URL.
 */
export function sanitizeEnrichment(out: ModelEnrichment, docs: SourceDoc[]): EnrichmentRow | null {
  const sources: EnrichmentRow["sources"] = [];
  const seen = new Set<string>();
  for (const q of out.quotes) {
    const doc = docs[q.source - 1];
    if (!doc || seen.has(doc.url)) continue;
    const quote = q.quote.trim().replace(/^["“]|["”]$/g, "");
    if (quote.length < 12 || !squash(doc.text).includes(squash(quote))) continue;
    seen.add(doc.url);
    sources.push({
      url: doc.url,
      title: clip(doc.title, 160),
      publisher: doc.publisher,
      quote: clip(quote, 300),
      published_at: doc.published_at ?? null,
    });
    if (sources.length === 8) break;
  }

  // Nothing verifiable → no "what people say" at all (Google facts may still show).
  if (!out.found || sources.length === 0) return null;

  return {
    summary: out.summary ? clip(out.summary.trim(), 600) : null,
    what_to_order: out.what_to_order.slice(0, 6).map((o) => ({ item: clip(o.item, 60), ...(o.note ? { note: clip(o.note, 100) } : {}) })),
    tips: out.tips.slice(0, 4).map((t) => clip(t, 140)),
    vibe_tags: [...new Set(out.vibe_tags.map(toTagName).filter((t): t is string => !!t))].slice(0, 6),
    category: out.category,
    price_hint: out.price_hint,
    sources,
  };
}

/** Models sometimes wrap JSON in prose or ``` fences even when asked not to. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced ? fenced[1] : text).trim();
  try {
    return JSON.parse(body);
  } catch {
    const start = body.indexOf("{");
    const end = body.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(body.slice(start, end + 1));
    throw new Error("no JSON object in model output");
  }
}
