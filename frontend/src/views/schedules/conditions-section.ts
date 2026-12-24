import { html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../../define";
import type { ConditionCandidate, ConditionCandidates, RotationCondition } from "../../api/contract";
import "../../components/af-button";
import "../../components/af-entity-picker";
import "../../components/af-icon";
import "../../components/af-icon-button";
import "../../components/af-list-item";
import "../../components/af-menu";
import "../../components/af-skeleton";
import { t } from "../../i18n";
import { AfElement, emit } from "../../styles/base";
import { focusButton } from "../../styles/focus";
import { formStyles } from "./editor-form-styles";
import "./conditions-strings";

type Kind = RotationCondition["kind"];
const KINDS: { kind: Kind; icon: string }[] = [
  { kind: "presence", icon: "home" },
  { kind: "entity", icon: "toggle" },
];

/** A condition that is only a kind so far: the owner fills it in. */
const blank = (kind: Kind): RotationCondition => ({ kind, entity_id: null, persons: [], state: kind === "presence" ? "home" : "on" });

/** Why a draft's conditions cannot be saved yet, as a message key of `cond.block.*`, or null. `broken` are the indexes Home Assistant no longer knows. */
export function conditionProblem(conditions: readonly RotationCondition[], persons: number | null, broken: readonly number[]): "broken" | "incomplete" | "presence" | null {
  if (broken.length > 0) return "broken";
  if (conditions.some((c) => c.kind === "entity" && !c.entity_id)) return "incomplete";
  return persons === 0 && conditions.some((c) => c.kind === "presence") ? "presence" : null;
}

/**
 * "Nur wenn": the conditions that must hold for the slideshow to run, each a card: who is home, or a switch. Controlled: every
 * edit is `af-conditions` with the new list, "Nochmal" is `af-retry`. `broken` are the indexes of conditions whose entity is
 * missing in Home Assistant.
 */
@customElement("af-schedule-conditions")
class AfScheduleConditions extends AfElement {
  static override styles = formStyles;

  @property({ attribute: false }) conditions: RotationCondition[] = [];
  @property({ attribute: false }) candidates: ConditionCandidates | null = null;
  @property() state: "loading" | "ready" | "failed" = "loading";
  @property({ attribute: false }) broken: number[] = [];

  /** What to do once the cards show the edit just made: it comes back from the editor in a later render, so it is tried after every update. */
  private onRendered: (() => boolean) | undefined;

  protected override updated(): void {
    if (this.onRendered?.()) this.onRendered = undefined;
  }

  private cards(): Element[] {
    return [...this.renderRoot.querySelectorAll(".card")];
  }

  private send(conditions: RotationCondition[]): void {
    emit(this, "af-conditions", { conditions });
  }

  private patch(i: number, change: Partial<RotationCondition>): void {
    this.send(this.conditions.map((c, at) => (at === i ? { ...c, ...change } : c)));
  }

  private add(kind: Kind): void {
    const before = this.conditions.length;
    this.send([...this.conditions, blank(kind)]);
    this.onRendered = () => {
      const cards = this.cards();
      if (cards.length <= before) return false;
      cards.at(-1)?.scrollIntoView({ block: "nearest" });
      return true;
    };
  }

  private drop(i: number): void {
    const before = this.conditions.length;
    this.send(this.conditions.filter((_, at) => at !== i));
    this.onRendered = () => {
      if (this.cards().length >= before) return false;
      focusButton(this.renderRoot.querySelector("af-button.add"));
      return true;
    };
  }

  private switchOf(id: string | null): ConditionCandidate | undefined {
    return this.candidates?.switches.find((s) => s.entity_id === id);
  }

  private titleOf(c: RotationCondition): string {
    return c.kind === "presence" ? t("cond.presence.title") : (this.switchOf(c.entity_id)?.name ?? t("cond.entity.title"));
  }

  private radio(key: string, label: string, meta: string, selected: boolean, pick: () => void): TemplateResult {
    return html`<af-list-item radio density="compact" data-key=${key} ?selected=${selected} @af-activate=${pick}>${label}${meta ? html`<span slot="meta">${meta}</span>` : nothing}</af-list-item>`;
  }

  private failed(): TemplateResult {
    return html`<p class="helper">${t("cond.loadFailed")} <af-button variant="link" @click=${() => emit(this, "af-retry")}>${t("cond.retry")}</af-button></p>`;
  }

  private renderPresence(c: RotationCondition, i: number): TemplateResult {
    const persons = this.candidates?.persons ?? [];
    const home = (p: ConditionCandidate): string => t(p.state === "home" ? "cond.person.home" : p.state === "not_home" ? "cond.person.away" : "cond.person.unknown");
    const who =
      this.state === "failed"
        ? this.failed()
        : !this.candidates
          ? nothing
          : persons.length === 0
            ? html`<p class="helper err">${t("cond.presence.none")}</p>`
            : html`<div class="group">
                  ${persons.map(
                    (p) =>
                      html`<af-list-item
                        checkable
                        rule
                        density="compact"
                        data-id=${p.entity_id}
                        .checked=${c.persons.includes(p.entity_id)}
                        @af-toggle=${(e: CustomEvent<{ checked: boolean }>) => this.patch(i, { persons: e.detail.checked ? [...c.persons, p.entity_id] : c.persons.filter((x) => x !== p.entity_id) })}
                        >${p.name}<span slot="meta">${home(p)}</span></af-list-item
                      >`,
                  )}
                </div>
                <p class="helper">${t("cond.presence.allHelper")}</p>`;
    return html`<div class="group" role="radiogroup" aria-label=${t("cond.presence.title")}>
        ${this.radio("home", t("cond.presence.home"), "", c.state === "home", () => this.patch(i, { state: "home" }))}
        ${this.radio("away", t("cond.presence.away"), t("cond.presence.awayMeta"), c.state === "away", () => this.patch(i, { state: "away" }))}
      </div>
      <div class="label">${t("cond.presence.who")}</div>
      <af-skeleton-gate ?loading=${who === nothing}>${who}<af-skeleton slot="skeleton" line></af-skeleton></af-skeleton-gate>`;
  }

  private renderEntity(c: RotationCondition, i: number): TemplateResult {
    const known = this.switchOf(c.entity_id);
    const missing = this.broken.includes(i);
    const word = (on: boolean): string => (on ? known?.on_label : known?.off_label) || t(on ? "cond.part.on" : "cond.part.off");
    return html`<af-entity-picker
        label=${t("cond.entity.picker")}
        .candidates=${this.candidates?.switches ?? []}
        .value=${c.entity_id ?? ""}
        empty-text=${this.state === "failed" ? "" : t("cond.entity.none")}
        ?broken=${missing}
        @af-change=${(e: CustomEvent<string>) => this.patch(i, { entity_id: e.detail })}
      ></af-entity-picker>
      ${this.state === "failed" ? this.failed() : nothing} ${missing ? html`<p class="helper err" role="alert">${t("cond.broken", { entity: known?.name ?? c.entity_id ?? "" })}</p>` : nothing}
      ${
        c.entity_id
          ? html`<div class="group" role="radiogroup" aria-label=${t("cond.entity.title")}>
              ${this.radio("on", t("cond.entity.while", { state: word(true) }), "", c.state === "on", () => this.patch(i, { state: "on" }))}
              ${this.radio("off", t("cond.entity.while", { state: word(false) }), "", c.state === "off", () => this.patch(i, { state: "off" }))}
            </div>`
          : nothing
      }`;
  }

  override render(): TemplateResult {
    const free = KINDS.filter((k) => !this.conditions.some((c) => c.kind === k.kind));
    return html`<fieldset>
      <legend>${t("cond.legend")}</legend>
      ${this.conditions.map(
        (c, i) =>
          html`<div class="card" role="group" aria-label=${this.titleOf(c)}>
            <div class="cond-head">
              <af-icon name=${c.kind === "presence" ? "home" : "toggle"}></af-icon>
              <span class="title">${this.titleOf(c)}</span>
              <af-icon-button icon="close" size="sm" label=${t("cond.remove", { name: this.titleOf(c) })} @click=${() => this.drop(i)}></af-icon-button>
            </div>
            ${c.kind === "presence" ? this.renderPresence(c, i) : this.renderEntity(c, i)}
          </div>`,
      )}
      ${
        free.length > 0
          ? html`<af-menu
              class="add-menu"
              label=${t("cond.add")}
              .items=${free.map((k) => ({ id: k.kind, label: t(`cond.add.${k.kind}`), icon: k.icon }))}
              @af-select=${(e: CustomEvent<{ id: Kind }>) => this.add(e.detail.id)}
              ><af-button slot="trigger" class="add" variant="quiet" icon="plus">${t("cond.add")}</af-button></af-menu
            >`
          : nothing
      }
      ${this.conditions.length > 0 ? html`<p class="helper">${t("cond.all")}</p>` : nothing}
    </fieldset>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-schedule-conditions": AfScheduleConditions;
  }
}
