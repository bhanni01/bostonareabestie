// The Thursday a newly confirmed member gets their first intro, for the /all-set page.
// Intros go out on Thursdays, Boston time. Pure functions of a given instant, so they are
// tested without a clock and never run during the server render. Safe on the client.

export const BOSTON_TIME_ZONE = "America/New_York";

const THURSDAY = 4; // Date#getUTCDay: Sunday is 0
const DAY_MS = 86_400_000;

/** A calendar day with no time or zone attached. month is 1 to 12. */
export type CalendarDay = { year: number; month: number; day: number };

/** The calendar day that `now` falls on in `timeZone`. */
export function dayIn(now: Date, timeZone: string): CalendarDay {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const part = (type: "year" | "month" | "day") => Number(parts.find((p) => p.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day") };
}

/**
 * The first Thursday strictly after today in Boston. Someone who confirms on a Thursday
 * (Boston time, whatever their own zone) gets the following week's, since that day's intros
 * have already gone out.
 */
export function nextThursday(now: Date, timeZone: string = BOSTON_TIME_ZONE): CalendarDay {
  const today = dayIn(now, timeZone);
  // Calendar arithmetic in UTC, where every day is 24 hours long (no DST jumps).
  const start = Date.UTC(today.year, today.month - 1, today.day);
  const ahead = (THURSDAY - new Date(start).getUTCDay() + 7) % 7 || 7;
  const thursday = new Date(start + ahead * DAY_MS);
  return { year: thursday.getUTCFullYear(), month: thursday.getUTCMonth() + 1, day: thursday.getUTCDate() };
}

/** "2026-11-05": the `dateTime` of a <time> element. */
export function isoDay({ year, month, day }: CalendarDay): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** "2026-11-05" back to its parts, or null if the string isn't one. */
export function parseIsoDay(iso: string): CalendarDay | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** "november 5", lowercase to match the copy. Always English, whatever the browser's locale. */
export function monthDayLabel({ year, month, day }: CalendarDay): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric" })
    .format(new Date(Date.UTC(year, month - 1, day)))
    .toLowerCase();
}

/** "-05:00": the UTC offset of `timeZone` at the instant `at`. */
function offsetAt(at: Date, timeZone: string): string {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value;
  const m = /GMT([+-]\d{2}:\d{2})/.exec(name ?? "");
  return m ? m[1]! : "+00:00";
}

/** "2026-11-06T08:00:00-05:00": `hour` o'clock on a Boston calendar day, with that day's offset. */
function bostonHour(day: CalendarDay, hour: number, timeZone: string): string {
  // Noon UTC is the same calendar day in Boston, and past any 2am DST switch.
  const noon = new Date(Date.UTC(day.year, day.month - 1, day.day, 12));
  return `${isoDay(day)}T${String(hour).padStart(2, "0")}:00:00${offsetAt(noon, timeZone)}`;
}

/**
 * The next `hour` o'clock in Boston, for a Resend `scheduled_at`: today's if it is still ahead,
 * else tomorrow's. At 12:05am Thursday that is 8am the same Thursday.
 */
export function nextBostonHour(now: Date, hour: number, timeZone: string = BOSTON_TIME_ZONE): string {
  const today = dayIn(now, timeZone);
  const todays = bostonHour(today, hour, timeZone);
  if (new Date(todays).getTime() > now.getTime()) return todays;
  const t = new Date(Date.UTC(today.year, today.month - 1, today.day) + DAY_MS);
  return bostonHour({ year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() }, hour, timeZone);
}
