import { css, html, nothing, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "../define";
import { t } from "../i18n";
import { AfElement, baseStyles, emit } from "../styles/base";
import "./af-empty";
import "./af-fields";
import "./af-icon";
import "./af-list-item";
import "./af-choice-panel";

/** What the picker lists: one Home Assistant entity with its area and its state in words. */
export interface EntityCandidate {
  entity_id: string;
  name: string;
  area: string | null;
  state: string;
  on_label?: string | null;
  off_label?: string | null;
}

/** Search appears above this many candidates; fewer fit on one look. */
const SEARCH_ABOVE = 8;

const lower = (s: string): string => s.toLocaleLowerCase();

/** The glyph of an entity: a person, a schedule or, for every other switch, a toggle. */
function iconOf(entityId: string): string {
  if (entityId.startsWith("person.")) return "person";
  return entityId.startsWith("schedule.") ? "clock" : "toggle";
}

/** The state in the words of the entity's domain ("offen"), else as Home Assistant reports it. */
function stateLabel(c: EntityCandidate): string {
  if (c.state === "on") return c.on_label || c.state;
  if (c.state === "off") return c.off_label || c.state;
  return c.state;
}

const metaOf = (c: EntityCandidate): string => [c.area, stateLabel(c)].filter(Boolean).join(", ");

/**
 * Picks one Home Assistant entity from a list the host loads: a row that shows the choice and opens a panel (`af-choice-panel`) with the
 * candidates grouped by area, with a search above eight. The panel embeds no Home Assistant form element (those load
 * lazily and a custom panel cannot rely on them), so this is its own small picker.
 * `broken` is the host's verdict that the value is missing in Home Assistant: only then does the row look broken. A value
 * that is not among the candidates but not broken shows its id and is still a valid value.
 * Emits `af-change` with the chosen entity id. Enter or a tap chooses, the arrow keys only move.
 */
@customElement("af-entity-picker")
export class AfEntityPicker extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .label {
        margin-bottom: var(--af-space-1);
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      .trigger {
        background: var(--af-surface-raised);
        border: var(--af-border-strong);
        border-radius: var(--af-radius-sm);
      }
      .placeholder {
        color: var(--af-text-2);
      }
      .missing {
        color: var(--af-danger-text);
      }
      .empty {
        margin: var(--af-space-2) 0 0;
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      /* the dialog's content stands on the sheet's inset, where its title starts: the search, the area names and the rows */
      .search,
      .list {
        --af-row-inset: var(--af-sheet-inset);
      }
      /* a row's ring is drawn inside: the dialog's scroll area would cut one drawn outside the full width row */
      .list {
        --af-focus-offset: calc(-1 * var(--af-rule-w));
        --af-focus-ring: none;
      }
      .search {
        padding: var(--af-space-1) var(--af-row-inset) var(--af-space-2);
      }
      .area {
        padding: var(--af-space-3) var(--af-row-inset) var(--af-space-1);
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
    `,
  ];

  @property() label = "";
  @property({ attribute: false }) candidates: EntityCandidate[] = [];
  /** The chosen entity id, or "". */
  @property() value = "";
  @property() placeholder = "";
  /** The value is missing in Home Assistant: the row says so in the danger ink. */
  @property({ type: Boolean, reflect: true }) broken = false;
  /** Said under the row, and in the dialog, when there is no candidate at all. */
  @property({ attribute: "empty-text" }) emptyText = "";
  @state() private open = false;
  @state() private query = "";
  /** The row the arrow keys are on; Enter or a tap chooses it. */
  @state() private pending = "";

  @query(".trigger") private field!: HTMLElement;

  private show(): void {
    if (this.open) {
      this.open = false;
      return;
    }
    this.query = "";
    this.pending = this.value;
    this.open = true;
  }

  private choose(id: string): void {
    this.open = false;
    emit(this, "af-change", id);
  }

  /** A pointer tap chooses at once; a click made by the keyboard (arrow keys, Space) only moves the mark. */
  private onRow(id: string, e: MouseEvent): void {
    if (e.detail > 0) this.choose(id);
    else this.pending = id;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key !== "Enter") return;
    const id = (e.target as HTMLElement).closest<HTMLElement>("af-list-item[data-id]")?.dataset.id;
    if (!id) return;
    e.preventDefault();
    this.choose(id);
  };

  private visible(): EntityCandidate[] {
    const q = lower(this.query.trim());
    if (!q || this.candidates.length <= SEARCH_ABOVE) return this.candidates;
    return this.candidates.filter((c) => [c.name, c.area ?? "", c.entity_id].some((s) => lower(s).includes(q)));
  }

  /** Candidates by area in the order the host gave them; the areas by name, "no area" last. */
  private groups(list: EntityCandidate[]): [string, EntityCandidate[]][] {
    const by = new Map<string, EntityCandidate[]>();
    for (const c of list) by.set(c.area ?? "", [...(by.get(c.area ?? "") ?? []), c]);
    const named = [...by].filter(([area]) => area !== "").sort((a, b) => a[0].localeCompare(b[0]));
    const none = by.get("");
    return [...named, ...(none ? ([[t("picker.noArea"), none]] as [string, EntityCandidate[]][]) : [])];
  }

  private trigger(): TemplateResult {
    const found = this.candidates.find((c) => c.entity_id === this.value);
    const title = found?.name ?? (this.value || this.placeholder);
    const meta = found ? metaOf(found) : this.broken ? t("picker.missing") : "";
    return html`<div class="trigger">
      <af-list-item aria-haspopup="dialog" aria-expanded=${this.open ? "true" : "false"} aria-invalid=${this.broken ? "true" : nothing} @af-activate=${() => this.show()}>
        <af-icon slot="leading" name=${iconOf(this.value)}></af-icon>
        <span class=${this.value ? "" : "placeholder"}>${title}</span>
        ${meta ? html`<span slot="meta" class=${found ? "" : "missing"}>${meta}</span>` : nothing}
        <af-icon slot="trailing" name="chevron-down"></af-icon>
      </af-list-item>
    </div>`;
  }

  private list(): TemplateResult {
    const list = this.visible();
    if (!list.length) return html`<af-empty tier="section" headline=${this.candidates.length ? t("picker.none") : this.emptyText || t("picker.none")}></af-empty>`;
    return html`<div class="list" role="radiogroup" aria-label=${this.label} @keydown=${this.onKey}>
      ${this.groups(list).map(
        ([area, rows]) =>
          html`<div class="area">${area}</div>
            ${rows.map(
              (c) =>
                html`<af-list-item radio data-id=${c.entity_id} ?selected=${c.entity_id === this.pending} @click=${(e: MouseEvent) => this.onRow(c.entity_id, e)}>
                  <af-icon slot="leading" name=${iconOf(c.entity_id)}></af-icon>
                  ${c.name}<span slot="meta">${stateLabel(c)}</span>
                </af-list-item>`,
            )}`,
      )}
    </div>`;
  }

  override render(): TemplateResult {
    return html`${this.label ? html`<div class="label">${this.label}</div>` : nothing}${this.trigger()}
      ${this.candidates.length === 0 && this.emptyText ? html`<p class="empty">${this.emptyText}</p>` : nothing}
      <af-choice-panel heading=${this.label || this.placeholder} .anchor=${this.field} ?open=${this.open} @af-close=${() => (this.open = false)}>
        ${
          this.candidates.length > SEARCH_ABOVE
            ? html`<div class="search">
                <af-field
                  variant="search"
                  label=${t("picker.search")}
                  placeholder=${t("picker.search")}
                  .value=${this.query}
                  @af-input=${(e: CustomEvent<string>) => (this.query = e.detail)}
                ></af-field>
              </div>`
            : nothing
        }
        ${this.open ? this.list() : nothing}
      </af-choice-panel>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-entity-picker": AfEntityPicker;
  }
}
