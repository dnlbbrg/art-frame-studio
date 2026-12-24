/**
 * Pure logic of the sleep (Ruhezeiten) section: typed times, the plan as a sentence, the minutes a frame rests,
 * the rows of the day line, the figure cells, the battery lines and the short gap before a window.
 * The counts per week come from the backend (`FrameSleep`); everything here is wording and geometry.
 * Days follow the contract (0 = Monday), times are minutes since midnight on Home Assistant's clock.
 */
import type { FrameEntry, FrameSleep, Place, Rotation, RotationStatus, SleepHold, SleepPlan, SleepState, SleepWindow } from "../../api/contract";
import { currentLanguage, dateFormat, dateLocale, formatClock, homeDate, homeDay, homeInstant, listFormat, t, weekdayDate } from "../../i18n";
import { activeSpans, DAY_MIN, isRunning, minutesOf, parseClock, plannedChanges, subtractSpans, targetFrameIds, weekdayOf, WEEK, type Span } from "./logic";
import { brokenConditions } from "./row-when";
import { plannedBetween, ticksOf } from "./planned";
import { clockOf } from "./sleep-time";
import "./strings";

export { plannedBetween } from "./planned";
export { clockMin, clockOf, parseTime } from "./sleep-time";

const MIN_MS = 60_000;
const DAY_MS = DAY_MIN * MIN_MS;
/** A gap between two sleeps shorter than this holds a wake change. */
const SHORT_GAP = 180;

/* ------------------------------------------------------------------ spans of a plan */

export function mergeSpans(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}

/** Spans of one weekday a sleep window covers, including the part carried over from the evening before. Equal times are the whole day from the start. */
export function sleepWindowSpans(w: SleepWindow, day: number): Span[] {
  const s = parseClock(w.start);
  const e = parseClock(w.end);
  if (Number.isNaN(s) || Number.isNaN(e)) return [];
  const spans: Span[] = [];
  if (w.days.includes(day)) spans.push(s < e ? { start: s, end: e } : { start: s, end: DAY_MIN });
  if (s >= e && w.days.includes((day + 6) % 7)) spans.push({ start: 0, end: s === e ? s : e });
  return spans.filter((x) => x.end > x.start);
}

/** Frames of a plan or hold target. */
export function reaches(target: Pick<SleepPlan, "target_type" | "target_id">, deviceId: string, places: Place[]): boolean {
  if (target.target_type === "home") return true;
  return targetFrameIds({ target_type: target.target_type === "frame" ? "frame" : "place", target_id: target.target_id ?? "" }, places).includes(deviceId);
}

/** The union of every enabled plan's rest on one weekday for one frame. */
export function planSpansOn(plans: SleepPlan[], deviceId: string, places: Place[], day: number): Span[] {
  return mergeSpans(plans.filter((p) => p.enabled && reaches(p, deviceId, places)).flatMap((p) => p.windows.flatMap((w) => sleepWindowSpans(w, day))));
}

const asleepAt = (plans: SleepPlan[], deviceId: string, places: Place[], weekMinute: number): boolean => {
  const at = ((weekMinute % (7 * DAY_MIN)) + 7 * DAY_MIN) % (7 * DAY_MIN);
  const day = Math.floor(at / DAY_MIN);
  const m = at % DAY_MIN;
  return planSpansOn(plans, deviceId, places, day).some((s) => m >= s.start && m < s.end);
};

/* ------------------------------------------------------------------ the plan as a sentence */

export interface Names {
  frame(id: string): string;
  place(id: string): string;
  rotation(id: string): string;
}

const weekdayName = (day: number, style: "long" | "short" = "long"): string => dateFormat(dateLocale(), { weekday: style, timeZone: "UTC" }).format(weekdayDate(day));
const upperFirst = (s: string): string => s.charAt(0).toLocaleUpperCase(currentLanguage()) + s.slice(1);

