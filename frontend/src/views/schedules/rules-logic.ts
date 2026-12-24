/**
 * The words of one repeating time rule (Zeitplan): `rulePhrase` builds its sentence from its fields, nothing here
 * computes an occurrence. Dates are ISO dates of Home Assistant's calendar; they are only ever turned into words
 * through UTC day numbers, so no step depends on the browser's zone. No phrase contains a comma, because in the
 * slideshow sentence commas separate the clauses and "und" separates the rules.
 */
import type { RulePreview, TimeRule } from "../../api/contract";
import { dateFormat, dateLocale, formatMinutes, listFormat, t } from "../../i18n";
import "./rules-strings";

export type PhraseForm = "long" | "short";
/** The exception dates of a rule that have no effect (`RulePreview.inert_*`); they are left out of the sentences. */
export type InertDates = Pick<RulePreview, "inert_skip" | "inert_add">;

const MONDAY_2024 = Date.UTC(2024, 0, 1);
const DAY_MS = 86_400_000;
const WORKDAYS = [0, 1, 2, 3, 4];
const WEEKEND = [5, 6];

/** "A, B und C" (or "A, B or C" for a disjunction) in the panel language, never a comma next to the conjunction. */
export function listWords(items: readonly string[], type: "conjunction" | "disjunction" = "conjunction"): string {
  return listFormat(dateLocale(), { style: "long", type }).format(items);
}

export const minutesOf = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
const upper = (s: string): string => s.charAt(0).toLocaleUpperCase(dateLocale()) + s.slice(1);
const lower = (s: string): string => s.charAt(0).toLocaleLowerCase(dateLocale()) + s.slice(1);

/** The weekday's long name (0 Monday to 6 Sunday), taken modulo 7. */
export function weekdayName(day: number): string {
  return dateFormat(dateLocale(), { weekday: "long", timeZone: "UTC" }).format(MONDAY_2024 + (((day % 7) + 7) % 7) * DAY_MS);
}

