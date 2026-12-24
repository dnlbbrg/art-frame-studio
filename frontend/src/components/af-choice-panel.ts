import type { Placement } from "@floating-ui/dom";
import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, query } from "lit/decorators.js";
import { customElement } from "../define";
import { SizeController } from "../data/layout";
import { AfElement, baseStyles, emit } from "../styles/base";
import { deepActiveElement, deepFocusables } from "../styles/focus";
import { SHIFT } from "../styles/motion";
import { GrownPanel } from "./grown-panel";
import { within } from "./sheet-focus";
import "./af-sheet";

/**
 * Choice panel: a `<dialog>` that grows out of the field that opened it (`anchor`), at least as wide as that field. Below
 * 600 px it is a bottom sheet instead. The host controls `open` and listens for `af-close` (Escape, a press or the
 * focus outside). It is no modal: the page beside it stays usable. On close the focus goes back to the field, unless the
 * person has moved it elsewhere. The content is the default slot, `foot` stands under it and never scrolls.
 */
@customElement("af-choice-panel")
export class AfPanel extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: contents;
      }
      .pop {
        position: fixed;
        z-index: var(--af-z-popover);
        inset: 0 auto auto 0;
        display: flex;
        flex-direction: column;
        width: max(var(--af-popover-max), var(--_field-w, 0px));
        max-width: calc(100vw - var(--af-space-6));
        max-height: min(var(--af-panel-max-h), 100vh - var(--af-space-12));
        margin: 0;
        padding: 0;
        border: 0;
        overflow: hidden;
        background: var(--af-surface-raised);
        color: var(--af-text);
        border-radius: var(--af-radius-md);
        box-shadow:
          var(--af-shadow-float),
          0 0 0 var(--af-line-w) var(--af-line);
        /* what is slotted hangs by the panel's own inset */
        --af-sheet-inset: var(--af-space-4);
      }
      .scroll {
        flex: 1;
        min-height: 0;
        padding-block: var(--af-space-2);
        overflow-y: auto;
        overscroll-behavior: contain;
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;
  /** Names the dialog; the title of the sheet on narrow. */
  @property() heading = "";
  /** The field the panel grows out of. */
  @property({ attribute: false }) anchor: HTMLElement | null = null;
  @property() placement: Placement = "bottom-start";
  @query(".pop") private pop?: HTMLElement;
  private readonly size = new SizeController(this);
  private readonly grown = new GrownPanel(this, {
    panel: () => this.pop,
    from: () => this.anchor,
    placement: () => this.placement,
    distance: () => SHIFT.menu,
  });

  private get narrow(): boolean {
    return this.size.value === "narrow";
  }

  private requestClose(): void {
    if (this.open) emit(this, "af-close");
  }

  private readonly outside = (e: Event): void => {
    const path = e.composedPath();
    // the field itself toggles the panel; a press on it must not close and open it in one go
    if (!path.includes(this) && !(this.anchor && path.includes(this.anchor))) this.requestClose();
  };

  private readonly onFocusout = (e: FocusEvent): void => {
    // no related target: the window lost the focus or a row went away, the person did not leave
    const to = e.relatedTarget as Node | null;
    if (to && !within(this, to) && !(this.anchor && within(this.anchor, to))) this.requestClose();
  };

  /** The panel is the topmost layer: Escape is its own wherever the focus is, a sheet around the field stays open. */
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    // a search with a word in it takes this one itself (af-fields empties it), the next one closes the panel
    const at = e.composedPath()[0];
    if (at instanceof HTMLInputElement && at.type === "search" && at.value) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.requestClose();
  };

  private listen(on: boolean): void {
    const set = on ? "addEventListener" : "removeEventListener";
    window[set]("pointerdown", this.outside, true);
    window[set]("keydown", this.onKey as EventListener, true);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const wide = this.open && !this.narrow;
    // the choice was made inside: back to the field before the panel goes inert
    if (changed.get("open") && !this.open && !this.narrow && within(this, deepActiveElement())) this.focusField();
    this.grown.sync(wide);
    this.listen(wide);
  }

  private focusField(): void {
    const field = this.anchor;
    if (field) (deepFocusables(field)[0] ?? deepFocusables(field.shadowRoot ?? field)[0] ?? field).focus();
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (!changed.has("open") || !this.open || this.narrow) return;
    this.pop?.style.setProperty("--_field-w", `${Math.round(this.anchor?.getBoundingClientRect().width ?? 0)}px`);
    // the slotted controls render in the same turn, after this element
    void this.updateComplete.then(() => {
      const stops = deepFocusables(this).filter((el) => el.tabIndex >= 0);
      const at = deepActiveElement();
      // a dialog takes the focus itself as it opens; it belongs on the option that is chosen, else on the first
      if (this.open && (at === this.pop || !within(this, at))) (stops.find((el) => el.ariaChecked === "true") ?? stops[0])?.focus({ preventScroll: true });
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.listen(false);
  }

  override render(): TemplateResult | typeof nothing {
    const content = html`<slot></slot>`;
    const foot = html`<slot name="foot"></slot>`;
    if (this.narrow) return html`<af-sheet heading=${this.heading} ?open=${this.open} @af-close=${(e: Event) => (e.stopPropagation(), this.requestClose())}>${content}${foot}</af-sheet>`;
    if (!this.grown.present) return nothing;
    return html`<dialog class="pop" popover="manual" aria-label=${this.heading} ?inert=${this.grown.leaving} @focusout=${this.onFocusout}>
      <div class="scroll">${content}</div>
      ${foot}
    </dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-choice-panel": AfPanel;
  }
}