/** "Jede Nacht", "Werktags", "Sonntag bis Donnerstag nachts", "Montags, Mittwochs und Freitags": the days of one window. */
export function daysPhrase(days: number[], crossing: boolean): string {
  const set = [...new Set(days)].sort((a, b) => a - b);
  const key = set.join("");
  const night = crossing ? "Night" : "";
  if (set.length === 7) return t(crossing ? "sched.sleep.days.everyNight" : "sched.sleep.days.every");
  if (key === "01234") return t(`sched.sleep.days.work${night}`);
  if (key === "56") return t(`sched.sleep.days.weekend${night}`);
  for (let start = 0; start < 7; start++) {
    if (!set.includes(start) || set.includes((start + 6) % 7)) continue;
    let n = 0;
    while (set.includes((start + n) % 7)) n++;
    if (n === set.length && n >= 3) return t(`sched.sleep.days.span${night}`, { a: weekdayName(start), b: weekdayName((start + n - 1) % 7) });
  }
  const names = set.map((d) => (currentLanguage() === "de" ? `${weekdayName(d).toLowerCase()}s` : weekdayName(d)));
  const list = listFormat(dateLocale(), { style: "long", type: "conjunction" }).format(names);
  return upperFirst(t(`sched.sleep.days.list${night}`, { list }));
}

/** Who sleeps: "ruhen alle Rahmen", "ruhen die Rahmen in Wohnzimmer", "ruht Rahmen 1". */
function who(plan: SleepPlan, names: Names): string {
  if (plan.target_type === "home") return t("sched.sleep.who.home");
  if (plan.target_type === "place") return t("sched.sleep.who.place", { name: names.place(plan.target_id ?? "") });
  return t("sched.sleep.who.frame", { name: names.frame(plan.target_id ?? "") });
}

/** The plan as sentences, one per window: "Jede Nacht von 22:00 bis 7:00 ruhen alle Rahmen." */
export function planSentence(plan: SleepPlan, names: Names): string {
  const sleepers = who(plan, names);
  return plan.windows
    .map((w) => {
      const crossing = parseClock(w.start) > parseClock(w.end);
      const days = daysPhrase(w.days, crossing);
      return w.start === w.end ? t("sched.sleep.sentenceWhole", { days, who: sleepers }) : t("sched.sleep.sentence", { days, from: clockOf(w.start), to: clockOf(w.end), who: sleepers });
    })
    .join(" ");
}

const placeSize = (places: Place[], id: string | null): number => new Set(places.find((p) => p.id === id)?.placements.map((x) => x.device_id)).size;

export function scopeText(plan: Pick<SleepPlan, "target_type" | "target_id">, names: Names, places: Place[]): string {
  if (plan.target_type === "home") return t("sched.sleep.scopeHome");
  if (plan.target_type === "place") return t("sched.sleep.scopePlace", { name: names.place(plan.target_id ?? ""), n: placeSize(places, plan.target_id) });
  return names.frame(plan.target_id ?? "");
}

/** A plan's name: its own, "Ruhezeit aus „…“" for a migrated one, else who it reaches. */
export function planName(plan: SleepPlan, names: Names, places: Place[]): string {
  if (plan.name) return plan.name;
  if (plan.origin_rotation_id) return t("sched.sleep.migrated", { name: names.rotation(plan.origin_rotation_id) });
  return scopeText(plan, names, places);
}

/** Whether `planName` reads as a plural, for the verb after it: only the generated names of several frames do. */
export function planNameIsPlural(plan: SleepPlan, places: Place[]): boolean {
  if (plan.name || plan.origin_rotation_id) return false;
  return plan.target_type === "home" || (plan.target_type === "place" && placeSize(places, plan.target_id) !== 1);
}

/** The frames a plan holds asleep right now: it is switched on, one of its windows is open and the backend names it. */
function restingFrames(plan: SleepPlan, sleep: SleepState, now: Date): SleepState["frames"] {
  const m = minutesOf(now);
  if (!plan.enabled || !plan.windows.some((w) => sleepWindowSpans(w, weekdayOf(now)).some((x) => m >= x.start && m < x.end))) return [];
  return sleep.frames.filter((f) => f.asleep && f.plan_ids.includes(plan.id));
}

/** A plan rests right now, whether or not the backend knows when that ends. */
export const planRestsNow = (plan: SleepPlan, sleep: SleepState, now: Date): boolean => restingFrames(plan, sleep, now).length > 0;

/** When a plan that rests right now lets its frames wake: the earliest `until` the backend reports for them, or null. */
export function planActiveUntil(plan: SleepPlan, sleep: SleepState, now: Date): Date | null {
  const ends = restingFrames(plan, sleep, now).flatMap((f) => (f.until ? [Date.parse(f.until)] : []));
  return ends.length ? new Date(Math.min(...ends)) : null;
}

