import { html, type TemplateResult } from "lit";
import { formatNumber, t } from "../../i18n";
import "../../components/af-button";
import "../../components/af-fields";
import "./strings";

/** What the scale control offers, in metres of wall across the photo. */
export const SCALE_MIN_M = 0.5;
export const SCALE_MAX_M = 20;

/**
 * How wide the wall in the photo is, the one scale of every frame on it. A shipped photo and a measured own photo bring
 * their width (`known`): the control first shows it as a quiet estimate, a button that opens the field to correct it.
 * On a phone (`narrow`) it stands alone under the hint, so it is a text link: its words start on the hint's edge.
 */
export function scaleControl(mm: number, known: boolean, open: () => void, set: (metres: number) => void, narrow: boolean): TemplateResult {
  const metres = Math.round(mm / 100) / 10;
  if (known) {
    const about = t("wall.scaleAbout", { m: formatNumber(metres, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
    return html`<div class="scale"><af-button variant=${narrow ? "link" : "quiet"} size="sm" title=${t("wall.scale")} @click=${open}>${about}</af-button></div>`;
  }
  return html`<div class="scale">
    <span class="scale-label">${t("wall.scale")}</span>
    <af-field
      variant="value"
      chars="4"
      type="decimal"
      stepper
      unit="m"
      accessible-name=${t("wall.scale")}
      .min=${SCALE_MIN_M}
      .max=${SCALE_MAX_M}
      .step=${0.1}
      .value=${String(metres)}
      @af-input=${(e: CustomEvent<string>) => set(Number(e.detail))}
    ></af-field>
  </div>`;
}
