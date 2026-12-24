import { css } from "lit";
import { baseStyles, swatchStyles } from "../../styles/base";
import { readoutStyles } from "./usage-charts";

/** The first half of the styles of af-view-settings, split out to keep the view file small. */
export const settingsViewStyles = [
  baseStyles,
  swatchStyles,
  readoutStyles,
  css`
    :host {
      display: block;
    }
    .col {
      container-type: inline-size;
    }
    /* The page spans the shell's one content width like every other screen (OWN2); no own cap. */
    .grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      row-gap: var(--af-space-12);
    }
    /* Wide: the instrument takes two thirds, the facts the last third. */
    @container (width >= 1000px) {
      .grid {
        grid-template-columns: minmax(0, 2fr) minmax(var(--af-ticket-w), 1fr);
        column-gap: var(--af-space-12);
        align-items: start;
      }
    }
    .main,
    .side {
      display: flex;
      flex-direction: column;
      gap: var(--af-space-12);
      min-width: 0;
    }
    /* Narrow: the toolbar carries the title and the header keeps only its hidden heading, so its
         margin would stack on the column padding into an empty band above the first card. */
    :host([narrow]) af-page-header {
      margin-bottom: 0;
    }
    :host([narrow]) .grid,
    :host([narrow]) .main,
    :host([narrow]) .side {
      row-gap: var(--af-space-8);
    }
    .main {
      gap: var(--af-space-6);
    }
    section {
      min-width: 0;
    }
    h2 {
      margin: 0 0 var(--af-info-head-gap);
      font: var(--af-type-section);
    }
    .group {
      background: var(--af-surface-raised);
      border: var(--af-border);
      border-radius: var(--af-radius-md);
    }
    /* Narrow: groups run edge to edge on the page ground itself, so a section header and its content
         share one surface (no white band under a grey header band), hairlines alone divide them. */
    :host([narrow]) .group,
    :host([narrow]) .instrument {
      border-left: 0;
      border-right: 0;
      border-radius: 0;
      margin: 0 calc(-1 * var(--af-gutter));
      background: transparent;
    }
    /* The connection line is the first thing under the toolbar: it closes the page's top padding,
         so no empty strip of ground sits between the toolbar rule and the line. */
    :host([narrow]) .main > section:first-child .group {
      margin-top: calc(-1 * var(--af-page-top));
      border-top: 0;
    }
    .rowx {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--af-space-4);
      min-height: var(--af-row-h);
      padding: var(--af-space-2) var(--af-space-4);
      border-bottom: var(--af-border);
      text-decoration: none;
      color: inherit;
      font: var(--af-type-ui);
      transition: var(--af-state-transition);
    }
    .rowx:last-child {
      border-bottom: 0;
    }
    .rowx .l {
      display: flex;
      align-items: center;
      gap: var(--af-space-3);
      min-width: 0;
    }
    .fact {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: var(--af-space-1) var(--af-space-4);
      padding: var(--af-space-2) 0;
      font: var(--af-type-ui);
    }
    .rowx .r,
    .fact .r {
      flex: none;
      color: var(--af-text-2);
      font: var(--af-type-meta);
      text-align: right;
    }
    /* a long value takes its own line under the label and wraps inside the card, it is never cut */
    /* a help mark is its own column beside the value: as inline content it wrapped onto a line of its own below a long link */
    .fact .r {
      display: flex;
      flex: 0 1 auto;
      justify-content: flex-end;
      align-items: last baseline;
      gap: var(--af-space-1);
      min-width: 0;
      margin-inline-start: auto;
    }
    .rowx .r.warn,
    .fact .r.warn {
      color: var(--af-warning-text);
    }
    .rowx small {
      display: block;
      font: var(--af-type-meta);
      color: var(--af-text-2);
    }
    .rowx b {
      font: var(--af-type-ui);
      display: block;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    /* ------------------------------------------------------------ instrument */
    .instrument {
      container-type: inline-size;
      padding: var(--af-space-6);
      background: var(--af-surface-raised);
      border: var(--af-border);
      border-radius: var(--af-radius-md);
    }
    :host([narrow]) .instrument {
      padding: var(--af-space-4);
    }
    .hero {
      display: flex;
      flex-wrap: nowrap;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--af-space-4);
      margin-bottom: var(--af-space-3);
    }
    .big {
      display: flex;
      align-items: baseline;
      gap: var(--af-space-2);
      min-width: 0;
      font: var(--af-type-title);
    }
    /* one sentence, "1 400 von 5 000 Abrufen heute", with the count in weight only: no big-number
         hero with a small label */
    .big af-rolling-number[level="tight"] {
      --af-roll-color: var(--af-warning-text);
    }
    .big af-rolling-number[level="over"] {
      --af-roll-color: var(--af-danger-text);
    }
    .big span {
      font-weight: var(--af-weight-regular);
    }
    .countdown {
      flex: none;
      font: var(--af-type-meta);
      color: var(--af-text-2);
      font-variant-numeric: tabular-nums;
      text-align: right;
      white-space: nowrap;
    }
    .countdown b {
      white-space: nowrap;
      color: var(--af-text);
      font-weight: var(--af-weight-strong);
    }
    @container (width < 600px) {
      .hero {
        flex-direction: column;
        gap: var(--af-space-1);
      }
      .big {
        flex-wrap: wrap;
        column-gap: var(--af-space-2);
      }
      .countdown {
        text-align: left;
        white-space: normal;
      }
    }
    .calm {
      margin: 0 0 var(--af-space-2);
      font: var(--af-type-meta);
      color: var(--af-text-2);
    }
    .apart-calls {
      margin-top: var(--af-space-2);
    }
    /* the legend is a typographic register: swatch, label, hint, figure right aligned */
    .register {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      column-gap: var(--af-space-8);
      margin: var(--af-space-4) 0 0;
      padding: 0;
      list-style: none;
    }
    @container (width >= 600px) {
      .register {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    /* Swatch, the label with its hint under it, the figure: a hint wraps under its label, never beside it. */
    .register li {
      display: grid;
      grid-template-columns: var(--af-mark) minmax(0, 1fr) auto;
      align-items: baseline;
      gap: var(--af-space-2);
      padding: var(--af-space-2) 0;
      border-top: var(--af-border);
      font: var(--af-type-ui);
    }
    /* The swatch sits on the label's first line, also when the hint wraps and the row grows. */
    .register li .swatch {
      align-self: start;
      margin-top: calc((1lh - var(--af-mark)) / 2);
    }
    /* Each swatch draws exactly what its meter segment draws (budget-meter.ts): the kinds take their
         chart colour through --swatch, the reserve its tint with the full command edge. */
    .register li .swatch.reserve {
      background: var(--af-chart-reserve);
      box-shadow:
        inset var(--af-rule-w) 0 var(--af-chart-command),
        inset 0 0 0 var(--af-line-w) var(--af-chart-command);
    }
    /* The panel's own calls are not a segment of the meter: the row keeps its column but shows no swatch. */
    .register li .swatch.own {
      visibility: hidden;
    }
    .register li .lab {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    /* The help icon is as tall as its label's line: a flex row keeps the label box from reaching down onto the hint. */
    .register li .lab > span {
      display: flex;
      align-items: center;
    }
    .register li .lab af-help {
      margin-inline-start: var(--af-space-1);
    }
    /* The hint wraps under its label when the register is narrow, it is never cut. */
    .register li small {
      min-width: 0;
      font: var(--af-type-meta);
      color: var(--af-text-3);
      text-wrap: pretty;
    }
    .register li b {
      font-weight: var(--af-weight-strong);
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
  `,
];
