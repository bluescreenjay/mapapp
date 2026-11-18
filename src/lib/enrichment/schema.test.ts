import { describe, expect, it } from "vitest";
import { buildQueries, localityFromAddress } from "./query";
import { extractJson, ModelEnrichment, sanitizeEnrichment, toTagName, type SourceDoc } from "./schema";

const docs: SourceDoc[] = [
  { url: "https://ny.eater.com/devocion", title: "Devoción review", publisher: "ny.eater.com",
    text: "The skylit Williamsburg roastery flies its beans in from Colombia weekly. Get the cortado and sit by the plant wall." },
  { url: "https://www.reddit.com/r/FoodNYC/comments/abc", title: "Best coffee in BK?", publisher: "r/FoodNYC",
    text: "Devoción is gorgeous but it gets packed with laptops on weekends, go early." },
];

const base = {
  found: true,
  summary: "A skylit roastery with Colombian beans.",
  what_to_order: [{ item: "Cortado", note: null }],
  tips: ["Go early on weekends"],
  vibe_tags: ["Laptop Friendly", "#plant_wall", "☕"],
  category: "coffee" as const,
  price_hint: 2,
  quotes: [
    { source: 1, quote: "Get the cortado and sit by the plant wall." },
    { source: 2, quote: "it gets packed with   laptops on weekends" }, // whitespace differs → still verbatim
  ],
};

describe("sanitizeEnrichment", () => {
  it("keeps only sources whose quote really appears in that source", () => {
    const out = sanitizeEnrichment({ ...base, quotes: [...base.quotes, { source: 1, quote: "Best coffee in all of New York, hands down." }] }, docs)!;
    expect(out.sources.map((s) => s.url)).toEqual([docs[0].url, docs[1].url]);
  });
  it("drops invented sources and out-of-range numbers", () => {
    const out = sanitizeEnrichment({ ...base, quotes: [{ source: 3, quote: "anything at all here" }, { source: 1, quote: "flies its beans in from Colombia weekly" }] }, docs)!;
    expect(out.sources).toHaveLength(1);
  });
  it("returns null when nothing is verifiable or the venue wasn't found", () => {
    expect(sanitizeEnrichment({ ...base, quotes: [{ source: 1, quote: "a sentence that is not in the text" }] }, docs)).toBeNull();
    expect(sanitizeEnrichment({ ...base, found: false }, docs)).toBeNull();
  });
  it("normalises vibe tags to valid tag names", () => {
    expect(sanitizeEnrichment(base, docs)!.vibe_tags).toEqual(["laptop-friendly", "plant-wall"]);
  });
});

describe("helpers", () => {
  it("toTagName", () => {
    expect(toTagName("Date Night")).toBe("date-night");
    expect(toTagName("!!!")).toBeNull();
  });
  it("extractJson tolerates fences and prose", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go: {"a":2} hope that helps')).toEqual({ a: 2 });
  });
  it("model schema accepts the base fixture", () => {
    expect(ModelEnrichment.safeParse(base).success).toBe(true);
  });
  it("localityFromAddress drops the street line", () => {
    expect(localityFromAddress("69 Grand St, Brooklyn, NY")).toBe("Brooklyn, NY");
    expect(localityFromAddress("Brooklyn, NY")).toBe("Brooklyn, NY");
    expect(localityFromAddress(null)).toBeNull();
  });
  it("buildQueries", () => {
    expect(buildQueries("Devoción", "Brooklyn, NY")[0]).toBe('"Devoción" Brooklyn, NY');
    expect(buildQueries("Devoción", null)).toHaveLength(2);
  });
});
