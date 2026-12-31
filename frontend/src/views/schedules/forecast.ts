import type { Place, Rotation, RotationDraft, RotationPreview, Usage } from "../../api/contract";
import { homeDay, homeInstant, untilMidnight } from "../../i18n";
import { replacedBy } from "./own-slideshow";
import { budgetLevel, callsPerChange, callsPerDay, DAY_MIN, isRunning, type BudgetLevel, minutesOf, MIN_INTERVAL, plannedChanges, targetFrameIds, WEEK, weekdayOf } from "./logic";

/** Requests planned at a minute of today on top of the observed pace (negative when a change saves requests). */
export interface PlannedLoad {
  at: number;
  calls: number;
}

/**
 * When the share would run out at today's pace (a straight line from midnight) plus the `extra` requests
 * planned later today, or null when it will not run out today or there is nothing to extrapolate yet.
 * shortcut: linear pace, upgrade when the backend sends an hourly curve.
 */
export function runOutTime(used: number, share: number, now: Date, extra: PlannedLoad[] = []): Date | null {
  const elapsed = minutesOf(now);
  if (used <= 0 || elapsed <= 0 || share <= 0) return null;
  if (used >= share) return now;
  const rate = used / elapsed;
  const at = (minute: number): Date => homeInstant(homeDay(now), Math.round(minute));
  let level = used;
  let from = elapsed;
  const steps = extra.filter((e) => e.at > elapsed).sort((a, b) => a.at - b.at);
  for (const step of [...steps, { at: DAY_MIN, calls: 0 }]) {
    const reach = from + (share - level) / rate;
    if (reach < step.at) return at(reach);
    level += rate * (step.at - from) + step.calls;
    from = step.at;
    if (level >= share) return from >= DAY_MIN ? null : at(from);
  }
  return null;
}

/** Minutes left until Home Assistant's midnight. */
export function minutesToMidnight(now: Date): number {
  return Math.ceil(untilMidnight(now) / 60_000);
}

export interface Projection {
  /** Where the marker sits on the meter, at most the share. */
  at: number;
  /** Requests expected by midnight. */
  value: number;
  /** The projection passes the share. */
  over: boolean;
  /** When the share runs out at today's pace, when it does. */
  runOut: Date | null;
}

/**
 * The projection marker of the budget meter, or null when there is nothing honest to show: no
 * request yet today (a line through zero says nothing), the share is already spent, or the backend
 * sent no projection. A projection below what is already used is lifted to it. `extra` adds requests a
 * draft plans later today to the run out time.
 */
export function projection(used: number, share: number, projected: number | null, now: Date, extra: PlannedLoad[] = []): Projection | null {
  if (projected === null || used <= 0 || share <= 0 || used >= share) return null;
  const raw = Math.max(projected, used);
  const over = raw > share;
  return { at: Math.min(raw, share), value: roundForecast(raw, share), over, runOut: over ? runOutTime(used, share, now, extra) : null };
}

/**
 * A forecast reads "etwa N", so Settings and the editor round it the same way: to tens, never onto
 * the other side of the share (a forecast just past the share does not read as exactly the share).
 */
export function roundForecast(n: number, share: number): number {
  const r = Math.round(n / 10) * 10;
  return n > share ? Math.max(r, Math.ceil((share + 1) / 10) * 10) : Math.min(r, share);
}

export interface EditorBudgetInput {
  usage: Pick<Usage, "used_today" | "share" | "projected">;
  /** Saved rotations; the one being edited is replaced by the draft. */
  rotations: Rotation[];
  places: Place[];
  draft: RotationDraft;
  /** The saved version of the draft, null for a new schedule. */
  editing: Rotation | null;
  /** What the backend says of the draft (`rotation/preview_usage`), if it has answered. */
  preview?: (Pick<RotationPreview, "projected"> & Partial<Pick<RotationPreview, "limit" | "per_interval">>) | null;
}

export interface EditorBudget {
  used: number;
  share: number;
  /** The one day total: requests expected by midnight with this draft, rounded like every forecast. */
  forecast: number;
  /** The meter's fills, summing to the forecast: used so far, the rest of the day, what this draft adds today. */
  fills: { used: number; others: number; mine: number };
  /** This schedule's own cost a day: the backend's figure, else the panel's estimate. */
  mine: number;
  /** What the budget leaves for this schedule. */
  free: number;
  level: BudgetLevel;
  /** When the share runs out today, when it does. */
  runOut: Date | null;
  /** Saving is blocked: the draft itself pushes the day past the share, or the backend would refuse it. */
  blocked: boolean;
}

const framesOf = (input: EditorBudgetInput, r: Pick<Rotation, "target_type" | "target_id">): number => Math.max(1, targetFrameIds(r, input.places, input.rotations).length);

/** The running slideshows the saved draft takes the place of: its own saved version and the ones it replaces on its frame. */
const runningBefore = ({ draft, rotations, editing }: EditorBudgetInput): Rotation[] => [...(editing ? [editing] : []), ...replacedBy(draft, rotations, editing)].filter(isRunning);

