/** Below the picture on the frame page: since when it hangs there and why a fitting slideshow picked it. */
import { html, nothing, type TemplateResult } from "lit";
import type { FrameEntry } from "../../api/contract";
import { haToday } from "../../data/store-rules";
import { formatClock, t } from "../../i18n";
import { shownReason } from "../fitting/reasons";
import "./strings";

/** `timeZone` is Home Assistant's: the picture was picked by its calendar, not by the browser's. */
export function renderShownSince(entry: FrameEntry, timeZone: string | undefined): TemplateResult | typeof nothing {
  const reported = entry.status?.reported;
  if (!reported) return nothing;
  const why = shownReason(entry, haToday(timeZone, reported.shown_since ? Date.parse(reported.shown_since) : Date.now()));
  const reason = why ? html`<p class="why">${why}</p>` : nothing;
  // the reason belongs to the picture the page shows; when it reached such a frame, nobody knows
  if (entry.reported_may_lag) return reason;
  return html`${reason}
    <div class="meta">${reported.shown_since ? t("frame.showingSince", { time: formatClock(reported.shown_since) }) : t("phase.shown.label")}</div>`;
}
