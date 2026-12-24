import { css, html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { AfElement, baseStyles } from "../styles/base";
import "./af-icon";

/** Disclosure with a height animation (grid rows 0fr to 1fr, no layout thrash). */
@customElement("af-disclosure")
export class AfDisclosure extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        border-top: var(--af-border);
      }
      button {
        display: flex;
        align-items: center;
        gap: var(--af-space-2);
        width: 100%;
        min-height: var(--af-disclosure-h);
        padding: 0;
        border: 0;
        background: transparent;
        color: var(--af-text);
        font: var(--af-type-ui-strong);
        text-align: left;
        cursor: pointer;
        transition: var(--af-state-transition);
      }
      /* a header row takes the rows' cue, the hover layer, from a padding that the margin gives back, so its words
         stay on the page edge; never an underline (owner 2026-12-14) */
      :host(:not([variant="inline"])) button {
        width: calc(100% + 2 * var(--af-row-inset));
        margin-inline: calc(-1 * var(--af-row-inset));
        padding-inline: var(--af-row-inset);
        border-radius: var(--af-radius-sm);
      }
      @media (hover: hover) {
        :host(:not([variant="inline"])) button:hover {
          background-color: var(--af-layer-hover);
        }
        /* a row has its layer: the chevron keeps its ink (one hover cue); the inline variant has no layer, its ink is the cue */
        :host([variant="inline"]) button:hover {
          color: var(--af-text);
        }
      }
      :host(:not([variant="inline"])) button:active {
        background-color: var(--af-layer-pressed);
      }
      :host([variant="inline"]) button:active {
        opacity: var(--af-press-opacity);
      }
      af-icon {
        margin-left: auto;
        color: var(--af-text-2);
        transition: transform var(--af-dur-base) var(--af-ease-std);
      }
      :host([open]) af-icon {
        transform: rotate(180deg);
      }
      .panel {
        display: grid;
        grid-template-rows: 0fr;
        visibility: hidden;
        transition:
          grid-template-rows var(--af-dur-base) var(--af-ease-std),
          visibility 0s var(--af-ease-linear) var(--af-dur-base);
      }
      :host([open]) .panel {
        grid-template-rows: 1fr;
        visibility: visible;
        transition-delay: 0s;
      }
      /* row: a full width header row with a meta line before the chevron */
      /* the rule under the header is drawn between the row insets: the button hangs by them for its hover layer, the
         rule stays on the content edges like the hairline above */
      :host([variant="row"]) button {
        position: relative;
        border-radius: 0;
      }
      :host([variant="row"]) button::after {
        content: "";
        position: absolute;
        inset: auto var(--af-row-inset) 0;
        border-bottom: var(--af-border);
        pointer-events: none;
      }
      .meta {
        margin-left: auto;
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      .meta + af-icon {
        margin-left: 0;
      }
      /* inline: a text toggle ("Warum?") in the flow of a sentence, so it draws no rule; its panel keeps a line's air */
      :host([variant="inline"]) {
        border-top: 0;
      }
      :host([variant="inline"][open]) .inner {
        padding-top: var(--af-space-2);
      }
      :host([variant="inline"]) button {
        display: inline-flex;
        width: auto;
        min-height: 0;
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      @media (pointer: coarse) {
        /* one meta line tall, with a 44 px hit area around it */
        :host([variant="inline"]) button {
          position: relative;
        }
        :host([variant="inline"]) button::after {
          content: "";
          position: absolute;
          inset: 50% 0 auto;
          height: max(100%, var(--af-target-min));
          transform: translateY(-50%);
        }
      }
      :host([variant="inline"]) af-icon {
        --af-icon-px: var(--af-icon-xs);
        margin-left: var(--af-space-1);
      }
      .inner {
        min-height: 0;
        overflow: hidden;
      }
      @media (prefers-reduced-motion: reduce) {
        .panel,
        af-icon {
          transition: none;
        }
      }
    `,
  ];

  @property() heading = "";
  @property({ type: Boolean, reflect: true }) open = false;
  /** `row` adds a hairline and the `meta` slot, `inline` is a small text toggle. */
  @property({ reflect: true }) variant: "default" | "row" | "inline" = "default";

  override render(): TemplateResult {
    return html`<button type="button" aria-expanded=${String(this.open)} @click=${() => (this.open = !this.open)}>
        <span>${this.heading}</span>${this.variant === "row" ? html`<span class="meta"><slot name="meta"></slot></span>` : nothing}<af-icon name="chevron-down"></af-icon>
      </button>
      <div class="panel" ?inert=${!this.open}>
        <div class="inner"><slot></slot></div>
      </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-disclosure": AfDisclosure;
  }
}
