import { css, html, nothing, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../define";
import { AfElement, baseStyles, emit } from "../styles/base";
import "./af-icon";
import { radioStops, rovingNext } from "./roving";

/**
 * The one list row. Slots: `leading` (picture or icon), the default slot (title),
 * `meta` (second line), `trailing` (value, switch, chip, chevron) and `detail` (shown when expanded).
 * Renders a link with `href`, a button otherwise, and nothing interactive with `static` (an `expandable` static row
 * keeps its detail open by `expanded`, with no chevron and no button that does nothing).
 * Selected is one indicator, the red rule on the leading edge: an always present pseudo-element that
 * only changes opacity, so the row never shifts and nothing is painted behind it.
 * `radio` rows inside a `role="radiogroup"` rove: one tab stop, the arrow keys move and choose.
 * `external` opens the link in a new tab (put an `external` icon in `trailing`); `label` is then its accessible name,
 * which says where it goes.
 * `wrap` lets the title wrap instead of ending in an ellipsis (a sentence the person must read whole).
 */
@customElement("af-list-item")
export class AfListItem extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .row {
        position: relative;
        display: flex;
        align-items: center;
        gap: var(--af-lead-gap);
        width: 100%;
        min-height: var(--af-row-h);
        padding: var(--af-row-pad-y) var(--af-row-inset);
        border: 0;
        background: transparent;
        color: var(--af-text);
        font: var(--af-type-ui);
        text-align: left;
        text-decoration: none;
        cursor: pointer;
        transition: var(--af-state-transition);
        -webkit-tap-highlight-color: transparent;
      }
      :host([density="compact"]) .row {
        min-height: var(--af-control-h);
        padding-block: var(--af-space-1);
      }
      div.row {
        cursor: default;
      }
      .row::before {
        content: "";
        position: absolute;
        inset: 0 auto 0 0;
        width: var(--af-rule-w);
        background: var(--af-selected-rule);
        opacity: 0;
        pointer-events: none;
        transition: opacity var(--af-dur-state) var(--af-ease-state);
      }
      :host([selected]) .row::before,
      :host([rule][checked]) .row::before {
        opacity: 1;
      }
      :host([selected]) .row,
      :host([rule][checked]) .row {
        font: var(--af-type-ui-strong);
      }
      @media (hover: hover) {
        a.row:hover,
        button.row:hover:not([aria-disabled="true"]) {
          background-color: var(--af-layer-hover);
        }
      }
      a.row:active,
      button.row:active:not([aria-disabled="true"]) {
        background-color: var(--af-layer-pressed);
      }
      :host([disabled]) .row {
        opacity: var(--af-disabled-opacity);
        cursor: not-allowed;
      }
      /* the body takes what the tail leaves, but never less than its title up to this share (the automatic minimum of
         a flex item with a width): a short figure stands on one line, a sentence wraps before it squeezes a title, and
         a body with no words to protect (a meter) gives way */
      /* shortcut: an unbreakable tail wider than the rest of the row beside an over-long title would overflow (today's
         one-word tails are all narrower), lower the share if a nowrap chip ever ends such a row */
      .body {
        flex: 1 1 0%;
        width: 65%;
        min-width: auto;
      }
      .title {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      :host([wrap]) .title {
        overflow: visible;
        text-overflow: clip;
        white-space: normal;
        overflow-wrap: break-word;
      }
      .meta {
        display: block;
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      /* the checkbox: an always drawn box, so an unticked row shows where to tick, a ticked one shows the check */
      .check {
        flex: none;
        display: grid;
        place-items: center;
        box-sizing: border-box;
        width: var(--af-lead-w);
        height: var(--af-lead-w);
        border: var(--af-line-w) solid var(--af-text-2);
        border-radius: var(--af-radius-xs);
      }
      :host([checked]) .check {
        border-color: var(--af-text);
      }
      .check af-icon {
        --af-icon-px: var(--af-icon-xs);
      }
      /* a row with nothing trailing gives its body the whole width: no gap before an empty tail */
      .tail[hidden] {
        display: none;
      }
      .tail {
        display: inline-flex;
        flex: 0 1 auto;
        align-items: center;
        gap: var(--af-space-2);
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      .chevron {
        transition: transform var(--af-dur-base) var(--af-ease-std);
      }
      /* a left or right chevron at either end of the row draws only the middle of its box: it hangs by that blank,
         so its stroke (not its box) meets the row's content edge */
      ::slotted(af-icon[slot="leading"][name="next"]),
      ::slotted(af-icon[slot="leading"][name="previous"]) {
        margin-inline-start: calc(-1 * var(--af-chevron-blank) * var(--af-icon-px, var(--af-icon-size)));
      }
      ::slotted(af-icon[slot="trailing"][name="next"]:last-child) {
        margin-inline-end: calc(-1 * var(--af-chevron-blank) * var(--af-icon-px, var(--af-icon-size)));
      }
      :host([expanded]) .chevron {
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
      :host([expanded]) .panel {
        grid-template-rows: 1fr;
        visibility: visible;
        transition-delay: 0s;
      }
      .inner {
        min-height: 0;
        overflow: hidden;
        padding-inline: var(--af-row-inset);
      }
      @media (prefers-reduced-motion: reduce) {
        .panel,
        .chevron {
          transition: none;
        }
      }
    `,
  ];

  /** A link row. */
  @property() href = "";
  /** A link row that opens a new tab. */
  @property({ type: Boolean }) external = false;
  /** The accessible name of a link row whose words alone do not say where it goes. */
  @property() label = "";
  /** No interaction: an info row. */
  @property({ type: Boolean }) static = false;
  @property({ type: Boolean }) checkable = false;
  /** One choice of a radiogroup: `selected` is exposed as role radio with aria-checked instead of aria-current. */
  @property({ type: Boolean, reflect: true }) radio = false;
  /** A `checkable` row that marks its checked state with the selection rule (like a chosen radio row) instead of a check. */
  @property({ type: Boolean, reflect: true }) rule = false;
  @property({ type: Boolean, reflect: true }) checked = false;
  @property({ type: Boolean }) expandable = false;
  @property({ type: Boolean, reflect: true }) expanded = false;
  @property({ type: Boolean, reflect: true }) selected = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  /** The title wraps without an ellipsis and the row grows. */
  @property({ type: Boolean, reflect: true }) wrap = false;
  @property({ reflect: true }) density: "default" | "compact" = "default";
  /** The tab stop of a radiogroup (set by the group, see `syncStops`). */
  @state() private stop = true;
  /** Whether anything is slotted into `trailing` (kept by slotchange; the first render reads the children). */
  @state() private trailing = false;

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("keydown", this.onKey);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener("keydown", this.onKey);
  }

  protected override updated(): void {
    if (this.radio) this.syncStops();
  }

  private radios(): AfListItem[] {
    const group = this.closest('[role="radiogroup"]');
    return group ? [...group.querySelectorAll<AfListItem>("af-list-item[radio]")] : [this];
  }

  private syncStops(): void {
    const radios = this.radios();
    const stops = radioStops(radios);
    radios.forEach((r, i) => (r.stop = stops[i] ?? false));
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.radio || this.disabled) return;
    const radios = this.radios().filter((r) => !r.disabled);
    const next = rovingNext(e.key, radios.indexOf(this), radios.length);
    if (next < 0) return;
    e.preventDefault();
    const row = radios[next]?.renderRoot.querySelector<HTMLElement>(".row");
    row?.focus();
    row?.click();
  };

  private onClick(e: MouseEvent): void {
    if (this.disabled) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (this.checkable) {
      this.checked = !this.checked;
      emit(this, "af-toggle", { checked: this.checked });
    }
    if (this.expandable) {
      this.expanded = !this.expanded;
      emit(this, "af-expand", { expanded: this.expanded });
    }
    emit(this, "af-activate");
  }

  private content(): TemplateResult {
    return html`${this.checkable && !this.rule ? html`<span class="check">${this.checked ? html`<af-icon name="check"></af-icon>` : nothing}</span>` : nothing}
      <slot name="leading"></slot>
      <span class="body"
        ><span class="title"><slot></slot></span><span class="meta"><slot name="meta"></slot></span
      ></span>
      <span class="tail" ?hidden=${!(this.expandable && !this.static) && !this.trailing && !this.querySelector(":scope > [slot='trailing']")}
        ><slot name="trailing" @slotchange=${(e: Event) => (this.trailing = (e.target as HTMLSlotElement).assignedNodes().length > 0)}></slot
        >${this.expandable && !this.static ? html`<af-icon class="chevron" name="chevron-down"></af-icon>` : nothing}</span
      >`;
  }

  override render(): TemplateResult {
    const inert = this.disabled;
    const row = this.static
      ? html`<div class="row">${this.content()}</div>`
      : this.href && !inert
        ? html`<a
            class="row"
            href=${this.href}
            target=${this.external ? "_blank" : nothing}
            rel=${this.external ? "noopener noreferrer" : nothing}
            aria-label=${this.label || nothing}
            aria-current=${this.selected ? "true" : nothing}
            @click=${this.onClick}
            >${this.content()}</a
          >`
        : html`<button
            class="row"
            type="button"
            role=${this.radio ? "radio" : this.checkable ? "checkbox" : nothing}
            aria-checked=${this.radio ? String(this.selected) : this.checkable ? String(this.checked) : nothing}
            aria-expanded=${this.expandable ? String(this.expanded) : nothing}
            aria-current=${this.selected && !this.radio ? "true" : nothing}
            aria-disabled=${inert ? "true" : "false"}
            tabindex=${this.radio && !this.stop ? "-1" : nothing}
            @click=${this.onClick}
          >
            ${this.content()}
          </button>`;
    return html`${row}${
      this.expandable
        ? html`<div class="panel" ?inert=${!this.expanded}>
            <div class="inner"><slot name="detail"></slot></div>
          </div>`
        : nothing
    }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-list-item": AfListItem;
  }
}