/* ------------------------------------------------------------------ the sources of rest */

export type SleepMode = "empty" | "plans" | "hold" | "away";

const live = (h: SleepHold, nowMs: number): boolean => h.until === null || Date.parse(h.until) > nowMs;

/** Away wins over the open hold, the hold over plans only. */
export function sleepMode(sleep: SleepState, now: Date): SleepMode {
  const holds = sleep.holds.filter((h) => live(h, now.getTime()));
  if (holds.some((h) => h.source === "away")) return "away";
  if (holds.length > 0) return "hold";
  return sleep.plans.length > 0 ? "plans" : "empty";
}

export function awayHold(sleep: SleepState, now: Date): SleepHold | undefined {
  return sleep.holds.find((h) => h.source === "away" && live(h, now.getTime()));
}

export function openHold(sleep: SleepState, now: Date): SleepHold | undefined {
  return sleep.holds.find((h) => h.source !== "away" && live(h, now.getTime()));
}

export interface RestName {
  start: number;
  end: number;
  label: string;
  /** Shorter form for a stretch the long one does not fit. */
  short?: string;
}

type Owner = { kind: "away" } | { kind: "hold"; past: boolean } | { kind: "plan"; id: string };
const ownerKey = (o: Owner): string => (o.kind === "plan" ? `plan:${o.id}` : o.kind === "hold" ? `hold:${o.past}` : "away");

/**
 * Who owns each minute of today for one frame: away, the open hold up to now, plans in list order, then the hold
 * as planned rest from now on (it gives way to every plan rest). Null where the frame is awake.
 */
function owners(sleep: SleepState, deviceId: string, places: Place[], now: Date): (Owner | null)[] {
  const day = weekdayOf(now);
  const dayStart = homeInstant(homeDay(now)).getTime();
  const nowMs = now.getTime();
  const holds = sleep.holds.filter((h) => reaches(h, deviceId, places));
  const covered = (h: SleepHold, at: number): boolean => at >= Date.parse(h.created_at) && (h.until === null || at < Date.parse(h.until));
  const planSpans = sleep.plans.filter((p) => p.enabled && reaches(p, deviceId, places)).map((p) => ({ id: p.id, spans: p.windows.flatMap((w) => sleepWindowSpans(w, day)) }));
  return Array.from({ length: DAY_MIN }, (_, m): Owner | null => {
    const at = dayStart + m * MIN_MS;
    if (holds.some((h) => h.source === "away" && covered(h, at))) return { kind: "away" };
    const hold = holds.some((h) => h.source !== "away" && covered(h, at));
    if (hold && at <= nowMs) return { kind: "hold", past: true };
    const plan = planSpans.find((p) => p.spans.some((s) => m >= s.start && m < s.end));
    if (plan) return { kind: "plan", id: plan.id };
    return hold ? { kind: "hold", past: false } : null;
  });
}

export interface DayLineRow {
  deviceId: string;
  name: string;
  /** One bar per unbroken stretch of rest, whoever owns its minutes. */
  rests: Span[];
  names: RestName[];
  runs: Span[];
  ticks: number[];
  figure: Figure;
}

export type Figure = { kind: "count"; n: number; of: number } | { kind: "never" } | { kind: "none" } | { kind: "hold"; n: number } | { kind: "away"; n: number };

export interface DayLineInput {
  frames: FrameEntry[];
  rotations: Rotation[];
  places: Place[];
  sleep: SleepState;
  names: Names;
  now: Date;
  /** What Home Assistant says about each rotation: one with a lost condition draws nothing. */
  status?: Record<string, RotationStatus>;
}

/** The figure of one frame in the column of the day line. */
function figureOf(mode: SleepMode, fs: FrameSleep | undefined, deviceId: string, input: DayLineInput): Figure {
  const { rotations, places, sleep, now } = input;
  const battery = input.frames.find((f) => f.info.device_id === deviceId)?.status?.battery;
  if (mode === "away") {
    const until = awayHold(sleep, now)?.until;
    return { kind: "away", n: until ? plannedBetween(deviceId, rotations, places, now, new Date(until), battery) : 0 };
  }
  if (mode === "hold") {
    const since = new Date(openHold(sleep, now)!.created_at);
    return { kind: "hold", n: plannedBetween(deviceId, rotations, places, since, now, battery) };
  }
  if (!fs) return { kind: "none" };
  if (fs.dead_rotation_ids.length > 0) return { kind: "never" };
  if (fs.planned_7d_without_sleep === 0) return { kind: "none" };
  return { kind: "count", n: Math.max(0, fs.planned_7d_without_sleep - fs.planned_7d), of: fs.planned_7d_without_sleep };
}

