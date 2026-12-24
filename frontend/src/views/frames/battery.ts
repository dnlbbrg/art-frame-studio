/**
 * Battery forecast wording and geometry, pure. A port of `copy_text.py` of the reference
 * model: durations round outward through the shared `span()` (pinned to the Python port by the vector file), dates
 * name the third of the month, a "mindestens" date rounds down. Dates reuse `thirdText` of the sleep section so the
 * panel says "Mitte März" the same way everywhere. Every sentence is a copy key (`frames.bat.*`).
 */
import type { BatteryRuntime } from "../../api/contract";
import { span } from "../../data/battery-span";
import { currentLanguage, dateFormat, dateLocale, formatClock, formatPercent, homeDate, homeDay, homeInstant, t } from "../../i18n";
import { thirdText } from "../schedules/sleep-logic";
import "./strings";

export { span };

const NB = " ";
const DAY_MS = 86_400_000;
/** Under this many days a date names the weekday too. */
const SHORT_DAYS = 14;
/** Under this many days an "at least" date names the day, later the third of a month. */
const DAY_DATE_DAYS = 56;
/** The cautious end under this many days says "Bald laden" (warning, never danger). */
export const SOON_DAYS = 7;
/** The compressed axis ends here: three years, the longest vendor figure. */
export const AXIS_MAX = 1095;
/** Axis grid lines in days; "2 Jahre" has a line but no label, it would sit on top of "3 Jahre". */
export const AXIS_TICKS: { days: number; label: string | null }[] = [
  { days: 0, label: "today" },
  { days: 7, label: "t7" },
  { days: 30.44, label: "t30" },
  { days: 91.3, label: "t91" },
  { days: 365, label: "t365" },
  { days: 730, label: null },
  { days: 1095, label: "t1095" },
];

/** The vendor's own runtime figure per generation, and the pages it comes from (backend `VENDOR`). */
const VENDOR = {
  1: { days: 730, source: "https://support.switch-bot.com/hc/en-us/articles/36276097108247" },
  2: { days: 1095, source: "https://www.switch-bot.com/products/switchbot-ai-art-frame-2" },
} as const;
/** SwitchBot's charge time of a Gen 1 frame: the only one it states. */
export const CHARGE_TIME_SOURCE = "https://support.switch-bot.com/hc/en-us/articles/36276063225495";

export type Generation = number | null;

export const vendorDays = (gen: Generation): number | null => (gen === 1 || gen === 2 ? VENDOR[gen].days : null);
export const vendorSource = (gen: Generation): string | null => (gen === 1 || gen === 2 ? VENDOR[gen].source : null);

const nb = (text: string): string => text.replace(/ /g, NB);
const at = (now: number, days: number): Date => new Date(now + days * DAY_MS);

/** The cautious end itself is the vendor ceiling for what is left (the wire merges both cap flags). */
function cappedLow(r: BatteryRuntime, gen: Generation): boolean {
  const cap = vendorDays(gen);
  return r.capped && cap !== null && r.low !== null && r.level !== null && r.low >= (cap * r.level) / 100 - 1e-6;
}

const monthName = (d: Date): string => dateFormat(dateLocale(), { month: "long" }).format(d);
const weekdayName = (d: Date): string => dateFormat(dateLocale(), { weekday: "long" }).format(d);

/** "14. Dezember" or "14 December"; with the weekday "Montag, 14. Dezember" or "Monday 14 December". */
export function dayText(date: Date, weekday = false): string {
  const de = currentLanguage() === "de";
  const day = `${homeDate(date).day}${de ? "." : ""}${NB}${monthName(date)}`;
  return weekday ? `${weekdayName(date)}${de ? "," : ""} ${day}` : day;
}

/** The year only when it differs from now's. */
const withYear = (text: string, date: Date, now: Date): string => (homeDate(date).year === homeDate(now).year ? text : `${text}${NB}${homeDate(date).year}`);

/** The last day of the last third of a month that ends on or before `date`: a "mindestens" date must not promise more than the bound. */
export function whenFloor(date: Date): Date {
  const d = homeDate(date).day;
  const today = homeDay(date);
  // the last day of its month
  if (homeDate(homeInstant(today + 1)).day === 1) return date;
  // the 20th, the 10th, else the last day of the month before
  return homeInstant(today - d + (d >= 20 ? 20 : d >= 10 ? 10 : 0));
}

/** "Anfang März 2027": the third of the month the date falls in. */
const when = (date: Date, now: Date): string => nb(thirdText(date, now));

