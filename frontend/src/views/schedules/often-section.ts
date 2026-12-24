import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import "../../components/af-fields";
import "../../components/af-help";
import "../../components/af-list-item";
import "../../components/af-menu";
import "../../components/af-skeleton";
import type { AfMenu } from "../../components/af-menu";
import { formatNumber, t } from "../../i18n";
import { AfElement, emit } from "../../styles/base";
import { batteryRangeFor, intervalProblem, MAX_INTERVAL, PRESET_INTERVALS } from "../frames/shows-logic";
import type { Preview } from "./editor-deps";
import { formStyles } from "./editor-form-styles";
import "./conditions-strings";
import "./rules-strings";
import "./strings";
import { MIN_INTERVAL } from "./logic";

type Unit = "min" | "hours" | "days";
const FACTOR: Record<Unit, number> = { min: 1, hours: 60, days: 1440 };
const UNITS: Unit[] = ["min", "hours", "days"];

/** The largest unit the interval is a whole number of: 1440 is a day, 180 is 3 hours, 90 is 90 minutes. */
function unitFor(minutes: number): Unit {
  if (minutes > 0 && minutes % FACTOR.days === 0) return "days";
  return minutes > 0 && minutes % FACTOR.hours === 0 ? "hours" : "min";
}

/** The unit word after a figure: "Min.", "Std.", "Tag" or "Tage". */
function unitWord(unit: Unit, n: number): string {
  return t(unit === "days" ? (n === 1 ? "often.unit.day" : "often.unit.days") : unit === "hours" ? "often.unit.hours" : "often.unit.min");
}

/** "3 Std.", "90 Min.", "1 Tag": an interval as the field says it. */
function valueWords(minutes: number, unit: Unit): string {
  const n = minutes / FACTOR[unit];
  return `${n} ${unitWord(unit, n)}`;
}

/**
 * "Wie oft?": the interval as radio rows of the usual choices, each with what it costs, and "Andere" for any other
 * length from 15 minutes to 7 days in minutes, hours or days. Emits `af-change` with `{ minutes }`. The content of the
 * default slot (the over budget notice) sits under the rows.
 */
@customElement("af-schedule-often")
class AfScheduleOften extends AfElement {
  static override styles = formStyles;

  @property({ type: Number }) minutes = 180;
  /** Frames the slideshow changes: the rows below the floor of that many frames are off. */
  @property({ type: Number }) frames = 1;
  @property({ type: Number }) floor = MIN_INTERVAL;
  @property({ attribute: false }) preview: Preview | null = null;
  @property({ type: Boolean }) previewing = false;
  /** The slideshow has times: the pictures a day are the figure of the busiest day, "bis zu". */
  @property({ type: Boolean }) peak = false;
  /** The one frame whose battery forecast is shown on the rows, "" for a wall or several frames. */
  @property({ attribute: "device-id" }) deviceId = "";
  /** A new draft was begun: nothing of the choice made in the one before stays, not even when the minutes are the same. */
  @property({ type: Number }) epoch = 0;

