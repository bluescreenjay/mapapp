import "server-only";
import { chatJson } from "../ai/llm";
import { searchSources } from "../ai/search";
import { buildQueries, localityFromAddress, renderSources } from "./query";
import { MODEL_ENRICHMENT_JSON_SCHEMA, ModelEnrichment, sanitizeEnrichment, type EnrichmentRow } from "./schema";

/**
 * "What people say" for one venue (specs/11 → research).
 * search API → numbered snippets → LLM (JSON) → sanitizeEnrichment (verbatim-quote check).
 * Only the venue's name and the user's own address text leave the app — never notes/ratings/tags,
 * and never Google content (11 Compliance).
 */

// Static, so providers that cache prompt prefixes can reuse it.
const SYSTEM = `You write short, factual venue briefs for a personal map app.
You are given numbered web sources about one venue. Use ONLY those sources — no outside knowledge.

Rules:
- First decide if the sources clearly describe this specific venue (same name and city/neighbourhood). If not, set "found": false and leave everything else empty.
- summary: 1–3 plain sentences (≤600 chars) on what the place is and what it's like. No hype words, no invented facts.
- what_to_order: dishes/drinks/items that sources specifically recommend (≤6). Empty if none are named.
- tips: practical advice the sources give (reservations, best time, cash only…), ≤4, each ≤140 chars.
- vibe_tags: ≤6 short lowercase-dashed tags (e.g. "natural-wine", "date-night", "laptop-friendly").
- category: one of coffee, restaurant, bar, bakery, shop, museum, park, other — or null.
- price_hint: 1–4 if sources indicate price, else null.
- quotes: for every source you relied on, copy ONE short passage (15–300 chars) WORD-FOR-WORD from that source's text, with its [n] number. Quotes that aren't exact copies are discarded.

Reply with only a JSON object of this shape:
{"found": boolean, "summary": string|null, "what_to_order": [{"item": string, "note": string|null}], "tips": [string], "vibe_tags": [string], "category": string|null, "price_hint": number|null, "quotes": [{"source": number, "quote": string}]}`;

export interface ResearchResult {
  row: EnrichmentRow | null; // null = looked, found nothing verifiable
  model: string | null;
  usage: { input_tokens: number | null; output_tokens: number | null; searches: number };
}

export async function researchVenue(name: string, address: string | null): Promise<ResearchResult> {
  const { docs, calls } = await searchSources(buildQueries(name, localityFromAddress(address)));
  if (docs.length === 0) return { row: null, model: null, usage: { input_tokens: null, output_tokens: null, searches: calls } };

  const res = await chatJson({
    schemaName: "venue_enrichment",
    schema: ModelEnrichment,
    jsonSchema: MODEL_ENRICHMENT_JSON_SCHEMA as unknown as Record<string, unknown>,
    messages: [
      { role: "system", content: SYSTEM },
      {
        role: "user",
        content: `Venue: ${name}\nLocation: ${address ?? "unknown"}\n\nSources:\n\n${renderSources(docs)}`,
      },
    ],
  });
  return {
    row: sanitizeEnrichment(res.data, docs),
    model: res.model,
    usage: { ...res.usage, searches: calls },
  };
}
