import { css, html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { AfElement, baseStyles } from "../styles/base";

/**
 * Tool cluster (button grammar): controls that belong together share one
 * 1 px outline with 1 px inner dividers, like the editor's canvas bar. Children are
 * `af-icon-button`s or `quiet` `af-button`s (or an `af-menu` around one); they keep the control
 * height of their context, the outline is drawn over them so the cluster is exactly one control high.
 */
@customElement("af-tool-group")
export class AfToolGroup extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        position: relative;
        display: inline-flex;
        flex: none;
        align-items: stretch;
        vertical-align: middle;
        border-radius: var(--af-radius-sm);
        background: var(--af-surface-raised);
        /* square inner corners: the hover fill of a child reaches the dividers */
        --af-control-radius: 0;
        /* neighbours stand flush: focus rings go inside */
        --af-focus-offset: calc(-1 * var(--af-rule-w));
        --af-focus-ring: none;
      }
      /* on touch the buttons themselves are 44 px wide: a hit area wider than its button would take the neighbour's edge */
      @media (pointer: coarse) {
        :host {
          --af-icon-button-w: var(--af-target-min);
        }
      }
      :host([tone="plain"]) {
        background: transparent;
      }
      :host::after {
        content: "";
        position: absolute;
        inset: 0;
        border: var(--af-border-strong);
        border-radius: inherit;
        pointer-events: none;
      }
      .clip {
        display: inline-flex;
        align-items: stretch;
        border-radius: inherit;
      }
      /* the end children round their own outer corners: nothing here clips, so a 44 px hit area may reach above and below */
      ::slotted(:first-child) {
        --af-control-radius: var(--af-radius-sm) 0 0 var(--af-radius-sm);
      }
      ::slotted(:last-child) {
        --af-control-radius: 0 var(--af-radius-sm) var(--af-radius-sm) 0;
      }
      ::slotted(:first-child:last-child) {
        --af-control-radius: var(--af-radius-sm);
      }
      ::slotted(*:not(:first-child)) {
        border-left: var(--af-border-strong);
      }
      ::slotted([hidden]) {
        display: none;
      }
    `,
  ];

  /** Accessible name of the cluster (role group). */
  @property() label = "";
  /** `plain` drops the sheet fill (on the board or in a toolbar that already has one). */
  @property({ reflect: true }) tone: "sheet" | "plain" = "sheet";

  override render(): TemplateResult {
    return html`<div class="clip" role="group" aria-label=${this.label || nothing}><slot></slot></div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-tool-group": AfToolGroup;
  }
}
