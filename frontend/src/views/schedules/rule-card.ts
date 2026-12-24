import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { Album, RulesPreview, TimeRule } from "../../api/contract";
import "../../components/af-button";
import "../../components/af-fields";
import "../../components/af-icon";
import "../../components/af-list-item";
import "../../components/af-menu";
import "../../components/af-month";
import "../../components/af-skeleton";
import "../../components/af-weekdays";
import type { AfMenu } from "../../components/af-menu";
import { t } from "../../i18n";
import { AfElement, emit } from "../../styles/base";
import { focusButton } from "../../styles/focus";
import { occurrenceWords, runningUntil } from "./occurrence-words";
import { EVERY_MAX, isAllDay, problemText, ruleProblems, type RepeatUnit, setAllDay, setEndDay, setRepeat, setTimes, setWeekdays, toggleDay, untilOptions, withoutInert } from "./rule-draft";
import { ruleCardStyles } from "./rule-card-styles";
import { monthDays, ownBarsOn } from "./rule-month";
import { pickerTrigger, renderMonthly } from "./rule-monthly";
import { dateWords, minutesOf, rulePhrase } from "./rules-logic";
import "../frames/shows-strings";
import "./rules-strings";

const UNITS: RepeatUnit[] = ["daily", "weekly", "monthly"];
const UNIT_KEY: Record<RepeatUnit, string> = { daily: "day", weekly: "week", monthly: "month" };
/** The month view reaches this many months ahead of today. */
const MONTHS_AHEAD = 12;

