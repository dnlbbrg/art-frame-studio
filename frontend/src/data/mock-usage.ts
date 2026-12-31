/** The mock transport's answer to `rotation/preview_usage`, split from mock.ts. */
import type { BatteryWhatIf, FrameEntry, Place, Rotation, RotationDraft, RotationPreview, SleepState, Usage } from "../api/contract";
import { intervalProblem, normalizeRotation, PRESET_INTERVALS } from "../views/frames/shows-logic";
import { MAX_RULES } from "../views/schedules/rule-draft";
import { callsPerChange, callsPerDay, isRunning, nextRun, plannedChanges, targetFrameIds, WEEK } from "../views/schedules/logic";
import { planSpansOn } from "../views/schedules/sleep-logic";
import { driversOf, type NextState } from "../views/schedules/sleep-next";
import { dayOf, isoOf, weekdayOf } from "./mock-rules";
import { problemOf, wireRotation } from "./mock-rules-serve";
import { withSaved } from "./rotation-albums";
import { ApiError } from "./transport";
import { haToday } from "./store-rules";

/** What the figures need from the mock: the stored state at the moment of the call. */
export interface UsageContext {
  usage: Usage;
  rotations: Rotation[];
  places: Place[];
  sleep: SleepState;
  frames: FrameEntry[];
  battery: Record<string, BatteryWhatIf[]>;
  nowMs: number;
  timeZone?: string;
}

/** The first key under which the backend's `validate` refuses a draft (the ones the editor can reach), or null: what Save would be refused for. */
function refusalOf(draft: RotationDraft, today: string): string | null {
  const problem = intervalProblem(draft.interval_minutes);
  if (problem) return problem === "min" ? "interval_too_short" : "interval_too_long";
  const rules = draft.rules ?? [];
  const found = rules.map(problemOf).find((key) => key);
  if (found) return found;
  const limit = isoOf(dayOf(today) + 365);
  if (rules.some((r) => r.start_date > limit || r.add.some((d) => d > limit))) return "rule_far";
  if (rules.length > MAX_RULES) return "rule_too_many";
  const kinds = (draft.conditions ?? []).map((c) => c.kind);
  return new Set(kinds).size !== kinds.length ? "condition_duplicate" : null;
}

/**
 * The figures of a draft like the backend counts them: every rotation as a stretch of spans, the conditions as always
 * holding (`upper_bound`), and the busiest of the coming seven days named in `peak_day`.
 */
export function previewUsage(rotation: RotationDraft, ctx: UsageContext): RotationPreview {
  // like the backend, a draft that Save would refuse gets no figures
  const refused = refusalOf(rotation, haToday(ctx.timeZone, ctx.nowMs));
  if (refused) throw new ApiError(refused, "service_validation_error", {}, { key: refused });
  const { usage, rotations, places, sleep, frames } = ctx;
  const draft = wireRotation({ ...normalizeRotation(rotation), id: rotation.id ?? "preview" } as Rotation, ctx.nowMs, ctx.timeZone);
  const others = withSaved(rotations, draft).filter((r) => isRunning(r) && r.id !== draft.id);
  // the idle status polls: one a quarter of an hour for every frame
  const base = frames.length * 96;
  const othersLoad = others.reduce((sum, r) => sum + callsPerDay(r, Math.max(1, targetFrameIds(r, places, rotations).length)), 0);
  const calls = draft.mode === "static" ? 0 : callsPerChange(draft);
  const ids = targetFrameIds(
    draft,
    places,
    rotations.filter((r) => r.id !== rotation.id),
  );
  const limit = usage.share - usage.reserve;
  const minutes = [...new Set([...PRESET_INTERVALS, draft.interval_minutes])].sort((x, y) => x - y);
  const per_interval =
    draft.mode === "static"
      ? []
      : minutes.map((m) => {
          const sample = { ...draft, interval_minutes: m, id: "preview" } as Rotation;
          const changes_per_day = Object.fromEntries(
            ids.map((id) => [id, WEEK.reduce<number>((sum, d) => sum + plannedChanges(sample, d, planSpansOn(sleep.plans, id, places, d)).length, 0) / 7] as const),
          );
          // the busiest day, sleep left out
          const requests_per_day = Math.max(...WEEK.map((d) => plannedChanges(sample, d).length)) * ids.length * calls;
          const projected = base + othersLoad + requests_per_day;
          const dwell_minutes = Object.fromEntries(ids.map((id) => [id, (frames.find((f) => f.info.device_id === id)?.status?.battery ?? 100) < 30 ? 30 : 15] as const));
          return { minutes: m, changes_per_day, requests_per_day, projected, fits: projected <= limit, dwell_minutes };
        });
  const mine = per_interval.find((c) => c.minutes === draft.interval_minutes)?.requests_per_day ?? 0;
  return {
    projected: base + othersLoad + mine,
    base_load: base,
    limit,
    share: usage.share,
    battery: ctx.battery,
    calls_per_change: calls,
    per_interval,
    ...(draft.mode === "static" ? {} : { upper_bound: (draft.conditions?.length ?? 0) > 0, peak_day: peakDay(draft, ctx.nowMs, ctx.timeZone) }),
  };
}

/**
 * The next change of each frame like the backend's `next_run_for_frame`: the first change of any slideshow that drives
 * it, after a pause or a temporary show, none while it rests without a plan's end.
 * shortcut: the mock keeps no last change, so the first one is on the plan's grid; upgrade when a scene needs the dwell.
 */
export function planNextChanges(frames: FrameEntry[], state: Omit<NextState, "frames">, nowMs: number): FrameEntry[] {
  return frames.map((frame) => {
    const id = frame.info.device_id;
    const rest = state.sleep.frames.find((f) => f.device_id === id);
    if (rest?.asleep && rest.until === null && rest.reasons.some((reason) => reason !== "plan")) return { ...frame, next_change: null };
    const from = Math.max(nowMs, ...[frame.schedule_paused?.until, frame.temporary?.until, rest?.asleep ? rest.until : null].map((at) => (at ? Date.parse(at) - 60_000 : 0)));
    const first = driversOf(id, state)
      .flatMap((r) => {
        const next = nextRun(r, new Date(from), (day) => planSpansOn(state.sleep.plans, id, state.places, day));
        return next ? [{ at: next.at, title: r.name || null, rotation_id: r.id }] : [];
      })
      .sort((a, b) => a.at.getTime() - b.at.getTime())[0];
    return { ...frame, next_change: first ? { ...first, at: first.at.toISOString() } : null };
  });
}

/** The day of the coming seven with the most planned changes (the earliest of equals), as an ISO date. */
function peakDay(draft: Rotation, nowMs: number, timeZone?: string): string {
  const today = dayOf(haToday(timeZone, nowMs));
  let best = today;
  let most = -1;
  for (let day = today; day < today + 7; day++) {
    const count = plannedChanges(draft, weekdayOf(day)).length;
    if (count > most) [best, most] = [day, count];
  }
  return isoOf(best);
}
