/**
 * The one sentence that says what a slideshow does, and the first line of its list row: how often (`everyPhrase`),
 * when (its rules, `rulePhrase` in the short form) and only while (its conditions). Words only, no date arithmetic.
 */
import type { Rotation, RotationStatus, TimeRule } from "../../api/contract";
import { t } from "../../i18n";
import { intervalProblem } from "../frames/shows-logic";
import { conditionParts, type ConditionNames } from "./conditions-logic";
import { listWords, rulePhrase, type InertDates } from "./rules-logic";

const DAY = 1440;
const WEEK = 7 * DAY;

type Sentenced = Pick<Rotation, "interval_minutes" | "order" | "source" | "rules" | "outside" | "conditions">;

export interface SentenceContext {
  /** Home Assistant's date, as in `rulePhrase`. */
  today: string;
  /** Where the pictures come from, already in its case: "dem Album Kinderzimmer", "der ganzen Bibliothek". */
  source: string;
  /** The same for the albums with these ids: the rules that have their own, asked only when `outside` is "source". */
  albumsOf: (ids: string[]) => string;
  /** The preview's inert exception dates by rule id. */
  inert?: Readonly<Record<string, InertDates>>;
  names: ConditionNames;
  status?: RotationStatus;
}

/**
 * "alle 15 Minuten", "stündlich", "alle 3 Stunden", "einmal am Tag", "alle 2 Tage", "einmal pro Woche": the interval
 * inside a sentence. Only exactly one day reads as "einmal am Tag", a longer whole number of days says its days. An
 * interval that cannot be saved (an emptied field) names no rhythm: the field says what is wrong with it.
 */
export function everyPhrase(minutes: number): string {
  if (intervalProblem(minutes)) return t("every.unset");
  if (minutes === WEEK) return t("every.week");
  if (minutes === DAY) return t("every.day");
  if (minutes > DAY && minutes % DAY === 0) return t("every.days", { n: minutes / DAY });
  if (minutes === 60) return t("every.hour");
  if (minutes % 60 === 0) return t("every.hours", { n: minutes / 60 });
  return t("every.minutes", { n: minutes });
}

/** The rules as one clause: one rule alone, two joined by "und", three or more only counted. */
export function rulesClause(rules: readonly TimeRule[], ctx: SentenceContext, many: string): string {
  if (rules.length === 0) return "";
  if (rules.length > 2) return t(many, { n: rules.length });
  return listWords(rules.map((r) => rulePhrase(r, ctx.today, "short", ctx.inert?.[r.id])));
}

/** `{when}`: ", jeden Mittwoch von 14:00 bis 18:00". With `outside` "source" only the rules without an album; the others get their own sentence. */
function when(r: Sentenced, ctx: SentenceContext): string {
  const own = r.outside === "source" && r.rules.some((x) => x.album_id !== "");
  const rules = own ? r.rules.filter((x) => x.album_id === "") : r.rules;
  return rules.length === 0 ? "" : `, ${rulesClause(rules, ctx, "sum.many")}`;
}

/** `{while}`: ", solange jemand zu Hause ist und Gästemodus aus ist". */
function whileClause(r: Sentenced, ctx: SentenceContext): string {
  const parts = conditionParts(r.conditions ?? [], ctx.names, ctx.status);
  return parts.length === 0 ? "" : t("sum.while", { parts: listWords(parts) });
}

/**
 * "Wechselt stündlich zu einem zufälligen Bild aus dem Album Kinderzimmer, jede 2. Woche von Freitag 16:00 bis Sonntag
 * 18:00 ab 19. Dezember 2026 und jeden Mittwoch von 14:00 bis 18:00, solange jemand zu Hause ist."
 */
export function slideshowSentence(r: Sentenced, ctx: SentenceContext): string {
  const key = r.source === "frame" ? "sum.frame" : `sum.${r.order}`;
  const first = t(key, { every: everyPhrase(r.interval_minutes), source: ctx.source, when: when(r, ctx), while: whileClause(r, ctx) });
  const own = r.outside === "source" ? r.rules.filter((x) => x.album_id !== "") : [];
  if (own.length === 0) return first;
  const albums = ctx.albumsOf([...new Set(own.map((x) => x.album_id))]);
  return `${first} ${t("sum.outside", { albums, rules: rulesClause(own, ctx, "sum.outsideMany") })}`;
}

/** Line 1 of a list row: "Wechselt stündlich, jede 2. Woche von Freitag 16:00 bis Sonntag 18:00 und jeden Mittwoch von 14:00 bis 18:00", no source, no final period. */
export function rowLine(r: Sentenced, ctx: SentenceContext): string {
  return t("row.line", { every: everyPhrase(r.interval_minutes), when: when(r, ctx), while: whileClause(r, ctx) });
}
