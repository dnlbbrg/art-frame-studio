/** The next change of the frames, with sleep taken out: the line "Als Nächstes" of the page and the empty day sentence. */
import type { FrameEntry, Place, Rotation, RotationSource, RotationStatus, SleepPlan, SleepState } from "../../api/contract";
import { dayDistance, isRunning, nextRun, ownFrameIds, targetFrameIds } from "./logic";
import { formatClock, homeDay, homeInstant, t, weekdayOfDay } from "../../i18n";
import { timeLabel } from "./describe";
import "../frames/shows-strings";
import "./strings";
import { planActiveUntil, planRestsNow, planSpansOn, sleepMode, sleepWindowSpans } from "./sleep-logic";

/** What the next change is read from: the slice of the store's state. */
export interface NextState {
  frames: FrameEntry[];
  rotations: Rotation[];
  places: Place[];
  sleep: SleepState;
  rotationStatus: Record<string, RotationStatus>;
}

/** A condition does not hold (or its entity is lost): the slideshow changes nothing until it does. */
export const waits = (status: RotationStatus | undefined): boolean => status?.conditions.some((c) => !c.holds || c.broken) ?? false;

/** The slideshows that can make the next change of a frame, like the scheduler's own choice. */
export function driversOf(deviceId: string, s: Omit<NextState, "frames">): Rotation[] {
  const own = ownFrameIds(s.rotations).has(deviceId);
  const dead = s.sleep.frames.find((f) => f.device_id === deviceId)?.dead_rotation_ids ?? [];
  return s.rotations.filter((r) => isRunning(r) && (r.replaces_place || !own) && !dead.includes(r.id) && !waits(s.rotationStatus[r.id]) && targetFrameIds(r, s.places, s.rotations).includes(deviceId));
}

/**
 * The next change of a stored slideshow on one frame: what the backend reports for the frame (`next_change`: the last
 * change plus the dwell, a pause, a temporary show, sleep), null when it plans none. It reports one change a frame and the id
 * of its slideshow, so with several slideshows side by side the others are worked out (`nextRun`), never before the
 * reported one: that is the frame's first.
 */
export function nextChangeFor(r: Rotation, deviceId: string, now: Date, s: NextState): { at: Date; albumId: string } | null {
  if (!isRunning(r)) return null;
  const sleepOn = (day: number) => planSpansOn(s.sleep.plans, deviceId, s.places, day);
  const frame = s.frames.find((f) => f.info.device_id === deviceId);
  // a frame the panel does not know yet: nothing is reported
  if (!frame) return nextRun(r, now, sleepOn);
  if (!frame.next_change) return null;
  const at = new Date(frame.next_change.at);
  if (frame.next_change.rotation_id === r.id) {
    const ms = at.getTime();
    return { at, albumId: r.spans?.find((x) => Date.parse(x.start) <= ms && ms < Date.parse(x.end))?.album_id || r.album_id };
  }
  return nextRun(r, new Date(Math.max(now.getTime(), at.getTime() - 60_000)), sleepOn);
}

export interface NextGroup {
  /** What the pictures come from; only an albums source names an album, the others carry "". */
  source: RotationSource;
  albumId: string;
  deviceIds: string[];
}

/** The next change of any frame, the frames due at that minute grouped by the album that changes them. Null while away or on hold. */
export function nextChanges(s: NextState, now: Date): { at: Date; groups: NextGroup[] } | null {
  const { rotations, places, sleep } = s;
  if (sleepMode(sleep, now) === "away" || sleepMode(sleep, now) === "hold") return null;
  const alone = new Set(sleep.frames.filter((f) => f.reasons.includes("nobody_home")).map((f) => f.device_id));
  const hits = rotations.flatMap((r) =>
    // a slideshow that waits for a condition or for someone to come home has no next change (its row says so); a wall
    // leaves out the frames that have an own setting, like the backend
    (waits(s.rotationStatus[r.id]) ? [] : targetFrameIds(r, places, rotations).filter((id) => !alone.has(id))).flatMap((deviceId) => {
      const next = nextChangeFor(r, deviceId, now, s);
      // a window of a library or frame slideshow can hold the album id the editor left over: the source decides
      const source: RotationSource = r.source === "library" || r.source === "frame" ? r.source : "albums";
      return next ? [{ ...next, albumId: source === "albums" ? next.albumId : "", source, deviceId }] : [];
    }),
  );
  if (hits.length === 0) return null;
  const at = Math.min(...hits.map((h) => h.at.getTime()));
  const groups: NextGroup[] = [];
  for (const h of hits.filter((x) => x.at.getTime() === at)) {
    const group = groups.find((g) => g.source === h.source && g.albumId === h.albumId);
    // two slideshows can fire on one frame in the same minute: the frame is named once
    if (group) {
      if (!group.deviceIds.includes(h.deviceId)) group.deviceIds.push(h.deviceId);
    } else groups.push({ source: h.source, albumId: h.albumId, deviceIds: [h.deviceId] });
  }
  return { at: new Date(at), groups };
}

/**
 * One group of the line as text, "Sofa und Flur aus Natur": the album of an albums source, the library by name; a frame
 * source or an album that is gone names no source, so the line never ends in "aus".
 */
export function nextWho(group: NextGroup, frames: string, albumName: string | undefined): string {
  const from = group.source === "library" ? t("shows.src.library") : group.source === "albums" ? albumName : undefined;
  return from ? t("sched.sleep.nextWho", { frames, album: from }) : frames;
}

/** "Als Nächstes 15:00: Sofa aus Natur": tomorrow stands inside the sentence, so it is not the label form. */
export function nextLine(at: Date, now: Date, who: string): string {
  if (dayDistance(at, now) === 1) return t("sched.sleep.nextTomorrow", { time: formatClock(at), who });
  return t("sched.sleep.next", { time: timeLabel(at, now), who });
}

/** The status of a plan in its row: "bis 7:00" while it rests, "ab 22:00" or "ab morgen, 6:00" before, else "Aus". */
export function planStatus(plan: SleepPlan, sleep: SleepState, now: Date): { text: string; active: boolean } {
  if (!plan.enabled) return { text: t("sched.sleep.off"), active: false };
  const until = planActiveUntil(plan, sleep, now);
  if (until) return { text: t("sched.sleep.planUntil", { time: formatClock(until) }), active: true };
  // held on by the switch or an empty home: it rests now, and nobody knows until when
  if (planRestsNow(plan, sleep, now)) return { text: t("sched.sleep.planNow"), active: true };
  // the next time a window begins: the earliest start over the next week
  const starts = plan.windows.flatMap((w) =>
    Array.from({ length: 8 }, (_, offset) => {
      const day = homeDay(now) + offset;
      const weekday = weekdayOfDay(day);
      const first = sleepWindowSpans({ ...w, days: [weekday] }, weekday).find((s) => s.start > 0 || w.start === "00:00");
      return w.days.includes(weekday) && first ? homeInstant(day, first.start) : null;
    }),
  );
  const next = starts.filter((d): d is Date => d !== null && d > now).sort((a, b) => a.getTime() - b.getTime())[0];
  if (!next) return { text: t("sched.sleep.off"), active: false };
  const time = dayDistance(next, now) === 1 ? t("sched.sleep.tomorrowAt", { time: formatClock(next) }) : timeLabel(next, now);
  return { text: t("sched.sleep.planFrom", { time }), active: false };
}
