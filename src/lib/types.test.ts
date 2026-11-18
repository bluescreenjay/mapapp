import { describe, expect, it } from "vitest";
import { canRate } from "./types";

describe("canRate (rating requires a visit)", () => {
  it("blocks never-visited want-to-go places", () => {
    expect(canRate("want_to_go", 0)).toBe(false);
  });
  it("allows a new place being saved as visited (first visit is written with it)", () => {
    expect(canRate("visited", 0)).toBe(true);
  });
  it("allows 'want to go back' places that already have visits", () => {
    expect(canRate("want_to_go", 2)).toBe(true);
  });
  it("allows visited places with visits", () => {
    expect(canRate("visited", 1)).toBe(true);
  });
});