/** The rows of the day line: rest per source, runs, change ticks and the figure of every frame. */
export function dayLineRows(input: DayLineInput): DayLineRow[] {
  const { frames, rotations, places, sleep, names, now } = input;
  const mode = sleepMode(sleep, now);
  const day = weekdayOf(now);
  return frames.map((frame) => {
    const id = frame.info.device_id;
    const own = owners(sleep, id, places, now);
    const rests: Span[] = [];
    const named: RestName[] = [];
    own.forEach((o, m) => {
      if (!o) return;
      const last = rests[rests.length - 1];
      if (last && last.end === m) last.end = m + 1;
      else rests.push({ start: m, end: m + 1 });
      const prev = own[m - 1];
      if (prev && ownerKey(prev) === ownerKey(o)) {
        named[named.length - 1]!.end = m + 1;
        return;
      }
      if (o.kind === "hold" && o.past) {
        named.push({ start: m, end: m + 1, label: "" });
        return;
      }
      const plan = o.kind === "plan" ? sleep.plans.find((p) => p.id === o.id) : undefined;
      named.push({
        start: m,
        end: m + 1,
        label: o.kind === "away" ? t("sched.sleep.tlAway") : o.kind === "hold" ? t("sched.sleep.tlHoldOpen") : plan ? planName(plan, names, places) : "",
        ...(o.kind === "hold" ? { short: t("sched.sleep.tlHold") } : {}),
      });
    });
    const mine = rotations.filter((r) => isRunning(r) && brokenConditions(input.status?.[r.id], r).length === 0 && targetFrameIds(r, places, rotations).includes(id));
    const runs = mergeSpans(subtractSpans(mergeSpans(mine.flatMap((r) => activeSpans(r, day).map((a) => a.span))), rests));
    const ticks = [...new Set(mine.flatMap((r) => ticksOf(r, frame, { ...input, rotationStatus: input.status ?? {} }, rests)))].sort((a, b) => a - b);
    const fs = sleep.frames.find((f) => f.device_id === id);
    return { deviceId: id, name: names.frame(id), rests, names: named.filter((n) => n.label !== ""), runs, ticks, figure: figureOf(mode, fs, id, input) };
  });
}

/* ------------------------------------------------------------------ summary and battery */

export interface Totals {
  skipped: number;
  planned: number;
}

/** What the cells add up to: dead and unscheduled frames add nothing. */
export function totals(rows: DayLineRow[]): Totals {
  let skipped = 0;
  let planned = 0;
  for (const r of rows) {
    if (r.figure.kind === "count") {
      skipped += r.figure.n;
      planned += r.figure.of;
    } else if (r.figure.kind === "hold" || r.figure.kind === "away") skipped += r.figure.n;
  }
  return { skipped, planned };
}

/** A return date as the banner and the wall line name it: "Sonntag, 28. Dezember". */
export function holdDate(until: Date): string {
  return dateFormat(dateLocale(), { weekday: "long", day: "numeric", month: "long" }).format(until);
}

/** Date of the away return: "28. Dezember". */
export function returnDate(hold: SleepHold): string {
  return dateFormat(dateLocale(), { day: "numeric", month: "long" }).format(new Date(hold.until ?? hold.created_at));
}

/** The total in one sentence under the day line. */
export function summaryLine(mode: SleepMode, rows: DayLineRow[], sleep: SleepState, now: Date): string {
  const sum = totals(rows);
  if (mode === "away") return t("sched.sleep.totalAway", { date: returnDate(awayHold(sleep, now)!), n: sum.skipped });
  if (mode === "hold") return t("sched.sleep.totalHoldSince", { time: formatClock(openHold(sleep, now)!.created_at), n: sum.skipped });
  // no slideshow plans a change: a total of none says nothing
  if (sum.planned === 0) return "";
  return t(sum.skipped === 0 ? "sched.sleep.totalNone" : "sched.sleep.total", { skipped: sum.skipped, n: sum.planned });
}

