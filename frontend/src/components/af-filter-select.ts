import { css, html, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { AfElement, baseStyles, emit } from "../styles/base";
import type { MenuItem } from "./af-menu";
import type { RegisterOption } from "./af-filter-register";
import "./af-icon";
import "./af-menu";

/**
 * Filter select: a compact labelled field ("Ergebnis  Alle" and a chevron) that opens its options in an af-menu. The
 * chosen option is checked, a count stands right aligned like a shortcut, and an option with a count of 0 is left
 * out unless it is the chosen one. Emits `af-change` with the option id. It wears the search field's underline, so a
 * toolbar of search and selects reads as one line of fields.
 */
@customElement("af-filter-select")
export class AfFilterSelect extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      af-menu {
        display: block;
      }
      .box {
        display: flex;
        align-items: center;
        gap: var(--af-space-2);
        width: 100%;
        height: var(--af-field-h);
        padding: 0;
        background: transparent;
        border: 0;
        border-bottom: var(--af-border-strong);
        border-radius: 0;
        color: var(--af-text);
        font: var(--af-type-body);
        text-align: left;
        cursor: pointer;
        transition: var(--af-state-transition);
      }
      @media (hover: hover) {
        .box:hover {
          border-bottom-color: var(--af-text-2);
        }
      }
      .box:focus-visible {
        outline: none;
        border-bottom-color: var(--af-focus);
        box-shadow: 0 var(--af-line-w) 0 var(--af-focus);
      }
      @media (pointer: coarse) {
        .box {
          position: relative;
        }
        .box::after {
          content: "";
          position: absolute;
          inset: 50% 0 auto;
          height: var(--af-target-min);
          transform: translateY(-50%);
        }
      }
      .name {
        flex: none;
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      .value {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      af-icon {
        flex: none;
        color: var(--af-text-2);
      }
    `,
  ];

  @property({ attribute: false }) options: RegisterOption[] = [];
  @property() value = "";
  @property() label = "";

  private get current(): RegisterOption | undefined {
    return this.options.find((o) => o.id === this.value);
  }

  private items(): MenuItem[] {
    return this.options
      .filter((o) => o.count !== 0 || o.id === this.value)
      .map((o) => ({ id: o.id, label: o.label, shortcut: o.count === undefined ? undefined : String(o.count), checked: o.id === this.value }));
  }

  override render(): TemplateResult {
    const shown = this.current?.label ?? "";
    return html`<af-menu .items=${this.items()} label=${this.label} @af-select=${(e: CustomEvent<{ id: string }>) => emit(this, "af-change", e.detail.id)}>
      <button slot="trigger" class="box" type="button" title=${shown} aria-label=${`${this.label}: ${shown}`}>
        <span class="name">${this.label}</span>
        <span class="value">${shown}</span>
        <af-icon name="chevron-down"></af-icon>
      </button>
    </af-menu>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-filter-select": AfFilterSelect;
  }
}
