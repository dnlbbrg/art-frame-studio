import type { FrameSleep, NeverRuns, SleepPlan, SleepTargetType, SleepWindow } from "../../api/contract";
import { fieldTime, parseTime } from "./sleep-time";

export const WORK = [0, 1, 2, 3, 4];
export const WEEKEND = [5, 6];

/** The changes a week these figures say sleep skips; a frame whose slideshow never runs is told apart. */
export const skippedBy = (frames: FrameSleep[]): number => frames.filter((f) => f.dead_rotation_ids.length === 0).reduce((n, f) => n + Math.max(0, f.planned_7d_without_sleep - f.planned_7d), 0);

/** What the sheets need from the store. */
export interface SleepEditorDeps {
  save(plan: Omit<SleepPlan, "id"> & { id?: string }): Promise<SleepPlan>;
  remove(planId: string): Promise<void>;
  preview(plan: Omit<SleepPlan, "id"> & { id?: string }): Promise<{ frames: FrameSleep[]; never_runs: NeverRuns[] }>;
}

/**
 * What the sleep editor holds while a plan is edited: the target as one value, per window the times as typed (raw) and
 * as last finished (`start`, `end`). Only a finished time is stored, so a half deleted "22:00" never becomes 2:00.
 */
export interface WindowDraft {
  days: number[];
  start: string;
  end: string;
  rawStart: string;
  rawEnd: string;
  /** "Ganzer Tag": the times are equal by choice, their fields rest. */
  whole: boolean;
}

export interface Draft {
  name: string;
  windows: WindowDraft[];
  target: string;
  enabled: boolean;
}

export const win = (days: number[], start: string, end: string): WindowDraft => ({ days, start, end, rawStart: fieldTime(start), rawEnd: fieldTime(end), whole: start === end });
export const targetOf = (type: SleepTargetType, id: string | null): string => (type === "home" ? "home" : `${type}:${id}`);

/** Every window has a day and two times that parse. */
export const isComplete = (d: Draft): boolean => d.windows.length > 0 && d.windows.every((w) => w.days.length > 0 && parseTime(w.rawStart) !== null && parseTime(w.rawEnd) !== null);

/** The typed times taken as finished, written the way the fields write them; what does not parse stays as typed. */
export function finished(d: Draft): Draft {
  const windows = d.windows.map((w) => {
    const start = parseTime(w.rawStart);
    const end = parseTime(w.rawEnd);
    return { ...w, start: start ?? w.start, end: end ?? w.end, rawStart: start ? fieldTime(start) : w.rawStart, rawEnd: end ? fieldTime(end) : w.rawEnd };
  });
  return { ...d, windows };
}

export const sameTimes = (a: Draft, b: Draft): boolean => a.windows.every((w, i) => w.start === b.windows[i]?.start && w.end === b.windows[i]?.end);

export function planOfDraft(d: Draft, base: SleepPlan | null, enabled = d.enabled): Omit<SleepPlan, "id"> & { id?: string } {
  const [type, id] = d.target.split(":");
  return {
    ...(base ? { id: base.id } : {}),
    name: d.name.trim() || null,
    origin_rotation_id: base?.origin_rotation_id ?? null,
    target_type: (type ?? "home") as SleepTargetType,
    target_id: type === "home" ? null : (id ?? null),
    windows: d.windows.map<SleepWindow>((w) => ({ days: [...w.days].sort((a, b) => a - b), start: w.start, end: w.end })),
    enabled,
  };
}

export function draftOf(plan: Pick<SleepPlan, "name" | "windows" | "target_type" | "target_id" | "enabled">): Draft {
  return { name: plan.name ?? "", windows: plan.windows.map((w) => win([...w.days], w.start, w.end)), target: targetOf(plan.target_type, plan.target_id), enabled: plan.enabled };
}

/**
 * The stored plan with the person's changes on top: a field of `mine` counts as changed where it differs from `known`,
 * everything else is taken from `stored`. `enabled` has no control in the sheet, so it is always the stored one.
 * shortcut: windows carry no id, so once their number differs the person's list (if touched) wins as a whole.
 */
export function rebased(known: Draft, mine: Draft, stored: Draft): Draft {
  const pick = <T>(was: T, is: T, now: T): T => (JSON.stringify(was) === JSON.stringify(is) ? now : is);
  const sorted = (days: number[]): string => [...days].sort((a, b) => a - b).join();
  const n = known.windows.length;
  const windows =
    mine.windows.length === n && stored.windows.length === n
      ? mine.windows.map((is, i) => {
          const was = known.windows[i]!;
          const now = stored.windows[i]!;
          const days = sorted(was.days) === sorted(is.days) ? now.days : is.days;
          // "Ganzer Tag" sets both times at once
          if (was.whole !== is.whole) return { ...is, days };
          const start = was.start === is.start && was.rawStart === is.rawStart ? now : is;
          const end = was.end === is.end && was.rawEnd === is.rawEnd ? now : is;
          const next = { days, start: start.start, rawStart: start.rawStart, end: end.end, rawEnd: end.rawEnd };
          return { ...next, whole: next.start === next.end };
        })
      : pick(known.windows, mine.windows, stored.windows);
  return { name: pick(known.name, mine.name, stored.name), target: pick(known.target, mine.target, stored.target), windows, enabled: stored.enabled };
}
