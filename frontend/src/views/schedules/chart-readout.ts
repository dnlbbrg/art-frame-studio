import type { ReactiveController, ReactiveControllerHost } from "lit";
import { dateFormat, dateLocale, formatClock, formatMinutes, formatNumber, formatPercent, homeDay, isoOfDay, t, uses12HourClock } from "../../i18n";
import { formatBytes } from "./logic";
import "./strings";

/**
 * Readouts of the Settings charts: the
 * numbers each chart names for the hour, day, frame or storage part under the pointer, the finger or the keyboard.
 * Pure functions build the figures and the sentence; `ScrubController` moves the active mark.
 */

/** A share as text: whole percent, and "unter 1 %" for a part that is there but rounds to nothing. */
export function shareText(part: number, whole: number): string {
  if (whole <= 0) return formatPercent(0);
  const pct = (Math.max(0, part) / whole) * 100;
  return part > 0 && pct < 0.5 ? t("set.read.underOne") : formatPercent(pct);
}

/** "2026-12-12": Home Assistant's calendar day of a moment, the form the usage history dates its days in. */
export function localDay(at: Date): string {
  return isoOfDay(homeDay(at));
}

/** The start of a local hour: "14:00" with its zero on a 24 hour clock, "2:00 PM" on a 12 hour one. */
function hourLabel(hour: number): string {
  return uses12HourClock() ? formatMinutes(hour * 60) : `${String(hour).padStart(2, "0")}:00`;
}

export interface HourFigures {
  hour: number;
  calls: number;
  /** Calls from 0:00 up to the end of this hour; null for an hour still to come. */
  running: number | null;
  state: "past" | "now" | "later";
}

/** The figures of one hour of the day curve; null without 24 hours or outside them. */
export function hourFigures(hourly: readonly number[], hour: number, now: number): HourFigures | null {
  if (hourly.length !== 24 || hour < 0 || hour > 23) return null;
  const state = hour < now ? "past" : hour === now ? "now" : "later";
  const running = state === "later" ? null : hourly.slice(0, hour + 1).reduce((a, b) => a + b, 0);
  return { hour, calls: state === "later" ? 0 : (hourly[hour] ?? 0), running, state };
}

/** The busiest hour so far (the first one on a tie); null on a day without calls. */
export function peakHour(hourly: readonly number[], now: number): { hour: number; calls: number } | null {
  let best: { hour: number; calls: number } | null = null;
  for (let h = 0; h <= Math.min(now, hourly.length - 1); h += 1) {
    const calls = hourly[h] ?? 0;
    if (calls > 0 && (!best || calls > best.calls)) best = { hour: h, calls };
  }
  return best;
}

/** The readout line of the day curve: the hour under the pointer, else the busiest hour so far. */
export function hourText(hourly: readonly number[], active: number | null, now: number, share: number): string {
  if (active === null) {
    const peak = peakHour(hourly, now);
    return peak ? t("set.read.peak", { time: hourLabel(peak.hour), n: formatNumber(peak.calls) }) : "";
  }
  const f = hourFigures(hourly, active, now);
  if (!f) return "";
  const range = t("set.read.hour", { from: hourLabel(f.hour), to: hourLabel((f.hour + 1) % 24) });
  if (f.state === "later") return t("set.read.later", { range });
  const params = { range, n: f.calls, calls: formatNumber(f.calls), running: formatNumber(f.running ?? 0), share: formatNumber(share), pct: shareText(f.running ?? 0, share) };
  return t(f.state === "now" ? "set.read.now" : "set.read.past", params);
}

export interface DayFigures {
  day: string;
  used: number;
  share: number;
  /** Used against the day's share, in percent (above 100 on a spent day). */
  pct: number;
  /** Used minus the week's average, rounded. */
  diff: number;
  average: number;
}

/** The mean of the week's days, rounded; 0 for an empty week. */
export function weekAverage(history: readonly { used: number }[]): number {
  return history.length ? Math.round(history.reduce((a, h) => a + h.used, 0) / history.length) : 0;
}

