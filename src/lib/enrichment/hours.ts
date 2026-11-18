/** Opening-hours helpers over Google Places `regularOpeningHours.periods` (specs/11, 13). */

export interface HoursPoint { day: number; hour: number; minute: number } // day 0 = Sunday
export interface HoursPeriod { open: HoursPoint; close?: HoursPoint }

const WEEK = 7 * 24 * 60;
const toWeekMin = (p: HoursPoint) => p.day * 1440 + p.hour * 60 + p.minute;

/** Venue-local minute-of-week for an instant, using the venue's UTC offset. */
export function localWeekMinute(at: Date, utcOffsetMin: number): number {
  const local = new Date(at.getTime() + utcOffsetMin * 60000);
  return local.getUTCDay() * 1440 + local.getUTCHours() * 60 + local.getUTCMinutes();
}

/** Google encodes 24/7 as a single period opening Sunday 00:00 with no close. */
const isAlwaysOpen = (periods: HoursPeriod[]) =>
  periods.length === 1 && !periods[0].close && toWeekMin(periods[0].open) === 0;

export function isOpenAt(periods: HoursPeriod[] | null | undefined, utcOffsetMin: number, at: Date): boolean | null {
  if (!periods?.length) return null; // unknown
  if (isAlwaysOpen(periods)) return true;
  const now = localWeekMinute(at, utcOffsetMin);
  return periods.some((p) => {
    if (!p.close) return false;
    const start = toWeekMin(p.open);
    let end = toWeekMin(p.close);
    if (end <= start) end += WEEK; // wraps past Saturday night
    const t = now < start ? now + WEEK : now;
    return t >= start && t < end;
  });
}

const fmt = (p: HoursPoint) => {
  const h12 = p.hour % 12 || 12;
  const ampm = p.hour < 12 ? "am" : "pm";
  return p.minute ? `${h12}:${String(p.minute).padStart(2, "0")}${ampm}` : `${h12}${ampm}`;
};

/** "Open now · closes 6pm" / "Closed · opens 8am" / null when unknown. */
export function openStatusLabel(periods: HoursPeriod[] | null | undefined, utcOffsetMin: number, at: Date): string | null {
  const open = isOpenAt(periods, utcOffsetMin, at);
  if (open == null || !periods) return null;
  if (isAlwaysOpen(periods)) return "Open 24 hours";
  const now = localWeekMinute(at, utcOffsetMin);
  const ahead = (m: number) => (m - now + WEEK) % WEEK;
  if (open) {
    const closes = periods
      .filter((p) => p.close)
      .map((p) => p.close!)
      .sort((a, b) => ahead(toWeekMin(a)) - ahead(toWeekMin(b)))[0];
    return closes ? `Open now · closes ${fmt(closes)}` : "Open now";
  }
  const next = [...periods].sort((a, b) => ahead(toWeekMin(a.open)) - ahead(toWeekMin(b.open)))[0];
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const sameDay = ahead(toWeekMin(next.open)) < 1440 - (now % 1440);
  return `Closed · opens ${sameDay ? "" : days[next.open.day] + " "}${fmt(next.open)}`;
}
