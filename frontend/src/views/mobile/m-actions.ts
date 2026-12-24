import { css, html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../../define";
import { AfElement, baseStyles, emit } from "../../styles/base";
import "../../components/af-hold-button";
import "../../components/af-icon";
import "../../components/af-list-item";
import "../../components/af-sheet";

export interface ActionItem {
  id: string;
  label: string;
  icon?: string;
  note?: string;
  destructive?: boolean;
  disabled?: boolean;
  /** A final action: held instead of tapped, `long` when nothing brings the thing back. Its `note` says what goes. */
  hold?: "short" | "long";
  /** What a held action is about (an id): a hold that began for something else ends. */
  about?: string;
}

/**
 * Action sheet: a bottom sheet of compact list rows. A menu inside a sheet cannot open its own sheet
 * (a transformed ancestor re-parents fixed layers), so views render this next to the sheet.
 * Emits `af-action` with `{ id }`; the owner closes it on `af-close`.
 */
@customElement("af-m-actions")
export class AfMActions extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: contents;
      }
      .list {
        display: flex;
        flex-direction: column;
        padding: var(--af-space-1) var(--af-space-2) var(--af-space-2);
      }
      .destructive {
        color: var(--af-danger-text);
      }
      .final {
        display: grid;
        gap: var(--af-space-2);
        padding: var(--af-space-2) var(--af-space-3);
      }
      /* its icon stands under the icons of the rows above */
      .final af-hold-button {
        justify-self: start;
        margin-inline-start: calc(-1 * var(--af-space-2));
      }
      .final p {
        margin: 0;
        color: var(--af-text-2);
        text-wrap: pretty;
      }
      .rule {
        height: var(--af-line-w);
        margin: var(--af-space-1) var(--af-space-3);
        background: var(--af-line);
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;
  @property() heading = "";
  @property({ attribute: false }) items: ActionItem[] = [];

  override render(): TemplateResult {
    const rows: TemplateResult[] = [];
    let ruled = false;
    for (const item of this.items) {
      if (item.destructive && !ruled && rows.length) {
        rows.push(html`<div class="rule"></div>`);
        ruled = true;
      }
      if (item.hold) {
        rows.push(
          html`<div class="final">
            ${item.note ? html`<p>${item.note}</p>` : nothing}
            <af-hold-button
              variant="destructive-quiet"
              wrap
              icon=${item.icon ?? ""}
              ?irreversible=${item.hold === "long"}
              ?disabled=${item.disabled}
              about=${item.about ?? ""}
              @af-hold=${() => emit(this, "af-action", { id: item.id })}
              >${item.label}</af-hold-button
            >
          </div>`,
        );
        continue;
      }
      rows.push(
        html`<af-list-item density="compact" wrap ?disabled=${item.disabled} @af-activate=${() => emit(this, "af-action", { id: item.id })}>
          ${item.icon ? html`<af-icon slot="leading" class=${item.destructive ? "destructive" : ""} name=${item.icon}></af-icon>` : nothing}
          <span class=${item.destructive ? "destructive" : ""}>${item.label}</span>
          ${item.note ? html`<span slot="meta">${item.note}</span>` : nothing}
        </af-list-item>`,
      );
    }
    return html`<af-sheet heading=${this.heading} ?open=${this.open} @af-close=${() => emit(this, "af-close")}>
      <div class="list">${rows}</div>
    </af-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-m-actions": AfMActions;
  }
}
