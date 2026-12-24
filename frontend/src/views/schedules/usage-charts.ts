import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { dateFormat, dateLocale, formatHour, formatNumber, t } from "../../i18n";
import { AfElement } from "../../styles/base";
import { DUR, EASE, FirstSightController, play, prefersReducedMotion, STAGGER } from "../../styles/motion";
import type { CallKind } from "./budget-meter";
import { hourFigures, hourText, indexAt, localDay, ScrubController, weekText } from "./chart-readout";
import { dayCurveStyles, readoutStyles, weekStripStyles } from "./usage-chart-styles";
import "./strings";

export { readoutStyles };

/** The top of the hourly axis: the busiest hour rounded up to 1, 2, 2.5 or 5 times a power of ten. */
export function hourlyScale(hourly: number[]): number {
  const max = Math.max(0, ...hourly);
  if (max <= 0) return 0;
  const pow = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 2.5, 5, 10].find((f) => f * pow >= max) ?? 10;
  return step * pow;
}

const COLUMNS = 24;
const COLUMN_GAP = 2;

/**
 * How many of the 24 hour columns a label of `labelWidth` px covers when it sits flush right over a
 * plot of `plotWidth` px (columns 2 px apart). The last columns end at the right edge, so a label
 * covers every column whose right edge lies inside it.
 */
export function columnsUnder(labelWidth: number, plotWidth: number): number {
  if (labelWidth <= 0) return 0;
  const pitch = (plotWidth + COLUMN_GAP) / COLUMNS;
  if (pitch <= 0) return COLUMNS;
  return Math.min(COLUMNS, Math.ceil(labelWidth / pitch));
}

/**
 * The mid label sits right above the mid rule over the last `covered` columns (measured with
 * `columnsUnder`): a bar there that reaches the rule is drawn over the label, so the label steps
 * aside and the top label keeps the scale.
 */
export function midLabelFree(hourly: number[], hour: number, top: number, covered: number): boolean {
  if (top <= 0) return false;
  const first = COLUMNS - covered;
  return !hourly.some((n, i) => i >= first && i <= hour && n / top >= 0.5);
}

/**
 * Day curve: 24 hourly columns, past hours in the colour of today's main kind
 * of call, the current hour topped by a live edge in the text colour and crossed by a hairline at the minute. The columns stand on their own hourly axis, its top rule labelled
 * ("200 pro Stunde"): the day's share belongs to the meter above, never to this plot, so no hour
 * reads as if it used the whole day. The readout over the plot names the hour under the pointer, the
 * finger or the keyboard (its calls, the running total, the share of the day used by then), at rest the
 * busiest hour. The columns grow in once when the chart first shows and move to new values, never again from 0.
 */
@customElement("af-day-curve")
export class AfDayCurve extends AfElement {
  static override styles = dayCurveStyles;

  @property({ attribute: false }) hourly: number[] = [];
  @property({ reflect: true }) kind: CallKind = "status";
  @property({ type: Number }) share = 5000;
  /** Local hour of now, 0 to 23. */
  @property({ type: Number }) hour = 0;
  /** Local minute of now, 0 to 59: where the now line crosses the current hour. */
  @property({ type: Number }) minute = 0;
  /** Hour columns the mid label covers, measured whenever the plot or the label changes size. */
  @state() private midCovered = 3;
  private readonly scrub = new ScrubController(
    this,
    () => (this.hourly.length === 24 ? 24 : 0),
    () => this.hour,
  );
  /** The columns wait at the baseline until the chart first shows, then grow in once. */
  private readonly sight = new FirstSightController(
    this,
    () => this.hourly.length === 24,
    () => this.renderRoot.querySelector(".plot"),
    () => this.enter(),
  );
  /** The column heights (fractions of the axis) last drawn, so a new value moves from there. */
  private drawn: number[] = [];
  // observes the plot and the label: a new width of either (a resize, a longer figure) measures again,
  // after layout and before paint, so the label never shows over a bar for a frame
  private readonly resize = new ResizeObserver(() => this.measureMid());

  override connectedCallback(): void {
    super.connectedCallback();
    // a reconnected chart (a page shown again) observes its plot again on the next render
    if (this.hasUpdated) void this.updateComplete.then(() => this.observe());
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resize.disconnect();
  }

  /** The one grow of the columns: each from the baseline, 12 ms after its left neighbour. */
  private enter(): void {
    this.renderRoot.querySelectorAll<HTMLElement>(".col:not(.later) i").forEach((el, i) => {
      play(el, [{ transform: "scaleY(0)" }, { transform: "none" }], { duration: DUR.slow, easing: EASE.out, delay: i * STAGGER.chart, fill: "backwards" });
    });
  }

