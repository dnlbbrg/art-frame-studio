/** Pure logic behind tickets and progress bars: which segments exist, their state, copy and fill. */
import { FINAL_PHASES, type ConfirmStats, type DeliveryEntry, type DeliveryPhase } from "../api/contract";
import { formatNumber, formatSeconds, t } from "../i18n";

/** The four phase columns every bar shows; backing up and making room are sub-steps of preparing. */
export type SegmentId = "preparing" | "uploading" | "confirming" | "shown";

/** Default confirm timings when a frame has no history. */
const DEFAULT_STATS: ConfirmStats = { median_s: 30, p90_s: 52 };

export const SEGMENTS: readonly SegmentId[] = ["preparing", "uploading", "confirming", "shown"];

export type SegmentState = "future" | "active" | "done" | "red" | "unconfirmed" | "replaced" | "muted";

export interface Segment {
  id: SegmentId;
  state: SegmentState;
  /** 0..1 fill of the segment. */
  fill: number;
  /** An open-ended wait (a sleeping frame's next wake): the column is drawn waiting, not filling. */
  waiting?: boolean;
}

/** Which segment a phase sits on. Queued has not started the first segment. */
export function segmentOf(phase: DeliveryPhase): SegmentId | null {
  const map: Partial<Record<DeliveryPhase, SegmentId>> = {
    preparing: "preparing",
    backing_up: "preparing",
    evicting: "preparing",
    uploading: "uploading",
    confirming: "confirming",
    shown: "shown",
    replaced: "shown",
    unconfirmed: "confirming",
  };
  return map[phase] ?? null;
}

/** The sub-step a delivery is in while its preparing column is active (backing up, making room), or null. */
export function subStepOf(phase: DeliveryPhase): "backing_up" | "evicting" | null {
  return phase === "backing_up" || phase === "evicting" ? phase : null;
}

/** The segment where a failed delivery ended, from what its timings recorded. */
function failedSegment(d: DeliveryEntry): SegmentId {
  if ("upload" in d.timings || "confirm" in d.timings) return "confirming";
  if ("prepare" in d.timings) return "uploading";
  return "preparing";
}

/** Expected-time fill of the waiting segment: 0 to 80 % over the median, then creeping to 95 % over p90. */
function waitingFill(elapsedS: number, stats: ConfirmStats = DEFAULT_STATS): number {
  const median = Math.max(1, stats.median_s);
  const p90 = Math.max(median + 1, stats.p90_s);
  if (elapsedS <= 0) return 0;
  if (elapsedS <= median) return 0.8 * (elapsedS / median);
  const k = Math.min(1, (elapsedS - median) / (p90 - median));
  const easeOut = 1 - (1 - k) ** 3;
  return Math.min(0.95, 0.8 + 0.15 * easeOut);
}

function uploadFill(d: DeliveryEntry, elapsedInPhaseS: number): number {
  const reported = d.timings.progress;
  if (typeof reported === "number") return Math.max(0, Math.min(1, reported));
  return Math.min(0.9, Math.max(0, elapsedInPhaseS) / 4);
}

/**
 * Per-segment state and fill for the progress bar at time `nowMs`: always the same four columns, so
 * bars of a full frame (backing up, making room) line up with every other row.
 */
export function segmentsFor(d: DeliveryEntry, stats: ConfirmStats | null, nowMs: number): Segment[] {
  const ids = SEGMENTS;
  const phaseElapsed = Math.max(0, (nowMs - Date.parse(d.updated_at)) / 1000);
  const at = segmentOf(d.phase);
  const idx = at ? ids.indexOf(at) : -1;
  const segs: Segment[] = ids.map((id) => ({ id, state: "future", fill: 0 }));
  const set = (i: number, state: SegmentState, fill: number): void => {
    const s = segs[i];
    if (s) {
      s.state = state;
      s.fill = fill;
    }
  };
  switch (d.phase) {
    case "queued":
      return segs;
    case "failed": {
      const at = ids.indexOf(failedSegment(d));
      for (let i = 0; i < at; i++) set(i, "done", 1);
      set(at, "red", 1);
      return segs;
    }
    case "cancelled":
    case "expired": {
      for (const s of segs) {
        s.state = "muted";
        s.fill = 1;
      }
      return segs;
    }
    default:
      break;
  }
  for (let i = 0; i < idx; i++) set(i, "done", 1);
  switch (d.phase) {
    case "preparing":
    case "backing_up":
    case "evicting":
      set(idx, "active", 1);
      break;
    case "uploading":
      set(idx, "active", uploadFill(d, phaseElapsed));
      break;
    case "confirming":
      if (waitsForWake(d, stats, nowMs)) {
        set(idx, "active", 1);
        segs[idx]!.waiting = true;
      } else set(idx, "active", waitingFill(phaseElapsed, stats ?? DEFAULT_STATS));
      break;
    case "shown":
      set(idx, "done", 1);
      break;
    case "replaced":
      set(idx, "replaced", 1);
      break;
    case "unconfirmed":
      set(idx, "unconfirmed", 1);
      break;
    default:
      break;
  }
  return segs;
}