  @state() private custom = false;
  @state() private unit: Unit = "hours";
  @state() private note = "";
  private emitted: number | null = null;

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("epoch")) this.emitted = null;
    // a change from outside (the fix of the budget, a new draft) shows its own row; the one made here stays as it is
    if ((changed.has("minutes") || changed.has("epoch")) && this.minutes !== this.emitted) {
      this.custom = !(PRESET_INTERVALS as readonly number[]).includes(this.minutes);
      this.unit = unitFor(this.minutes);
      this.note = "";
    }
  }

  private set(minutes: number): void {
    this.emitted = minutes;
    emit(this, "af-change", { minutes });
  }

  /** What an interval of Andere costs in pictures: a figure a day up to a day and a half, then how many days pass between two pictures. */
  private perDay(minutes: number): string {
    if (minutes >= 1.5 * FACTOR.days) return t(this.peak ? "often.everyDaysPeak" : "often.everyDays", { n: formatNumber(Math.round((minutes / FACTOR.days) * 10) / 10) });
    return t(this.peak ? "often.perDayPeak" : "often.perDay", { n: Math.max(1, Math.round(FACTOR.days / minutes)) });
  }

  private pictures(minutes: number): string | null {
    const cost = this.preview?.per_interval?.find((c) => c.minutes === minutes);
    if (!cost) return null;
    const n = Math.max(1, Math.round(Math.max(0, ...Object.values(cost.changes_per_day))));
    return t(this.peak ? "often.perDayPeak" : "often.perDay", { n });
  }

  private row(minutes: number): TemplateResult {
    const off = minutes < this.floor;
    const meta = off ? t("often.tooOften", { n: this.frames }) : this.pictures(minutes);
    const range = off || !this.deviceId ? null : batteryRangeFor(this.preview?.battery?.[this.deviceId], minutes);
    return html`<af-list-item
      radio
      density="compact"
      data-key=${minutes}
      ?disabled=${off}
      ?selected=${!this.custom && this.minutes === minutes}
      @af-activate=${() => {
        this.custom = false;
        this.unit = unitFor(minutes);
        this.note = "";
        this.set(minutes);
      }}
    >
      ${t(`often.${minutes}`)}
      <span slot="meta"
        ><af-skeleton-gate ?loading=${meta === null && this.previewing && !this.preview}>${meta ?? nothing}<af-skeleton slot="skeleton" line></af-skeleton></af-skeleton-gate
      ></span>
      ${range ? html`<span slot="trailing" class="range">${range}</span>` : nothing}
    </af-list-item>`;
  }

  private problem(): string {
    const p = intervalProblem(this.minutes);
    if (p) return t(`often.${p}`);
    return this.minutes < this.floor ? t("sched.ed.intervalMin", { min: this.floor, n: this.frames }) : "";
  }

  private input(text: string): void {
    const n = Number(text);
    const minutes = text !== "" && Number.isFinite(n) ? Math.round(n * FACTOR[this.unit]) : 0;
    // a figure that is no whole number of the unit ("1,5" hours) moves to the unit it is whole in
    if (minutes > 0 && minutes % FACTOR[this.unit] !== 0) this.unit = unitFor(minutes);
    this.note = "";
    this.set(minutes);
  }

  private setUnit(unit: Unit): void {
    const f = FACTOR[unit];
    this.unit = unit;
    this.note = "";
    if (!(this.minutes >= MIN_INTERVAL) || this.minutes % f === 0) return;
    // the real length stays, rounded up to a whole number of the unit, and the field says so
    const up = Math.min(MAX_INTERVAL, Math.ceil(this.minutes / f) * f);
    this.note = t("often.rounded", { value: valueWords(up, unit) });
    this.set(up);
  }

  private openUnits(e: CustomEvent<HTMLElement>): void {
    const at = e.detail.getBoundingClientRect();
    this.renderRoot.querySelector<AfMenu>("af-menu")?.openAt(at.left, at.bottom, e.detail);
  }

  private renderCustom(): TemplateResult {
    const { unit, minutes } = this;
    const bad = this.problem();
    const shown = minutes > 0 ? String(minutes / FACTOR[unit]) : "";
    const n = minutes / FACTOR[unit];
    return html`<div class="detail" data-key="custom-detail">
      <div class="row2" role="group" aria-label=${t("often.custom")} aria-describedby=${bad ? "often-error" : nothing}>
        <af-field
          class="interval"
          variant="value"
          chars="4"
          type="decimal"
          stepper
          menu
          .min=${unit === "min" ? MIN_INTERVAL : 1}
          .max=${MAX_INTERVAL / FACTOR[unit]}
          .step=${unit === "min" ? 5 : 1}
          unit=${unitWord(unit, n)}
          menu-label=${t(`often.menu.${unit}`)}
          accessible-name=${t("often.legend")}
          ?error=${bad !== ""}
          .value=${shown}
          @af-input=${(e: CustomEvent<string>) => this.input(e.detail)}
          @af-menu=${(e: CustomEvent<HTMLElement>) => this.openUnits(e)}
        ></af-field>
        <af-menu
          label=${t("often.legend")}
          .items=${UNITS.map((u) => ({ id: u, label: t(`often.menu.${u}`), checked: u === unit }))}
          @af-select=${(e: CustomEvent<{ id: Unit }>) => this.setUnit(e.detail.id)}
        ></af-menu>
      </div>
      ${bad ? html`<div class="helper err" id="often-error" role="alert">${bad}</div>` : nothing}
      <div class="helper" aria-live="polite">${this.note}</div>
    </div>`;
  }

  override render(): TemplateResult {
    const known = this.custom && this.minutes >= MIN_INTERVAL && this.minutes <= MAX_INTERVAL && !this.problem();
    return html`<fieldset>
      <legend>${t("often.legend")} <af-help topic="help.schedules.often" about=${t("often.legend")}></af-help></legend>
      <div class="group" role="radiogroup" aria-label=${t("often.legend")}>
        ${PRESET_INTERVALS.map((m) => this.row(m))}
        <af-list-item radio density="compact" data-key="custom" ?selected=${this.custom} @af-activate=${() => (this.custom = true)}>
          ${t("often.custom")}
          <span slot="meta">${known ? this.perDay(this.minutes) : nothing}</span>
        </af-list-item>
        ${this.custom ? this.renderCustom() : nothing}
      </div>
      <slot></slot>
    </fieldset>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-schedule-often": AfScheduleOften;
  }
}
