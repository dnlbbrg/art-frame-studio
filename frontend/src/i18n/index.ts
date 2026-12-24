/**
 * Two languages, German and English. English is the fallback. Language follows
 * `hass.locale.language` ("de*" is German, everything else English); there is no own switch.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import de from "./de.json";
import en from "./en.json";
import { dateFormat, numberFormat as sharedNumberFormat, pluralRules } from "./intl";
import { homeDay, untilMidnight } from "./zone";

export { dateFormat, listFormat, setTimeZone } from "./intl";
export * from "./zone";

export type Lang = "de" | "en";
export type Params = Record<string, string | number>;

export const dictionaries: Record<Lang, Record<string, string>> = { de, en };

/**
 * Gap between a number and its unit. The no-break space (see GROUP): U+202F
 * renders about 1.7 px wide in the fallback font, so "1,5MB" read as stuck together.
 */
export const UNIT_GAP = "\u00a0";
/**
 * German thousands gap, the same character as UNIT_GAP. Not U+202F: faces in the font stack without U+202F fall back to one that
 * draws it about 1.7 px wide at 16 px, so "1 840" read as "1840". The no-break space stays visible
 * (about 3.4 px) and still never breaks a number across lines.
 */
const GROUP = "\u00a0";

/**
 * One shared glossary term (`term.*` in de.json and en.json, src/i18n/glossary.md) for a view's own string table, so
 * "Gespeichert" or "Speichern" is written once for every view.
 */
export function term(lang: Lang, key: `term.${string}`): string {
  return dictionaries[lang][key] ?? key;
}

let current: Lang = "en";
let timeFormat: "12" | "24" | "system" | "auto" = "auto";
/** The language tag Home Assistant sent ("de-AT", "en-GB"), kept for dates and numbers; `current` only picks the words. */
let tag = "en";
let numberFormat: NumberSetting = "language";
let weekStart = "language";
const listeners = new Set<() => void>();

/** Home Assistant's `number_format` profile setting. */
type NumberSetting = "language" | "system" | "comma_decimal" | "decimal_comma" | "space_comma" | "none";
const NUMBER_SETTINGS: readonly string[] = ["language", "system", "comma_decimal", "decimal_comma", "space_comma", "none"];
/** The slice of Home Assistant's `hass.locale` that formats numbers, times and weeks. */
export interface LocaleSettings {
  time_format?: string;
  number_format?: string;
  first_weekday?: string;
}
const WEEKDAY_NAMES = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

export function resolveLanguage(code: string | undefined | null): Lang {
  return code && code.toLowerCase().startsWith("de") ? "de" : "en";
}

export function currentLanguage(): Lang {
  return current;
}

export function setLanguage(code: string | undefined | null, hourFormat?: string, more: LocaleSettings = {}): void {
  const next = resolveLanguage(code);
  const nextFormat = hourFormat === "12" || hourFormat === "24" || hourFormat === "system" ? hourFormat : "auto";
  const nextTag = validTag(code);
  const nextNumbers = NUMBER_SETTINGS.includes(more.number_format ?? "") ? (more.number_format as NumberSetting) : "language";
  const nextWeek = more.first_weekday && WEEKDAY_NAMES.includes(more.first_weekday) ? more.first_weekday : "language";
  if (next === current && nextFormat === timeFormat && nextTag === tag && nextNumbers === numberFormat && nextWeek === weekStart) return;
  const changed = next !== current;
  current = next;
  timeFormat = nextFormat;
  tag = nextTag;
  numberFormat = nextNumbers;
  weekStart = nextWeek;
  if (changed || listeners.size) for (const fn of [...listeners]) fn();
}

function validTag(code: string | undefined | null): string {
  try {
    return code ? (Intl.getCanonicalLocales(code)[0] ?? "en") : "en";
  } catch {
    return "en";
  }
}