/**
 * One 0..1 figure over the four phase columns for the collapsed dock line. The confirming column creeps but
 * stays under its end, so only a shown delivery reaches 1. `steps` (reduced motion) drops the creep: a running
 * column counts half, so the line only moves when the phase changes.
 */
export function overallProgress(d: DeliveryEntry, stats: ConfirmStats | null, nowMs: number, steps = false): number {
  const segs = segmentsFor(d, stats, nowMs);
  const sum = segs.reduce((n, s) => n + (s.state === "done" || s.state === "replaced" ? 1 : s.state === "active" ? (steps ? 0.5 : s.waiting ? 0 : s.fill) : 0), 0);
  return sum / segs.length;
}

/** When work began: the backend's `work_started_at`, else the creation time (older backends). Time in the queue is no work. */
function workStartMs(d: DeliveryEntry): number {
  return Date.parse(d.work_started_at ?? d.created_at);
}

/** Elapsed whole seconds shown on the ticket timer: running while in flight, total once final. */
export function elapsedSeconds(d: DeliveryEntry, nowMs: number): number {
  const start = workStartMs(d);
  const end = FINAL_PHASES.has(d.phase) ? Date.parse(d.updated_at) : nowMs;
  return Math.max(0, Math.floor((end - start) / 1000));
}

/**
 * The one format of a duration on every surface (ticket, dock, frame list, activity): "32 s", "2 Min.",
 * "1 Std. 5 Min.". Every figure carries its unit, so it never reads as a clock time or a countdown.
 */
export function formatSpan(seconds: number): string {
  if (seconds < 60) return formatSeconds(seconds);
  if (seconds < 3600) return t("delivery.minutes", { m: formatNumber(Math.floor(seconds / 60)) });
  return t("delivery.hours", { h: formatNumber(Math.floor(seconds / 3600)), m: formatNumber(Math.floor((seconds % 3600) / 60)) });
}

export function isSuperseded(d: DeliveryEntry): boolean {
  return d.phase === "cancelled" && d.error === "superseded";
}

/** The label key family of a phase; the backend's `confirming` is the design's `awaiting_device`. */
function labelKey(d: DeliveryEntry): string {
  return isSuperseded(d) ? "superseded" : d.phase;
}

export function phaseLabel(d: DeliveryEntry): string {
  return t(`phase.${labelKey(d)}.label`);
}

/** Upper end of the range a ticket prints ("usually 10 to 52 s"), in whole seconds. */
export function expectedMaxS(stats: ConfirmStats | null): number {
  return Math.round((stats ?? DEFAULT_STATS).p90_s);
}

/** The wake figures of a frame that sleeps between changes, null for a frame that is always awake. */
function wakeOf(stats: ConfirmStats | null): NonNullable<ConfirmStats["wake"]> | null {
  return stats?.wake ?? null;
}

/**
 * When a sleeping frame wakes next after `fromMs`, from its last seen wake and its rhythm, null while the
 * rhythm is unknown. The estimate follows level changes, so it is "about" a time, never a promise.
 */
export function nextWakeMs(stats: ConfirmStats | null, fromMs: number): number | null {
  const wake = wakeOf(stats);
  if (!wake?.last_at || !wake.every_s) return null;
  const last = Date.parse(wake.last_at);
  const every = wake.every_s * 1000;
  return last + Math.max(1, Math.ceil((fromMs - last) / every)) * every;
}

/**
 * When the backend gives up waiting for a sleeping frame (delivery_confirm.py `wake_wait_end`): the first wake after the
 * job's start plus one rhythm, never later than the cap after the start. Without a rhythm it is the cap.
 */
export function waitEndMs(d: DeliveryEntry, stats: ConfirmStats | null): number {
  // the backend froze the end when it parked the job; the live rhythm only fills in when it sent none
  if (d.wait_until) return Date.parse(d.wait_until);
  const wake = wakeOf(stats);
  const start = Date.parse(d.updated_at);
  const cap = start + (wake?.cap_s ?? 0) * 1000;
  const first = nextWakeMs(stats, start);
  return first === null ? cap : Math.min(cap, first + (wake?.every_s ?? 0) * 1000);
}