/** Coarse unit of a number of days: months from two, weeks from two (so 58 days read "8 Wochen", never "1 Monat"), else days. */
function spanPart(days: number): string {
  const months = Math.floor(days / 30);
  if (months >= 2) return t("sched.sleep.span.months", { n: months });
  if (days >= 14) return t("sched.sleep.span.weeks", { n: Math.floor(days / 7) });
  return t("sched.sleep.span.days", { n: Math.max(1, Math.floor(days)) });
}

/** "7 Wochen bis 3 Monate", "mindestens 7 Tage": the low end rounds down, no high end says "mindestens". */
export function spanText(low: number, high: number | null): string {
  const lo = spanPart(low);
  if (high === null) return t("sched.sleep.span.atLeast", { low: lo });
  const hi = spanPart(high);
  return lo === hi ? lo : t("sched.sleep.span.range", { low: lo, high: hi });
}

/** "Mitte Februar 2027": the third of the month, the year only when it differs from the current one. */
export function thirdText(date: Date, now: Date): string {
  const { day: d, year } = homeDate(date);
  const month = dateFormat(dateLocale(), { month: "long" }).format(date);
  const text = t(`sched.sleep.third.${d <= 10 ? 0 : d <= 20 ? 1 : 2}`, { month });
  return year === homeDate(now).year ? text : `${text} ${year}`;
}

/** The battery line of one frame that skips changes, or null where the frame card speaks. */
export function batteryLine(fs: FrameSleep, generation: number | null, now: Date): string | null {
  const b = fs.battery;
  if (!b || fs.dead_rotation_ids.length > 0) return null;
  if (b.status === "estimate") {
    if (!b.gain) return t("sched.sleep.fBounds");
    if (b.gain.low_days < 1) return t("sched.sleep.fGainNone");
    const gain = t("sched.sleep.fGain", { span: spanText(b.gain.low_days, b.gain.high_days) });
    const f = b.forecast_with;
    if (!f) return gain;
    return `${gain} ${t("sched.sleep.fForecast", { date: thirdText(new Date(now.getTime() + f.days * DAY_MS), now), span: spanText(f.low_days, f.high_days) })}`;
  }
  if (b.status === "lower_bound") {
    return t(generation === 2 ? "sched.sleep.fLower2" : "sched.sleep.fLower1", { date: thirdText(new Date(b.lower_bound_date ?? now), now) });
  }
  if (b.status === "collecting") {
    return t("sched.sleep.fCollect", { days: t("sched.sleep.span.days", { n: b.missing_days }), points: t("sched.sleep.points", { n: b.missing_points }) });
  }
  return null;
}

/** One battery line per frame that skips changes, in the order of the frames. */
export function batteryLines(rows: DayLineRow[], sleep: SleepState, frames: FrameEntry[], now: Date): { deviceId: string; name: string; text: string }[] {
  return rows.flatMap((r) => {
    const fs = sleep.frames.find((f) => f.device_id === r.deviceId);
    if (!fs || r.figure.kind !== "count" || r.figure.n === 0) return [];
    const text = batteryLine(fs, frames.find((f) => f.info.device_id === r.deviceId)?.info.generation ?? null, now);
    return text ? [{ deviceId: r.deviceId, name: r.name, text }] : [];
  });
}

/* ------------------------------------------------------------------ never runs, next change, short gap */

/** True when the rotation has an awake minute on the frame under these plans. */
export function rotationRuns(r: Rotation, deviceId: string, plans: SleepPlan[], places: Place[]): boolean {
  return WEEK.some(
    (d) =>
      subtractSpans(
        activeSpans(r, d).map((a) => a.span),
        planSpansOn(plans, deviceId, places, d),
      ).length > 0,
  );
}

export interface NeverWarning {
  rotationId: string;
  planId: string;
  /** Shorten one window so the rotation runs again: a window end that stops where the rotation's window starts. */
  fix: { windowIndex: number; end: string } | null;
}