  protected override updated(changed: PropertyValues<this>): void {
    this.observe();
    const next = this.heights();
    // new values move each column from the height it had (a transform, never the height itself); unrelated
    // updates (the readout, the clock, the kind) leave the columns alone
    // (reduced motion: the column simply shows its new height, nothing plays)
    if (this.sight.entered && !prefersReducedMotion() && (changed.has("hourly") || changed.has("hour")) && this.drawn.length === 24) {
      this.renderRoot.querySelectorAll<HTMLElement>(".col i").forEach((el, i) => {
        const before = this.drawn[i] ?? 0;
        const after = next[i] ?? 0;
        if (after <= 0 || Math.abs(before - after) < 0.001) return;
        play(el, [{ transform: `scaleY(${before / after})` }, { transform: "none" }], { duration: DUR.slow, easing: EASE.out });
      });
    }
    this.drawn = next;
  }

  /** Each column's height as a fraction of the axis top; 0 for hours still to come. */
  private heights(): number[] {
    if (this.hourly.length !== 24) return [];
    const top = hourlyScale(this.hourly.slice(0, this.hour + 1));
    return this.hourly.map((n, i) => (i <= this.hour && top > 0 ? n / top : 0));
  }

  private observe(): void {
    for (const el of this.renderRoot.querySelectorAll<HTMLElement>(".plot, .scale.mid span")) this.resize.observe(el);
  }

  private measureMid(): void {
    const plot = this.renderRoot.querySelector<HTMLElement>(".plot");
    const label = this.renderRoot.querySelector<HTMLElement>(".scale.mid span");
    const plotWidth = plot?.getBoundingClientRect().width ?? 0;
    if (!label || plotWidth <= 0) return;
    const covered = columnsUnder(label.getBoundingClientRect().width, plotWidth);
    if (covered !== this.midCovered) this.midCovered = covered;
  }

  private at(e: PointerEvent): number | null {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return indexAt(e.clientX - box.left, box.width, 24);
  }

  override render(): TemplateResult | typeof nothing {
    if (this.hourly.length !== 24) return nothing;
    const past = this.hourly.slice(0, this.hour + 1);
    const top = hourlyScale(past);
    const total = past.reduce((a, b) => a + b, 0);
    const active = this.scrub.active;
    const figures = active === null ? null : hourFigures(this.hourly, active, this.hour);
    const readout = hourText(this.hourly, active, this.hour, this.share);
    const x = (i: number): number => ((i + 0.5) / 24) * 100;
    const height = (n: number): number => (top > 0 ? (n / top) * 100 : 0);
    return html`<div class="wrap">
      <p class="readout ${active === null ? "" : "on"}" aria-live="polite">${readout}</p>
      <div
        class="plot"
        role="slider"
        tabindex="0"
        aria-label=${t("set.curve.aria", { used: formatNumber(total), share: formatNumber(this.share) })}
        aria-valuemin="0"
        aria-valuemax="23"
        aria-valuenow=${active ?? this.hour}
        aria-valuetext=${readout || t("set.curve.aria", { used: formatNumber(total), share: formatNumber(this.share) })}
        @pointermove=${(e: PointerEvent) => this.scrub.pointer(e, this.at(e))}
        @pointerdown=${(e: PointerEvent) => this.scrub.pointer(e, this.at(e))}
        @pointerleave=${(e: PointerEvent) => this.scrub.leave(e)}
        @keydown=${(e: KeyboardEvent) => this.scrub.key(e)}
        @focus=${(e: FocusEvent) => this.scrub.focus(e)}
        @blur=${() => this.scrub.blur()}
      >
        ${
          total > 0
            ? html`<div class="scale"><span>${t("set.curve.scale", { n: formatNumber(top) })}</span></div>
                <div class="scale mid"><span class=${midLabelFree(this.hourly, this.hour, top, this.midCovered) ? "" : "off"}>${formatNumber(top / 2)}</span></div>`
            : nothing
        }
        <div class="cols ${active === null ? "" : "reading"} ${this.sight.waiting ? "wait" : ""}">
          ${this.hourly.map(
            (n, i) =>
              html`<div class="col ${i === this.hour ? "now" : i > this.hour ? "later" : ""} ${i === active ? "on" : ""}">
                ${total === 0 ? nothing : i <= this.hour ? html`<i style="height:${height(n)}%"></i>` : html`<i></i>`}
              </div>`,
          )}
        </div>
        <div class="nowclip" aria-hidden="true"><div class="nowline" style="transform:translateX(${((this.hour + Math.min(59, Math.max(0, this.minute)) / 60) / 24) * 100}%)"></div></div>
        ${
          figures
            ? html`<div class="cross" aria-hidden="true" style="left:${x(figures.hour)}%"></div>
                ${
                  figures.state === "later"
                    ? nothing
                    : html`<span
                        class="flag ${figures.hour < 2 ? "start" : figures.hour > 21 ? "end" : ""}"
                        aria-hidden="true"
                        style="left:${x(figures.hour)}%;top:${100 - Math.min(100, height(figures.calls))}%"
                        >${formatNumber(figures.calls)}</span
                      >`
                }`
            : nothing
        }
      </div>
      <div class="axis" aria-hidden="true">${[0, 6, 12, 18, 24].map((h) => html`<span style="left:${(h / 24) * 100}%">${formatHour(h)}</span>`)}</div>
    </div>`;
  }
}

