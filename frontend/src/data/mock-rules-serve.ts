/**
 * What the backend sends of the rules, for the mock transport: the spans, next start and end of a rotation
 * (`wire_rotation.py`) and the answer of `rotation/preview_rules` (`rules_preview.py`). The dates come from the mirror
 * in mock-rules.ts, which does no zone work; the wall clock turns into instants here, in the zone of the bootstrap.
 */
import type { Album, Outside, Rotation, RotationDraft, RulePreview, RulesPreview, TimeRule, WallOccurrence } from "../api/contract";
import { dayOf, firstOccurrence, inertExceptions, isoOf, type MirrorOccurrence, wallOccurrences, weekdayOf } from "./mock-rules";
import { savableTimes } from "./rotation-albums";
export { withSaved } from "./rotation-albums";
import { haToday } from "./store-rules";
import { ApiError } from "./transport";
import { dayOfIso, homeInstant } from "../i18n";
import { normalizeRotation } from "../views/frames/shows-logic";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** Local days of spans a rotation carries, like `SPAN_DAYS` in wire_rotation.py. */
const SPAN_DAYS = 35;
/** How far ahead the next start is looked for: the backend has no horizon, a rule further out reads as ended. */
const HORIZON_DAYS = 800;
const GRID_DAYS = 42;
const RULE_MAX_DAYS = 7;

/** The instant of a wall clock text "YYYY-MM-DDTHH:MM" on Home Assistant's clock. */
const instantOf = (wall: string): number => homeInstant(dayOfIso(wall.slice(0, 10)), minutesOfClock(wall.slice(11))).getTime();

interface Occurrence {
  rule: TimeRule;
  found: MirrorOccurrence;
  from: number;
  to: number;
}

function occurrencesOf(rules: TimeRule[], first: number, last: number): Occurrence[] {
  return rules
    .flatMap((rule) => wallOccurrences(rule, first, last).map((found) => ({ rule, found, from: instantOf(found.start), to: instantOf(found.end) })))
    .sort((a, b) => a.from - b.from || a.to - b.to);
}

/** The rotation with `spans`, `spans_from`, `next_start` and `ended`, as the backend sends it. */
export function wireRotation(rotation: Rotation, nowMs: number, timeZone?: string): Rotation {
  const today = dayOf(haToday(timeZone, nowMs));
  const live = rotation.enabled && rotation.mode !== "static";
  const wanted = live ? occurrencesOf(rotation.rules, today - RULE_MAX_DAYS, today + HORIZON_DAYS) : [];
  const from = instantOf(`${isoOf(today)}T00:00`);
  const to = instantOf(`${isoOf(today + SPAN_DAYS)}T00:00`);
  const upcoming = wanted.filter((o) => o.to > nowMs);
  return {
    ...rotation,
    spans: wanted.filter((o) => o.to > from && o.from < to).map((o) => ({ start: new Date(o.from).toISOString(), end: new Date(o.to).toISOString(), rule_id: o.rule.id, album_id: o.rule.album_id })),
    spans_from: isoOf(today),
    next_start: upcoming.find((o) => o.from > nowMs) ? new Date(upcoming.find((o) => o.from > nowMs)!.from).toISOString() : null,
    ended: live && rotation.rules.length > 0 && upcoming.length === 0,
  };
}

/** A draft as it is stored, like the backend: what it leaves out of the rules keeps its stored value. */
export const storedRotation = (draft: RotationDraft, id: string, stored?: Rotation): Rotation => ({
  ...normalizeRotation(draft),
  id,
  rules: draft.rules ?? stored?.rules ?? [],
  outside: draft.outside ?? stored?.outside ?? "hold",
  conditions: draft.conditions ?? stored?.conditions ?? [],
});

/** What the backend does with the albums of a rotation it is given: a save must name existing ones, a `restore` only loses deleted rule albums. */
export function checkedAlbums(rotation: Rotation, albums: readonly Album[], restore: boolean): Rotation {
  const known = new Set(albums.map((a) => a.id));
  if (restore) return { ...rotation, ...savableTimes(rotation, known) };
  if (rotation.mode === "static") return rotation;
  const refuse = (key: string): ApiError => new ApiError(key, "service_validation_error", {}, { key });
  if (rotation.source === "albums" && rotation.album_ids.length === 0) throw refuse("source_needs_album");
  if ([...rotation.album_ids, ...rotation.rules.map((r) => r.album_id)].some((id) => id && !known.has(id))) throw refuse("unknown_album");
  return rotation;
}

export const namedInRules = (rotations: readonly Rotation[], albumId: string): boolean => rotations.some((r) => r.rules.some((x) => x.album_id === albumId));

/** Deleted albums leave the time rules; the slideshow keeps naming its own, as the backend does it. */
export function withoutRuleAlbums(rotations: readonly Rotation[], left: readonly Album[]): Rotation[] {
  const known = new Set(left.map((a) => a.id));
  return rotations.map((r) => ({ ...r, ...savableTimes(r, known) }));
}