/** "19. Dezember 2026" / "19. Dezember" ("19 December 2026" in English) from an ISO date. */
export function dateWords(iso: string, withYear: boolean): string {
  const [y, m, d] = iso.split("-").map(Number);
  return dateFormat(dateLocale(), { day: "numeric", month: "long", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(Date.UTC(y!, m! - 1, d));
}

/** "Freitag, 18. Dezember", with the year when asked: the day of a date written out. */
export function dateWithWeekday(iso: string, withYear = false): string {
  const [y, m, d] = iso.split("-").map(Number);
  return dateFormat(dateLocale(), { weekday: "long", day: "numeric", month: "long", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(Date.UTC(y!, m! - 1, d));
}

/** A clock time as the panel writes it ("7:00", "16:00"), from "HH:MM". */
export function clockWords(clock: string): string {
  return formatMinutes(minutesOf(clock));
}

const sameDays = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((d, i) => d === b[i]);

/** A weekly rule with one weekday whose window reaches into another day by more than a night: it names the weekdays in its time part. */
function isSpanForm(rule: TimeRule): boolean {
  if (rule.repeat !== "weekly" || new Set(rule.weekdays).size !== 1) return false;
  return rule.end_day >= 2 || (rule.end_day === 1 && minutesOf(rule.end) > minutesOf(rule.start));
}

function durationWords(rule: TimeRule): string {
  const total = rule.end_day * 1440 + minutesOf(rule.end) - minutesOf(rule.start);
  const parts: [string, number][] = [
    ["rule.p.dur.day", Math.floor(total / 1440)],
    ["rule.p.dur.hour", Math.floor((total % 1440) / 60)],
    ["rule.p.dur.minute", total % 60],
  ];
  return listWords(parts.filter(([, n]) => n > 0).map(([key, n]) => t(key, { n })));
}

/** The time part and whether it opens with "ganztägig" (then "Jeden Tag" replaces "Täglich"). */
function timePart(rule: TimeRule): { text: string; allDayFirst: boolean } {
  const start = clockWords(rule.start);
  const end = clockWords(rule.end);
  const allDay = rule.start === "00:00" && rule.end === "00:00";
  const span = isSpanForm(rule);
  const day = rule.weekdays[0] ?? 0;
  if (allDay && rule.end_day === 1) return { text: t("rule.p.allDay"), allDayFirst: true };
  if (allDay && rule.end_day >= 2) {
    if (span) return { text: t("rule.p.allDayDays", { startDay: weekdayName(day), endDay: weekdayName(day + rule.end_day - 1) }), allDayFirst: false };
    return { text: t("rule.p.allDayFor", { n: rule.end_day }), allDayFirst: true };
  }
  const text = (() => {
    if (rule.end_day === 0) return t("rule.p.span", { start, end });
    if (rule.end_day === 1 && minutesOf(rule.end) <= minutesOf(rule.start)) return t("rule.p.span", { start, end });
    if (span && rule.end_day === 7) return t("rule.p.spanWeek", { day: weekdayName(day), start, end });
    if (span) return t("rule.p.spanDays", { startDay: weekdayName(day), start, endDay: weekdayName(day + rule.end_day), end });
    if (rule.end_day === 1) return t("rule.p.nextDay", { start, end });
    return t("rule.p.forDuration", { start, duration: durationWords(rule) });
  })();
  return { text, allDayFirst: false };
}

/** "am Mittwoch", "werktags", "am Wochenende", "jeden Tag": the days of a rule that repeats every n weeks. */
function inlineDays(days: readonly number[]): string {
  if (days.length === 7) return t("rule.p.everyDayInline");
  if (sameDays(days, WORKDAYS)) return t("rule.p.weekdaysInline");
  if (sameDays(days, WEEKEND)) return t("rule.p.weekendInline");
  return t("rule.p.daysOn", { days: listWords(days.map(weekdayName)) });
}

function repeatPart(rule: TimeRule, span: boolean, allDayFirst: boolean): string {
  const n = rule.every;
  const daily = (): string => (n > 1 ? t("rule.p.everyDays", { n }) : t(allDayFirst ? "rule.p.dailyAllDay" : "rule.p.daily"));
  if (rule.repeat === "daily") return daily();
  if (rule.repeat === "monthly") {
    if (rule.month_week !== null && rule.month_weekday !== null) {
      const nth = t(`rule.nth.${rule.month_week === -1 ? "last" : rule.month_week}`);
      const weekday = weekdayName(rule.month_weekday);
      return n === 1 ? t("rule.p.monthWeek", { nth, weekday }) : t("rule.p.everyMonthsWeek", { n, nth, weekday });
    }
    const dayOfMonth = rule.month_day ?? 1;
    const day = dayOfMonth === -1 ? t("rule.p.lastDay") : t("rule.monthDayN", { n: dayOfMonth });
    return n === 1 ? t("rule.p.monthDay", { day }) : t("rule.p.everyMonthsDay", { n, day });
  }
  const days = [...new Set(rule.weekdays)].sort((a, b) => a - b);
  if (n === 1 && days.length === 7) return daily();
  if (n === 1) {
    if (span || days.length === 0) return t("rule.p.weeklySpan");
    if (sameDays(days, WORKDAYS)) return t("rule.p.weekdays");
    if (sameDays(days, WEEKEND)) return t("rule.p.weekend");
    return t("rule.p.weekly", { days: listWords(days.map(weekdayName)) });
  }
  if (span || days.length === 0) return t("rule.p.everyWeeksSpan", { n });
  return t("rule.p.everyWeeks", { n, days: inlineDays(days) });
}

/** The exceptions that have an effect and whose date is not past, as clauses: "außer am 15. Januar", "zusätzlich an 2 Tagen". */
function exceptionClauses(rule: TimeRule, today: string, inert?: InertDates): string[] {
  const year = today.slice(0, 4);
  const live = (dates: readonly string[], dead: readonly string[] | undefined): string[] => dates.filter((d) => d >= today && !dead?.includes(d));
  const one = (key: string, many: string, dates: string[]): string[] => {
    if (dates.length === 0) return [];
    if (dates.length === 1) return [t(key, { date: dateWords(dates[0]!, dates[0]!.slice(0, 4) !== year) })];
    return [t(many, { n: dates.length })];
  };
  return [...one("rule.p.skipOne", "rule.p.skipMany", live(rule.skip, inert?.inert_skip)), ...one("rule.p.addOne", "rule.p.addMany", live(rule.add, inert?.inert_add))];
}

/** "ab 19. Dezember 2026", "bis zum 1. August 2027" or "vom 19. Juli bis zum 1. August 2027": the year only on the second date when both share it. */
function dateClause(rule: TimeRule, withFrom: boolean): string | null {
  const end = rule.end_date;
  if (withFrom && end) {
    const sameYear = rule.start_date.slice(0, 4) === end.slice(0, 4);
    return t("rule.p.range", { from: dateWords(rule.start_date, !sameYear), to: dateWords(end, true) });
  }
  if (withFrom) return t("rule.p.from", { date: dateWords(rule.start_date, true) });
  if (end) return t("rule.p.until", { date: dateWords(end, true) });
  return null;
}

/**
 * The sentence of one rule. `long` heads the rule card: capitalised, with the date and exception clauses after commas
 * ("Jede 2. Woche von Freitag 16:00 bis Sonntag 18:00, ab 19. Dezember 2026, außer am 15. Januar 2027"). `short` sits
 * inside the slideshow sentence and the list row: lower case first word, no comma, "ab" only for a start still ahead
 * and "mit Ausnahmen" for the exceptions. `today` is Home Assistant's date; `inert` leaves out exceptions without effect.
 */
export function rulePhrase(rule: TimeRule, today: string, form: PhraseForm, inert?: InertDates): string {
  const time = timePart(rule);
  const body = `${repeatPart(rule, isSpanForm(rule), time.allDayFirst)} ${time.text}`;
  const exceptions = exceptionClauses(rule, today, inert);
  const aheadOfToday = rule.start_date > today;
  if (form === "long") {
    const dates = dateClause(rule, rule.every > 1 || aheadOfToday);
    return [upper(body), ...(dates ? [dates] : []), ...exceptions].join(", ");
  }
  const dates = dateClause(rule, aheadOfToday);
  return [lower(body), ...(dates ? [dates] : []), ...(exceptions.length > 0 ? [t("rule.p.withExceptions")] : [])].join(" ");
}
