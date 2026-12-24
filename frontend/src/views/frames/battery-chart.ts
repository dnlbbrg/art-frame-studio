import { css, html, nothing, svg, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { BatteryReply, BatteryWhatIf } from "../../api/contract";
import { formatPercent, homeDate, t } from "../../i18n";
import { AfElement, baseStyles } from "../../styles/base";
import { batteryRows } from "../schedules/describe";
import { dayText } from "./battery";
import "./battery-chart-strings";
import "./strings";

const DAY_MS = 86_400_000;
/** The drawing's own units: the plot is stretched to the box, so only the ratio of levels to days matters. */
const W = 1000;
const H = 160;
const PAD = 10;
/**
 * The room in px a date label needs to stand beside "Heute" without touching it (the date, half of "Heute", a gap).
 * shortcut: one estimate for both languages and the usual type size, when labels grow measure them instead.
 */
const LABEL_ROOM = 110;
/** What the year adds to that room. */
const YEAR_ROOM = 30;

/**
 * The battery history of one frame: the level as a step line, the forecast as a fan from now to the
 * level 0 (dotted cautious and far end, one dashed line for the most likely), the charge as "Anstieg" and the basis
 * of the estimate as a rule under the axis. Drawn only for an estimate or a lower bound with history.
 */
@customElement("af-battery-chart")
export class AfBatteryChart extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        --_gutter: var(--af-space-10);
      }
      .chart {
        position: relative;
        /* above: the flow gap to the block before it; below: the axis and basis labels hanging under the box (about
           --af-space-12), then the section's flow gap to the next block */
        margin: var(--af-info-flow) 0 calc(var(--af-space-12) + var(--af-info-flow)) var(--_gutter);
        height: var(--af-chart-h);
        font: var(--af-type-tick);
        color: var(--af-text-2);
        font-variant-numeric: tabular-nums;
      }
      /* the marker label hangs above the box: its line of room on top of the flow gap, only when it is drawn */
      .chart.marked {
        margin-top: var(--af-space-8);
      }
      svg {
        display: block;
        width: 100%;
        height: 100%;
        overflow: visible;
        fill: none;
      }
      path {
        vector-effect: non-scaling-stroke;
      }
      .grid {
        stroke: var(--af-line);
        stroke-width: var(--af-line-w);
      }
      .now {
        stroke: var(--af-text-2);
        stroke-width: var(--af-line-w);
      }
      .rise {
        stroke: var(--af-line-strong);
        stroke-width: var(--af-line-w);
        stroke-dasharray: var(--af-space-0) var(--af-space-1);
      }
      .fan {
        stroke: var(--af-text-2);
        stroke-width: var(--af-line-w);
        stroke-dasharray: var(--af-space-0) var(--af-space-1);
      }
      .mid {
        stroke: var(--af-text);
        stroke-width: var(--af-line-w);
        stroke-dasharray: var(--af-space-2) var(--af-space-1);
      }
      .hist {
        stroke: var(--af-text);
        stroke-width: var(--af-rule-w);
        stroke-linejoin: round;
      }
      .yl {
        position: absolute;
        right: 100%;
        padding-right: var(--af-space-2);
        top: calc(var(--_y) * 100%);
        translate: 0 -50%;
        white-space: nowrap;
      }
      .xl {
        position: absolute;
        top: calc(100% + var(--af-space-1));
        left: calc(var(--_x) * 100%);
        translate: -50% 0;
        white-space: nowrap;
      }
      .xl.l {
        translate: 0 0;
      }
      .xl.r {
        translate: -100% 0;
      }
      .xl.today {
        color: var(--af-text);
      }
      .mk {
        position: absolute;
        top: 0;
        left: calc(var(--_x) * 100%);
        translate: -50% -100%;
        white-space: nowrap;
      }
      .basis {
        position: absolute;
        top: calc(100% + var(--af-space-6));
        left: calc(var(--_x) * 100%);
        width: calc(var(--_w) * 100%);
        border-top: var(--af-border-strong);
        text-align: center;
      }
      .basis span {
        display: block;
        padding-top: var(--af-space-1);
        white-space: nowrap;
        /* a short basis bar on a phone: the label spills over the bar's ends rather than lose its number */
      }
    `,
  ];

  @property({ attribute: false }) reply: BatteryReply | null = null;
  /** The time of "Heute", in ms; the days of the forecast count from it. */
  @property({ type: Number }) now = 0;
  /** The plot's width in px, 0 until measured (then the labels follow the fractions alone). */
  @state() private plotW = 0;
  private observer?: ResizeObserver;

  override connectedCallback(): void {
    super.connectedCallback();
    if (typeof ResizeObserver !== "function") return;
    this.observer = new ResizeObserver(() => (this.plotW = this.renderRoot.querySelector<HTMLElement>(".chart")?.offsetWidth ?? 0));
    this.observer.observe(this);
  }

  override disconnectedCallback(): void {
    this.observer?.disconnect();
    super.disconnectedCallback();
  }

  override render(): TemplateResult | typeof nothing {
    const r = this.reply?.runtime;
    const history = this.reply?.history ?? [];
    if (!r || history.length === 0 || r.level === null || r.low === null || (r.status !== "estimate" && r.status !== "lower_bound")) return nothing;
    const far = r.status === "estimate" && !r.capped && r.high !== null;
    const days = (iso: string): number => (Date.parse(iso) - this.now) / DAY_MS;
    const steps = history.map(([level, first]) => [days(first), level] as const);
    const x0 = steps[0]![0];
    const end = far ? r.high! : r.low;
    const x1 = Math.max(end, -x0 * 0.5) * 1.08;
    const X = (d: number): number => ((d - x0) / (x1 - x0)) * W;
    const Y = (level: number): number => PAD + (1 - level / 100) * (H - 2 * PAD);
    let line = `M${X(steps[0]![0]).toFixed(1)} ${Y(steps[0]![1]).toFixed(1)}`;
    for (const [d, level] of steps.slice(1)) line += `H${X(d).toFixed(1)}V${Y(level).toFixed(1)}`;
    line += `H${X(0).toFixed(1)}`;
    const ends = far ? [r.low, r.high!] : [r.low];
    const fan = ends.map((d) => svg`<path class="fan" d="M${X(0)} ${Y(r.level!)}L${X(d)} ${Y(0)}"></path>`);
    const mid = far && r.days !== null ? svg`<path class="mid" d="M${X(0)} ${Y(r.level)}L${X(r.days)} ${Y(0)}"></path>` : nothing;
    const frac = (d: number): number => (d - x0) / (x1 - x0);
    const charge = r.charged_at ? days(r.charged_at) : null;
    const showCharge = charge !== null && charge > x0 && frac(0) - frac(charge) > 0.12;
    const target = far && r.days !== null ? r.days : r.low;
    // the year only when it differs from now's, as in the sentences above the chart
    const thisYear = homeDate(this.now).year;
    const dated = (d: number): boolean => homeDate(this.now + d * DAY_MS).year !== thisYear;
    const date = (d: number): string => {
      const at = new Date(this.now + d * DAY_MS);
      return dated(d) ? `${dayText(at)}\u00a0${homeDate(at).year}` : dayText(at);
    };
    const x = (d: number): string => `--_x:${frac(d).toFixed(4)}`;
    // a label needs room in px: on a 320 px phone the same fraction leaves a third of the width
    const room = (fraction: number, d: number): boolean => this.plotW === 0 || fraction * this.plotW > LABEL_ROOM + (dated(d) ? YEAR_ROOM : 0);
    const left = frac(0) > 0.18 && room(frac(0), x0);
    return html`<div class="chart ${showCharge ? "marked" : ""}" role="img" aria-label=${t("frames.bat.chartLabel")}>
      ${[100, 50, 0].map((l) => html`<span class="yl" style="--_y:${(Y(l) / H).toFixed(4)}">${formatPercent(l)}</span>`)}
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
        ${[0, 50, 100].map((l) => svg`<path class="grid" d="M0 ${Y(l)}H${W}"></path>`)} ${showCharge ? svg`<path class="rise" d="M${X(charge!)} ${PAD / 2}V${H - PAD}"></path>` : nothing}
        <path class="now" d="M${X(0)} ${PAD / 2}V${H - PAD}"></path>
        ${fan}${mid}
        <path class="hist" d=${line}></path>
      </svg>
      ${showCharge ? html`<span class="mk" style=${x(charge!)}>${t("frames.bat.rise")}</span>` : nothing} ${left ? html`<span class="xl l" style="--_x:0">${date(x0)}</span>` : nothing}
      <span class="xl today" style=${x(0)}>${t("frames.bat.today")}</span>
      ${frac(target) - frac(0) > 0.14 && room(frac(target) - frac(0), target) ? html`<span class="xl ${frac(target) > 0.88 ? "r" : ""}" style=${x(Math.min(target, x1))}>${date(target)}</span>` : nothing}
      ${
        r.window_days > 0
          ? html`<div class="basis" style="--_x:${frac(-r.window_days).toFixed(4)};--_w:${(frac(0) - frac(-r.window_days)).toFixed(4)}">
              <span>${t("frames.bat.basisRule", { n: Math.max(1, Math.floor(r.window_days)) })}</span>
            </div>`
          : nothing
      }
    </div>`;
  }
}

const DAY_MINUTES = 1440;

/**
 * The runtime at other image change rates: one row per rate with the
 * time it lasts, the rate the plan runs now marked "eingestellt", hairlines between the rows and no cards. Rows and
 * labels come from the schedule editor's `batteryRows`. When the forecast cannot split idle use from the cost of a
 * change (a row with method `bounds`), one sentence says what is certain. Nothing without rows.
 */
@customElement("af-battery-what-if")
export class AfBatteryWhatIf extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        max-width: var(--af-measure);
      }
      /* no rows: no box, so no margin either */
      :host([hidden]) {
        display: none;
      }
      /* a sub-heading of the battery section, its rows at the sub-heading gap */
      h3 {
        margin: 0 0 var(--af-info-sub-gap);
        font: var(--af-type-sub);
      }
      ul {
        margin: 0;
        padding: 0;
        list-style: none;
        font: var(--af-type-ui);
        font-variant-numeric: tabular-nums;
      }
      li {
        display: flex;
        justify-content: space-between;
        gap: var(--af-space-4);
        padding: var(--af-space-2) 0;
        border-top: var(--af-border);
      }
      li.current {
        font: var(--af-type-ui-strong);
      }
      .set {
        margin-left: var(--af-space-2);
        font: var(--af-type-meta);
        color: var(--af-text-2);
      }
      .range {
        text-align: right;
      }
      p {
        margin: var(--af-info-sub-gap) 0 0;
        font: var(--af-type-meta);
        color: var(--af-text-2);
        text-wrap: pretty;
      }
    `,
  ];

  @property({ attribute: false }) rows: BatteryWhatIf[] = [];
  /** The frame's name, for the sentence about the bounds. */
  @property() name = "";

  protected override willUpdate(): void {
    this.toggleAttribute("hidden", this.rows.length === 0);
  }

  override render(): TemplateResult | typeof nothing {
    if (this.rows.length === 0) return nothing;
    const current = this.rows.find((w) => w.current);
    const { rows } = batteryRows(this.rows, current ? Math.round(DAY_MINUTES / current.per_day) : 0);
    return html`<h3>${t("frames.bat.whatIf.title")}</h3>
      <ul>
        ${rows.map(
          (r) =>
            html`<li class=${r.now ? "current" : ""}>
              <span>${r.label}${r.now ? html`<span class="set">${t("frames.bat.whatIf.set")}</span>` : nothing}</span>
              <span class="range">${r.range}</span>
            </li>`,
        )}
      </ul>
      ${this.rows.some((w) => w.method === "bounds") ? html`<p>${t("frames.bat.whatIf.bounds", { name: this.name })}</p>` : nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-battery-what-if": AfBatteryWhatIf;
    "af-battery-chart": AfBatteryChart;
  }
}