/** The figures of one day of the week strip; null outside the week. */
export function dayFigures(history: readonly { day: string; used: number; share: number }[], i: number): DayFigures | null {
  const h = history[i];
  if (!h) return null;
  const average = weekAverage(history);
  return { day: h.day, used: h.used, share: h.share, pct: h.share > 0 ? (h.used / h.share) * 100 : 0, diff: h.used - average, average };
}

/** "Mi., 10.12." in the panel's language. */
function dayLabel(day: string): string {
  return dateFormat(dateLocale(), { weekday: "short", day: "numeric", month: "numeric", timeZone: "UTC" }).format(Date.parse(day));
}

/** The readout line of the week strip: the day under the pointer, else the week's average. */
export function weekText(history: readonly { day: string; used: number; share: number }[], active: number | null): string {
  if (active === null) return history.length ? t("set.read.average", { n: formatNumber(weekAverage(history)) }) : "";
  const f = dayFigures(history, active);
  if (!f) return "";
  const base = { day: dayLabel(f.day), used: formatNumber(f.used), share: formatNumber(f.share), pct: shareText(f.used, f.share) };
  if (history.length < 2 || f.diff === 0) return t(history.length < 2 ? "set.read.dayOnly" : "set.read.dayEven", base);
  return t(f.diff > 0 ? "set.read.dayAbove" : "set.read.dayBelow", { ...base, diff: formatNumber(Math.abs(f.diff)) });
}

export interface FrameUse {
  key: string;
  name: string;
  calls: number;
  /** The frame's last answer (ms), null when it has not answered yet. */
  last: number | null;
}

/** The readout line of the per-frame rows: the frame under the pointer, else the busiest frame. */
export function frameText(rows: readonly FrameUse[], active: number | null, counted: boolean): string {
  if (active === null) {
    const top = rows.reduce<FrameUse | null>((best, r) => (r.calls > 0 && (!best || r.calls > best.calls) ? r : best), null);
    return top && rows.length > 1 ? t("set.read.frameTop", { name: top.name, calls: formatNumber(top.calls) }) : "";
  }
  const r = rows[active];
  if (!r) return "";
  const params = { name: r.name, n: r.calls, calls: formatNumber(r.calls) };
  const head = t(counted ? "set.read.frame" : "set.read.framePlan", params);
  return r.last === null ? head : t("set.read.frameLast", { head, time: formatClock(r.last) });
}

export interface StoragePart {
  label: string;
  bytes: number;
  /** Pictures or files in this part; absent when the backend sends no counts. */
  count?: number;
  /** What one counted thing is: a picture of the library, or a file. */
  unit: "pictures" | "files";
}

/** The readout line of the storage register: the part under the pointer, else how many pictures the library holds. */
export function storageText(parts: readonly StoragePart[], active: number | null, total: number): string {
  if (active === null) {
    const originals = parts[0];
    return originals?.count !== undefined ? t("set.read.library", { n: originals.count, count: formatNumber(originals.count) }) : "";
  }
  const p = parts[active];
  if (!p) return "";
  const head = t("set.read.part", { label: p.label, pct: shareText(p.bytes, total) });
  if (p.count === undefined) return head;
  if (p.count === 0) return t("set.read.partEmpty", { head });
  const key = p.unit === "pictures" ? "set.read.partPictures" : "set.read.partFiles";
  return t(key, { head, n: p.count, count: formatNumber(p.count), avg: formatBytes(p.bytes / p.count) });
}

/**
 * The readout line of the budget meter at rest: how many requests are left before the reserve starts, or inside it
 * for commands; empty on a spent day (the page says so above) or without a share.
 */
export function budgetRestText(used: number, share: number, reserve: number): string {
  if (share <= 0 || used >= share) return "";
  const beforeReserve = share - reserve - used;
  if (beforeReserve > 0) return t("set.read.beforeReserve", { n: beforeReserve, count: formatNumber(beforeReserve) });
  const left = share - used;
  return t("set.read.inReserve", { n: left, count: formatNumber(left) });
}

