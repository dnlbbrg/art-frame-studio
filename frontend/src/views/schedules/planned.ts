/** The changes a frame makes in a stretch of time and today, like the scheduler: from change to change by the dwell, not by a grid. */
import type { FrameEntry, Place, Rotation } from "../../api/contract";
import { homeDay, homeMinutes, weekdayOfDay } from "../../i18n";
import { activeSpans, changesFrom, DAY_MIN, dwellOf, isRunning, minutesOf, plannedChanges, type Span, subtractSpans, targetFrameIds, WEEK, weekdayOf } from "./logic";
import { nextChangeFor, type NextState, waits } from "./sleep-next";

const wallMinute = (at: number): number => homeDay(at) * DAY_MIN + homeMinutes(at);

/**
 * Planned changes of one frame from `from` up to (not including) `to`, as the schedules would send them without any
 * sleep, at the pace its `battery` allows.
 */
export function plannedBetween(deviceId: string, rotations: Rotation[], places: Place[], from: Date, to: Date, battery?: number | null): number {
  const mine = rotations.filter((r) => isRunning(r) && targetFrameIds(r, places, rotations).includes(deviceId));
  // calendar days and wall clock times: a day with a clock change has 23 or 25 hours
  const [first, last] = [homeDay(from), homeDay(to.getTime() - 1)];
  const [after, until] = [wallMinute(from.getTime()), wallMinute(to.getTime() - 1)];
  const days = Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
  return mine.reduce((n, r) => {
    const week = WEEK.map((d) => activeSpans(r, d));
    const parts = days.flatMap((day) => week[weekdayOfDay(day)]!.map(({ span }) => ({ start: day * DAY_MIN + span.start, end: day * DAY_MIN + span.end })));
    return n + changesFrom(parts, dwellOf(r, battery)).filter((at) => at > after && at <= until).length;
  }, 0);
}

/**
 * Today's changes of one slideshow on a frame: the plan's grid up to now, from then on what the backend reports as next
 * and every dwell after it. A slideshow with nothing reported (it waits, everything rests) keeps the plan of the day.
 */
export function ticksOf(r: Rotation, frame: FrameEntry, state: NextState & { now: Date }, rests: Span[]): number[] {
  const { now } = state;
  const day = weekdayOf(now);
  const grid = plannedChanges(r, day, rests).map((c) => c.at);
  const next = waits(state.rotationStatus[r.id]) ? null : nextChangeFor(r, frame.info.device_id, now, state);
  if (!next) return grid;
  const open = subtractSpans(
    activeSpans(r, day).map((a) => a.span),
    rests,
  );
  const due = (homeDay(next.at) - homeDay(now)) * DAY_MIN + homeMinutes(next.at);
  return [...grid.filter((at) => at < Math.min(due, minutesOf(now))), ...changesFrom(open, dwellOf(r, frame.status?.battery), due)];
}
