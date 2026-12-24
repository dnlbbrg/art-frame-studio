import { css } from "lit";
import { baseStyles } from "../../styles/base";

/** What the sections of the slideshow editor (Wie oft, Wann, Nur wenn) and the rule card share: fieldsets, helper lines, the radio group frame and the cards. */
export const formStyles = [
  baseStyles,
  css`
    :host {
      display: block;
    }
    fieldset {
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    legend,
    .label {
      padding: 0;
      margin-bottom: var(--af-space-2);
      font: var(--af-type-ui-strong);
    }
    .sub {
      margin: var(--af-space-4) 0 var(--af-space-2);
      font: var(--af-type-ui-strong);
    }
    .helper {
      margin: var(--af-space-2) 0 0;
      font: var(--af-type-meta);
      color: var(--af-text-2);
    }
    .helper.err,
    .err {
      color: var(--af-danger-text);
    }
    .helper.text {
      color: var(--af-text);
    }
    .group {
      border: var(--af-border);
      border-radius: var(--af-radius-md);
      overflow: hidden;
      /* the group clips what lies outside it: a row's ring is drawn inside */
      --af-focus-offset: calc(-1 * var(--af-rule-w));
      --af-focus-ring: none;
    }
    .group > af-list-item {
      border-bottom: var(--af-border);
    }
    .group > af-list-item:last-child {
      border-bottom: 0;
    }
    .detail {
      padding: var(--af-space-3) var(--af-row-inset);
      border-bottom: var(--af-border);
    }
    .row2 {
      display: flex;
      flex-wrap: wrap;
      gap: var(--af-space-3);
      align-items: center;
    }
    af-menu {
      display: block;
    }
    .range,
    .value {
      font: var(--af-type-meta);
      color: var(--af-text-2);
      font-variant-numeric: tabular-nums;
    }
    af-skeleton-gate > .helper:first-child {
      margin-top: 0;
    }
    af-skeleton[line] {
      display: block;
      --af-skeleton-w: 70%;
    }
    .next {
      margin: 0;
      padding: 0;
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: var(--af-space-1);
      font: var(--af-type-body);
    }
    .stack {
      display: flex;
      flex-direction: column;
      gap: var(--af-space-3);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--af-space-3);
    }
    /* a card of a rule or a condition: the same frame, the head row inside it */
    .card {
      display: flex;
      flex-direction: column;
      gap: var(--af-space-3);
      border: var(--af-border);
      border-radius: var(--af-radius-md);
      padding: var(--af-card-pad);
    }
    .card + .card {
      margin-top: var(--af-space-3);
    }
    /* the head row of a condition card (a rule card's head is an expandable list row, which must stay a block) */
    .cond-head {
      display: flex;
      align-items: center;
      gap: var(--af-space-3);
    }
    .cond-head > .title {
      flex: 1;
      min-width: 0;
      font: var(--af-type-ui-strong);
    }
  `,
];
