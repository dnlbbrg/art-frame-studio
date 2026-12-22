import { css, html, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../../define";
import type { RotationDraft } from "../../api/contract";
import { AfElement, baseStyles } from "../../styles/base";
import "./fitting-picks";
import "./own-days";
import "./picture-reader";

/** Everything the mode "Passend" adds to a slideshow editor: what would run, who looks at the pictures, the household's days. Loaded by `fitting-slot`. */
@customElement("af-fitting-block")
export class AfFittingBlock extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--af-space-6);
      }
    `,
  ];

  @property({ attribute: false }) rotation!: RotationDraft;
  @property({ attribute: "device-id" }) deviceId = "";
  @property({ type: Boolean }) landscape = false;

  override render(): TemplateResult {
    return html`<af-fitting-picks .rotation=${this.rotation} device-id=${this.deviceId} ?landscape=${this.landscape}></af-fitting-picks>
      <af-picture-reader></af-picture-reader>
      <af-own-days></af-own-days>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-fitting-block": AfFittingBlock;
  }
}
