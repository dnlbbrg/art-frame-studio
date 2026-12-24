import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import { customElement } from "../define";
import { dateFormat, dateLocale, firstWeekday, t } from "../i18n";
import { AfElement, baseStyles, emit } from "../styles/base";
import "./af-icon-button";
import "./af-skeleton";
import { PendingController } from "./pending";
import { rovingNext } from "./roving";

type MonthTone = "own" | "other" | "skipped";
/** One covered part of a day, in minutes from 00:00 (0 to 1440). */
interface MonthBar {
  from: number;
  to: number;
  tone: MonthTone;
}
export interface MonthDay {
  /** ISO date. */
  date: string;
  bars: MonthBar[];
  /** An extra day that was added by hand: a small plus after the number. */
  added: boolean;
  /** The accessible name of the day's button; the host words the state and the action in it. */
  label: string;
}
export interface MonthLegend {
  own: string;
  other?: string;
  skipped?: string;
}

const DAY_MS = 86_400_000;
const CELLS = 42;
const TONES: MonthTone[] = ["own", "other", "skipped"];

/** Dates are handled as UTC day numbers, so no step depends on the zone of the browser. */
const dayMs = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);
const isoOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** `month` ("YYYY-MM") moved by `by` months. */
function shiftMonth(month: string, by: number): string {
  const [y = 0, m = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** The same day number in `month`, or its last day when the month is shorter. */
function sameDayIn(month: string, date: string): string {
  const [y = 0, m = 1] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(Math.min(Number(date.slice(8)), last)).padStart(2, "0")}`;
}

/** The 42 dates of the grid: from the first weekday of the week (Monday unless Home Assistant says otherwise) on or before the 1st of `month`, six weeks. */
function gridDates(month: string): string[] {
  const first = dayMs(`${month}-01`);
  if (Number.isNaN(first)) return [];
  const start = first - ((((new Date(first).getUTCDay() + 6) % 7) - firstWeekday() + 7) % 7) * DAY_MS;
  return Array.from({ length: CELLS }, (_, i) => isoOf(start + i * DAY_MS));
}

/**
 * A month grid, presentational only: the host passes the days with their bars and labels and acts on `af-day`.
 * Six weeks, the week starting on Home Assistant's first weekday. Each day shows its number and a 24 hour bar: `own` filled in the ink, `other` filled in the
 * strong line, `skipped` as an outline with the number struck through. Nothing is painted behind a day and no red is
 * used; the legend names the tones that occur. The grid is a `role="grid"` with one tab stop (roving), arrows by day and
 * week, Home and End to the week's ends, PageUp and PageDown by month. `af-day` carries `{ date }`, `af-month-change`
 * `{ month }`; both are requests, the host sets `month` and `days`.
 */
@customElement("af-month")
export class AfMonth extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--af-space-2);
        margin-bottom: var(--af-space-2);
      }
      .title {
        font: var(--af-type-ui-strong);
        text-align: center;
      }
      .week {
        display: grid;
        grid-template-columns: repeat(7, minmax(0, 1fr));
      }
      .colhead {
        padding-block: var(--af-space-1);
        color: var(--af-text-2);
        font: var(--af-type-meta);
        text-align: center;
      }
      .cell {
        min-width: 0;
      }
      .day {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--af-space-1);
        width: 100%;
        min-height: var(--af-month-cell);
        padding: 0 var(--af-space-2);
        border: 0;
        background: transparent;
        color: var(--af-text);
        font: var(--af-type-meta);
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
        /* the ring is drawn inside the cell: a column on the edge of a scroll area is not cut */
        --af-focus-offset: calc(-1 * var(--af-rule-w));
        --af-focus-ring: none;
      }
      /* a day is a button: the quiet button's one cue, the hover layer */
      @media (hover: hover) {
        .day:hover:not([aria-disabled="true"]) {
          background-color: var(--af-layer-hover);
        }
      }
      .day[aria-disabled="true"] {
        cursor: default;
        opacity: var(--af-disabled-opacity);
      }
      .day.outside {
        color: var(--af-text-3);
      }
      /* one height for every figure, so today's larger number moves no bar */
      .figure {
        display: inline-flex;
        align-items: center;
        height: var(--af-space-6);
      }
      /* the underline's height is always reserved, so today's moves nothing; it is a border only on today, because
         forced colours paint a transparent border on every day */
      .num {
        padding-bottom: var(--af-rule-w);
        line-height: var(--af-lh-tight);
      }
      .day.today .num {
        padding-bottom: 0;
        border-bottom: var(--af-rule-w) solid var(--af-text);
        font: var(--af-type-ui-strong);
        line-height: var(--af-lh-tight);
      }
      .day.struck .num {
        text-decoration: line-through;
      }
      .plus {
        margin-inline-start: var(--af-space-0);
        color: var(--af-text-2);
      }
      .track {
        position: relative;
        width: 100%;
        height: var(--af-month-bar);
      }
      .track af-skeleton {
        --af-skeleton-line: var(--af-month-bar);
        margin: 0;
      }
      /* one tone, one drawing: the same on a day's bar and on the legend's sample */
      .own,
      .other,
      .skipped {
        display: block;
        height: var(--af-month-bar);
      }
      .track .own,
      .track .other,
      .track .skipped {
        position: absolute;
        inset-block-start: 0;
        inset-inline-start: calc(var(--_from) * 1%);
        inline-size: calc(var(--_span) * 1%);
        min-inline-size: var(--af-space-0);
      }
      .own {
        background: var(--af-month-own);
      }
      .other {
        background: var(--af-month-other);
      }
      .skipped {
        border: var(--af-border-strong);
      }
      .legend {
        display: flex;
        flex-wrap: wrap;
        gap: var(--af-space-1) var(--af-space-4);
        margin: var(--af-space-2) 0 0;
        padding: 0;
        list-style: none;
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      .legend li {
        display: inline-flex;
        align-items: center;
        gap: var(--af-space-2);
      }
      .legend .sample {
        flex: none;
        inline-size: var(--af-space-6);
      }
      .hint {
        margin: var(--af-space-2) 0 0;
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
    `,
  ];

  /** The shown month, "YYYY-MM". */
  @property() month = "";
  @property({ attribute: false }) days: MonthDay[] = [];
  /** Today's ISO date, in the zone of the host (Home Assistant's), never the browser's. */
  @property() today = "";
  /** The first and the last month that can be shown, "YYYY-MM"; the arrows stop there. */
  @property() min = "";
  @property() max = "";
  /** ISO date: earlier days are not tappable. */
  @property({ attribute: "disabled-before" }) disabledBefore = "";
  @property({ type: Boolean, reflect: true }) loading = false;
  @property({ attribute: false }) legend?: MonthLegend;
  /** The one line that describes the grid (what a tap does); read once for the grid, not per day. */
  @property() hint = "";
  /** The day that holds the tab stop. */
  @state() private focusDate = "";
  /** A day to focus after the next month arrives (PageUp and PageDown). */
  private pendingFocus = "";

  private readonly wait = new PendingController(this);

  protected override willUpdate(changed: PropertyValues<this>): void {
    this.wait.sync(this.loading);
    if (changed.has("month") && this.pendingFocus) this.focusDate = this.pendingFocus;
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has("month") && this.pendingFocus) {
      this.focusDay(this.pendingFocus);
      this.pendingFocus = "";
    }
  }

  private focusDay(date: string): void {
    this.renderRoot.querySelector<HTMLElement>(`[data-date="${date}"]`)?.focus();
  }

  /** The tab stop: the focused day while it is in the grid, else today in this month, else the 1st. */
  private stop(dates: string[]): string {
    if (dates.includes(this.focusDate)) return this.focusDate;
    return dates.includes(this.today) && this.today.startsWith(this.month) ? this.today : `${this.month}-01`;
  }

  private step(by: number): void {
    // the arrows are disabled at min and max, so a click never gets here beyond them
    emit(this, "af-month-change", { month: shiftMonth(this.month, by) });
  }

  private pick(date: string, disabled: boolean): void {
    this.focusDate = date;
    if (!disabled) emit(this, "af-day", { date });
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    const from = (e.target as HTMLElement).closest<HTMLElement>("[data-date]")?.dataset.date;
    if (!from) return;
    const dates = gridDates(this.month);
    const at = dates.indexOf(from);
    if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      const next = shiftMonth(this.month, e.key === "PageUp" ? -1 : 1);
      if ((this.min && next < this.min) || (this.max && next > this.max)) return;
      this.pendingFocus = sameDayIn(next, from);
      emit(this, "af-month-change", { month: next });
      return;
    }
    const week = at - (at % 7);
    const to =
      e.key === "ArrowLeft"
        ? at - 1
        : e.key === "ArrowRight"
          ? at + 1
          : e.key === "ArrowUp"
            ? at - 7
            : e.key === "ArrowDown"
              ? at + 7
              : e.key === "Home" || e.key === "End"
                ? week + rovingNext(e.key, at % 7, 7)
                : -2;
    if (to === -2) return;
    e.preventDefault();
    const date = dates[to];
    if (date === undefined) return;
    this.focusDate = date;
    void this.updateComplete.then(() => this.focusDay(date));
  };

  private monthTitle(): string {
    const ms = dayMs(`${this.month}-01`);
    return Number.isNaN(ms) ? "" : dateFormat(dateLocale(), { month: "long", year: "numeric", timeZone: "UTC" }).format(ms);
  }

  private heads(): TemplateResult[] {
    // 2024-01-01 is a Monday; the short names lose their dot and keep two letters ("Mo", "Di")
    const name = (d: number, weekday: "long" | "short"): string =>
      dateFormat(dateLocale(), { weekday, timeZone: "UTC" })
        .format(Date.UTC(2024, 0, 1 + d))
        .replace(".", "");
    return [0, 1, 2, 3, 4, 5, 6].map((i) => (firstWeekday() + i) % 7).map((d) => html`<span class="colhead" role="columnheader" aria-label=${name(d, "long")}>${name(d, "short").slice(0, 2)}</span>`);
  }

  private bars(day: MonthDay | undefined): TemplateResult | typeof nothing {
    if (this.wait.shown) return html`<af-skeleton line></af-skeleton>`;
    if (this.loading || !day) return nothing;
    return html`${day.bars.map((b) => html`<i class=${b.tone} style=${styleMap({ "--_from": String(+((b.from / 1440) * 100).toFixed(2)), "--_span": String(+(((b.to - b.from) / 1440) * 100).toFixed(2)) })}></i>`)}`;
  }

  private cell(date: string, day: MonthDay | undefined, stop: string): TemplateResult {
    const disabled = this.disabledBefore !== "" && date < this.disabledBefore;
    const struck = day?.bars.some((b) => b.tone === "skipped") ?? false;
    const label = day?.label || dateFormat(dateLocale(), { dateStyle: "full", timeZone: "UTC" }).format(dayMs(date));
    return html`<div class="cell" role="gridcell">
      <button
        type="button"
        class="day ${date.startsWith(this.month) ? "" : "outside"} ${date === this.today ? "today" : ""} ${struck ? "struck" : ""}"
        data-date=${date}
        aria-label=${label}
        aria-disabled=${disabled ? "true" : "false"}
        aria-current=${date === this.today ? "date" : nothing}
        tabindex=${date === stop ? "0" : "-1"}
        @click=${() => this.pick(date, disabled)}
      >
        <span class="figure"><span class="num">${Number(date.slice(8))}</span>${day?.added ? html`<span class="plus" aria-hidden="true">+</span>` : nothing}</span>
        <span class="track" aria-hidden="true">${this.bars(day)}</span>
      </button>
    </div>`;
  }

  private legendItems(): TemplateResult | typeof nothing {
    if (!this.legend || this.loading) return nothing;
    const shown = new Set(this.days.flatMap((d) => d.bars.map((b) => b.tone)));
    const items = TONES.filter((tone) => shown.has(tone) && this.legend?.[tone]);
    return items.length
      ? html`<ul class="legend">
          ${items.map((tone) => html`<li><i class="sample ${tone}" aria-hidden="true"></i>${this.legend?.[tone]}</li>`)}
        </ul>`
      : nothing;
  }

  override render(): TemplateResult {
    const dates = gridDates(this.month);
    const byDate = new Map(this.days.map((d) => [d.date, d]));
    const stop = this.stop(dates);
    return html`<div class="head">
        <af-icon-button icon="previous" label=${t("month.prev")} ?disabled=${this.min !== "" && this.month <= this.min} @click=${() => this.step(-1)}></af-icon-button>
        <div class="title" id="title" aria-live="polite">${this.monthTitle()}</div>
        <af-icon-button icon="next" label=${t("month.next")} ?disabled=${this.max !== "" && this.month >= this.max} @click=${() => this.step(1)}></af-icon-button>
      </div>
      <div role="grid" aria-labelledby="title" aria-describedby=${this.hint ? "hint" : nothing} aria-busy=${this.loading ? "true" : "false"} @keydown=${this.onKey}>
        <div class="week" role="row">${this.heads()}</div>
        ${Array.from({ length: dates.length / 7 }, (_, w) => html`<div class="week" role="row">${dates.slice(w * 7, w * 7 + 7).map((d) => this.cell(d, byDate.get(d), stop))}</div>`)}
      </div>
      ${this.legendItems()} ${this.hint ? html`<p class="hint" id="hint">${this.hint}</p>` : nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-month": AfMonth;
  }
}
