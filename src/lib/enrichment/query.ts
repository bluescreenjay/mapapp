import type { SourceDoc } from "./schema";

/** Pure helpers for building research input (specs/11). */

export function buildQueries(name: string, locality: string | null): string[] {
  const loc = locality?.trim();
  return loc
    ? [`"${name}" ${loc}`, `"${name}" ${loc} reddit`, `${name} ${loc} what to order`]
    : [`"${name}"`, `"${name}" reddit`];
}

/** Drop the street line from a user address so queries say "Brooklyn, NY" rather than "69 Grand St". */
export function localityFromAddress(address: string | null): string | null {
  if (!address) return null;
  const parts = address.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? null;
  return (/^\d/.test(parts[0]) ? parts.slice(1) : parts).join(", ");
}

export function renderSources(docs: SourceDoc[]): string {
  return docs
    .map((d, i) => `[${i + 1}] ${d.publisher} — ${d.title}${d.published_at ? ` (${d.published_at.slice(0, 10)})` : ""}\n${d.text}`)
    .join("\n\n");
}