/**
 * Seven-day strip: seven small meters, the rhythm of the last week, in the
 * colour of the main kind of call; a tight day in yellow, a spent one in red. The readout over the strip
 * names the day under the pointer, the finger or the keyboard (used of its share, the difference to the
 * week's average), at rest the average. The meters grow in once, one after the other, when the strip first shows.
 */
@customElement("af-week-strip")
export class AfWeekStrip extends AfElement {
  static override styles = weekStripStyles;

  @property({ attribute: false }) history: { day: string; used: number; share: number }[] = [];
  /** shortcut: finished days carry no counts by kind, so every day takes today's main kind; colour each day by its own once history has by_kind. */
  @property({ reflect: true }) kind: CallKind = "status";
  /** Today as a local day ("2026-12-12") on the page's clock; empty takes the wall clock. */
  @property() today = "";
  private readonly scrub = new ScrubController(
    this,
    () => this.history.length,
    () => this.history.length - 1,
  );
  /** The meters wait at their start until the strip first shows, then grow in once. */
  private readonly sight = new FirstSightController(
    this,
    () => this.history.length > 0,
    () => this.renderRoot.querySelector(".days"),
    () => this.enter(),
  );

  /** The one grow of the meters: each from its start, 30 ms after the day before. */
  private enter(): void {
    this.renderRoot.querySelectorAll<HTMLElement>(".bar i").forEach((el, i) => {
      play(el, [{ transform: "scaleX(0)" }, { transform: el.style.transform || "none" }], { duration: DUR.slow, easing: EASE.out, delay: i * STAGGER.list, fill: "backwards" });
    });
  }

  private at(e: PointerEvent): number | null {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return indexAt(e.clientX - box.left, box.width, this.history.length);
  }

  override render(): TemplateResult | typeof nothing {
    if (this.history.length === 0) return nothing;
    const fmt = dateFormat(dateLocale(), { weekday: "short", timeZone: "UTC" });
    // the backend history holds finished days, so only an entry dated today may look like today
    const today = this.today || localDay(new Date());
    const active = this.scrub.active;
    const readout = weekText(this.history, active);
    return html`<div class="wrap">
      <p class="readout ${active === null ? "" : "on"}" aria-live="polite">${readout}</p>
      <div
        class="days ${active === null ? "" : "reading"} ${this.sight.waiting ? "wait" : ""}"
        role="slider"
        tabindex="0"
        aria-label=${t("set.week.title")}
        aria-valuemin="0"
        aria-valuemax=${this.history.length - 1}
        aria-valuenow=${active ?? this.history.length - 1}
        aria-valuetext=${readout}
        @pointermove=${(e: PointerEvent) => this.scrub.pointer(e, this.at(e))}
        @pointerdown=${(e: PointerEvent) => this.scrub.pointer(e, this.at(e))}
        @pointerleave=${(e: PointerEvent) => this.scrub.leave(e)}
        @keydown=${(e: KeyboardEvent) => this.scrub.key(e)}
        @focus=${(e: FocusEvent) => this.scrub.focus(e)}
        @blur=${() => this.scrub.blur()}
      >
        ${this.history.map((h, i) => {
          const f = h.share > 0 ? h.used / h.share : 0;
          const level = f >= 1 ? "over" : f >= 0.85 ? "tight" : "";
          const day = fmt.format(Date.parse(h.day)).replace(".", "");
          return html`<div class="d ${h.day === today ? "today" : ""} ${level} ${i === active ? "on" : ""}">
            <span>${day}</span>
            <span class="bar"><i style="transform:scaleX(${Math.min(1, f)})"></i></span>
            <span class="n">${formatNumber(h.used)}</span>
          </div>`;
        })}
      </div>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-day-curve": AfDayCurve;
    "af-week-strip": AfWeekStrip;
  }
}
