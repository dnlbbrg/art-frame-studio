/** Small pure rules of the wall screen: which place shows, ordering places, which frames can be added. */
import type { BackgroundEntry, FrameEntry, Place, SleepHold, SleepPlan } from "../../api/contract";
import { homeDay } from "../../i18n";
import { DAY_MIN, minutesOf, weekdayOf } from "../schedules/logic";
import { clockMin, planSpansOn, reaches } from "../schedules/sleep-logic";

export function sortedPlaces(places: readonly Place[]): Place[] {
  return [...places].sort((a, b) => a.order - b.order);
}

/**
 * The overview ("Übersicht", the place with `default_name`): a view of every frame, not a room.
 * Frames neither leave nor join it by hand and it is never renamed or deleted; moving, turning and the default spot
 * stay.
 */
export function isOverview(place: Place | undefined): boolean {
  return !!place?.default_name;
}

/** The place the route asks for, else the first one, else empty. */
export function resolvePlaceId(places: readonly Place[], wanted: string | undefined): string {
  const sorted = sortedPlaces(places);
  return sorted.find((p) => p.id === wanted)?.id ?? sorted[0]?.id ?? "";
}

/** Re-exported for the wall views; it lives in the contract so `geometry.ts` stays a leaf of the entry chunk. */
export { PLAIN_BACKGROUND } from "../../api/contract";

/** The name of a new own wall photo: `base`, then "`base` 2", "`base` 3" …, so two uploads never share a caption. */
export function ownPhotoName(backgrounds: readonly BackgroundEntry[], base: string): string {
  const taken = new Set(backgrounds.filter((b) => !b.shipped).flatMap((b) => (typeof b.name === "string" ? [b.name] : Object.values(b.name))));
  let n = 1;
  while (taken.has(n === 1 ? base : `${base} ${n}`)) n += 1;
  return n === 1 ? base : `${base} ${n}`;
}

/** The ids of all places in the order after moving one place one step; empty when it cannot move (the ends, an unknown id). */
export function movedIds(places: readonly Place[], id: string, dir: -1 | 1): string[] {
  const ids = sortedPlaces(places).map((p) => p.id);
  const from = ids.indexOf(id);
  const to = from + dir;
  if (from < 0 || to < 0 || to >= ids.length) return [];
  ids.splice(to, 0, ...ids.splice(from, 1));
  return ids;
}

/**
 * Frames that can be added to a place: those not on it yet. Frames that hang on no place at all
 * come first, because they are the ones the user most likely wants to place.
 */
export function addableFrames(frames: readonly FrameEntry[], places: readonly Place[], placeId: string): { unplaced: FrameEntry[]; others: FrameEntry[] } {
  const here = new Set(places.find((p) => p.id === placeId)?.placements.map((p) => p.device_id));
  const anywhere = new Set(places.flatMap((p) => p.placements.map((x) => x.device_id)));
  const free = frames.filter((f) => !here.has(f.info.device_id));
  return {
    unplaced: free.filter((f) => !anywhere.has(f.info.device_id)),
    others: free.filter((f) => anywhere.has(f.info.device_id)),
  };
}

/** True when another place (or album) already uses this name (case and surrounding spaces ignored). */
export function nameTaken(name: string, places: readonly { id: string; name: string }[], exceptId = ""): boolean {
  const wanted = name.trim().toLocaleLowerCase();
  return places.some((p) => p.id !== exceptId && p.name.trim().toLocaleLowerCase() === wanted);
}

/**
 * The virtual window of a strip whose tiles differ in width: the tiles in view plus a buffer, with `before` and
 * `after` as the summed widths plus gaps of the tiles left out on each side.
 */
export function visibleRuns(scrollLeft: number, viewport: number, widths: readonly number[], gap: number, buffer = 2): { start: number; end: number; before: number; after: number } {
  const count = widths.length;
  let x = 0;
  let first = count;
  let last = count;
  for (let i = 0; i < count; i++) {
    const right = x + widths[i]!;
    if (first === count && right >= scrollLeft) first = i;
    if (x >= scrollLeft + viewport) {
      last = i;
      break;
    }
    x = right + gap;
  }
  const start = Math.max(0, first - buffer);
  const end = Math.max(start, Math.min(count, last + buffer));
  const span = (from: number, to: number): number => widths.slice(from, to).reduce((sum, w) => sum + w + gap, 0);
  return { start, end, before: span(0, start), after: span(end, count) };
}

/**
 * A picture's own shape for a strip without a chosen frame: its width over its height, clamped to 2 : 3 and 16 : 9 so
 * a panorama or a phone screenshot keeps a usable tile. Unknown size: the portrait crop of a frame.
 */
export function naturalRatio(image: { width?: number | null; height?: number | null }): number {
  const ratio = image.width && image.height ? image.width / image.height : 3 / 4;
  return Math.min(16 / 9, Math.max(2 / 3, ratio));
}

/** What the wall line says about a rest: `until` as "7:00" (null: all day), plus how a hold phrases it. */
export interface Rest {
  until: string | null;
  /** Set when a hold, not a plan, is why the frame rests: open until woken, until a clock time today, or until a date. */
  hold?: "open" | "time" | "date";
  /** The return date of a hold with `hold === "date"`. */
  on?: Date;
  /** True for the away hold (the schedules page names it "Abwesend bis ..."). */
  away?: boolean;
}

/**
 * When the frame wakes: a hold that reaches it wins over plans (away over the open hold, as `sleepMode` does). Else
 * `until` is the end of the plan rest it is in right now ("7:00"; a rest that runs on past midnight is followed into
 * the next day), or null when it rests all day. Null result: it is awake.
 */
export function restsUntil(deviceId: string, places: readonly Place[], plans: readonly SleepPlan[], nowMs: number, holds: readonly SleepHold[] = []): Rest | null {
  const live = holds.filter((h) => (h.until === null || Date.parse(h.until) > nowMs) && reaches(h, deviceId, [...places]));
  const hold = live.find((h) => h.source === "away") ?? live[0];
  if (hold) {
    const away = hold.source === "away";
    // an away hold always has a return date, so only the date branch below carries the away flag
    if (hold.until === null) return { until: null, hold: "open" };
    const end = new Date(hold.until);
    const sameDay = homeDay(end) === homeDay(nowMs);
    if (sameDay && !away) return { until: clockMin(minutesOf(end)), hold: "time" };
    return { until: null, hold: "date", on: end, ...(away ? { away } : {}) };
  }
  const now = new Date(nowMs);
  const day = weekdayOf(now);
  const minute = minutesOf(now);
  const spans = (d: number) => planSpansOn([...plans], deviceId, [...places], d);
  const span = spans(day).find((s) => minute >= s.start && minute < s.end);
  if (!span) return null;
  if (span.start === 0 && span.end === DAY_MIN) return { until: null };
  let end = span.end;
  // a rest that reaches midnight goes on with the next day's rest that starts at 0:00
  for (let d = 1; end === DAY_MIN && d <= 7; d++) {
    const next = spans((day + d) % 7).find((x) => x.start === 0);
    if (!next) break;
    end = next.end;
  }
  return { until: clockMin(end % DAY_MIN) };
}

/** The longest wall name the backend takes (const.py PLACE_NAME_MAX); it refuses more, so no field may offer it. */
export const PLACE_NAME_MAX = 60;
