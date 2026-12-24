/**
 * Pure schedule logic: the active spans of the rules, planned changes, next runs, the budget estimate.
 * Days follow the contract (0 = Monday). Times are minutes since midnight on Home Assistant's clock.
 */
import type { FrameEntry, Place, Rotation, RotationDraft, Usage } from "../../api/contract";
import { dayOfIso, formatNumber, homeDay, homeInstant, homeMinutes, UNIT_GAP, weekdayOfDay } from "../../i18n";
import { REAUTH_HREF } from "../../nav";

export const DAY_MIN = 1440;
export const WEEK = [0, 1, 2, 3, 4, 5, 6] as const;
export const MIN_INTERVAL = 15;

export interface Span {
  start: number;
  end: number;
}

/** "07:30" to 450. NaN when the text is not a clock time. "24:00" counts as the end of the day. */
export function parseClock(text: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!m) return Number.NaN;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24 || (h === 24 && min > 0)) return Number.NaN;
  return h * 60 + min;
}

export function clockText(minutes: number): string {
  const m = Math.max(0, Math.min(DAY_MIN, Math.round(minutes)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Monday based weekday of a date. */
export function weekdayOf(date: Date): number {
  return weekdayOfDay(homeDay(date));
}

export const minutesOf = homeMinutes;

/** A rotation the scheduler acts on: switched on and not static (a static setting is stored, never run). */
export function isRunning(r: Pick<Rotation, "enabled"> & Partial<Pick<Rotation, "mode">>): boolean {
  return r.enabled && r.mode !== "static";
}

/** A rotation's active stretches on the day of `date` as minutes of that day, cut from the spans the backend sent. */
export function activeSpansOn(r: Rotation, date: Date): { span: Span; albumId: string }[] {
  if (r.rules.length === 0) return [{ span: { start: 0, end: DAY_MIN }, albumId: r.album_id }];
  // a draft that was never sent has rules but no spans yet
  if (!r.spans) return [];
  const from = homeInstant(homeDay(date)).getTime();
  const to = homeInstant(homeDay(date) + 1).getTime();
  const inside = r.spans
    .map((s) => ({ start: Math.max(Date.parse(s.start), from), end: Math.min(Date.parse(s.end), to), albumId: s.album_id || r.album_id }))
    .filter((s) => s.end > s.start)
    .map((s) => ({ span: { start: minutesOf(new Date(s.start)), end: s.end === to ? DAY_MIN : minutesOf(new Date(s.end)) }, albumId: s.albumId }));
  if (r.outside !== "source") return inside;
  // outside the rules the slideshow runs with its own source
  const gaps = subtractSpans(
    [{ start: 0, end: DAY_MIN }],
    inside.map((a) => a.span),
  );
  return [...inside, ...gaps.map((span) => ({ span, albumId: r.album_id }))].sort((a, b) => a.span.start - b.span.start);
}

/** Spans in which a rotation may change images on a weekday, before sleep: the coming one (first date from `spans_from`, else today). No rules means the whole day. */
export function activeSpans(r: Rotation, day: number): { span: Span; albumId: string }[] {
  const base = r.spans_from ? dayOfIso(r.spans_from) : homeDay(Date.now());
  return activeSpansOn(r, homeInstant(base + ((day - weekdayOfDay(base) + 7) % 7)));
}

export function subtractSpans(spans: Span[], cut: Span[]): Span[] {
  let out = spans;
  for (const c of cut) {
    out = out.flatMap((s) => {
      if (c.end <= s.start || c.start >= s.end) return [s];
      const parts: Span[] = [];
      if (c.start > s.start) parts.push({ start: s.start, end: c.start });
      if (c.end < s.end) parts.push({ start: c.end, end: s.end });
      return parts;
    });
  }
  return out;
}

export interface PlannedChange {
  at: number;
  albumId: string;
}

const changesIn = (spans: { span: Span; albumId: string }[], interval: number, sleep: Span[]): PlannedChange[] => {
  const out: PlannedChange[] = [];
  for (const { span, albumId } of spans) {
    for (const part of subtractSpans([span], sleep)) {
      for (let at = part.start; at < part.end; at += interval) out.push({ at, albumId });
    }
  }
  return out.sort((a, b) => a.at - b.at);
};

/** The least minutes between two changes of a frame, like the scheduler: a battery below 30 % makes it at least 30. */
export function dwellOf(r: Pick<Rotation, "interval_minutes">, battery: number | null | undefined): number {
  // shortcut: a frame whose battery forecast slows it further is counted at the plain pace, upgrade when the backend sends the dwell of a stored slideshow
  return Math.max(r.interval_minutes, typeof battery === "number" && battery < 30 ? 30 : 1);
}

/** The changes the scheduler makes in the open `parts` (in order): one as soon as a part is open and the dwell since the last one is over, the first not before `due`. */
export function changesFrom(parts: Span[], dwell: number, due = -Infinity): number[] {
  const out: number[] = [];
  let next = due;
  for (const part of parts) {
    for (next = Math.max(next, part.start); next < part.end; next += dwell) out.push(next);
  }
  return out;
}

/** Planned image changes on a weekday: every interval from the start of each active stretch (after the `sleep` spans end). */
export function plannedChanges(r: Rotation, day: number, sleep: Span[] = []): PlannedChange[] {
  return changesIn(activeSpans(r, day), Math.max(1, r.interval_minutes), sleep);
}

/**
 * The next planned change after `from`: the next 8 dates by their spans, else the backend's `next_start` (a rule that
 * starts further out); `sleepOn` gives the spans a weekday sleeps. Own arithmetic, a grid from the start of each active
 * stretch: what the scheduler really does next is the frame's `next_change` (`nextChangeFor` in sleep-next.ts).
 */
export function nextRun(r: Rotation, from: Date, sleepOn?: (day: number) => Span[]): { at: Date; albumId: string } | null {
  if (!isRunning(r)) return null;
  for (let offset = 0; offset <= 7; offset++) {
    const day = homeDay(from) + offset;
    const floor = offset === 0 ? minutesOf(from) : -1;
    const hit = changesIn(activeSpansOn(r, homeInstant(day)), Math.max(1, r.interval_minutes), sleepOn?.(weekdayOfDay(day)) ?? []).find((c) => c.at > floor);
    if (hit) return { at: homeInstant(day, hit.at), albumId: hit.albumId };
  }
  const start = r.next_start ? new Date(r.next_start) : null;
  if (!start || start <= from) return null;
  return { at: start, albumId: r.spans?.find((s) => Date.parse(s.start) === start.getTime())?.album_id || r.album_id };
}

/** Shortest interval that keeps the request budget for this many frames (design rule R21). */
export function minIntervalMinutes(frameCount: number): number {
  return Math.max(MIN_INTERVAL, Math.ceil((Math.max(1, frameCount) * 7.5) / 5) * 5);
}

/** Average planned changes per day over the week for one frame. */
export function changesPerDay(r: Rotation): number {
  return WEEK.reduce<number>((sum, d) => sum + plannedChanges(r, d).length, 0) / 7;
}

/** Requests one change costs at most, like the backend's `calls_per_change`: a step on the frame's own pictures 3, an uploaded picture 11. */
export function callsPerChange(r: Pick<Partial<Rotation>, "source">): number {
  return r.source === "frame" ? 3 : 11;
}

/** Estimated requests per day of one rotation for `frameCount` frames. */
export function callsPerDay(r: Rotation, frameCount: number): number {
  return Math.round(changesPerDay(r) * Math.max(1, frameCount) * callsPerChange(r));
}

export type BudgetLevel = "ok" | "tight" | "over";

/** `over` above the share, `tight` from 85 % of it. */
export function budgetLevel(total: number, share: number): BudgetLevel {
  if (share <= 0) return "ok";
  return total > share ? "over" : total >= share * 0.85 ? "tight" : "ok";
}

/** Today's calls per frame: counted by the backend when it sends them, else what the schedules will do. */
export function perFrameCalls(usage: Usage, rotations: Rotation[], places: Place[], frames: FrameEntry[]): { rows: { f: FrameEntry; calls: number }[]; total: number; counted: boolean } {
  if (usage.by_device) {
    const by = usage.by_device;
    const rows = frames.map((f) => ({ f, calls: by[f.info.device_id] ?? 0 }));
    return {
      rows,
      total: Math.max(
        1,
        rows.reduce((sum, x) => sum + x.calls, 0),
      ),
      counted: true,
    };
  }
  const scheduled = rotations.filter(isRunning).map((r) => ({ r, ids: targetFrameIds(r, places, rotations) }));
  const rows = frames.map((f) => ({ f, calls: scheduled.reduce((sum, { r, ids }) => (ids.includes(f.info.device_id) ? sum + callsPerDay(r, 1) : sum), 0) }));
  return {
    rows,
    total: Math.max(
      1,
      rows.reduce((sum, x) => sum + x.calls, 0),
    ),
    counted: false,
  };
}

/** Frames that have an own setting: a frame rotation that replaces its walls', enabled or not. */
export function ownFrameIds(rotations: Pick<Rotation, "target_type" | "target_id" | "replaces_place">[]): Set<string> {
  return new Set(rotations.filter((r) => r.target_type === "frame" && r.replaces_place).map((r) => r.target_id));
}

/**
 * Frames a target reaches: the frame itself, or every frame placed in the place. With `rotations` a place leaves out
 * the frames that have an own setting, like the backend's `_targets`.
 */
export function targetFrameIds(r: Pick<Rotation, "target_type" | "target_id">, places: Place[], rotations: Pick<Rotation, "target_type" | "target_id" | "replaces_place">[] = []): string[] {
  if (r.target_type === "frame") return [r.target_id];
  const place = places.find((p) => p.id === r.target_id);
  if (!place) return [];
  const own = ownFrameIds(rotations);
  return [...new Set(place.placements.map((p) => p.device_id))].filter((id) => !own.has(id));
}

/**
 * Other active schedules that drive a frame of the draft in the same hours: both then change that frame, each at its
 * own interval (the backend runs every rotation of a frame on its own). Sleep is left out: it silences both alike.
 */
export function sharedWith(draft: RotationDraft, rotations: Rotation[], places: Place[], editingId: string | null): { rotation: Rotation; deviceIds: string[] }[] {
  if (!isRunning(draft)) return [];
  const others = rotations.filter((r) => r.id !== editingId);
  const mine = new Set(targetFrameIds(draft, places, others));
  const meets = (r: Rotation, d: number): boolean => activeSpans(draft as Rotation, d).some((a) => activeSpans(r, d).some((b) => a.span.start < b.span.end && b.span.start < a.span.end));
  return rotations
    .filter((r) => isRunning(r) && r.id !== editingId)
    .flatMap((rotation) => {
      const deviceIds = targetFrameIds(rotation, places, others).filter((id) => mine.has(id));
      return deviceIds.length > 0 && WEEK.some((d) => meets(rotation, d)) ? [{ rotation, deviceIds }] : [];
    });
}

export interface Block {
  rotationId: string;
  albumId: string;
  start: number;
  end: number;
}

export interface DayRow {
  blocks: Block[];
  quiet: Span[];
  ticks: { at: number; rotationId: string }[];
}

/** What one frame's track shows on one weekday: blocks of active spans, the `sleep` spans of its plans, change ticks. */
export function dayRow(rotations: Rotation[], places: Place[], deviceId: string, day: number, sleep: Span[] = []): DayRow {
  const row: DayRow = { blocks: [], quiet: [...sleep], ticks: [] };
  for (const r of rotations) {
    if (!isRunning(r) || !targetFrameIds(r, places, rotations).includes(deviceId)) continue;
    for (const { span, albumId } of activeSpans(r, day)) {
      for (const s of subtractSpans([span], sleep)) row.blocks.push({ rotationId: r.id, albumId, start: s.start, end: s.end });
    }
    for (const c of plannedChanges(r, day, sleep)) row.ticks.push({ at: c.at, rotationId: r.id });
  }
  row.blocks.sort((a, b) => a.start - b.start);
  return row;
}

export interface AgendaItem {
  at: Date;
  rotation: Rotation;
  albumId: string;
}

/** Next change of every enabled rotation, soonest first. */
export function agenda(rotations: Rotation[], from: Date): AgendaItem[] {
  return rotations
    .flatMap((rotation) => {
      const next = nextRun(rotation, from);
      return next ? [{ at: next.at, rotation, albumId: next.albumId }] : [];
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** The next `count` changes across every enabled rotation, soonest first (a rotation may come up more than once). */
export function upcoming(rotations: Rotation[], from: Date, count: number): AgendaItem[] {
  const out: AgendaItem[] = [];
  for (const rotation of rotations) {
    let at = from;
    for (let i = 0; i < count; i++) {
      const next = nextRun(rotation, at);
      if (!next) break;
      out.push({ at: next.at, rotation, albumId: next.albumId });
      at = next.at;
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, count);
}

/** Whole days between two dates by calendar (0 today, 1 tomorrow). */
export function dayDistance(date: Date, from: Date): number {
  return homeDay(date) - homeDay(from);
}

/** The target a new schedule starts with when none is given: the first place, else the first frame. */
export function firstTarget(places: Place[], frames: FrameEntry[]): { type: Rotation["target_type"]; id: string } | undefined {
  const place = places[0];
  if (place) return { type: "place", id: place.id };
  const frame = frames[0];
  return frame ? { type: "frame", id: frame.info.device_id } : undefined;
}

/** A fresh rotation for the editor. */
export function blankRotation(albumId: string, target?: { type: Rotation["target_type"]; id: string }): Omit<Rotation, "id"> {
  return {
    target_type: target?.type ?? "frame",
    target_id: target?.id ?? "",
    album_id: albumId,
    album_ids: albumId ? [albumId] : [],
    source: "albums",
    mode: "rotate",
    replaces_place: false,
    interval_minutes: 180,
    rules: [],
    outside: "hold",
    conditions: [],
    order: "shuffle",
    quiet_hours: null,
    enabled: true,
  };
}

/** Why a rotation cannot be saved yet, or null. `ruleErrors` is the number of rules the preview refused. */
export function validationProblem(r: RotationDraft, floor: number, ruleErrors = 0): "target" | "album" | "interval" | "rules" | null {
  if (!r.target_id) return "target";
  const needsAlbum = r.mode !== "static" && (r.source ?? "albums") === "albums";
  if (needsAlbum && !r.album_id && !(r.album_ids?.length ?? 0)) return "album";
  if (!(r.interval_minutes >= floor)) return "interval";
  return ruleErrors > 0 ? "rules" : null;
}

/** Poll interval in minutes for the current budget tier (design: 5 after activity, 15 calm, 30 tight). */
export function pollTier(fraction: number): "calm" | "tight" {
  return fraction >= 0.7 ? "tight" : "calm";
}

export type { EditorBudgetInput, EditorBudget } from "./forecast";
export { runOutTime, minutesToMidnight, projection, roundForecast, editorBudget, fittingIntervalFor } from "./forecast";

/** How an interval reads: exactly one day as one change a day, a longer whole number of days as its days, whole hours in hours, else minutes. */
export function intervalWording(min: number): { unit: "day" | "days" | "hours" | "minutes"; value: number } {
  if (min === DAY_MIN) return { unit: "day", value: 1 };
  if (min > DAY_MIN && min % DAY_MIN === 0) return { unit: "days", value: min / DAY_MIN };
  if (min >= 60 && min % 60 === 0) return { unit: "hours", value: min / 60 };
  return { unit: "minutes", value: min };
}

/** Size as `2,1 GB` (decimal units, no-break space). */
export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = Math.max(0, bytes);
  let i = 0;
  while (value >= 1000 && i < units.length - 1) {
    value /= 1000;
    i += 1;
  }
  const digits = i === 0 || value >= 100 ? 0 : 1;
  return `${formatNumber(value, { maximumFractionDigits: digits, minimumFractionDigits: digits })}${UNIT_GAP}${units[i]}`;
}

/** The integration's options page in Home Assistant, where the request share is raised. */
export const OPTIONS_URL = REAUTH_HREF;