/**
 * The locale every date, weekday, month and list word is written in: the region Home Assistant sent ("de-AT",
 * "en-US"), else German or British English ("19 December", "a, b and c"), the one English the panel reads in.
 */
export function dateLocale(): string {
  if (tag.includes("-") && tag.split("-")[0] === current) return tag;
  return current === "de" ? "de" : "en-GB";
}

/** The locale clock times follow: the region Home Assistant sent, else the bare language ("en" writes 4:00 PM and 12 h, "de" 24 h). */
function clockLocale(): string {
  return tag.split("-")[0] === current ? tag : current;
}

/** The locale numbers are written in, after Home Assistant's `number_format` (language, system, 1,234.5, 1.234,5, 1 234,5, 1234.5). */
function numberLocale(): string {
  switch (numberFormat) {
    case "system":
      return globalThis.navigator?.language || dateLocale();
    case "comma_decimal":
    case "none":
      return "en-US";
    case "decimal_comma":
      return "de-DE";
    case "space_comma":
      return "fr-FR";
    default:
      return dateLocale();
  }
}

/** True when clock times are written with AM and PM: Home Assistant's `time_format`, else what the language does ("system": the browser). */
export function uses12HourClock(): boolean {
  if (timeFormat === "12" || timeFormat === "24") return timeFormat === "12";
  const locale = timeFormat === "system" ? globalThis.navigator?.language || clockLocale() : clockLocale();
  return dateFormat(locale, { hour: "numeric" }).resolvedOptions().hour12 === true;
}

/** The day a week starts on, 0 for Monday to 6 for Sunday: Home Assistant's `first_weekday`, else the language's calendar. */
export function firstWeekday(): number {
  const named = WEEKDAY_NAMES.indexOf(weekStart);
  if (named >= 0) return named;
  const locale = new Intl.Locale(dateLocale()) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
  const day = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay;
  // shortcut: without week data (older Firefox) only the regions that start on Sunday are named, add a region when a report says so
  return day ? day - 1 : ["US", "CA", "MX", "JP", "BR", "IL"].includes(locale.region ?? "") ? 6 : 0;
}

export function onLanguageChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** A count (`n`, `count`) is written the way the locale groups thousands ("1.840 Bilder"), every other value as it is. */
function shown(key: string, value: string | number): string {
  return typeof value === "number" && (key === "n" || key === "count") ? formatNumber(value) : String(value);
}

function interpolate(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? shown(k, params[k]!) : m));
}

/**
 * Translate a key. When `params.n` is a number and `key.one`/`key.other` exist, the plural form
 * for the current language is used. Unknown keys fall back to English, then to the key itself.
 */
export function t(key: string, params?: Params): string {
  let k = key;
  if (typeof params?.n === "number") {
    const form = pluralRules(current).select(params.n);
    const plural = `${key}.${form === "one" ? "one" : "other"}`;
    if (plural in dictionaries[current] || plural in dictionaries.en) k = plural;
  }
  const raw = dictionaries[current][k] ?? dictionaries.en[k] ?? key;
  return interpolate(raw, params);
}

/** Lit controller: re-renders the host when the language changes. */
export class LocalizeController implements ReactiveController {
  private off?: () => void;
  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this);
  }
  hostConnected(): void {
    this.off = onLanguageChange(() => this.host.requestUpdate());
  }
  hostDisconnected(): void {
    this.off?.();
  }
}

/* ------------------------------------------------------------------ formatting */

/**
 * Locale number. German groups thousands with a no-break space ("1 840") instead of the Intl period, which reads like a decimal point next to times and sizes.
 */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  const parts = sharedNumberFormat(numberLocale(), numberFormat === "none" ? { ...options, useGrouping: false } : options).formatToParts(value);
  // a space as the group is always the visible no-break one; the German period only for the language's own style
  return parts.map((p) => (p.type === "group" && (/\s/.test(p.value) || (current === "de" && numberFormat === "language")) ? GROUP : p.value)).join("");
}

