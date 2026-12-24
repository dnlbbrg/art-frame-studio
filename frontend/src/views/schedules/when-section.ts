import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { customElement } from "../../define";
import type { Album, Outside, RotationSource, RulesPreview, TimeRule } from "../../api/contract";
import "../../components/af-button";
import "../../components/af-help";
import "../../components/af-list-item";
import "../../components/af-skeleton";
import { t } from "../../i18n";
import { AfElement, emit } from "../../styles/base";
import { formStyles } from "./editor-form-styles";
import { occurrenceWords } from "./occurrence-words";
import { MAX_RULES, newRule } from "./rule-draft";
import type { AfRuleCard } from "./rule-card";
import "./rule-card";
import "./rules-strings";
import "./conditions-strings";

/** The month ("YYYY-MM") a rule's grid starts on: where its next occurrence is, else its start date, never before this month. */
function monthOf(rule: TimeRule, preview: RulesPreview | null): string {
  const first = preview?.rules.find((r) => r.rule_id === rule.id)?.next?.start_date ?? rule.start_date;
  const month = first.slice(0, 7);
  const now = (preview?.today ?? rule.start_date).slice(0, 7);
  return month < now ? now : month;
}

/**
 * "Wann?": always, or on a schedule of repeating times (Zeitpläne), each a card, with the next times they give and what
 * happens outside them. Controlled: it emits `af-rules` with `{ rules, outside, immediate }` for every edit, `af-when` with
 * `{ off }` when the owner picks "Immer" (the rules stay in the draft until saving) or "Nach Zeitplan" again,
 * `af-month-change` with the month the open card should show, `af-retry` and `af-sleep-link`.
 */
@customElement("af-schedule-when")
class AfScheduleWhen extends AfElement {
  static override styles = formStyles;

  @property({ attribute: false }) rules: TimeRule[] = [];
  /** "Immer" is chosen: the rules are kept in the draft but will not be saved. */
  @property({ type: Boolean }) off = false;
  @property() outside: Outside = "hold";
  @property() source: RotationSource = "albums";
  /** The pictures' source in words for "Bilder aus {source}". */
  @property({ attribute: "source-words" }) sourceWords = "";
  @property({ attribute: false }) preview: RulesPreview | null = null;
  @property() state: "loading" | "ready" | "failed" = "ready";
  @property() today = "";
  @property({ attribute: false }) albums: Album[] = [];
  /** The albums a rule may name; null for a source without albums. */
  @property({ attribute: false }) choices: Album[] | null = null;
  /** The month the open card shows. */
  @property() month = "";
  /** The stored slideshow runs now and this draft would end it at once. */
  @property({ type: Boolean, attribute: "ends-now" }) endsNow = false;
  /** Home Assistant's time zone, shown when the browser's is another. */
  @property() zone = "";
  /** "Ruhezeiten gehen vor: …" or "". */
  @property() note = "";
  /** A new draft was begun: the cards start as they would on opening. */
  @property({ type: Number }) epoch = 0;

