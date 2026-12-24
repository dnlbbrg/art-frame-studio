/**
 * The calendar and the clock on Home Assistant's wall. Every instant the panel shows is read in Home Assistant's own time zone (the
 * bootstrap's `time_zone`), never in the browser's: rules, sleep times and the request budget all run by that clock.
 * A day is a day number (days since 1 January 1970), so days add and subtract without a daylight saving hour.
 */
import { dateFormat } from "./intl";

const MIN_MS = 60_000;
const DAY_MS = 86_400_000;

/** The wall clock at an instant, written as if it were UTC (whole seconds). */
function wallMs(ms: number): number {
  const p: Record<string, number> = {};
  const format = dateFormat("en-US", { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" });
  for (const { type, value } of format.formatToParts(ms)) p[type] = Number(value);
  return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second);
}

/** The day an instant falls on. */
export function homeDay(at: Date | number): number {
  return Math.floor(wallMs(Number(at)) / DAY_MS);
}

/** The weekday of a day number, 0 = Monday (1 January 1970 was a Thursday). */
export const weekdayOfDay = (day: number): number => (((day + 3) % 7) + 7) % 7;

/** Minutes since midnight at an instant. */
export function homeMinutes(at: Date | number): number {
  return Math.floor((wallMs(Number(at)) % DAY_MS) / MIN_MS);
}

/** The instant of a wall clock time. A time the clock skips in spring moves on by that hour, one it shows twice in autumn is the first. */
export function homeInstant(day: number, minutes = 0): Date {
  const wall = day * DAY_MS + minutes * MIN_MS;
  const offset = (ms: number): number => wallMs(ms) - ms;
  const before = wall - offset(wall - DAY_MS);
  const after = wall - offset(wall + DAY_MS);
  return new Date(wallMs(before) !== wall && wallMs(after) === wall ? after : before);
}

/** Year, month (1 to 12) and day of the month at an instant. */
export function homeDate(at: Date | number): { year: number; month: number; day: number } {
  const d = new Date(homeDay(at) * DAY_MS);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/** Milliseconds left until the next midnight, when the request budget starts over. */
export function untilMidnight(now: Date | number): number {
  return homeInstant(homeDay(now) + 1).getTime() - Number(now);
}

/** "2026-12-18" as its day number, and back. */
export const dayOfIso = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;
export const isoOfDay = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** A bare weekday (0 = Monday) as a date to format with the time zone "UTC": 1 January 2024 was a Monday. */
export const weekdayDate = (day: number): number => Date.UTC(2024, 0, 1 + day);