/** A bound in days as a date: the weekday and day under two weeks, the day under eight weeks, then the third rounded down. */
function atLeastDate(days: number, nowMs: number): string {
  const now = new Date(nowMs);
  const date = at(nowMs, days);
  if (days < SHORT_DAYS) return dayText(date, true);
  if (days < DAY_DATE_DAYS) return withYear(dayText(date), date, now);
  return when(whenFloor(date), now);
}

const count = (key: string, n: number): string => t(`frames.bat.${key}`, { n: Math.ceil(n) });
const capText = (gen: Generation): string => t("frames.bat.cap", { n: Math.round((vendorDays(gen) ?? 0) / 365) });
const lang = (): "de" | "en" => currentLanguage();

/** The forecast sentence for the frame detail and the overview row. */
export function headline(r: BatteryRuntime, gen: Generation, nowMs: number): string {
  const now = new Date(nowMs);
  const cap = vendorDays(gen) !== null;
  const low = r.low ?? 0;
  if ((r.status === "estimate" || r.status === "lower_bound") && cappedLow(r, gen) && cap) return t("frames.bat.hCapped", { cap: capText(gen) });
  if (r.status === "estimate" && r.capped && cap) return t("frames.bat.hLowerCap", { when: atLeastDate(low, nowMs), cap: capText(gen) });
  if (r.status === "estimate") {
    const rng = nb(span(low, r.high, lang()));
    const date = at(nowMs, r.days ?? low);
    if (low < SHORT_DAYS) return t("frames.bat.hShort", { span: rng, day: dayText(date, true) });
    return t("frames.bat.hEstimate", { when: nb(thirdText(date, now)), span: rng });
  }
  if (r.status === "lower_bound") return t("frames.bat.hLower", { when: atLeastDate(low, nowMs) });
  if (r.status === "rising") {
    // never an empty "von  %": without the start level the sentence names only where the level is now
    if (r.rising_from === null) return t("frames.bat.hRisingTo", { time: risingTime(r), to: r.level ?? "" });
    return t("frames.bat.hRising", { time: risingTime(r), from: r.rising_from, to: r.level ?? "" });
  }
  if (r.status === "collecting") {
    const parts: string[] = [];
    if (r.missing_days > 0) parts.push(count("days", r.missing_days));
    if (r.missing_points > 0) parts.push(count("missingPoints", r.missing_points));
    let text = t("frames.bat.hCollecting", { missing: parts.join(t("frames.bat.and")) });
    // the drop gate can take weeks on a slow frame: the lower bound has a date
    if (r.bound_from && (r.missing_days === 0 || gen === 2)) {
      const day = new Date(r.bound_from);
      text += ` ${t("frames.bat.hFirstBound", { day: withYear(dayText(day), day, now) })}`;
    }
    return text;
  }
  if (r.status === "not_draining") return t("frames.bat.hFlat", { days: count("daysSince", Math.floor(r.window_days)) });
  if (r.status === "stale") {
    const since = r.last_seen ? (nowMs - Date.parse(r.last_seen)) / DAY_MS : 0;
    let text = t("frames.bat.hStale", { days: count("daysSince", Math.floor(since)) });
    if (r.low !== null) text += ` ${t("frames.bat.hStaleHold", { when: atLeastDate(r.low, nowMs) })}`;
    return text;
  }
  return t("frames.bat.hNone");
}

/** The clock time of the first rising reading ("8:15" or "8:15 AM"); the wire's rising_since is an ISO time. */
function risingTime(r: BatteryRuntime): string {
  return r.rising_since ? formatClock(r.rising_since) : "";
}

/** The overview caption: the headline, led by what was seen of the last charge while the forecast still collects. */
export function caption(r: BatteryRuntime, gen: Generation, nowMs: number): string {
  const note = r.status === "collecting" ? chargeNote(r) : null;
  return note ? `${note} ${headline(r, gen, nowMs)}` : headline(r, gen, nowMs);
}

/** The few words next to the percentage on the frame item: "noch 3 bis 4 Tage". */
export function short(r: BatteryRuntime, gen: Generation): string {
  const low = r.low ?? 0;
  if ((r.status === "estimate" || r.status === "lower_bound") && cappedLow(r, gen) && vendorDays(gen) !== null) return t("frames.bat.sCap", { cap: capText(gen) });
  if (r.status === "estimate") return t("frames.bat.sShort", { span: r.capped ? span(low, null, lang()) : span(low, r.high, lang()) });
  if (r.status === "lower_bound") return t("frames.bat.sShort", { span: span(low, null, lang()) });
  const key = { collecting: "sCollecting", rising: "sRising", not_draining: "sFlat", stale: "sStale", no_history: "sNone" }[r.status];
  return t(`frames.bat.${key}`);
}