/** German `52 %` with a no-break space (DIN 5008), English `52%` without one. */
export function formatPercent(percent: number): string {
  return `${formatNumber(Math.round(percent))}${current === "de" ? UNIT_GAP : ""}%`;
}

/** `23 s` with a no-break space. */
export function formatSeconds(seconds: number): string {
  return `${formatNumber(Math.round(seconds))}${UNIT_GAP}s`;
}

/** Clock time as Home Assistant's `time_format` says: 24 h for German and 12 h for English unless it is set. */
export function formatClock(date: Date | string | number, timeZone?: string): string {
  const d = date instanceof Date ? date : new Date(date);
  // "9:19 AM" never breaks between the time and AM or PM
  return dateFormat(clockLocale(), { hour: "numeric", minute: "2-digit", hour12: uses12HourClock(), ...(timeZone ? { timeZone } : {}) })
    .format(d)
    .replace(/[\s\u202f]+(?=[AaPp]\.?[Mm])/, UNIT_GAP);
}

/** A bare clock time from minutes since midnight ("7:00" for 420 and for 1860), written like `formatClock` and the same in every time zone. */
export function formatMinutes(minutes: number): string {
  return formatClock(minutes * 60_000, "UTC");
}

/** The start of something that may have lasted for days: "3:29" today, "Sonntag, 3:29" within the week, "12. Dezember" before that. `short` for a label one line high: "3:29", "So", "12.12.". */
export function formatSince(date: Date | string | number, nowMs = Date.now(), short = false): string {
  const d = new Date(date);
  const days = homeDay(nowMs) - homeDay(d);
  if (days <= 0) return formatClock(d);
  if (short) return dateFormat(dateLocale(), days < 7 ? { weekday: "short" } : { day: "numeric", month: "numeric" }).format(d);
  if (days < 7) return `${dateFormat(dateLocale(), { weekday: "long" }).format(d)}, ${formatClock(d)}`;
  return dateFormat(dateLocale(), { day: "numeric", month: "long" }).format(d);
}

/** A whole hour as an axis label: "06" on a 24 hour clock, "6 AM" on a 12 hour one. */
export function formatHour(hour: number): string {
  if (!uses12HourClock()) return String(hour).padStart(2, "0");
  return dateFormat(clockLocale(), { hour: "numeric", hour12: true, timeZone: "UTC" })
    .format(hour * 3_600_000)
    .replace(/[\s\u202f]+(?=[AaPp]\.?[Mm])/, UNIT_GAP);
}

/** Hours and minutes until Home Assistant's midnight, spelled out ("9 Stunden und 28 Minuten"): when the request budget starts over. */
export function countdownText(now: Date = new Date()): string {
  const left = Math.ceil(untilMidnight(now) / 60_000);
  const hours = Math.floor(left / 60);
  const minutes = left % 60;
  const h = t("countdown.hours", { n: hours });
  const m = t("countdown.minutes", { n: minutes });
  if (!hours) return m;
  return minutes ? t("countdown.and", { a: h, b: m }) : h;
}

/** The one reason line for a used-up budget, with its live countdown in the same words as the banner. */
export function budgetExhaustedText(now: Date = new Date()): string {
  return t("banner.exhausted", { time: countdownText(now) });
}

/** Age text such as `47 Min.`, `3 Std.`, `2 Tg.`. */
export function formatAge(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return t("ago.now");
  if (min < 60) return t("ago.minutes", { n: min });
  const h = Math.floor(min / 60);
  if (h < 48) return t("ago.hours", { n: h });
  return t("ago.days", { n: Math.floor(h / 24) });
}

/** Pick the display name of something that is either a string or a per-language record. */
export function localName(name: string | Record<string, string>): string {
  if (typeof name === "string") return name;
  return name[current] ?? name.en ?? Object.values(name)[0] ?? "";
}
