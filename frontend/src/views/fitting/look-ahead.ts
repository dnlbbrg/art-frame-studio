/** The four moments the look ahead offers and the line that counts what fits. Dates and hours are Home Assistant's, never the browser's. No DOM in here. */
import type { Album, FittingPreview, Season } from "../../api/contract";
import { haToday } from "../../data/store-rules";
import { dateFormat, dateLocale, formatNumber, listFormat, t } from "../../i18n";
import "./fitting-strings";

export type LookId = "now" | "evening" | "morning" | "christmas" | "midsummer";

export interface Look {
  id: LookId;
  /** Local ISO time to ask for, "" for now. */
  at: string;
  /** "YYYY-MM-DD" of that moment. */
  day: string;
}

const hourOf = (timeZone: string | undefined, nowMs: number): number => Number(dateFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(nowMs));

/** The next time the yearly day `monthDay` ("12-24") comes, today included. */
const nextYearly = (today: string, monthDay: string): string => `${Number(today.slice(0, 4)) + (today.slice(5) > monthDay ? 1 : 0)}-${monthDay}`;

const dayAfter = (iso: string): string => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Whether the season a preview named for `isoDay` is the southern one. */
export function isSouth(season: Season, isoDay: string): boolean {
  const north = (["winter", "spring", "summer", "autumn"] as const)[Math.floor((Number(isoDay.slice(5, 7)) % 12) / 3)];
  return season !== north;
}

/** Changes on every full hour in Home Assistant's zone: every time of day and every date begins on one, so "now" is worth a new look then. */
export const hourKey = (timeZone: string | undefined, nowMs: number): string => `${haToday(timeZone, nowMs)}T${hourOf(timeZone, nowMs)}`;

/** Now, this evening (tomorrow morning once the evening has begun), Christmas Eve and midsummer of the hemisphere. */
export function looks(timeZone: string | undefined, nowMs: number, south = false): Look[] {
  const today = haToday(timeZone, nowMs);
  const at = (id: LookId, day: string, time: string): Look => ({ id, day, at: `${day}T${time}:00` });
  return [
    { id: "now", at: "", day: today },
    hourOf(timeZone, nowMs) < 17 ? at("evening", today, "19:00") : at("morning", dayAfter(today), "07:00"),
    at("christmas", nextYearly(today, "12-24"), "18:00"),
    at("midsummer", nextYearly(today, south ? "12-21" : "06-21"), "12:00"),
  ];
}

/** No picture is ahead of the others: fewer than two fit, so the backend draws from the rest too, or all fit and none has a reason. */
export const nothingStandsOut = (p: Pick<FittingPreview, "picks" | "fitting" | "total">): boolean =>
  p.picks.length > 0 && p.picks.every((x) => x.reason.kind === "any") && (p.fitting < 2 || p.fitting === p.total);

/**
 * "34 von 120 Bildern passen gerade.", or what else holds: one of the household's days, nothing stands out, no picture at all.
 * `now`: the look is at this moment. `today`: it is at this day, which this evening still is.
 */
export function countLine(p: FittingPreview, now: boolean, album: (id: string) => Pick<Album, "name" | "image_ids"> | undefined, today = now): string {
  if (p.total === 0) return t("fit.count.none");
  const own = p.picks.filter((x) => x.reason.kind === "own_day");
  if (own.length > 0) {
    // two days can share a date: the six pictures may show one only, yet both albums run
    const days = p.moment.own_days.filter((d) => own.some((x) => x.reason.value === d.name) || (album(d.album_id)?.image_ids.length ?? 0) > 0);
    const list = (names: string[]): string => listFormat(dateLocale(), { style: "long", type: "conjunction" }).format([...new Set(names)].map((name) => t("shows.quote", { name })));
    const values = { day: list(days.map((d) => d.name)), album: list(days.map((d) => album(d.album_id)?.name ?? "")) };
    return t(`fit.count.day${today ? "Now" : "Then"}${days.length > 1 ? ".more" : ""}`, values);
  }
  if (nothingStandsOut(p)) return t(now ? "fit.count.allNow" : "fit.count.allThen");
  return t(now ? "fit.count.now" : "fit.count.then", { n: p.fitting, fitting: formatNumber(p.fitting), total: formatNumber(p.total) });
}
