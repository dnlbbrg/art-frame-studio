/**
 * Pure logic of the delivery history on the Activity screen: result registers, filtering, grouping by day, the
 * fact line, durations, phase timings and resend. No DOM in here. Re-exported by `logic.ts`.
 */
import { FINAL_PHASES, type DeliveryEntry } from "../../api/contract";
import { formatSpan, isSuperseded } from "../../data/delivery";
import { dateFormat, dateLocale, homeDay, homeInstant, t } from "../../i18n";
import "./strings";

/** "active": not finished yet (waiting, uploading, the frame fetching), so every entry has exactly one option besides "all". */
export type ResultFilter = "all" | "active" | "shown" | "replaced" | "unconfirmed" | "failed" | "cancelled";
export const RESULT_FILTERS: readonly ResultFilter[] = ["all", "active", "shown", "replaced", "unconfirmed", "failed", "cancelled"];

/** Which result register a delivery belongs to (expired counts as failed, superseded as cancelled). */
export function resultOf(d: DeliveryEntry): Exclude<ResultFilter, "all"> {
  if (!FINAL_PHASES.has(d.phase)) return "active";
  if (d.phase === "expired") return "failed";
  if (d.phase === "cancelled" || isSuperseded(d)) return "cancelled";
  return d.phase as "shown" | "replaced" | "unconfirmed" | "failed";
}

export interface ActivityFilter {
  result: ResultFilter;
  /** Device id, or "all". */
  frame: string;
  query: string;
}

export function filterDeliveries(list: readonly DeliveryEntry[], f: ActivityFilter): DeliveryEntry[] {
  const q = f.query.trim().toLowerCase();
  return list.filter((d) => {
    if (f.result !== "all" && resultOf(d) !== f.result) return false;
    if (f.frame !== "all" && d.device_id !== f.frame) return false;
    if (q && !(d.image_title ?? "").toLowerCase().includes(q)) return false;
    return true;
  });
}

export function countByResult(list: readonly DeliveryEntry[]): Record<ResultFilter, number> {
  const counts: Record<ResultFilter, number> = { all: list.length, active: 0, shown: 0, replaced: 0, unconfirmed: 0, failed: 0, cancelled: 0 };
  for (const d of list) {
    counts[resultOf(d)] += 1;
  }
  return counts;
}

export interface DayGroup {
  key: string;
  label: string;
  items: DeliveryEntry[];
}

export const startOfDay = (ms: number): number => homeInstant(homeDay(ms)).getTime();

/** Day heading: "Heute", "Gestern", then "Montag, 7. Dezember". */
function dayLabel(dayStart: number, nowMs: number): string {
  const today = startOfDay(nowMs);
  if (dayStart === today) return t("activity.today");
  if (dayStart === startOfDay(today - 1)) return t("activity.yesterday");
  return dateFormat(dateLocale(), { weekday: "long", day: "numeric", month: "long" }).format(dayStart);
}

/** Group newest-first deliveries by calendar day of their creation. */
export function groupByDay(list: readonly DeliveryEntry[], nowMs: number): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const d of list) {
    const day = startOfDay(Date.parse(d.created_at));
    const key = String(day);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(d);
    else groups.push({ key, label: dayLabel(day, nowMs), items: [d] });
  }
  return groups;
}

export interface ActivityFact {
  text: string;
  problem: boolean;
}

/** "Heute 14 Wechsel, alle bestätigt" or the number of problems. */
export function activityFact(list: readonly DeliveryEntry[], nowMs: number): ActivityFact {
  const today = startOfDay(nowMs);
  const mine = list.filter((d) => Date.parse(d.created_at) >= today);
  if (mine.length === 0) return { text: list.length ? t("activity.fact.none") : "", problem: false };
  const bad = mine.filter((d) => ["failed", "expired", "unconfirmed"].includes(d.phase)).length;
  const base = t("activity.fact.today", { n: mine.length });
  if (bad > 0) return { text: `${base}, ${t("activity.fact.problems", { n: bad })}`, problem: bad > 0 && mine.some((d) => d.phase === "failed") };
  const open = mine.filter((d) => !FINAL_PHASES.has(d.phase)).length;
  return { text: open > 0 ? `${base}, ${t("activity.fact.running", { n: open })}` : `${base}, ${t("activity.fact.allConfirmed")}`, problem: false };
}

/** Where a delivery came from, in plain words. Unknown sources are shown as they are. */
export function sourceLabel(source: string): string {
  switch (source) {
    case "panel":
    case "manual":
      return t("activity.source.manual");
    case "schedule":
    case "rotation":
      return t("activity.source.schedule");
    case "automation":
      return t("activity.source.automation");
    case "restore":
      return t("activity.source.restore");
    case "turn":
      return t("activity.source.turn");
    case "action":
    case "service":
      return t("activity.source.action");
    default:
      return source;
  }
}

/** Seconds a delivery took, from creation to its last update; null while it is still moving. */
function durationSeconds(d: DeliveryEntry): number | null {
  if (!FINAL_PHASES.has(d.phase)) return null;
  const s = (Date.parse(d.updated_at) - Date.parse(d.created_at)) / 1000;
  return Number.isFinite(s) ? Math.max(0, Math.round(s)) : null;
}

/** "Dauer 23 s", "Dauer 3 Min.": the ticket's span format, nothing while it runs. */
export function durationText(d: DeliveryEntry): string {
  const s = durationSeconds(d);
  if (s === null) return "";
  return t("activity.duration", { time: formatSpan(s) });
}

export interface PhaseSpan {
  id: "preparing" | "backing_up" | "evicting" | "uploading" | "confirming";
  seconds: number;
}

/** Timing keys the backend may use per phase; anything else in `timings` (progress, skipped) is not a span. */
const TIMING_KEYS: [PhaseSpan["id"], string[]][] = [
  ["preparing", ["prepare", "preparing"]],
  ["backing_up", ["backup", "backing_up"]],
  ["evicting", ["evict", "evicting"]],
  ["uploading", ["upload", "uploading"]],
  ["confirming", ["confirm", "confirming"]],
];

export function phaseSpans(d: DeliveryEntry): PhaseSpan[] {
  const spans: PhaseSpan[] = [];
  for (const [id, keys] of TIMING_KEYS) {
    const key = keys.find((k) => typeof d.timings[k] === "number" && (d.timings[k] ?? 0) > 0);
    if (key) spans.push({ id, seconds: d.timings[key] as number });
  }
  return spans;
}

/** A delivery can be sent again once it ended without the image on the frame. */
export function canResend(d: DeliveryEntry): boolean {
  return ["failed", "unconfirmed", "cancelled", "expired", "replaced"].includes(d.phase);
}