const clockText24 = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** The one warning of the page: the plan that makes a schedule never run, and the shortening that fixes it when there is one. */
export function neverWarning(sleep: SleepState, rotations: Rotation[], places: Place[]): NeverWarning | null {
  const dead = sleep.frames.flatMap((f) => f.dead_rotation_ids.map((rotationId) => ({ rotationId, deviceId: f.device_id })));
  const first = dead[0];
  if (!first) return null;
  const rot = rotations.find((r) => r.id === first.rotationId);
  if (!rot) return null;
  const culprits = sleep.plans.filter((p) => p.enabled && reaches(p, first.deviceId, places));
  const culprit =
    culprits.find((p) =>
      rotationRuns(
        rot,
        first.deviceId,
        sleep.plans.filter((x) => x !== p),
        places,
      ),
    ) ?? culprits[culprits.length - 1];
  if (!culprit) return null;
  const starts = [...new Set(WEEK.flatMap((d) => activeSpans(rot, d).map((a) => a.span.start)))].sort((a, b) => a - b);
  for (const [windowIndex, w] of culprit.windows.entries()) {
    const s = parseClock(w.start);
    const e = parseClock(w.end);
    for (const at of starts) {
      if (!(s < at && at < e)) continue;
      const end = clockText24(at);
      const shortened = sleep.plans.map((p) => (p === culprit ? { ...p, windows: p.windows.map((x, i) => (i === windowIndex ? { ...x, end } : x)) } : p));
      if (rotationRuns(rot, first.deviceId, shortened, places)) return { rotationId: rot.id, planId: culprit.id, fix: { windowIndex, end } };
    }
  }
  return { rotationId: rot.id, planId: culprit.id, fix: null };
}

export interface Gap {
  /** Minute of the day the awake gap starts. */
  from: number;
  /** Minute of the day the window starts. */
  to: number;
  deviceIds: string[];
  /** Planned changes a week the gap holds. */
  cost: number;
}

/**
 * A short awake gap right before a window, between two sleeps, that holds a planned change and so costs one wake
 * change. Null when there is none or the plan is off.
 */
export function gapBefore(plan: SleepPlan, windowIndex: number, plans: SleepPlan[], rotations: Rotation[], places: Place[], frameIds: string[]): Gap | null {
  const w = plan.windows[windowIndex];
  if (!w || !plan.enabled || w.start === w.end) return null;
  const s = parseClock(w.start);
  const hits = new Map<string, number>();
  let cost = 0;
  for (const id of frameIds.filter((f) => reaches(plan, f, places))) {
    const mine = rotations.filter((r) => isRunning(r) && targetFrameIds(r, places, rotations).includes(id));
    if (mine.length === 0) continue;
    for (const d of w.days) {
      const t0 = d * DAY_MIN + s;
      let g = 1;
      while (g <= SHORT_GAP && !asleepAt(plans, id, places, t0 - g)) g++;
      if (g > SHORT_GAP || g === 1) continue;
      const from = t0 - g + 1;
      const fromDay = ((Math.floor(from / DAY_MIN) % 7) + 7) % 7;
      const fromM = ((from % DAY_MIN) + DAY_MIN) % DAY_MIN;
      const n = mine.flatMap((r) => plannedChanges(r, fromDay)).filter((c) => c.at >= fromM && c.at < fromM + g - 1).length;
      if (n === 0) continue;
      cost += n;
      if (!hits.has(id)) hits.set(id, fromM);
    }
  }
  if (hits.size === 0) return null;
  return { from: [...hits.values()][0]!, to: s, deviceIds: [...hits.keys()], cost };
}

/** What a night rest from 22:00 to 7:00 would skip with the owner's schedules, for the empty state. Null when it would skip nothing (no schedule, or none runs at night). */
export function suggestNight(frames: FrameEntry[], rotations: Rotation[], places: Place[]): Totals | null {
  const night: SleepPlan = { id: "suggest", name: null, origin_rotation_id: null, target_type: "home", target_id: null, windows: [{ days: [...WEEK], start: "22:00", end: "07:00" }], enabled: true };
  let planned = 0;
  let kept = 0;
  for (const f of frames) {
    const id = f.info.device_id;
    for (const r of rotations.filter((x) => isRunning(x) && targetFrameIds(x, places, rotations).includes(id))) {
      for (const d of WEEK) {
        planned += plannedChanges(r, d).length;
        kept += plannedChanges(r, d, planSpansOn([night], id, places, d)).length;
      }
    }
  }
  // a night that skips nothing is no reason to rest, so the empty state names no figure then
  return planned === kept ? null : { skipped: planned - kept, planned };
}
