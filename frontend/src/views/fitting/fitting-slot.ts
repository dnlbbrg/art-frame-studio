/** Where both slideshow editors put the block of the mode "Passend". Its code loads with the first editor that needs it. */
import { html, type TemplateResult } from "lit";
import type { RotationDraft } from "../../api/contract";

export function renderFitting(rotation: RotationDraft, deviceId: string, landscape: boolean): TemplateResult {
  // the element upgrades in place once its code is here, an offline panel keeps the rest of the editor
  void import("./fitting-block").catch(() => undefined);
  return html`<af-fitting-block .rotation=${rotation} device-id=${deviceId} ?landscape=${landscape}></af-fitting-block>`;
}
