/** How the slideshow editor chooses the next picture: shuffled, in order or fitting the day, and what the last one adds. */
import { html, nothing, type TemplateResult } from "lit";
import type { FrameEntry, Rotation, RotationDraft } from "../../api/contract";
import { t } from "../../i18n";
import { renderFitting } from "../fitting/fitting-slot";
import { frameShape } from "./suggestion-logic";

export function renderOrder(d: Omit<Rotation, "id">, pick: (order: Rotation["order"]) => void): TemplateResult {
  const row = (order: Rotation["order"], label: string, meta: string): TemplateResult =>
    // the pictures on a frame only go in order
    html`<af-list-item radio density="compact" data-key=${order} ?selected=${d.order === order} ?disabled=${d.source === "frame" && order !== "sequential"} @af-activate=${() => pick(order)}
      >${label}<span slot="meta">${meta}</span></af-list-item
    >`;
  return html`<div class="order" role="radiogroup" aria-label=${t("sched.ed.order")}>
    ${row("shuffle", t("sched.ed.shuffle"), t("sched.ed.shuffleHelper"))} ${row("sequential", t("sched.ed.sequential"), t("sched.ed.sequentialHelper"))}
    ${row("fitting", t("sched.ed.fitting"), t("sched.ed.fittingHelper"))}
  </div>`;
}

/** What fits now, for the frames the slideshow reaches: the first one that hangs like most of them stands for all, so the backend prefers pictures of the shape shown here. */
export function renderFittingFor(d: RotationDraft, ids: string[], frames: FrameEntry[]): TemplateResult | typeof nothing {
  // a copy still without its frame: the backend has nothing to preview it for
  if (d.order !== "fitting" || d.source === "frame" || d.mode === "static" || !d.target_id) return nothing;
  const known = ids.flatMap((id) => frames.find((f) => f.info.device_id === id)?.info ?? []);
  const wide = known.filter((info) => frameShape(info).orientation === "landscape");
  const landscape = wide.length * 2 > known.length;
  const first = landscape ? wide[0] : known.find((info) => !wide.includes(info));
  return renderFitting(d, first?.device_id ?? "", landscape);
}