/** True while a job waits for a sleeping frame that may still wake (so no "stuck", no filling bar, a sentence with the wake time). */
export function waitsForWake(d: DeliveryEntry, stats: ConfirmStats | null, nowMs: number): boolean {
  if (d.phase !== "confirming" || !(d.wait_until || wakeOf(stats))) return false;
  // within the range an awake frame needs the job is just fetching; the wait for a wake starts after it
  if ((nowMs - Date.parse(d.updated_at)) / 1000 <= (stats ?? DEFAULT_STATS).p90_s) return false;
  // past the end the backend has given up (or is about to): a real stuck job is flagged, with or without a rhythm
  return nowMs <= waitEndMs(d, stats);
}

/** Seconds past the printed upper end before a job reads as stuck: a quarter of p90, at least 15 s. */
function stuckGraceS(stats: ConfirmStats | null): number {
  return Math.max(15, Math.round(expectedMaxS(stats) / 4));
}

/**
 * Running (not final, not waiting in the queue) clearly longer than the range the ticket prints:
 * past p90 plus a short grace (stuckGraceS) every surface switches to stuck. Without the grace one
 * job in ten, a normal slow one, would flash "Dauert zu lang" for a few seconds.
 */
export function isStuck(d: DeliveryEntry, stats: ConfirmStats | null, nowMs: number): boolean {
  if (FINAL_PHASES.has(d.phase) || d.phase === "queued") return false;
  // a sleeping frame is late only past its expected wake plus a margin, not past the range an awake frame needs
  if (waitsForWake(d, stats, nowMs)) return false;
  return elapsedSeconds(d, nowMs) > expectedMaxS(stats) + stuckGraceS(stats);
}

/** The short state of a delivery: its phase label, or the stuck label once it ran past its range. */
export function deliveryLabel(d: DeliveryEntry, stats: ConfirmStats | null, nowMs: number): string {
  return isStuck(d, stats, nowMs) ? t("phase.stuck.label") : phaseLabel(d);
}

export interface PhaseContext {
  frameName: string;
  frameOnline: boolean | null;
  stats: ConfirmStats | null;
  nowMs: number;
  /** Clock formatter for "since 14:32". */
  clock: (iso: string) => string;
}

/** Reasons the server gives for a failure it found itself, before or without asking the cloud. */
const LOCAL_FAILURES: ReadonlySet<string> = new Set(["variant_too_large", "disk_full", "only_kept", "unreachable"]);

/**
 * The backend's machine reasons (delivery.py `_process_once`): an exact code, or a prefix before
 * the technical message ("budget: daily share of 400 requests used"). Each has its own sentence,
 * so no code and no English log text ever reaches the copy.
 */
const KNOWN_FAILURES: readonly string[] = [...LOCAL_FAILURES, "frame_full", "budget", "auth"];

/** Why a sent picture is not known to be on display (delivery_arrival.py). "landed" advises the app, which fits Gen 1 only: a known frame without wake figures is Gen 2. */
const UNPROVEN: ReadonlySet<string> = new Set(["landed", "waiting", "memory_full", "cloud_only"]);

/** The copy key of a known failure reason, or null for a message to quote as it came. */
function failureKey(error: string | null): string | null {
  if (!error) return null;
  return KNOWN_FAILURES.find((k) => error === k || error.startsWith(`${k}:`)) ?? null;
}

/**
 * The reason of a failed delivery in words. Known reasons have their own sentence, so they never read like a cloud refusal; anything else is the error as reported.
 * `frame` is required: several sentences start with or name the frame ({frame}).
 */
export function failureReason(error: string | null, frame: string): string {
  const key = failureKey(error);
  if (key) return t(`phase.failed.${key}`, { frame });
  return error ?? t("common.reasonUnknown");
}

/** One plain sentence about the phase (copy table 5.9). */
export function phaseText(d: DeliveryEntry, c: PhaseContext): string {
  const { frameName: frame, stats: known } = c;
  if (d.phase === "failed" && failureKey(d.error)) return failureReason(d.error, frame);
  // the scheduler takes back a waiting job when its frame falls asleep (scheduler `_cancel_queued`)
  if (d.phase === "cancelled" && (d.error === "asleep" || d.error === "not_active")) return t(`phase.cancelled.${d.error}`, { frame });
  if (d.phase === "unconfirmed" && d.error && UNPROVEN.has(d.error)) {
    return t(`phase.unconfirmed.${d.error === "landed" && known && !known.wake ? "sent" : d.error}`, { frame });
  }
  switch (d.phase) {
    case "queued":
      return c.frameOnline === false ? t("phase.queuedOffline.text", { frame }) : t("phase.queued.text", { frame });
    case "confirming": {
      const elapsed = (c.nowMs - Date.parse(d.updated_at)) / 1000;
      if (waitsForWake(d, c.stats, c.nowMs)) {
        const wake = nextWakeMs(c.stats, c.nowMs);
        return wake === null ? t("phase.confirmingAsleep.text") : t("phase.confirmingWake.text", { time: c.clock(new Date(wake).toISOString()) });
      }
      if (elapsed > (known ?? DEFAULT_STATS).p90_s) return t("phase.confirmingSlow.text");
      // The expected range is shown under the ticket's timer; the sentence does not repeat it.
      return t("phase.confirming.text");
    }
    case "shown":
    case "failed":
    case "replaced":
    case "unconfirmed":
    case "cancelled":
    case "expired":
    case "preparing":
    case "backing_up":
    case "evicting":
    case "uploading":
      return t(`phase.${labelKey(d)}.text`, {
        frame,
        time: c.clock(d.updated_at),
        reason: d.error ?? t("common.reasonUnknown"),
        minutes: 3,
      });
  }
}

