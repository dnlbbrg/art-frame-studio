/**
 * The words of one occurrence of a rule ("Heute 14:00 bis 18:00", "Samstag, 19. Dezember, 0:00 bis Sonntag, 20. Dezember,
 * 18:00") for "Die nächsten Male", the collapsed rule card and the "Ab" helper, and the accessible name of a day of the
 * month view. Dates are ISO dates of Home Assistant's calendar, handled as UTC day numbers; `today` is Home Assistant's date.
 */
import type { TimeRule, WallOccurrence } from "../../api/contract";
import { formatMinutes, t } from "../../i18n";
import { isAllDay, type DayBar } from "./rule-draft";
import { clockWords, dateWithWeekday, weekdayName } from "./rules-logic";

const DAY_MS = 86_400_000;
const shift = (iso: string, days: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** A day as the lines say it: "Heute", "Morgen", else the date written out (with the year when it is not the year of `today`). */
function dayWords(iso: string, today: string): { text: string; written: boolean } {
  if (iso === today) return { text: t("when.today"), written: false };
  if (iso === shift(today, 1)) return { text: t("when.tomorrow"), written: false };
  return { text: dateWithWeekday(iso, iso.slice(0, 4) !== today.slice(0, 4)), written: true };
}

/** A day and a time: a comma separates them only when the day is written out. */
function dayAt(iso: string, clock: string, today: string): string {
  const day = dayWords(iso, today);
  return `${day.text}${day.written ? "," : ""} ${clockWords(clock)}`;
}

/** Where a running occurrence ends: "18:00" the same day, else the day and the time. */
export function runningUntil(o: WallOccurrence, today: string): string {
  return o.start_date === o.end_date || o.end_date === today ? clockWords(o.end_time) : dayAt(o.end_date, o.end_time, today);
}

/**
 * One occurrence in words: "Heute 14:00 bis 18:00", "Morgen, ganztägig", "Freitag, 1. Januar 2027, 16:00 bis Sonntag, 3. Januar
 * 2027, 18:00". A running one reads "Jetzt bis 18:00" (the same day) or "Jetzt bis Sonntag, 20. Dezember, 18:00".
 */
export function occurrenceWords(o: WallOccurrence, today: string): string {
  const range = (from: string, to: string): string => t("when.range", { from, to });
  if (o.all_day) {
    const last = shift(o.end_date, -1);
    const days = last === o.start_date ? dayWords(o.start_date, today).text : range(dayWords(o.start_date, today).text, dayWords(last, today).text);
    return `${days}, ${t("when.allDay")}`;
  }
  const sameDay = o.start_date === o.end_date;
  if (o.now) return t("when.now", { end: runningUntil(o, today) });
  if (sameDay) return `${dayWords(o.start_date, today).text}${dayWords(o.start_date, today).written ? "," : ""} ${range(clockWords(o.start_time), clockWords(o.end_time))}`;
  return range(dayAt(o.start_date, o.start_time, today), dayAt(o.end_date, o.end_time, today));
}

/** What a bar says of the time: "16:00 bis 18:00", "ganztägig", "bis Sonntag 18:00" while it goes on, "seit Freitag 16:00" on a later day. */
function spanOf(bar: DayBar, date: string, rule: TimeRule | undefined): string {
  const own = rule !== undefined && bar.rule_id === rule.id;
  if (own && isAllDay(rule)) return t("when.allDay");
  if (own && bar.nominal < date) return t("month.since", { day: weekdayName(weekdayIndex(bar.nominal)), time: clockWords(rule.start) });
  if (own && rule.end_day > 0) {
    const end = shift(bar.nominal, rule.end_day);
    if (end > date) return t("month.continues", { day: weekdayName(weekdayIndex(end)), time: clockWords(rule.end) });
  }
  if (own) return t("when.range", { from: clockWords(rule.start), to: clockWords(rule.end) });
  if (bar.from === 0 && bar.to === 1440) return t("when.allDay");
  return t("when.range", { from: formatMinutes(bar.from), to: formatMinutes(bar.to % 1440) });
}

/** 0 Monday to 6 Sunday of an ISO date. */
const weekdayIndex = (iso: string): number => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;

/**
 * The accessible name of a day of the month view: its state for this rule and what a tap does. Of this rule's bars on the day the
 * tap acts on the one whose own date it is, else the one that started latest (`toggleDay`).
 */
export function labelFor(date: string, bars: readonly DayBar[], rule: TimeRule): string {
  const day = dateWithWeekday(date);
  const mine = bars.filter((b) => b.rule_id === rule.id);
  const hit = mine.find((b) => b.nominal === date) ?? [...mine].sort((a, b) => (a.nominal < b.nominal ? 1 : -1))[0];
  if (hit) {
    if (hit.state === "skipped") return t("month.skipped", { day });
    return t(hit.state === "added" ? "month.added" : "month.runs", { day, span: spanOf(hit, date, rule) });
  }
  const other = bars[0];
  return other ? t("month.other", { day, span: spanOf(other, date, undefined) }) : t("month.none", { day });
}
