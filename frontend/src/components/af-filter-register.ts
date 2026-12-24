import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { IndicatorController } from "./indicator";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { formatNumber } from "../i18n";
import { AfElement, baseStyles, emit, FrameRead } from "../styles/base";
import "./af-icon";

export interface RegisterOption {
  id: string;
  label: string;
  count?: number;
  /** List form: the leading icon, outline at rest and filled when current. */
  icon?: string;
}

/**
 * Filter register: a typographic register, never pills or chips.
 * The inline form is one line of text options on a rail with a 2 px ink mark under the current one; the list
 * form is the library rail (36 px rows, 44 px in a bottom sheet, counts on the right): the current row is set in
 * ink at 600 with a filled icon, with no rule and no fill, and hover paints nothing either.
 */
@customElement("af-filter-register")
export class AfFilterRegister extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        --af-mark-level: var(--af-choice-mark);
      }
      .inline {
        position: relative;
        display: flex;
        align-items: baseline;
        gap: var(--af-space-5);
        overflow-x: auto;
        scrollbar-width: none;
        white-space: nowrap;
        padding: var(--af-space-2) 0;
        border-bottom: var(--af-line-w) solid var(--af-mark-rail);
        scroll-snap-type: x proximity;
        scroll-padding-inline: var(--af-space-4);
        /* the edge fades say there is more to scroll to (no scroll bar, no pills): the right one until
           the row is measured, the left one once it is scrolled */
        --_fade: linear-gradient(90deg, var(--af-mask) calc(100% - var(--af-fade-edge)), transparent);
        -webkit-mask-image: var(--_fade);
        mask-image: var(--_fade);
      }
      .inline.fits {
        --_fade: none;
      }
      .inline.scrolled {
        --_fade: linear-gradient(90deg, transparent, var(--af-mask) var(--af-fade-edge), var(--af-mask) calc(100% - var(--af-fade-edge)), transparent);
      }
      .inline.scrolled.fits {
        --_fade: linear-gradient(90deg, transparent, var(--af-mask) var(--af-fade-edge));
      }
      @media (pointer: coarse) {
        /* 44 px touch targets that nobody sees: the strip clips, so it pads upwards and hangs by the same amount */
        .inline {
          margin-top: calc(var(--af-space-2) - var(--af-space-4));
          padding-top: var(--af-space-4);
        }
        .inline button::before {
          content: "";
          position: absolute;
          inset: calc(-1 * var(--af-space-4)) calc(-1 * var(--af-space-2)) calc(-1 * var(--af-space-2));
        }
      }
      .inline::-webkit-scrollbar {
        display: none;
      }
      .legend {
        flex: none;
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      .inline button {
        flex: none;
        scroll-snap-align: center;
        padding: 0;
        border: 0;
        background: transparent;
        color: var(--af-rest);
        font: var(--af-type-ui);
        cursor: pointer;
        transition: var(--af-state-transition);
      }
      /* hover previews the mark: a neutral bar where the chosen rule stands, always there at opacity 0 so nothing shifts */
      .inline button {
        position: relative;
      }
      .inline button::after {
        content: "";
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: var(--af-mark-w);
        background: var(--af-mark-preview);
        opacity: 0;
        transition: opacity var(--af-dur-state) var(--af-ease-state);
      }
      /* until the travelling mark is placed the chosen option draws its own */
      .inline:not([data-placed]) button[aria-checked="true"]::after {
        background: var(--af-choice-mark);
        opacity: 1;
      }
      /* hover: the mark preview alone (one cue) */
      @media (hover: hover) {
        .inline button[aria-checked="false"]:hover::after {
          opacity: 1;
        }
      }
      .inline button:active {
        color: var(--af-text);
      }
      /* an option nothing matches stays reachable but reads as spent */
      .inline button[aria-checked="false"][data-empty] {
        color: var(--af-text-3);
      }
      /* the current option: full ink at 600; the weight change is reserved by the bold ghost below */
      .inline button[aria-checked="true"] {
        color: var(--af-text);
        font: var(--af-type-ui-strong);
      }
      /* one ink mark travels to the chosen option */
      .inline .rule {
        position: absolute;
        left: 0;
        bottom: 0;
        width: var(--af-line-w);
        height: var(--af-mark-w);
        background: var(--af-choice-mark);
        transform-origin: left center;
        opacity: 0;
        pointer-events: none;
      }
      /* a hidden bold copy reserves the width of the current weight, so choosing never shifts the row */
      .t {
        display: inline-flex;
        flex-direction: column;
      }
      .t::after {
        content: attr(data-text);
        height: 0;
        overflow: hidden;
        visibility: hidden;
        font: var(--af-type-ui-strong);
        user-select: none;
        -webkit-user-select: none;
      }
      .count {
        margin-left: var(--af-count-gap);
        color: var(--af-text-3);
        font: var(--af-type-meta);
        font-variant-numeric: tabular-nums;
        display: inline-block;
      }
      /* list form: its rows have no fill, their padding is hit area only, so the form hangs by it and the words meet the
         edge of whatever holds it (a page, a rail) */
      :host([variant="list"]) {
        margin-inline: calc(-1 * var(--af-space-2));
      }
      .list {
        display: flex;
        flex-direction: column;
      }
      .list button {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--af-space-3);
        width: 100%;
        /* control height in a rail; a bottom sheet raises it to the touch target (af-sheet sets the row) */
        height: var(--af-register-row, var(--af-control-h));
        padding: 0 var(--af-space-2);
        border: 0;
        border-radius: var(--af-radius-sm);
        background: transparent;
        color: var(--af-rest);
        font: var(--af-type-ui);
        text-align: left;
        cursor: pointer;
        transition: var(--af-state-transition);
      }
      @media (hover: hover) {
        .list button:hover {
          color: var(--af-text);
        }
      }
      .list button:active {
        color: var(--af-text);
      }
      .list button[aria-checked="true"] {
        color: var(--af-text);
        font: var(--af-type-ui-strong);
      }
      .list .lead {
        --af-icon-px: var(--af-icon-sm);
        flex: none;
      }
      .list .side {
        display: flex;
        align-items: center;
        gap: var(--af-space-2);
        min-width: 0;
      }
      .list .name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .list .count {
        margin: 0;
      }
    `,
  ];

  @property({ attribute: false }) options: RegisterOption[] = [];
  @property() value = "";
  @property() label = "";
  @property({ reflect: true }) variant: "inline" | "list" = "inline";
  /** The inline form leaves out its legend when the label already stands above it as a field label (it still names the group). */
  @property({ type: Boolean, attribute: "hide-legend" }) hideLegend = false;
  private readonly rule = new IndicatorController(this, {
    container: () => this.renderRoot.querySelector(".inline"),
    indicator: () => this.renderRoot.querySelector(".inline .rule"),
    current: () => this.renderRoot.querySelector('.inline button[aria-checked="true"]'),
    row: () => this.renderRoot.querySelector('.inline button[aria-checked="true"]'),
    inFrame: true,
  });

  private resize?: ResizeObserver;
  private centre = false;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resize?.disconnect();
    this.resize = undefined;
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (this.variant !== "inline") return;
    const row = this.renderRoot.querySelector<HTMLElement>(".inline");
    if (!row) return;
    // a row laid out later (inside a sheet that is still opening) or resized measures again
    if (!this.resize && typeof ResizeObserver === "function") {
      this.resize = new ResizeObserver(() => {
        const now = this.renderRoot.querySelector<HTMLElement>(".inline");
        if (now) this.fade(now);
      });
      this.resize.observe(row);
    }
    if (changed.has("value")) this.centre = true;
    this.settle.request();
  }

  /** In the next frame (FrameRead): scroll the chosen option into view after a change of value, then the edge fades. */
  private readonly settle = new FrameRead(this, () => {
    const row = this.renderRoot.querySelector<HTMLElement>(".inline");
    if (!row) return;
    if (this.centre) {
      this.centre = false;
      // the row scrolls sideways only: scrollIntoView would also scroll the page to a register below the fold
      const current = row.querySelector<HTMLElement>('[aria-checked="true"]');
      if (current) row.scrollLeft = Math.max(0, current.offsetLeft - (row.clientWidth - current.offsetWidth) / 2);
    }
    this.fade(row);
  });

  /** Each edge fades only while there is more to scroll to on that side. */
  private fade(row: HTMLElement): void {
    row.classList.toggle("fits", row.scrollLeft + row.clientWidth >= row.scrollWidth - 1);
    row.classList.toggle("scrolled", row.scrollLeft > 1);
  }

  private select(id: string): void {
    if (id === this.value) return;
    this.value = id;
    emit(this, "af-change", id);
  }

  private onKey(e: KeyboardEvent, index: number): void {
    const n = this.options.length;
    const vertical = this.variant === "list";
    let next = -1;
    if (e.key === (vertical ? "ArrowDown" : "ArrowRight")) next = (index + 1) % n;
    else if (e.key === (vertical ? "ArrowUp" : "ArrowLeft")) next = (index - 1 + n) % n;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    if (next < 0) return;
    e.preventDefault();
    const opt = this.options[next];
    if (opt) this.select(opt.id);
    void this.updateComplete.then(() => this.renderRoot.querySelectorAll<HTMLElement>("button")[next]?.focus());
  }

  private option(o: RegisterOption, i: number, idx: number): TemplateResult {
    const count = o.count !== undefined ? html`<span class="count">${formatNumber(o.count)}</span>` : nothing;
    return html`<button
      type="button"
      role="radio"
      aria-checked=${String(o.id === this.value)}
      ?data-empty=${o.count === 0}
      tabindex=${i === idx ? 0 : -1}
      @click=${() => this.select(o.id)}
      @keydown=${(e: KeyboardEvent) => this.onKey(e, i)}
    >
      ${
        this.variant === "list"
          ? html`<span class="side"
                >${o.icon ? html`<af-icon class="lead" name=${o.icon} ?filled=${o.id === this.value}></af-icon>` : nothing}<span class="name" title=${o.label}>${o.label}</span></span
              >${count}`
          : html`<span class="t" data-text=${o.label}>${o.label}</span>${count}`
      }
    </button>`;
  }

  override render(): TemplateResult {
    const idx = Math.max(
      0,
      this.options.findIndex((o) => o.id === this.value),
    );
    return this.variant === "list"
      ? html`<div class="list" role="radiogroup" aria-label=${this.label}>${this.options.map((o, i) => this.option(o, i, idx))}</div>`
      : html`<div class="inline" role="radiogroup" aria-label=${this.label} @scroll=${(e: Event) => this.fade(e.currentTarget as HTMLElement)}>
          ${this.label && !this.hideLegend ? html`<span class="legend" aria-hidden="true">${this.label}</span>` : nothing}${this.options.map((o, i) => this.option(o, i, idx))}
          <span class="rule" aria-hidden="true"></span>
        </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-filter-register": AfFilterRegister;
  }
}
