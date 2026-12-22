/** What a frame honestly shows about itself: one state line from the store's facts. */
import { FINAL_PHASES, type DeliveryEntry, type FrameEntry } from "../api/contract";
import { formatAge, formatClock, formatSince, t } from "../i18n";
import { deliveryLabel, isStuck, phaseSwatch } from "./delivery";

type FrameStateKind = "offline" | "delivering" | "temporary" | "external" | "stale" | "shown" | "reported" | "unreported" | "unknown";

export interface FrameState {
  kind: FrameStateKind;
  /** CSS colour of the 8 px swatch. */
  swatch: string;
  /** CSS colour of the text. */
  color: string;
  text: string;
  /** Icon shown before the text (temporary show). */
  icon?: string;
  /** A running job past its expected range ("Dauert zu lang"). */
  stuck?: boolean;
}

/** The blue "changed elsewhere" mark stays for six seconds. */
export const EXTERNAL_CHANGE_MS = 6000;

/** When the frame went offline: the first poll that saw it, else the latest poll (an older backend sends none). */
export function offlineSince(status: NonNullable<FrameEntry["status"]>): string {
  return status.offline_since ?? status.observed_at;
}

/** Since when none of these offline frames has answered: the start of the latest outage. */
export function allOfflineSince(frames: readonly FrameEntry[]): number {
  return Math.max(...frames.map((f) => (f.status ? Date.parse(offlineSince(f.status)) : 0)));
}

export function isStale(entry: FrameEntry, nowMs: number): boolean {
  const observed = entry.status ? Date.parse(entry.status.observed_at) : NaN;
  if (Number.isNaN(observed)) return false;
  return nowMs - observed > 3 * entry.poll_interval_s * 1000;
}

export interface FrameStateInput {
  entry: FrameEntry;
  /** The delivery to this frame that is still moving, if any. */
  delivery?: DeliveryEntry;
  /** Epoch ms of the last change made elsewhere. */
  externalAt?: number;
  nowMs: number;
}

export function frameState({ entry, delivery, externalAt, nowMs }: FrameStateInput): FrameState {
  const status = entry.status;
  if (status?.online === false) {
    return {
      kind: "offline",
      swatch: "var(--af-danger)",
      color: "var(--af-danger-text)",
      text: t("frame.offlineSince", { time: formatSince(offlineSince(status), nowMs, true) }),
    };
  }
  if (delivery && !FINAL_PHASES.has(delivery.phase)) {
    // a job past the range its ticket prints is stuck, not progress (a two-hour "Vorbereiten" misled)
    const stuck = isStuck(delivery, entry.confirm_stats, nowMs);
    return {
      kind: "delivering",
      swatch: stuck ? "var(--af-warning)" : phaseSwatch(delivery),
      color: stuck ? "var(--af-warning-text)" : "var(--af-text-2)",
      text: deliveryLabel(delivery, entry.confirm_stats, nowMs),
      stuck,
    };
  }
  if (entry.temporary) {
    return {
      kind: "temporary",
      swatch: "var(--af-text-3)",
      color: "var(--af-text-2)",
      // names what comes back and when, as a clock time (a bare countdown had no unit)
      text: t("frame.temporaryBack", { time: formatClock(entry.temporary.until) }),
      icon: "timer",
    };
  }
  if (externalAt !== undefined && nowMs - externalAt < EXTERNAL_CHANGE_MS) {
    return { kind: "external", swatch: "var(--af-accent)", color: "var(--af-text-2)", text: t("frame.otherChange") };
  }
  if (isStale(entry, nowMs) && status) {
    return {
      kind: "stale",
      swatch: "var(--af-warning)",
      color: "var(--af-warning-text)",
      text: t("frame.stale", { age: formatAge(nowMs - Date.parse(status.observed_at)) }),
    };
  }
  if (status?.reported && entry.reported_may_lag) {
    // the cloud may still report an image the frame's own slideshow has replaced: never claim it shows
    return {
      kind: "reported",
      swatch: "var(--af-text-3)",
      color: "var(--af-text-2)",
      text: t("frame.cloudReportedAt", { time: formatClock(status.observed_at) }),
    };
  }
  if (status?.reported) {
    return {
      kind: "shown",
      swatch: "var(--af-success)",
      color: "var(--af-text-2)",
      // the start is known only when a change was seen (not for the image found after a restart)
      // glossary: a report that matches what was sent reads "Angezeigt"; "Gemeldet {time}" is only for a report the slideshow may have replaced
      text: status.reported.shown_since ? t("frame.showingSince", { time: formatClock(status.reported.shown_since) }) : t("phase.shown.label"),
    };
  }
  if (!status) {
    return { kind: "unknown", swatch: "var(--af-text-3)", color: "var(--af-text-2)", text: t("common.loading") };
  }
  return { kind: "unreported", swatch: "var(--af-text-3)", color: "var(--af-text-2)", text: t("frame.noImage") };
}