/** The small print: what the number rests on and what it assumes. Null where there is no number. */
export function basis(r: BatteryRuntime): string | null {
  if (r.status !== "estimate" && r.status !== "lower_bound") return null;
  const days = count("daysSince", Math.floor(r.window_days));
  const since = nb(r.charged_at ? t("frames.bat.sinceCharge", { day: dayText(new Date(r.charged_at)) }) : t("frames.bat.sinceHistory"));
  const out = [t("frames.bat.basis", { days, since, used: count("points", r.drop_points) })];
  if (r.reason === "few_points") out.push(t("frames.bat.rFew", { n: 4 * r.step }));
  else if (r.reason === "wide_range") out.push(t("frames.bat.rWide"));
  else if (r.reason === "schedule_changed") out.push(t("frames.bat.rSchedule"));
  if (r.step > 1) out.push(t("frames.bat.step", { n: r.step }));
  if (r.capped) out.push(t("frames.bat.capNote"));
  return out.join(" ");
}

/** What was seen of the last charge, inferred from the level only. Null while the level rises or when none was seen. */
export function chargeNote(r: BatteryRuntime): string | null {
  if (r.status === "rising" || !r.charged_at || r.charge_from === null || r.charge_to === null) return null;
  return t("frames.bat.chargeNote", { day: dayText(new Date(r.charged_at)), from: r.charge_from, to: r.charge_to });
}

/** The status carries a cautious end: an estimate, a lower bound, or the bound a stale frame held (the sensor and the trigger count all three). */
const hasBound = (r: BatteryRuntime | null): r is BatteryRuntime & { low: number } => r !== null && (r.status === "estimate" || r.status === "lower_bound" || r.status === "stale") && r.low !== null;

/** The cautious end is under a week: charge soon. */
export const isSoon = (r: BatteryRuntime): boolean => hasBound(r) && r.low < SOON_DAYS;

/** Overview order: the cautious end, soonest first; frames without a bound go last. */
export const sortKey = (r: BatteryRuntime | null): number => (hasBound(r) ? r.low : Infinity);

/** "etwa bis Anfang März 2027" or "mindestens bis Mitte September 2028", for the summary sentence. */
export function untilText(r: BatteryRuntime, gen: Generation, nowMs: number): string | null {
  const now = new Date(nowMs);
  if (r.status === "estimate" && !r.capped) {
    const date = at(nowMs, r.days ?? r.low ?? 0);
    const text = (r.low ?? 0) < SHORT_DAYS ? dayText(date, true) : when(date, now);
    return t("frames.bat.untilAt", { when: text });
  }
  if (cappedLow(r, gen)) return short(r, gen);
  if (hasBound(r)) return t("frames.bat.untilLeast", { when: atLeastDate(r.low, nowMs) });
  return null;
}

export interface BatteryRow {
  deviceId: string;
  name: string;
  gen: Generation;
  level: number | null;
  runtime: BatteryRuntime;
}

/** The one sentence over the overview: which frame to charge next, then the others in order. */
export function summary(rows: BatteryRow[], nowMs: number): string {
  const sorted = [...rows].sort((a, b) => sortKey(a.runtime) - sortKey(b.runtime));
  const known = sorted.filter((r) => sortKey(r.runtime) < Infinity);
  const unknown = sorted.filter((r) => sortKey(r.runtime) === Infinity);
  if (known.length === 0) return t("frames.bat.noData");
  const [first, ...rest] = known;
  const until = (r: BatteryRow): string => untilText(r.runtime, r.gen, nowMs) ?? "";
  // a lower bound or a held bound has no range: "mindestens", never a point estimate
  const range = (r: BatteryRuntime): string => nb(span(r.low ?? 0, r.status === "estimate" ? r.high : null, lang()));
  const lead = isSoon(first!.runtime)
    ? t("frames.bat.next", { name: first!.name, span: range(first!.runtime), until: until(first!) })
    : t("frames.bat.ok", { name: first!.name, until: until(first!) });
  const more = rest.map((r, i) => t(i === 0 ? "frames.bat.then" : "frames.bat.also", { name: r.name, until: until(r) }));
  if (unknown.length) more.push(t("frames.bat.noneYet", { names: unknown.map((r) => r.name).join(t("frames.bat.and")) }));
  return [lead, ...more].join(" ");
}

/** Position on the compressed axis, 0 to 1: log1p(days) / log1p(three years). One week gets as much room as the years after. */
export const axisX = (days: number): number => Math.log1p(Math.max(0, Math.min(days, AXIS_MAX))) / Math.log1p(AXIS_MAX);

/** The row label for assistive tech: name, percent, the headline. */
export const rowLabel = (name: string, level: number | null, text: string): string => t("frames.bat.rowLabel", { name, percent: level === null ? "" : formatPercent(level), headline: text });