/**
 * What the backend's `upsert` leaves for the draft when it would refuse it: every slideshow at its busiest day passes the
 * share minus the reserve, and the draft asks for more than what is saved. Null when it would take the draft, or has not answered.
 */
function refusedFree(input: EditorBudgetInput): number | null {
  const { draft, editing, preview } = input;
  const row = preview?.per_interval?.find((c) => c.minutes === draft.interval_minutes);
  if (!row || preview?.limit === undefined || !isRunning(draft) || row.projected <= preview.limit) return null;
  const before = runningBefore(input);
  if (before.length > 0) {
    const plan = (r: RotationDraft): string => JSON.stringify([r.target_type, r.target_id, r.source, r.outside, r.rules]);
    const saved = before.reduce((sum, r) => sum + Math.max(...WEEK.map((d) => plannedChanges(r, d).length)) * framesOf(input, r) * callsPerChange(r), 0);
    const only = before.length === 1 && before[0] === editing ? editing : null;
    if (only && plan(draft) === plan(only) ? draft.interval_minutes >= only.interval_minutes : row.requests_per_day <= saved) return null;
  }
  return Math.max(0, preview.limit - (row.projected - row.requests_per_day));
}

/**
 * The request budget of the schedule editor, one day total for figure, meter and level (design
 * system 5.10). With a pace (requests already counted and a backend projection) the forecast is
 * today's pace plus the changes this draft still adds today, the saved version's changes taken out.
 * Without a pace (no request yet today, or the backend sent no projection) it is the plan: what is
 * used plus every schedule's cost of a whole day. Whatever today looks like, a draft the backend refuses is blocked.
 */
export function editorBudget(input: EditorBudgetInput, now: Date): EditorBudget {
  const { usage, draft, editing } = input;
  const replaced = replacedBy(draft, input.rotations, editing);
  const before = runningBefore(input);
  const used = usage.used_today;
  const share = usage.share;
  const frames = (r: Pick<Rotation, "target_type" | "target_id">): number => framesOf(input, r);
  const row = input.preview?.per_interval?.find((c) => c.minutes === draft.interval_minutes);
  const mine = row?.requests_per_day ?? callsPerDay(draft as Rotation, frames(draft));
  const refused = refusedFree(input);
  const free = (others: number): number => Math.min(refused ?? Infinity, Math.max(0, share - used - others));
  const today = weekdayOf(now);
  const from = minutesOf(now);
  const restOfToday = (r: Rotation, sign: number): PlannedLoad[] =>
    plannedChanges(r, today)
      .filter((c) => c.at > from)
      .map((c) => ({ at: c.at, calls: sign * frames(r) * callsPerChange(r) }));
  const extra = [...(isRunning(draft) ? restOfToday(draft as Rotation, 1) : []), ...before.flatMap((r) => restOfToday(r, -1))];
  const delta = extra.reduce((sum, e) => sum + e.calls, 0);
  const pace = projection(used, share, usage.projected === null ? null : Math.max(used, usage.projected) + delta, now, extra);
  if (pace) {
    const raw = Math.max(used, Math.max(used, usage.projected ?? 0) + delta);
    const own = Math.max(0, delta);
    const level = refused === null ? budgetLevel(raw, share) : "over";
    const others = Math.max(0, raw - used - own);
    return {
      used,
      share,
      forecast: pace.value,
      fills: { used, others, mine: own },
      mine,
      free: free(others),
      level,
      runOut: pace.runOut,
      blocked: refused !== null || (level === "over" && delta > 0),
    };
  }
  const others = input.rotations.filter((r) => isRunning(r) && r.id !== editing?.id && !replaced.includes(r)).reduce((sum, r) => sum + callsPerDay(r, frames(r)), 0);
  const own = isRunning(draft) ? mine : 0;
  const raw = Math.max(used + others + own, used + ((isRunning(draft) ? row?.projected : undefined) ?? input.preview?.projected ?? 0));
  const level = refused === null ? budgetLevel(raw, share) : "over";
  return {
    used,
    share,
    forecast: roundForecast(raw, share),
    fills: { used, others: raw - used - own, mine: own },
    mine,
    free: free(raw - used - own),
    level,
    runOut: null,
    blocked: refused !== null || (level === "over" && own > 0),
  };
}

/**
 * Smallest interval at which the draft no longer blocks saving, or null: in steps of 5 min from `floor`, or one of the
 * intervals the backend priced when it is the one that refuses.
 */
export function fittingIntervalFor(input: EditorBudgetInput, now: Date, floor = MIN_INTERVAL): number | null {
  const from = Math.max(floor, MIN_INTERVAL);
  const priced = refusedFree(input) === null ? null : input.preview!.per_interval!.map((c) => c.minutes).sort((a, b) => a - b);
  const steps = priced?.filter((m) => m >= from && m <= DAY_MIN) ?? Array.from({ length: Math.floor((DAY_MIN - from) / 5) + 1 }, (_, i) => from + i * 5);
  // the total was asked for the draft's own interval: another one is known only by its row
  const preview = input.preview && { ...input.preview, projected: 0 };
  return steps.find((m) => !editorBudget({ ...input, preview, draft: { ...input.draft, interval_minutes: m } }, now).blocked) ?? null;
}
