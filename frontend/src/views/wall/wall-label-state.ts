/** What the wall label says about a frame: only a state that matters. Pure. */
import type { DeliveryEntry, FrameEntry } from "../../api/contract";
import { phaseLabel } from "../../data/delivery";
import { offlineSince } from "../../data/frame-state";
import { formatSince, t } from "../../i18n";
import type { WallLabelKind } from "../../components/af-wall-label";
import "./strings";

export interface WallLabelState {
  kind: WallLabelKind;
  text: string;
}

const IDLE: WallLabelState = { kind: "", text: "" };

/**
 * Order: offline, then the delivery that is moving (queued is waiting, every other phase is sending and names its
 * phase), then a failed last delivery the user has not dismissed. A newer delivery replaces the failed one, and so
 * does the dismissal in the dock. Temporary shows, stale data and "changed elsewhere" stay in the frame sheet.
 */
export function wallLabelState(entry: FrameEntry, active: DeliveryEntry | undefined, last: DeliveryEntry | undefined, dismissed: readonly string[]): WallLabelState {
  if (entry.status?.online === false) return { kind: "offline", text: t("frame.offlineSince", { time: formatSince(offlineSince(entry.status), Date.now(), true) }) };
  if (active) return { kind: active.phase === "queued" ? "waiting" : "sending", text: phaseLabel(active) };
  if (last?.phase === "failed" && !dismissed.includes(last.id)) return { kind: "failed", text: t("wall.label.failed") };
  return IDLE;
}