/** The index under a pointer at `x` px from the start of a box `width` px wide split into `count` equal slots. */
export function indexAt(x: number, width: number, count: number): number | null {
  if (count <= 0 || width <= 0) return null;
  return Math.min(count - 1, Math.max(0, Math.floor((x / width) * count)));
}

/** The index a key moves to (arrows, Home, End); null for any other key. `from` null starts at `start`. */
export function stepIndex(from: number | null, key: string, count: number, start = 0): number | null {
  if (count <= 0) return null;
  const at = from ?? Math.min(count - 1, Math.max(0, start));
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return from === null ? at : Math.min(count - 1, at + 1);
    case "ArrowLeft":
    case "ArrowUp":
      return from === null ? at : Math.max(0, at - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

type ScrubHost = ReactiveControllerHost & HTMLElement;

/**
 * The active mark of a chart (an hour, a day, a frame, a storage part). A mouse shows it while it hovers; a tap
 * shows it until a tap anywhere else; the keyboard moves it with the arrows, Home and End from the focused chart,
 * and Escape hides it. The host re-renders on every change.
 */
export class ScrubController implements ReactiveController {
  active: number | null = null;
  /** Set by a tap: the readout stays when the finger lifts. */
  private pinned = false;
  private focused = false;
  private readonly outside = (e: Event): void => {
    if (!this.pinned) return;
    const path = e.composedPath();
    if (this.regions().some((r) => r !== null && path.includes(r))) return;
    this.pinned = false;
    if (!this.focused) this.set(null);
  };

  constructor(
    private readonly host: ScrubHost,
    private readonly count: () => number,
    /** Where the keyboard starts: the current hour, the last day. */
    private readonly start: () => number = () => 0,
    /**
     * Where a tap counts as on the chart; a tap anywhere else lets a pinned readout go. The host by default; a page
     * that holds several charts names the chart's own elements, or every tap on the page would count as inside.
     */
    private readonly regions: () => readonly (Element | null)[] = () => [host],
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    document.addEventListener("pointerdown", this.outside, true);
  }

  hostDisconnected(): void {
    document.removeEventListener("pointerdown", this.outside, true);
    this.pinned = false;
    this.focused = false;
    this.active = null;
  }

  set(i: number | null): void {
    const next = i === null || this.count() <= 0 ? null : Math.min(this.count() - 1, Math.max(0, i));
    if (next === this.active) return;
    this.active = next;
    this.host.requestUpdate();
  }

  /**
   * A pointer over or on mark `i`: a mouse hovers it, a finger or pen pins it. `i` null keeps the mark another part
   * already set (the meter names its segment by event); a tap that lands on no mark pins nothing.
   */
  pointer(e: PointerEvent, i: number | null): void {
    if (e.pointerType !== "mouse") {
      // a finger pins the mark it lands on and scrubs while it slides along the chart
      if (e.type === "pointerdown") this.pinned = i !== null || this.active !== null;
      else if (!this.pinned) return;
    }
    if (i !== null) this.set(i);
  }

  /** The mouse left the chart: the readout goes unless a tap or the keyboard holds it. */
  leave(e: PointerEvent): void {
    if (e.pointerType === "mouse" && !this.pinned && !this.focused) this.set(null);
  }

  key(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      if (this.active === null) return;
      this.pinned = false;
      this.set(null);
      e.preventDefault();
      return;
    }
    const next = stepIndex(this.active, e.key, this.count(), this.start());
    if (next === null) return;
    e.preventDefault();
    this.set(next);
  }

  /** Keyboard focus shows the starting mark at once; a mouse press only focuses. */
  focus(e: FocusEvent): void {
    this.focused = true;
    const target = e.composedPath()[0];
    if (this.active === null && target instanceof Element && target.matches(":focus-visible")) this.set(this.start());
  }

  blur(): void {
    this.focused = false;
    if (!this.pinned) this.set(null);
  }
}
