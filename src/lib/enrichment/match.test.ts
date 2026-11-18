import { describe, expect, it } from "vitest";
import { haversineM, isResidential, nameSimilarity, normalizeName, pickMatch, priceLevelToNum } from "./match";

describe("normalizeName", () => {
  it("strips diacritics, articles, punctuation", () => {
    expect(normalizeName("The Café Été!")).toBe("cafe ete");
    expect(normalizeName("Russ & Daughters")).toBe("russ daughters");
    expect(normalizeName("Joe's")).toBe("joes");
  });
});

describe("nameSimilarity", () => {
  it("is 1 for equivalent names", () => {
    expect(nameSimilarity("Devoción", "Devocion")).toBe(1);
    expect(nameSimilarity("The Elk", "Elk")).toBe(1);
  });
  it("is high for small variations and low for different venues", () => {
    expect(nameSimilarity("Sey Coffee", "Sey Coffee Roasters")).toBeGreaterThan(0.5);
    expect(nameSimilarity("Via Carota", "Carbone")).toBeLessThan(0.3);
  });
});

describe("pickMatch", () => {
  const place = { name: "Devoción", lat: 40.7163, lng: -73.9645 };
  it("accepts a close, same-name candidate", () => {
    const m = pickMatch(place, [
      { id: "far", name: "Devoción", lat: 40.73, lng: -73.99 }, // ~2.6 km away
      { id: "near", name: "Devocion", lat: 40.7164, lng: -73.9646 },
    ]);
    expect(m?.candidate.id).toBe("near");
  });
  it("rejects similar-sounding or distant candidates", () => {
    expect(pickMatch(place, [{ id: "x", name: "Devoción Café Bar Annex", lat: 40.7163, lng: -73.9645 }])).toBeNull();
    expect(pickMatch(place, [{ id: "y", name: "Devoción", lat: 40.7200, lng: -73.9645 }])).toBeNull(); // ~410 m
  });
});

describe("misc", () => {
  it("haversine ~111 km per degree of latitude", () => {
    expect(haversineM({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111195, -2);
  });
  it("flags residential types", () => {
    expect(isResidential(["premise"])).toBe(true);
    expect(isResidential(["cafe", "food"])).toBe(false);
    expect(isResidential(undefined)).toBe(false);
  });
  it("maps price enums", () => {
    expect(priceLevelToNum("PRICE_LEVEL_MODERATE")).toBe(2);
    expect(priceLevelToNum("PRICE_LEVEL_UNSPECIFIED")).toBeNull();
    expect(priceLevelToNum(undefined)).toBeNull();
  });
});
