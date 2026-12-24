import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { customElement } from "../../define";
import type { ConditionCandidate } from "../../api/contract";
import "../../components/af-button";
import "../../components/af-list-item";
import "../../components/af-sheet";
import "../../components/af-skeleton";
import { errorReason, StoreController } from "../../data/store";
import { t } from "../../i18n";
import { AfElement, emit } from "../../styles/base";
import { formStyles } from "../schedules/editor-form-styles";
import "../schedules/conditions-strings";
import { listWords } from "../schedules/rules-logic";
import "./nobody-home-strings";
import "./strings";

/** Where a person is, in words: home, away, unknown, or the zone Home Assistant names. */
function personState(p: Pick<ConditionCandidate, "state">): string {
  if (p.state === "home") return t("cond.person.home");
  if (p.state === "not_home") return t("cond.person.away");
  return p.state === "unknown" || p.state === "unavailable" || p.state === "" ? t("cond.person.unknown") : p.state;
}

/** "alle Personen" or the chosen names ("Alex und Kim"); a person Home Assistant no longer lists keeps the name part of its id. */
export function whoText(chosen: readonly string[], known: readonly ConditionCandidate[]): string {
  if (chosen.length === 0) return t("nobody.whoAll");
  return listWords(chosen.map((id) => known.find((p) => p.entity_id === id)?.name ?? id.slice(id.indexOf(".") + 1)));
}

/**
 * "Wer zählt?": the persons that decide whether anybody is home, one checkable row each. The choice is the household's, not the
 * frame's, and saves on every tap; without a choice every person counts. Closing is the host's: this sheet says `af-done`.
 */
@customElement("af-who-counts")
export class AfWhoCounts extends AfElement {
  static override styles = [
    formStyles,
    css`
      /* the dialog body has no inset of its own: rows run edge to edge like the entity picker's, text keeps the sheet's inset */
      .group {
        margin-top: var(--af-space-2);
        border-inline: 0;
        border-radius: 0;
        /* a row's ring is drawn inside: the dialog's scroll area would cut one drawn outside the full width row */
        --af-focus-offset: calc(-1 * var(--af-rule-w));
        --af-focus-ring: none;
      }
      .group > af-list-item {
        --af-row-inset: var(--af-sheet-inset);
      }
      .helper {
        padding-inline: var(--af-sheet-inset);
      }
      af-skeleton {
        margin-inline: var(--af-sheet-inset);
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;
  @state() private persons: ConditionCandidate[] | null = null;
  @state() private failed = false;
  /** The choice while its save runs, so a second tap builds on the first; null once the store has answered. */
  @state() private picked: string[] | null = null;
  private readonly store = new StoreController(this);

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("open") && this.open) void this.load();
  }

  private async load(): Promise<void> {
    this.failed = false;
    try {
      this.persons = (await this.store.value.actions.conditionCandidates([], true)).persons;
    } catch {
      this.failed = true;
    }
  }

  private async toggle(id: string, on: boolean): Promise<void> {
    const store = this.store.value;
    const base = this.picked ?? store.state.sleep.nobody_home?.persons ?? [];
    const next = on ? [...base, id] : base.filter((p) => p !== id);
    this.picked = next;
    try {
      await store.actions.setNobodyHome({ persons: next });
    } catch (err) {
      store.toast(t("frames.settings.failed", { reason: errorReason(err) }), { tone: "red" });
    }
    // a later tap has its own save: it decides what the rows show
    if (this.picked === next) this.picked = null;
  }

  private list(): TemplateResult {
    if (this.failed) return html`<p class="helper">${t("cond.loadFailed")} <af-button variant="link" @click=${() => void this.load()}>${t("cond.retry")}</af-button></p>`;
    return html`<af-skeleton-gate ?loading=${!this.persons}>${this.persons ? this.choices(this.persons) : nothing}<af-skeleton slot="skeleton" line></af-skeleton></af-skeleton-gate>`;
  }

  private choices(persons: readonly ConditionCandidate[]): TemplateResult {
    if (persons.length === 0) return html`<p class="helper err">${t("nobody.noTracker")}</p>`;
    const chosen = this.picked ?? this.store.value.state.sleep.nobody_home?.persons ?? [];
    return html`<div class="group">
        ${persons.map(
          (p) =>
            html`<af-list-item
              checkable
              rule
              density="compact"
              data-id=${p.entity_id}
              .checked=${live(chosen.includes(p.entity_id))}
              @af-toggle=${(e: CustomEvent<{ checked: boolean }>) => void this.toggle(p.entity_id, e.detail.checked)}
              >${p.name}<span slot="meta">${personState(p)}</span></af-list-item
            >`,
        )}
      </div>
      <p class="helper">${t("cond.presence.allHelper")}</p>
      <p class="helper">${t("nobody.sheetNote")}</p>`;
  }

  override render(): TemplateResult | typeof nothing {
    return html`<af-sheet
      variant="dialog"
      size="sm"
      ?open=${this.open}
      heading=${t("nobody.sheet")}
      @af-close=${(e: Event) => {
        e.stopPropagation();
        emit(this, "af-done");
      }}
    >
      ${this.open ? this.list() : nothing}
      <af-button slot="footer" variant="primary" @click=${() => emit(this, "af-done")}>${t("nobody.done")}</af-button>
    </af-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-who-counts": AfWhoCounts;
  }
}
