import { describe, expect, it } from "vitest";
import { isOpenAt, openStatusLabel, type HoursPeriod } from "./hours";

// Tue–Sat 08:00–18:00, plus a Friday late night 20:00 → Sat 02:00; NYC in November = UTC−5
const periods: HoursPeriod[] = [
  ...[2, 3, 4, 5, 6].map((day) => ({ open: { day, hour: 8, minute: 0 }, close: { day, hour: 18, minute: 0 } })),
  { open: { day: 5, hour: 20, minute: 0 }, close: { day: 6, hour: 2, minute: 0 } },
];
const NY = -300;
const at = (isoLocal: string) => new Date(new Date(isoLocal + "Z").getTime() - NY * 60000); // local NY time → instant

describe("isOpenAt", () => {
  it("open inside a period, closed outside", () => {
    expect(isOpenAt(periods, NY, at("2026-11-17T09:30:00"))).toBe(true); // Tue
    expect(isOpenAt(periods, NY, at("2026-11-17T18:00:00"))).toBe(false); // closing minute
    expect(isOpenAt(periods, NY, at("2026-11-16T12:00:00"))).toBe(false); // Mon
  });
  it("handles periods that cross midnight", () => {
    expect(isOpenAt(periods, NY, at("2026-11-21T01:00:00"))).toBe(true); // Sat 1am (Fri night)
  });
  it("handles a Saturday→Sunday wrap of the week", () => {
    const sat: HoursPeriod[] = [{ open: { day: 6, hour: 22, minute: 0 }, close: { day: 0, hour: 3, minute: 0 } }];
    expect(isOpenAt(sat, NY, at("2026-11-22T01:00:00"))).toBe(true); // Sun 1am
    expect(isOpenAt(sat, NY, at("2026-11-22T04:00:00"))).toBe(false);
  });
  it("24/7 and unknown", () => {
    expect(isOpenAt([{ open: { day: 0, hour: 0, minute: 0 } }], NY, new Date())).toBe(true);
    expect(isOpenAt(null, NY, new Date())).toBeNull();
  });
});

describe("openStatusLabel", () => {
  it("says when it closes or opens next", () => {
    expect(openStatusLabel(periods, NY, at("2026-11-17T09:30:00"))).toBe("Open now · closes 6pm");
    expect(openStatusLabel(periods, NY, at("2026-11-17T07:00:00"))).toBe("Closed · opens 8am");
    expect(openStatusLabel(periods, NY, at("2026-11-16T12:00:00"))).toBe("Closed · opens Tue 8am");
  });
});
