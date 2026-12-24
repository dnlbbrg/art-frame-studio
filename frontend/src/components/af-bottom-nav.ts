import { css, html, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { AfElement, baseStyles, emit } from "../styles/base";
import type { NavItem } from "./af-segmented-nav";
import "./af-icon";
import { IndicatorController } from "./indicator";
import { prefetchNow } from "../nav-intent";

export interface BottomNavItem extends NavItem {
  icon: string;
  /** Actions mode: the action's colour (`send` is the accent, `destructive` the destructive ink). */
  tone?: "send" | "destructive";
  /** Actions mode: an action that cannot run now. */
  disabled?: boolean;
}

/**
 * Bottom navigation: five equal items, icon over a
 * label. The current one is set in ink at 600 with a filled icon and one red 2 px mark on the bar's top
 * border, as wide as its label, that slides between items. Nothing is painted behind an item in any state.
 * Slides down while a sheet is open, during wall editing, selection and with the on-screen keyboard (`hidden`).
 * `mode="actions"` is the same bar for actions that are not routes (the phone's selection bar): buttons, no
 * current item and no mark, `af-select` with the item id, `tone` and `disabled` per item, as many columns as items.
 */
@customElement("af-bottom-nav")
export class AfBottomNav extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        --af-mark-level: var(--af-place-mark);
        display: block;
        flex: none;
        z-index: var(--af-z-toolbar);
        background: var(--af-surface-raised);
        border-top: var(--af-border);
        padding-bottom: var(--af-safe-bottom);
        transition: transform var(--af-dur-base) var(--af-ease-out);
      }
      :host([hidden]) {
        display: block !important;
        transform: translateY(calc(100% + var(--af-line-w)));
        /* give the space back to the content while it is slid away */
        margin-bottom: calc(-1 * (var(--af-bottom-nav-h) + var(--af-safe-bottom) + var(--af-line-w)));
        pointer-events: none;
        visibility: hidden;
        transition:
          transform var(--af-dur-base) var(--af-ease-out),
          visibility 0s var(--af-ease-linear) var(--af-dur-base);
      }
      nav {
        position: relative;
        display: grid;
        /* equal items, until a word needs more than its share (320 px: "Bibliothek", "Slideshows" at 360): then that column grows
           and the others give way, so no label is ever cut */
        grid-template-columns: repeat(5, minmax(max-content, 1fr));
        height: var(--af-bottom-nav-h);
      }
      /* the red mark sits on the bar's top border and slides to the current label */
      .mark {
        position: absolute;
        top: calc(-1 * var(--af-line-w));
        left: 0;
        width: var(--af-line-w);
        height: var(--af-mark-w);
        background: var(--af-place-mark);
        transform-origin: left center;
        opacity: 0;
        pointer-events: none;
      }
      a,
      button {
        position: relative;
        display: flex;
        align-items: flex-start;
        justify-content: center;
        min-width: 0;
        padding-top: var(--af-space-2);
        color: var(--af-rest);
        font: var(--af-type-meta);
        text-decoration: none;
        -webkit-tap-highlight-color: transparent;
        transition: color var(--af-dur-state) var(--af-ease-state);
      }
      button {
        border: 0;
        background: none;
        cursor: pointer;
      }
      /* actions: ink at rest, no current item; a disabled action steps back, a send is the accent, a delete the destructive ink */
      :host([mode="actions"]) button {
        color: var(--af-text);
        font-weight: var(--af-weight-medium);
      }
      :host([mode="actions"]) button:disabled {
        color: var(--af-text-3);
        cursor: default;
      }
      :host([mode="actions"]) button.send:not(:disabled) {
        color: var(--af-accent-text);
      }
      :host([mode="actions"]) button.destructive:not(:disabled) {
        color: var(--af-destructive-text);
      }
      :host([mode="actions"]) .mark {
        display: none;
      }
      a[aria-current="page"] {
        color: var(--af-text);
        font: var(--af-type-meta-strong);
      }
      @media (hover: hover) {
        a:hover:not([aria-current="page"]) {
          color: var(--af-text);
        }
        /* an action is ink already and the bar paints nothing behind an item: its cue is the line under the label */
        button:hover:not(:disabled) .label {
          text-decoration: underline var(--af-line-w);
          text-underline-offset: var(--af-underline-offset);
        }
      }
      a:active:not([aria-current="page"]) {
        color: var(--af-text);
      }
      /* until the travelling mark is placed the current item draws its own, as wide as its label */
      nav:not([data-placed]) a[aria-current="page"] .ring::before {
        content: "";
        position: absolute;
        top: calc(-1 * (var(--af-space-2) + var(--af-line-w)));
        inset-inline: var(--af-space-1);
        height: var(--af-mark-w);
        background: var(--af-place-mark);
      }
      /* the ring hugs icon and label, never the whole cell */
      .ring {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--af-space-0);
        max-width: 100%;
        padding: var(--af-space-1);
        border-radius: var(--af-radius-xs);
        transition: transform var(--af-dur-press) var(--af-ease-std);
      }
      a:active .label,
      button:active:not(:disabled) .label {
        transform: translateY(var(--af-press-shift));
      }
      af-icon {
        --af-icon-px: var(--af-icon-lg);
        transition: transform var(--af-dur-press) var(--af-ease-std);
      }
      a:active af-icon,
      button:active:not(:disabled) af-icon {
        transform: scale(var(--af-press-scale));
      }
      a:focus-visible,
      button:focus-visible {
        outline: none;
        box-shadow: none;
      }
      a:focus-visible .ring,
      button:focus-visible .ring {
        outline: var(--af-rule-w) solid var(--af-focus);
        outline-offset: var(--af-focus-offset);
      }
      .label {
        display: inline-flex;
        flex-direction: column;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        transition: transform var(--af-dur-press) var(--af-ease-std);
      }
      /* reduced motion: the transforms jump, colour and opacity still ease */
      @media (prefers-reduced-motion: reduce) {
        :host,
        :host([hidden]),
        .ring,
        .label,
        af-icon {
          transition: none;
        }
      }
      /* a hidden 600 copy reserves the width of the current weight, so the label never shifts */
      .label::after {
        content: attr(data-text);
        height: 0;
        overflow: hidden;
        visibility: hidden;
        font: var(--af-type-meta-strong);
      }
    `,
  ];

  @property({ attribute: false }) items: BottomNavItem[] = [];
  @property() current = "";
  @property() label = "";
  @property({ type: Boolean, reflect: true }) override hidden = false;
  @property({ reflect: true }) mode: "links" | "actions" = "links";
  private readonly mark = new IndicatorController(this, {
    container: () => this.renderRoot.querySelector("nav"),
    indicator: () => this.renderRoot.querySelector(".mark"),
    current: () => this.renderRoot.querySelector('a[aria-current="page"] .label'),
    inFrame: true,
  });

  private onClick(e: MouseEvent, item: NavItem): void {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    emit(this, "af-navigate", item.href);
  }

  override render(): TemplateResult {
    if (this.mode === "actions") {
      return html`<nav aria-label=${this.label} style="grid-template-columns: repeat(${this.items.length}, minmax(0, 1fr))">
        ${this.items.map(
          (item) =>
            html`<button type="button" class=${item.tone ?? ""} data-action=${item.id} ?disabled=${item.disabled} @click=${() => emit(this, "af-select", item.id)}>
              <span class="ring"><af-icon name=${item.icon}></af-icon><span class="label" data-text=${item.label}>${item.label}</span></span>
            </button>`,
        )}
      </nav>`;
    }
    return html`<nav aria-label=${this.label}>
      <span class="mark" aria-hidden="true"></span>
      ${this.items.map(
        (item) =>
          html`<a href=${item.href} aria-current=${item.id === this.current ? "page" : "false"} @click=${(e: MouseEvent) => this.onClick(e, item)} @pointerdown=${() => prefetchNow(this, item.href)}>
            <span class="ring"><af-icon name=${item.icon} ?filled=${item.id === this.current}></af-icon><span class="label" data-text=${item.label}>${item.label}</span></span>
          </a>`,
      )}
    </nav>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-bottom-nav": AfBottomNav;
  }
}