  @state() private open = "";
  @state() private said = "";
  private pointed = "";
  /**
   * What to do once the cards show an edit the owner just made. The edit goes up to the editor and comes back as new `rules`
   * in a later render than this one, so it is tried after every update until it can run (returns true).
   */
  private onRendered: (() => boolean) | undefined;

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("epoch")) {
      this.open = this.rules.length === 1 ? this.rules[0]!.id : "";
      this.said = "";
      this.pointed = "";
    }
    // the open card's grid starts where its rule next comes up, once that is known
    const card = this.rules.find((r) => r.id === this.open);
    if (card && this.preview && this.pointed !== card.id) {
      this.pointed = card.id;
      const month = monthOf(card, this.preview);
      if (month !== this.month) emit(this, "af-month-change", { month });
    }
  }

  protected override updated(): void {
    if (this.onRendered?.()) this.onRendered = undefined;
  }

  private cards(): AfRuleCard[] {
    return [...this.renderRoot.querySelectorAll<AfRuleCard>("af-rule-card")];
  }

  /** A rule draws from an album that still exists: a deleted one is left out on saving. */
  private ownAlbum(rules: TimeRule[]): boolean {
    return rules.some((r) => this.albums.some((a) => a.id === r.album_id));
  }

  private send(rules: TimeRule[], immediate = false): void {
    // the last album of a rule is gone: the choice "Bilder aus …" goes with it
    const reset = this.outside === "source" && !this.ownAlbum(rules);
    this.said = reset ? t("when.outsideReset") : "";
    emit(this, "af-rules", { rules, outside: reset ? "hold" : this.outside, immediate });
  }

  private add(): void {
    const rule = newRule(this.today, this.rules);
    this.open = rule.id;
    this.pointed = rule.id;
    emit(this, "af-month-change", { month: rule.start_date.slice(0, 7) });
    this.send([...this.rules, rule], true);
    this.onRendered = () => this.reveal((c) => c.rule.id === rule.id);
  }

  /** Scroll the card that `is` finds to the top and put the cursor in its first field, once it is there and open. */
  private reveal(is: (card: AfRuleCard) => boolean): boolean {
    const card = this.cards().find(is);
    if (!card?.expanded) return false;
    void card.reveal();
    return true;
  }

  private drop(id: string): void {
    const at = this.rules.findIndex((r) => r.id === id);
    const rest = this.rules.filter((r) => r.id !== id);
    if (this.open === id) this.open = "";
    this.send(rest);
    if (rest.length === 0) emit(this, "af-when", { off: false });
    this.onRendered = () => {
      const cards = this.cards();
      if (cards.length !== rest.length) return false;
      const target = cards[Math.min(at, rest.length - 1)];
      if (target) target.focusHead();
      else this.renderRoot.querySelector<HTMLElement>("af-list-item[data-key=always]")?.shadowRoot?.querySelector<HTMLElement>(".row")?.focus();
      return true;
    };
  }

  private row(key: string, title: string, meta: string, selected: boolean, pick: () => void, disabled = false): TemplateResult {
    return html`<af-list-item radio density="compact" data-key=${key} ?disabled=${disabled} ?selected=${selected} @af-activate=${pick}> ${title}<span slot="meta">${meta}</span> </af-list-item>`;
  }

  private renderNext(): TemplateResult {
    const p = this.preview;
    const today = p?.today ?? this.today;
    const lines = [...(p?.next ?? [])].sort((a, b) => Number(b.now) - Number(a.now));
    let body: TemplateResult | typeof nothing = nothing;
    if (this.state === "failed") body = html`<p class="helper">${t("when.nextFailed")} <af-button variant="link" @click=${() => emit(this, "af-retry")}>${t("cond.retry")}</af-button></p>`;
    else if (p && lines.length === 0) body = html`<p class="helper">${t("when.ended")}</p>`;
    else if (p)
      body = html`<ul class="next">
        ${lines.map((o) => html`<li>${occurrenceWords(o, today)}${o.added ? t("when.added") : ""}</li>`)}
      </ul>`;
    return html`<div class="next-block" aria-live="polite">
      <div class="sub">${t("when.next")}</div>
      <af-skeleton-gate ?loading=${body === nothing}
        >${body}
        <div slot="skeleton"><af-skeleton line></af-skeleton><af-skeleton line></af-skeleton></div
      ></af-skeleton-gate>
      ${this.endsNow ? html`<p class="helper text">${t("when.endsNow")}</p>` : nothing}
    </div>`;
  }

  private renderOutside(): TemplateResult | typeof nothing {
    if (this.source === "frame") return nothing;
    const some = this.ownAlbum(this.rules);
    const set = (outside: Outside): void => {
      this.said = "";
      emit(this, "af-rules", { rules: this.rules, outside, immediate: false });
    };
    return html`<div>
      <div class="sub">${t("when.outside")}</div>
      <div class="group" role="radiogroup" aria-label=${t("when.outside")}>
        ${this.row("hold", t("when.outsideHold"), t("when.outsideHoldMeta"), this.outside === "hold" || !some, () => set("hold"))}
        ${this.row(
          "source",
          t("when.outsideSource", { source: this.sourceWords }),
          some ? t("when.outsideSourceMeta") : t("when.outsideSourceOff"),
          this.outside === "source" && some,
          () => set("source"),
          !some,
        )}
      </div>
    </div>`;
  }

  override render(): TemplateResult {
    const rules = this.off || this.rules.length === 0 ? "always" : "rules";
    const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const clear = this.off && this.rules.length > 0 ? t(this.rules.length === 1 ? "when.clearOne" : "when.clearMany", { n: this.rules.length }) : "";
    return html`<fieldset>
      <legend>${t("when.legend")} <af-help topic="help.schedules.when" about=${t("when.legend")}></af-help></legend>
      <div class="group" role="radiogroup" aria-label=${t("when.legend")}>
        ${this.row("always", t("when.always"), t("when.alwaysMeta"), rules === "always", () => this.rules.length > 0 && emit(this, "af-when", { off: true }))}
        ${this.row("rules", t("when.rules"), t("when.rulesMeta"), rules === "rules", () => (this.rules.length === 0 ? this.add() : emit(this, "af-when", { off: false })))}
      </div>
      <p class="helper" aria-live="polite">${clear || this.said}</p>
      ${this.note ? html`<p class="helper text">${this.note} <af-button variant="link" @click=${() => emit(this, "af-sleep-link")}>${t("cond.sleepLink")}</af-button></p>` : nothing}
      ${
        rules === "rules"
          ? html`<div class="stack">
                ${repeat(
                  this.rules,
                  // a new draft gets new cards: what a card remembers of the last one (a picked "Bis" day) does not carry over
                  (r) => `${this.epoch}:${r.id}`,
                  (r) =>
                    html`<af-rule-card
                      .rule=${r}
                      today=${this.today}
                      .preview=${this.preview}
                      ?loading=${this.state === "loading"}
                      ?expanded=${this.open === r.id}
                      .albums=${this.albums}
                      .choices=${this.choices}
                      month=${this.month}
                      @af-rule=${(e: CustomEvent<{ rule: TimeRule; immediate: boolean }>) =>
                        this.send(
                          this.rules.map((x) => (x.id === e.detail.rule.id ? e.detail.rule : x)),
                          e.detail.immediate,
                        )}
                      @af-open=${(e: CustomEvent<{ open: boolean }>) => {
                        this.open = e.detail.open ? r.id : this.open === r.id ? "" : this.open;
                        if (e.detail.open) this.onRendered = () => this.reveal((c) => c.rule.id === r.id);
                      }}
                      @af-remove=${() => this.drop(r.id)}
                      @af-month-change=${(e: CustomEvent<{ month: string }>) => emit(this, "af-month-change", e.detail)}
                    ></af-rule-card>`,
                )}
                ${this.rules.length < MAX_RULES ? html`<af-button variant="quiet" icon="plus" @click=${() => this.add()}>${t("when.add")}</af-button>` : nothing}
              </div>
              ${this.renderNext()} ${this.renderOutside()} ${this.zone && browser && browser !== this.zone ? html`<p class="helper">${t("when.zone", { zone: this.zone })}</p>` : nothing}`
          : nothing
      }
    </fieldset>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-schedule-when": AfScheduleWhen;
  }
}