const shiftMonth = (month: string, by: number): string => {
  const [y = 0, m = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
const auto = (r: TimeRule): number => (minutesOf(r.end) > minutesOf(r.start) ? 0 : 1);

/**
 * One repeating time (Zeitplan) of a slideshow: a card whose head says it in a sentence and, opened, lets you change it row by
 * row and check it in a month view. It never changes the draft itself: every edit is `af-rule` with the new rule (and
 * `immediate` when the preview must follow at once), "Zeitplan entfernen" is `af-remove`, a month change `af-month-change`.
 */
@customElement("af-rule-card")
export class AfRuleCard extends AfElement {
  static override styles = ruleCardStyles;

  @property({ attribute: false }) rule!: TimeRule;
  /** Home Assistant's date. */
  @property() today = "";
  @property({ attribute: false }) preview: RulesPreview | null = null;
  /** The answer to the preview is on its way: the month and the facts are being asked for. */
  @property({ type: Boolean }) loading = false;
  @property({ type: Boolean, reflect: true }) expanded = false;
  /** Every album, for the name of the rule's own one. */
  @property({ attribute: false }) albums: Album[] = [];
  /** The albums "Ändern" offers; empty for a slideshow whose pictures are no albums (the row is not shown). */
  @property({ attribute: false }) choices: Album[] | null = null;
  /** The month the grid shows, "YYYY-MM". */
  @property() month = "";

  /** The owner chose a day in the "Bis" menu: a time no longer moves it. */
  @state() private picked = false;
  @state() private sayTime = "";
  @state() private sayMonth = "";

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("expanded") && this.expanded) {
      this.picked = this.rule.end_day !== auto(this.rule);
      this.sayTime = this.sayMonth = "";
    }
  }

  /** Scroll the head to the top of the sheet and put the cursor in "Abstand". */
  async reveal(): Promise<void> {
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(".head")?.scrollIntoView({ block: "start" });
    this.renderRoot.querySelector<HTMLElement>("af-field")?.focus();
  }

  /** The grid's tab stop (its current day), for when the control the cursor was on is gone. */
  private focusGrid(): void {
    this.renderRoot.querySelector("af-month")?.shadowRoot?.querySelector<HTMLElement>('[data-date][tabindex="0"]')?.focus();
  }

  focusHead(): void {
    this.renderRoot.querySelector<HTMLElement>(".head")?.shadowRoot?.querySelector<HTMLElement>(".row")?.focus();
  }

  private edit(rule: TimeRule, immediate = false): void {
    emit(this, "af-rule", { rule, immediate });
  }

  private facts(): RulesPreview["rules"][number] | undefined {
    return this.preview?.rules.find((r) => r.rule_id === this.rule.id);
  }

  private keys(): string[] {
    const fromPreview = (this.preview?.errors ?? []).filter((e) => e.rule_id === this.rule.id).map((e) => e.key);
    return [...new Set([...ruleProblems(this.rule, this.today), ...fromPreview])];
  }

  /**
   * The errors of these keys under the control they concern. An aria reference never crosses a shadow root, so an error is
   * linked from inside the root it sits in: `described` on the group around the controls here, `errorText` for the
   * components that draw an error of their own (`af-field` helper, `af-weekdays` error).
   */
  private err(...keys: string[]): TemplateResult | typeof nothing {
    const own = this.keys().filter((k) => keys.includes(k));
    return own.length ? html`${own.map((k) => html`<div class="helper err" id="err-${k}" role="alert">${problemText(k)}</div>`)}` : nothing;
  }

  /** The ids of the errors of these keys that are shown, for `aria-describedby`. */
  private described(...keys: string[]): string | typeof nothing {
    const ids = this.keys()
      .filter((k) => keys.includes(k))
      .map((k) => `err-${k}`);
    return ids.length ? ids.join(" ") : nothing;
  }

  /** The text of the first error of these keys for a component that draws it itself, "" when there is none. */
  private errorText(...keys: string[]): string {
    const key = this.keys().find((k) => keys.includes(k));
    return key ? problemText(key) : "";
  }

  private meta(): TemplateResult | typeof nothing {
    const first = this.keys()[0];
    if (first) return html`<span class="meta-err">${problemText(first)}</span>`;
    const f = this.facts();
    if (!f) return nothing;
    if (f.next?.now) return html`${t("rule.runningMeta", { end: runningUntil(f.next, this.today) })}`;
    if (f.ended) return html`${t("rule.endedMeta")}`;
    return f.next ? html`${t("rule.nextMeta", { when: occurrenceWords(f.next, this.today) })}` : nothing;
  }

  private albumName(): string {
    const id = this.rule.album_id;
    return this.albums.find((a) => a.id === id)?.name ?? t("shows.album.deleted");
  }

  private openMenu(e: CustomEvent<HTMLElement>, name: string): void {
    const at = e.detail.getBoundingClientRect();
    this.renderRoot.querySelector<AfMenu>(`af-menu.${name}`)?.openAt(at.left, at.bottom, e.detail);
  }

  private change(c: { rule: TimeRule; say: string }, region: "sayTime" | "sayMonth", immediate = false): void {
    this[region] = c.say;
    this.edit(c.rule, immediate);
  }

  /* ---------------------------------------------------------------- rows */

  private renderRepeat(): TemplateResult {
    const r = this.rule;
    return html`<div>
      <div class="label">${t("rule.repeat")}</div>
      <af-field
        variant="value"
        chars="3"
        type="decimal"
        stepper
        menu
        .min=${1}
        .max=${EVERY_MAX[r.repeat]}
        unit=${t(`rule.unit.${UNIT_KEY[r.repeat]}`, { n: r.every })}
        menu-label=${t("rule.repeat")}
        accessible-name=${t("rule.every")}
        .value=${String(r.every)}
        @af-input=${(e: CustomEvent<string>) => Number(e.detail) >= 1 && this.edit({ ...r, every: Math.min(EVERY_MAX[r.repeat], Math.round(Number(e.detail))) })}
        @af-menu=${(e: CustomEvent<HTMLElement>) => this.openMenu(e, "unit")}
      ></af-field>
      <af-menu
        class="unit"
        label=${t("rule.repeat")}
        .items=${UNITS.map((u) => ({ id: u, label: t(`rule.unit.${UNIT_KEY[u]}`, { n: 2 }), checked: u === r.repeat }))}
        @af-select=${(e: CustomEvent<{ id: RepeatUnit }>) => this.edit(setRepeat(r, e.detail.id))}
      ></af-menu>
    </div>`;
  }

  private renderOn(): TemplateResult | typeof nothing {
    const r = this.rule;
    if (r.repeat === "weekly")
      return html`<div>
        <div class="label">${t("rule.on")}</div>
        <af-weekdays
          label=${t("rule.on")}
          .days=${r.weekdays}
          error=${this.errorText("rule_no_days")}
          @af-change=${(e: CustomEvent<number[]>) => this.change(setWeekdays(r, e.detail), "sayTime")}
        ></af-weekdays>
      </div>`;
    if (r.repeat !== "monthly") return nothing;
    return renderMonthly(r, (rule) => this.edit(rule));
  }

  private renderTimes(): TemplateResult {
    const r = this.rule;
    const all = isAllDay(r);
    /** A time field; `named` leaves the visible label to the group heading above it and names the field for assistive technology only. */
    const time = (label: string, value: string, set: (v: string) => void, named = false): TemplateResult =>
      html`<af-field
        label=${named ? nothing : label}
        accessible-name=${named ? label : nothing}
        type="time"
        .value=${value}
        @af-input=${(e: CustomEvent<string>) => /^\d\d:\d\d$/.test(e.detail) && set(e.detail)}
      ></af-field>`;
    const options = untilOptions(r);
    const current = options.find((o) => o.id === r.end_day)?.label ?? String(r.end_day);
    return html`<div class="group">
        <af-list-item checkable rule density="compact" data-key="all-day" .checked=${all} @af-toggle=${(e: CustomEvent<{ checked: boolean }>) => this.edit(setAllDay(r, e.detail.checked))}>
          ${t("rule.allDay")}
        </af-list-item>
      </div>
      ${all ? nothing : time(t("rule.from"), r.start, (v) => this.change(setTimes(r, v, r.end, this.picked), "sayTime"))}
      <div>
        <div class="label" id="until-label">${t("rule.to")}</div>
        <div class="row2 until-row" role="group" aria-labelledby="until-label" aria-describedby=${this.described("rule_empty", "rule_ends_before_start", "rule_too_long")}>
          <af-menu
            class="until"
            label=${t("rule.to")}
            .items=${options.map((o) => ({ id: String(o.id), label: o.label, checked: o.id === r.end_day }))}
            @af-select=${(e: CustomEvent<{ id: string }>) => {
              this.picked = true;
              this.edit(setEndDay(r, Number(e.detail.id)));
            }}
            >${pickerTrigger(current)}</af-menu
          >
          ${all ? nothing : time(t("rule.to"), r.end, (v) => this.change(setTimes(r, r.start, v, this.picked), "sayTime"), true)}
        </div>
        ${this.err("rule_empty", "rule_ends_before_start", "rule_too_long")}
        <div class="helper" aria-live="polite">${this.sayTime}</div>
      </div>`;
  }

  private renderStart(): TemplateResult {
    const r = this.rule;
    const f = this.facts();
    const first = f?.first ? t("rule.first", { when: occurrenceWords(f.first, this.today) }) : "";
    return html`<div>
      <af-field
        label=${t("rule.startDate")}
        type="date"
        ?error=${this.keys().includes("rule_far")}
        helper=${this.errorText("rule_far")}
        .value=${r.start_date}
        @af-input=${(e: CustomEvent<string>) => /^\d{4}-\d\d-\d\d$/.test(e.detail) && this.edit({ ...r, start_date: e.detail })}
      ></af-field>
      <div class="helper" aria-live="polite">
        ${r.repeat === "weekly" && r.every > 1 && f?.week_zero ? html`<div>${t("rule.weekZero", { date: dateWords(f.week_zero, false) })}</div>` : nothing}
        ${first ? html`<div>${first}${f?.first?.clipped ? ` ${t("rule.clipped")}` : ""}</div>` : nothing}
      </div>
    </div>`;
  }

  private renderMonth(): TemplateResult {
    const r = this.rule;
    const f = this.facts();
    const inert = (f?.inert_skip.length ?? 0) + (f?.inert_add.length ?? 0);
    const month = this.month || r.start_date.slice(0, 7);
    const min = this.today.slice(0, 7);
    return html`<div class="month-wrap">
      <af-month
        .month=${month}
        .days=${monthDays(r, this.preview?.month)}
        today=${this.today}
        min=${min}
        max=${shiftMonth(min, MONTHS_AHEAD)}
        disabled-before=${this.today}
        ?loading=${this.loading || this.preview?.month.month !== month}
        .legend=${{ own: t("month.legendOwn"), other: t("month.legendOther"), skipped: t("month.legendSkipped") }}
        hint=${t("month.hint")}
        @af-day=${(e: CustomEvent<{ date: string }>) => this.change(toggleDay(r, e.detail.date, ownBarsOn(r, this.preview?.month, e.detail.date), this.today), "sayMonth", true)}
        @af-month-change=${(e: CustomEvent<{ month: string }>) => emit(this, "af-month-change", e.detail)}
      ></af-month>
      <div class="helper" aria-live="polite">${this.sayMonth}</div>
      ${this.err("rule_never", "rule_invalid", "rule_exceptions")}
      ${
        inert > 0
          ? html`<div class="helper">
              ${t(inert === 1 ? "rule.inertOne" : "rule.inertMany", { n: inert })}
              <af-button
                variant="link"
                @click=${() => {
                  this.edit(withoutInert(r, f?.inert_skip ?? [], f?.inert_add ?? []), true);
                  // the action leaves with the line it belongs to: the cursor goes to the grid it was about
                  this.focusGrid();
                }}
                >${t("rule.inertRemove")}</af-button
              >
            </div>`
          : nothing
      }
    </div>`;
  }

  private renderEnd(): TemplateResult {
    const r = this.rule;
    return html`<div>
      <af-field
        label=${t("rule.endDate")}
        type="date"
        helper=${this.errorText("rule_dates") || t("rule.endHelper")}
        ?error=${this.keys().includes("rule_dates")}
        .value=${r.end_date ?? ""}
        @af-input=${(e: CustomEvent<string>) => this.edit({ ...r, end_date: /^\d{4}-\d\d-\d\d$/.test(e.detail) ? e.detail : null })}
      ></af-field>
    </div>`;
  }

  private renderAlbum(): TemplateResult | typeof nothing {
    if (this.choices === null) return nothing;
    const r = this.rule;
    const same = r.album_id === "";
    const known = this.albums.some((a) => a.id === r.album_id);
    const items = [{ id: "", label: t("rule.albumSame"), checked: same }, ...this.choices.map((a) => ({ id: a.id, label: a.name, checked: a.id === r.album_id }))];
    return html`<div>
      <div class="label">${t("rule.album")}</div>
      <div class="field-row">
        <span class="value ${same || known ? "" : "meta-err"}">${same ? t("rule.albumSame") : this.albumName()}</span>
        <af-menu
          class="album"
          label=${t("rule.album")}
          .items=${items}
          @af-select=${(e: CustomEvent<{ id: string }>) => {
            this.edit({ ...r, album_id: e.detail.id });
            if (e.detail.id === "") void this.updateComplete.then(() => focusButton(this.renderRoot.querySelector("af-button.change")));
          }}
          ><af-button slot="trigger" class="change" variant="link">${t("rule.albumChange")}</af-button></af-menu
        >
      </div>
    </div>`;
  }

  private renderDetail(): TemplateResult {
    return html`<div class="body" slot="detail">
      ${this.renderRepeat()} ${this.renderOn()} ${this.renderTimes()} ${this.renderStart()} ${this.renderMonth()} ${this.renderEnd()} ${this.renderAlbum()}
      <af-button class="remove" variant="link" @click=${() => emit(this, "af-remove")}>${t("rule.remove")}</af-button>
    </div>`;
  }

  override render(): TemplateResult {
    const r = this.rule;
    const sentence = rulePhrase(r, this.today, "long", this.facts());
    const own = r.album_id !== "" && this.choices !== null;
    return html`<div role="group" aria-label=${sentence} aria-describedby=${this.expanded ? this.described("rule_never", "rule_invalid", "rule_exceptions") : nothing}>
      <af-list-item
        class="head"
        expandable
        wrap
        .expanded=${this.expanded}
        @af-expand=${(e: CustomEvent<{ expanded: boolean }>) => {
          e.stopPropagation();
          emit(this, "af-open", { open: e.detail.expanded });
        }}
      >
        ${sentence}
        <span slot="meta"
          ><af-skeleton-gate ?loading=${this.loading && !this.keys()[0] && !this.facts()}>${this.meta()}<af-skeleton slot="skeleton" line></af-skeleton></af-skeleton-gate
        ></span>
        ${own ? html`<span slot="meta">${t("rule.albumMeta", { album: this.albumName() })}</span>` : nothing} ${this.expanded ? this.renderDetail() : nothing}
      </af-list-item>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-rule-card": AfRuleCard;
  }
}