/** Phases the backend can still stop (delivery.py `_PRE_UPLOAD`): once the upload went out, cancel is refused. */
const CANCELLABLE: ReadonlySet<DeliveryPhase> = new Set(["queued", "preparing", "backing_up", "evicting"]);

export function canCancel(d: DeliveryEntry): boolean {
  return CANCELLABLE.has(d.phase);
}

/** Ink swatch colour variable for a phase. */
export function phaseSwatch(d: DeliveryEntry): string {
  switch (d.phase) {
    case "uploading":
    case "confirming":
      return "var(--af-sending)";
    case "shown":
      return "var(--af-success)";
    case "failed":
      return "var(--af-danger)";
    case "unconfirmed":
    case "cancelled":
    case "expired":
      return "var(--af-line-strong)";
    default:
      return "var(--af-text-3)";
  }
}

export interface Hairline {
  color: string;
  fill: number;
}

/** The progress bar under a frame while a delivery is in flight, or null. */
export function hairlineFor(d: DeliveryEntry | undefined, stats: ConfirmStats | null, nowMs: number): Hairline | null {
  if (!d || FINAL_PHASES.has(d.phase)) return null;
  const phaseElapsed = Math.max(0, (nowMs - Date.parse(d.updated_at)) / 1000);
  switch (d.phase) {
    // in flight: the panel's black ink in both themes, never red, because the line runs inside the mat
    case "uploading":
      return { color: "var(--af-in-flight)", fill: uploadFill(d, phaseElapsed) };
    case "confirming":
      return { color: "var(--af-in-flight)", fill: waitsForWake(d, stats, nowMs) ? 0 : waitingFill(phaseElapsed, stats ?? DEFAULT_STATS) };
    default:
      return { color: "var(--af-text-2)", fill: 1 };
  }
}

/** The picture on its way to a frame, as af-frame draws it: the band that repaints the frame in passes. */
export interface Arrival {
  id: string;
  phase: DeliveryPhase;
  /** The library thumb of the incoming picture. */
  src: string;
  avgColor: string;
  /** 0..1 position of the band, from the real phase. */
  progress: number;
}

/**
 * How far the band has come (the panel repaints in passes): queued and preparing up to 15 %, uploading
 * up to 55 % with the reported progress, confirming creeps toward 90 % and never completes on its own;
 * a shown or replaced delivery is 1.
 */
export function bandProgress(d: DeliveryEntry, stats: ConfirmStats | null, nowMs: number): number {
  const phaseElapsed = Math.max(0, (nowMs - Date.parse(d.updated_at)) / 1000);
  switch (d.phase) {
    case "queued":
      return 0.05;
    case "preparing":
    case "backing_up":
    case "evicting":
      return 0.15;
    case "uploading":
      return 0.15 + 0.4 * uploadFill(d, phaseElapsed);
    case "confirming":
      // waitingFill tops out at 0.95, so the creep ends at 0.9
      return 0.55 + (waitsForWake(d, stats, nowMs) ? 0 : 0.35 * (waitingFill(phaseElapsed, stats ?? DEFAULT_STATS) / 0.95));
    case "shown":
    case "replaced":
      return 1;
    default:
      return 0;
  }
}

/** The incoming picture of a frame from its newest delivery (any phase: af-frame ends the band itself), or null. */
export function arrivalFor(d: DeliveryEntry | undefined, stats: ConfirmStats | null, nowMs: number): Arrival | null {
  if (!d?.image_thumb_url) return null;
  return { id: d.id, phase: d.phase, src: d.image_thumb_url, avgColor: d.image_avg_color ?? "", progress: bandProgress(d, stats, nowMs) };
}

/** Frames hung at 90 or 270 degrees are landscape. */
export function orientationFor(mounting: number): "portrait" | "landscape" {
  return mounting % 180 === 0 ? "portrait" : "landscape";
}
