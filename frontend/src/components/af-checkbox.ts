import { css, html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { AfElement, baseStyles, emit } from "../styles/base";
import "./af-icon";

/**
 * Checkbox: an option that goes with a form or a send, and a pick from a set. A native `input type="checkbox"` inside
 * one `label`, so the box, the label and the description all toggle it and Space works like anywhere. A 22 px square
 * box, ink when ticked (never red), the label right of it. One hover cue on the box (the edge off, the fill on), a
 * press scale, a 2 px ring round the box on keyboard focus. The row is the hit area: `--af-control-h`, `--af-target-min`
 * under a coarse pointer. A switch is for a setting that takes effect the moment it flips; this is for the rest.
 */
@customElement("af-checkbox")
export class AfCheckbox extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .row {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: start;
        column-gap: var(--af-space-3);
        min-height: var(--af-control-h);
        padding-block: calc((var(--af-control-h) - var(--af-check-size)) / 2);
        box-sizing: border-box;
        color: var(--af-text);
        font: var(--af-type-ui);
        cursor: pointer;
      }
      @media (pointer: coarse) {
        .row {
          min-height: var(--af-target-min);
          padding-block: calc((var(--af-target-min) - var(--af-check-size)) / 2);
        }
      }
      input {
        position: absolute;
        opacity: 0;
        width: var(--af-check-size);
        height: var(--af-check-size);
        margin: 0;
        pointer-events: none;
      }
      .box {
        display: grid;
        place-items: center;
        width: var(--af-check-size);
        height: var(--af-check-size);
        box-sizing: border-box;
        border: var(--af-line-w) solid var(--af-check-edge);
        border-radius: var(--af-radius-xs);
        color: var(--af-check-mark);
        forced-color-adjust: none;
        transition: var(--af-state-transition);
      }
      .box af-icon {
        --af-icon-px: var(--af-icon-sm);
      }
      .text {
        display: grid;
        min-height: var(--af-check-size);
        align-content: center;
      }
      .desc {
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      /* ticked: the fill runs under a transparent edge, so the hover fill alone recolours the whole box (one cue) */
      input:checked + .box {
        background-color: var(--af-check-on);
        border-color: transparent;
      }
      @media (hover: hover) {
        .row:hover input:not(:checked, :disabled) + .box {
          border-color: var(--af-check-edge-hover);
        }
        .row:hover input:checked:not(:disabled) + .box {
          background-color: var(--af-check-on-hover);
        }
      }
      .row:active input:not(:disabled) + .box {
        transform: scale(var(--af-press-scale));
      }
      input:focus-visible + .box {
        outline: var(--af-rule-w) solid var(--af-check-focus);
        outline-offset: var(--af-focus-offset);
      }
      :host([disabled]) .row {
        cursor: not-allowed;
      }
      /* the description stays at full strength: it says why the box cannot be ticked */
      :host([disabled]) .box,
      :host([disabled]) .name {
        opacity: var(--af-disabled-opacity);
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) checked = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property() label = "";
  /** A second line under the label, in the meta style. */
  @property() description = "";

  private onChange(e: Event): void {
    e.stopPropagation();
    this.checked = (e.target as HTMLInputElement).checked;
    emit(this, "af-change", this.checked);
    this.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  }

  override render(): TemplateResult {
    return html`<label class="row">
      <input type="checkbox" .checked=${this.checked} ?disabled=${this.disabled} aria-describedby=${this.description !== "" ? "d" : nothing} @change=${this.onChange} />
      <span class="box" aria-hidden="true">${this.checked ? html`<af-icon name="check"></af-icon>` : nothing}</span>
      <span class="text">
        <span class="name">${this.label}<slot></slot></span>
        ${this.description !== "" ? html`<span class="desc" id="d">${this.description}</span>` : nothing}
      </span>
    </label>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-checkbox": AfCheckbox;
  }
}
