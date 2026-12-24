import { css, html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { AfElement, baseStyles, emit } from "../styles/base";
import { IndicatorController } from "./indicator";
import "./af-icon";

export interface SegmentOption {
  id: string;
  label: string;
  icon?: string;
  /** Cards variant: a second line under the label. */
  meta?: string;
  /** A tooltip text; the host's own tooltip finds it as `data-tip` on the option. */
  tip?: string;
  /** Spoken name when the visible label is short (for example "Mo" for Montag). */
  ariaLabel?: string;
  /** Shown but not choosable (for example a mode the frame does not support). */
  disabled?: boolean;
  /** Why it is off; shown under the group on every device and linked with `aria-describedby`. */
  disabledReason?: string;
}

/**
 * Segmented control: 2 to 4 mutually exclusive modes inside a form or
 * tool panel (never a filter). No box, no fill, no thumb: the group has a 1 px rail along its bottom edge and the
 * chosen option is set in full ink at 600 with a filled icon, marked by a 2 px ink mark on the rail as wide as its
 * label. The one sliding indicator carries the mark between options. A disabled option stays
 * focusable text with `aria-disabled`; its `disabledReason` shows under the group on every device.
 *
 * `variant="cards"` lays the options out as cards with `icon`, label and `meta`; the chosen card
 * carries the red rule as an inset ring that only fades in (no fill, no wash). `multiple` with
 * `values` turns the group into `aria-pressed` toggles (week days), the pressed one filled with
 * the selected ink. Both fire `af-change` (the id, or the `values` array when `multiple`).
 */
@customElement("af-segmented")
export class AfSegmented extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        --af-mark-level: var(--af-choice-mark);
      }
      /* the rail: the only border of the group; it ends after the last option */
      .group {
        display: inline-block;
        max-width: 100%;
        border-bottom: var(--af-line-w) solid var(--af-mark-rail);
      }
      .track {
        position: relative;
        display: flex;
        height: var(--af-control-h-lg);
      }
      /* the 2 px mark sits on the rail, over its 1 px */
      .mark {
        position: absolute;
        left: 0;
        bottom: calc(-1 * var(--af-line-w));
        width: var(--af-line-w);
        height: var(--af-mark-w);
        background: var(--af-choice-mark);
        transform-origin: left center;
        opacity: 0;
        pointer-events: none;
      }
      button {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 0;
        padding: 0 var(--af-space-3);
        border: 0;
        background: transparent;
        color: var(--af-rest);
        font: var(--af-type-ui);
        cursor: pointer;
        transition: var(--af-state-transition);
        -webkit-tap-highlight-color: transparent;
      }
      .track button:first-of-type {
        padding-left: 0;
      }
      /* a hover preview of the mark, full width of the label; it is always there at opacity 0 */
      .track button::after {
        content: "";
        position: absolute;
        left: var(--_mark-l, var(--af-space-3));
        right: var(--af-space-3);
        bottom: calc(-1 * var(--af-line-w));
        height: var(--af-mark-w);
        background: var(--af-mark-preview);
        opacity: 0;
        transition: opacity var(--af-dur-state) var(--af-ease-state);
      }
      .track button:first-of-type {
        --_mark-l: 0;
      }
      /* until the travelling mark is placed the chosen option draws its own */
      .track:not([data-placed]) button[aria-checked="true"]::after {
        background: var(--af-choice-mark);
        opacity: 1;
      }
      /* hover: the mark preview alone, the label keeps its rest grey (one cue) */
      @media (hover: hover) {
        .track button:hover:not([aria-checked="true"], [aria-disabled="true"])::after {
          opacity: 1;
        }
      }
      .track button:active:not([aria-checked="true"], [aria-disabled="true"]) {
        color: var(--af-text);
      }
      .track button:active:not([aria-checked="true"], [aria-disabled="true"])::after {
        background: var(--af-choice-mark);
        opacity: 1;
      }
      .track button:active:not([aria-disabled="true"]) .label {
        transform: translateY(var(--af-press-shift));
      }
      .track button[aria-checked="true"] {
        color: var(--af-text);
        font: var(--af-type-ui-strong);
      }
      .track button[aria-disabled="true"] {
        color: var(--af-text-disabled);
        cursor: not-allowed;
      }
      /* the ring hugs icon and label, never the whole hit area */
      button:focus-visible {
        outline: none;
        box-shadow: none;
      }
      button:focus-visible .label {
        outline: var(--af-rule-w) solid var(--af-focus);
        outline-offset: var(--af-focus-offset);
        border-radius: var(--af-radius-xs);
      }
      .label {
        display: inline-flex;
        align-items: center;
        gap: var(--af-space-2);
        min-width: 0;
        transition: var(--af-state-transition);
      }
      .label .t {
        display: inline-flex;
        flex-direction: column;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      /* a hidden 600 copy reserves the width of the chosen weight, so choosing never shifts the row */
      .label .t::after {
        content: attr(data-text);
        height: 0;
        overflow: hidden;
        visibility: hidden;
        font: var(--af-type-ui-strong);
      }
      af-icon {
        --af-icon-px: var(--af-icon-sm);
        flex: none;
      }
      .reason {
        margin: var(--af-space-2) 0 0;
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      /* pairs: too narrow for one row, two rows of two, each option with its own rail and mark */
      :host([pairs]) {
        container-type: inline-size;
      }
      @container (width < 480px) {
        :host([pairs]) .group {
          display: block;
          border-bottom: 0;
        }
        :host([pairs]) .track {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: var(--af-space-1) var(--af-space-3);
          height: auto;
        }
        :host([pairs]) .mark {
          bottom: 0;
        }
        :host([pairs]) .track button {
          --_mark-l: 0;
          justify-content: flex-start;
          height: var(--af-control-h-lg);
          padding: 0;
          border-bottom: var(--af-line-w) solid var(--af-mark-rail);
        }
        :host([pairs]) .track button::after {
          right: 0;
        }
      }
      /* multiple: separate toggles, the pressed ones filled */
      .toggles {
        display: flex;
        gap: var(--af-space-1);
      }
      .toggles button,
      .cards button {
        color: var(--af-text);
      }
      .toggles button:disabled,
      .cards button:disabled {
        color: var(--af-text-disabled);
        cursor: default;
      }
      .toggles button {
        flex: 1;
        height: var(--af-control-h);
        border: var(--af-border-strong);
        border-radius: var(--af-radius-sm);
        background: var(--af-surface-raised);
      }
      .toggles button[aria-pressed="true"] {
        background: var(--af-selected);
        border-color: var(--af-selected);
        color: var(--af-text-on-selected);
      }
      /* cards: the selected card is the red rule alone, an inset ring on a pseudo-element that only fades */
      .cards {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(var(--af-popover-min), 1fr));
        gap: var(--af-space-3);
      }
      .cards button {
        flex-direction: column;
        align-items: flex-start;
        justify-content: flex-start;
        gap: var(--af-space-1);
        padding: var(--af-card-pad);
        border: var(--af-border-strong);
        border-radius: var(--af-radius-sm);
        background: var(--af-surface-raised);
        text-align: left;
      }
      /* hover: the card and the week day toggles take the hover wash, the chosen ones keep their own mark */
      @media (hover: hover) {
        .cards button:hover:not(:disabled, [aria-checked="true"], [aria-pressed="true"]),
        .toggles button:hover:not(:disabled, [aria-pressed="true"]) {
          background: var(--af-hover);
        }
      }
      .cards button::before {
        content: "";
        position: absolute;
        inset: calc(-1 * var(--af-line-w));
        border-radius: inherit;
        box-shadow: inset 0 0 0 var(--af-rule-w) var(--af-selected-rule);
        opacity: 0;
        pointer-events: none;
        transition: opacity var(--af-dur-state) var(--af-ease-state);
      }
      .cards button[aria-checked="true"]::before,
      .cards button[aria-pressed="true"]::before {
        opacity: 1;
      }
      .cards button[aria-checked="true"],
      .cards button[aria-pressed="true"] {
        font: var(--af-type-ui-strong);
      }
      .card-meta {
        color: var(--af-text-2);
        font: var(--af-type-meta);
        white-space: normal;
      }
    `,
  ];

  @property({ attribute: false }) options: SegmentOption[] = [];
  @property() value = "";
  @property() label = "";
  @property({ reflect: true }) variant: "segmented" | "cards" = "segmented";
  /** Four options with long names: in a narrow place they stand two by two, never cut. */
  @property({ type: Boolean, reflect: true }) pairs = false;
  /** Several options at once: `values` holds the pressed ids. */
  @property({ type: Boolean, reflect: true }) multiple = false;
  @property({ attribute: false }) values: string[] = [];

  /** One indicator controller for every sliding indicator; fill none, interruptible. */
  private readonly mark = new IndicatorController(this, {
    container: () => this.renderRoot.querySelector(".track"),
    indicator: () => this.renderRoot.querySelector(".mark"),
    current: () => this.renderRoot.querySelector('button[aria-checked="true"] .label'),
    row: () => this.renderRoot.querySelector('.track button[aria-checked="true"]'),
  });

  private toggle(id: string): void {
    this.values = this.values.includes(id) ? this.values.filter((v) => v !== id) : [...this.values, id];
    emit(this, "af-change", this.values);
  }

  private select(id: string): void {
    if (id === this.value || this.options.find((o) => o.id === id)?.disabled) return;
    this.value = id;
    emit(this, "af-change", id);
  }

  private onKey(e: KeyboardEvent, index: number): void {
    const n = this.options.length;
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : e.key === "Home" ? 1 : e.key === "End" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    // arrows wrap and skip disabled options; Home and End take the first and last enabled one
    let next = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (index + step + n) % n;
    for (let i = 0; i < n && this.options[next]?.disabled; i += 1) next = (next + step + n) % n;
    const opt = this.options[next];
    if (!opt || opt.disabled) return;
    this.select(opt.id);
    void this.updateComplete.then(() => this.renderRoot.querySelectorAll<HTMLElement>("button")[next]?.focus());
  }

  private content(o: SegmentOption, withMeta = false): TemplateResult {
    return html`${o.icon ? html`<af-icon name=${o.icon}></af-icon>` : nothing}<span class="label">${o.label}</span>${withMeta && o.meta ? html`<span class="card-meta">${o.meta}</span>` : nothing}`;
  }

  private renderPlain(): TemplateResult {
    const cards = this.variant === "cards";
    return html`<div class=${cards ? "cards" : "toggles"} role=${this.multiple ? "group" : "radiogroup"} aria-label=${this.label}>
      ${this.options.map((o, i) =>
        this.multiple
          ? html`<button type="button" aria-label=${o.ariaLabel ?? nothing} aria-pressed=${String(this.values.includes(o.id))} ?disabled=${!!o.disabled} @click=${() => this.toggle(o.id)}>
              ${this.content(o, cards)}
            </button>`
          : html`<button
              type="button"
              role="radio"
              aria-label=${o.ariaLabel ?? nothing}
              aria-checked=${String(o.id === this.value)}
              ?disabled=${!!o.disabled}
              tabindex=${o.id === this.value || (!this.value && i === 0) ? 0 : -1}
              @click=${() => this.select(o.id)}
              @keydown=${(e: KeyboardEvent) => this.onKey(e, i)}
            >
              ${this.content(o, cards)}
            </button>`,
      )}
    </div>`;
  }

  override render(): TemplateResult {
    if (this.variant === "cards" || this.multiple) return this.renderPlain();
    const idx = this.options.findIndex((o) => o.id === this.value);
    const focusable = idx >= 0 ? idx : this.options.findIndex((o) => !o.disabled);
    // options that are off for the same reason share its one line
    const reasonOf = (o: SegmentOption): SegmentOption | undefined => (o.disabled && o.disabledReason ? this.options.find((x) => x.disabled && x.disabledReason === o.disabledReason) : undefined);
    const reasons = this.options.filter((o) => reasonOf(o) === o);
    return html`<div class="group" role="radiogroup" aria-label=${this.label}>
        <div class="track">
          ${this.options.map((o, i) => {
            const chosen = o.id === this.value;
            return html`<button
              type="button"
              role="radio"
              aria-label=${o.ariaLabel ?? nothing}
              data-tip=${o.tip ?? nothing}
              aria-checked=${String(chosen)}
              aria-disabled=${o.disabled ? "true" : nothing}
              aria-describedby=${reasonOf(o) ? `reason-${reasonOf(o)!.id}` : nothing}
              tabindex=${i === focusable ? 0 : -1}
              @click=${() => this.select(o.id)}
              @keydown=${(e: KeyboardEvent) => this.onKey(e, i)}
            >
              <span class="label">${o.icon ? html`<af-icon name=${o.icon} ?filled=${chosen}></af-icon>` : nothing}<span class="t" data-text=${o.label}>${o.label}</span></span>
            </button>`;
          })}
          <span class="mark" aria-hidden="true"></span>
        </div>
      </div>
      ${reasons.map((o) => html`<p class="reason" id="reason-${o.id}">${o.disabledReason}</p>`)}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-segmented": AfSegmented;
  }
}
