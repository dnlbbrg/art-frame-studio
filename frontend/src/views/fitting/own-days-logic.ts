/** The household's days as the panel edits them: dates in words, the draft of one day and what is still wrong with it. No DOM in here. */
import type { OwnDay } from "../../api/contract";
import { dateFormat, dateLocale } from "../../i18n";
import "./fitting-strings";

/** The backend's limit. */
export const MAX_DAYS = 30;
export const NAME_MAX = 60;
const FIRST_YEAR = 1900;

/** One day while it is edited; day and year are what was typed. */
export interface DayDraft {
  name: string;
  day: string;
  month: number;
  year: string;
  album_id: string;
}

export const draftOf = (d: OwnDay): DayDraft => ({ name: d.name, day: String(d.day), month: d.month, year: d.year === null ? "" : String(d.year), album_id: d.album_id });

// a leap year, so 29 February can be named and typed
const at = (month: number, day: number, year = 2024): Date => new Date(Date.UTC(year, month - 1, day));

export const monthName = (month: number): string => dateFormat(dateLocale(), { month: "long", timeZone: "UTC" }).format(at(month, 1));

/** "12. Mai 2014", or "12. Mai" without a year. */
export function dateWords(d: Pick<OwnDay, "month" | "day" | "year">): string {
  return dateFormat(dateLocale(), { day: "numeric", month: "long", timeZone: "UTC", ...(d.year ? { year: "numeric" } : {}) }).format(at(d.month, d.day, d.year ?? undefined));
}

/** Like the backend: a day on 29 February falls on the 28th in the other years. */
export function isToday(d: Pick<OwnDay, "month" | "day">, today: string): boolean {
  const year = Number(today.slice(0, 4));
  const leapDay = d.month === 2 && d.day === 29 && at(2, 29, year).getUTCMonth() !== 1;
  return today.slice(5) === `${String(d.month).padStart(2, "0")}-${String(leapDay ? 28 : d.day).padStart(2, "0")}`;
}

/** The days in the order they come round, today first. */
export function comingUp(days: readonly OwnDay[], today: string): OwnDay[] {
  const now = Number(today.slice(5, 7)) * 100 + Number(today.slice(8));
  const wait = (d: OwnDay): number => {
    const key = d.month * 100 + d.day;
    return isToday(d, today) ? 0 : key >= now ? key - now : key + 1300 - now;
  };
  return [...days].sort((a, b) => wait(a) - wait(b));
}

export type DayProblem = "name" | "day" | "date" | "year" | "album";

/** The first thing that keeps the draft from being saved, null when it is complete. */
export function dayProblem(d: DayDraft, today: string, albumIds: readonly string[]): DayProblem | null {
  if (!d.name.trim()) return "name";
  if (!d.day.trim()) return "day";
  const day = /^\d{1,2}$/.test(d.day.trim()) ? Number(d.day) : 0;
  const year = d.year.trim();
  if (day < 1 || at(d.month, day).getUTCMonth() !== d.month - 1) return "date";
  if (year && !(/^\d{4}$/.test(year) && Number(year) >= FIRST_YEAR && Number(year) <= Number(today.slice(0, 4)))) return "year";
  // 29 February 2015 never was
  if (year && at(d.month, day, Number(year)).getUTCMonth() !== d.month - 1) return "date";
  return albumIds.includes(d.album_id) ? null : "album";
}

/** The day a complete draft stands for. */
export const dayFrom = (d: DayDraft, id: string): OwnDay => ({ id, name: d.name.trim(), month: d.month, day: Number(d.day), year: d.year.trim() ? Number(d.year) : null, album_id: d.album_id });