const entry = (o: MirrorOccurrence, running: boolean): WallOccurrence => ({
  rule_id: o.rule_id,
  start_date: o.start.slice(0, 10),
  start_time: o.start.slice(11),
  end_date: o.end.slice(0, 10),
  end_time: o.end.slice(11),
  all_day: o.start.slice(11) === "00:00" && o.end.slice(11) === "00:00",
  now: running,
  added: o.state === "added",
  clipped: o.clipped,
});

const minutesOfClock = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

/** The first validation key of a rule, in the backend's order, or null (the mock knows the ones a draft meets most). */
export function problemOf(rule: TimeRule): string | null {
  if (rule.repeat === "weekly" && rule.weekdays.length === 0) return "rule_no_days";
  const length = rule.end_day * 1440 + minutesOfClock(rule.end) - minutesOfClock(rule.start);
  if (length === 0) return "rule_empty";
  if (length < 0) return "rule_ends_before_start";
  if (rule.end_date && rule.end_date < rule.start_date) return "rule_dates";
  if (rule.add.length === 0 && firstOccurrence(rule) === null) return "rule_never";
  return null;
}

/** Where the 42 day grid of a month starts: the Monday on or before the 1st. */
function gridStart(month: string): number {
  const first = dayOf(`${month}-01`);
  return first - weekdayOf(first);
}

function monthGrid(rules: TimeRule[], month: string): RulesPreview["month"] {
  const first = gridStart(month);
  const days = Array.from({ length: GRID_DAYS }, (_, i) => ({ date: isoOf(first + i), bars: [] as RulesPreview["month"]["days"][number]["bars"] }));
  for (const rule of rules) {
    for (const o of wallOccurrences(rule, first - RULE_MAX_DAYS, first + GRID_DAYS - 1, true)) {
      const start = instantOfDay(o.start);
      const end = instantOfDay(o.end);
      for (let day = Math.floor(start / DAY_MS); day <= Math.floor(end / DAY_MS); day++) {
        const cell = days[day - first];
        const low = Math.max(start, day * DAY_MS);
        const high = Math.min(end, (day + 1) * DAY_MS);
        if (cell && high > low) cell.bars.push({ from: (low - day * DAY_MS) / MINUTE_MS, to: (high - day * DAY_MS) / MINUTE_MS, rule_id: rule.id, state: o.state, nominal: o.nominal });
      }
    }
  }
  return { month, days };
}

/** A wall clock text as minutes on a zone free time line (UTC), so bars cut at midnights without a daylight saving hour. */
const instantOfDay = (wall: string): number => Date.UTC(Number(wall.slice(0, 4)), Number(wall.slice(5, 7)) - 1, Number(wall.slice(8, 10)), Number(wall.slice(11, 13)), Number(wall.slice(14, 16)));

/** The answer of `rotation/preview_rules`: rules that do not hold are listed in `errors`, the others are shown. */
export function previewRules(rules: TimeRule[], month: string, count: number, nowMs: number, timeZone?: string, outside: Outside = "hold"): RulesPreview {
  const today = dayOf(haToday(timeZone, nowMs));
  const errors = rules.flatMap((r) => {
    const key = problemOf(r);
    return key ? [{ rule_id: r.id, key }] : [];
  });
  const bad = new Set(errors.map((e) => e.rule_id));
  const good = rules.filter((r) => !bad.has(r.id));
  const upcoming = occurrencesOf(good, today - RULE_MAX_DAYS, today + HORIZON_DAYS).filter((o) => o.to > nowMs);
  // every rule shows up at least once, also a fortnightly one beside a dense weekday rule
  const next = new Set(upcoming.slice(0, count));
  for (const rule of good) {
    const own = upcoming.find((o) => o.rule === rule);
    if (own) next.add(own);
  }
  const running = (o: Occurrence): boolean => o.from <= nowMs && nowMs < o.to;
  const rulePreviews: RulePreview[] = good.map((rule) => {
    const own = upcoming.find((o) => o.rule === rule);
    const first = firstOccurrence(rule);
    const inert = inertExceptions(rule);
    const start = dayOf(rule.start_date);
    return {
      rule_id: rule.id,
      next: own ? entry(own.found, running(own)) : null,
      first: first ? entry(first, false) : null,
      week_zero: rule.repeat === "weekly" ? isoOf(start - weekdayOf(start)) : null,
      ended: !own,
      inert_skip: inert.skip,
      inert_add: inert.add,
    };
  });
  return {
    today: isoOf(today),
    time_zone: timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    errors,
    next: [...next].sort((a, b) => a.from - b.from || a.to - b.to).map((o) => entry(o.found, running(o))),
    rules: rulePreviews,
    month: monthGrid(good, month),
    active: upcoming.some(running),
    // a slideshow that keeps running with its own source outside its rules is never over
    ended: outside !== "source" && good.length > 0 && upcoming.length === 0,
  };
}
