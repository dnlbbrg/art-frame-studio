import { css } from "lit";
import { baseStyles } from "../../styles/base";

/** Styles split out of editor.ts to keep the component file small. */
export const editorStyles = [
  baseStyles,
  css`
    /* a card scrolled into view stops this far from the sheet's header above and its footer below: a head near the top and the first rows under it, not the whole card */
    :host {
      --af-sheet-scroll-pad-start: var(--af-space-4);
      --af-sheet-scroll-pad-end: var(--af-space-6);
    }
    .form {
      display: flex;
      flex-direction: column;
      gap: var(--af-space-6);
      padding: var(--af-sheet-inset) 0 var(--af-space-4);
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
    .sentence {
      margin: 0;
      font: var(--af-type-body);
      color: var(--af-text);
      max-width: var(--af-measure);
    }
    .start {
      margin-top: var(--af-space-3);
    }
    .helper {
      margin-top: var(--af-space-2);
      font: var(--af-type-meta);
      color: var(--af-text-2);
    }
    .helper.warn {
      color: var(--af-warning-text);
    }
    .helper.err {
      color: var(--af-danger-text);
    }
    /* typographic group heads with a count, no grey second line under every row */
    .group {
      display: flex;
      align-items: baseline;
      gap: var(--af-space-2);
      padding: var(--af-space-3) var(--af-space-3) var(--af-space-1);
      border-bottom: var(--af-border);
      background: var(--af-surface-sunken);
      font: var(--af-type-meta);
      font-weight: var(--af-weight-strong);
      color: var(--af-text);
    }
    .group span {
      font-weight: var(--af-weight-medium);
      color: var(--af-text-3);
      font-variant-numeric: tabular-nums;
    }
    .group.room {
      justify-content: space-between;
    }
    .picks,
    .order {
      border: var(--af-border);
      border-radius: var(--af-radius-md);
      overflow: hidden;
      /* the box clips what lies outside it: a row's ring is drawn inside */
      --af-focus-offset: calc(-1 * var(--af-rule-w));
      --af-focus-ring: none;
    }
    /* the album control and the order list are two stacked controls: a gap, never one doubled border */
    af-menu + .order,
    af-button + .order {
      margin-top: var(--af-space-3);
    }
    .picks af-list-item,
    .order af-list-item {
      border-bottom: var(--af-border);
    }
    .picks af-list-item:last-child,
    .order af-list-item:last-child {
      border-bottom: 0;
    }
    .cover {
      flex: none;
      width: var(--af-thumb-xs);
      aspect-ratio: 3 / 4;
      border-radius: var(--af-radius-xs);
      background: var(--af-pressed);
      outline: var(--af-line-w) solid var(--af-line-on-text);
      outline-offset: calc(-1 * var(--af-line-w));
    }
    .albumbtn {
      border: var(--af-border-strong);
      border-radius: var(--af-radius-md);
      background: var(--af-surface-raised);
    }
    af-menu {
      display: block;
    }
    .bat-f + .bat-f {
      margin-top: var(--af-space-3);
    }
    .bat-f h4 {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--af-space-3);
      margin: 0 0 var(--af-space-1);
      font: var(--af-type-ui-strong);
    }
    .bat-f h4 span {
      font: var(--af-type-meta);
      font-weight: var(--af-weight-medium);
      color: var(--af-text-2);
      font-variant-numeric: tabular-nums;
    }
    .wi {
      margin: 0;
      padding: 0;
      list-style: none;
      font: var(--af-type-meta);
      color: var(--af-text-2);
      font-variant-numeric: tabular-nums;
    }
    .wi li {
      display: flex;
      justify-content: space-between;
      gap: var(--af-space-3);
      padding: var(--af-space-1) 0;
      border-bottom: var(--af-border);
    }
    .wi li:last-child {
      border-bottom: 0;
    }
    .wi li.picked {
      color: var(--af-text);
      font-weight: var(--af-weight-strong);
    }
    .wi .now {
      margin-left: var(--af-space-2);
      font-weight: var(--af-weight-medium);
      color: var(--af-text-3);
    }
    .budget {
      /* The sheet footer already draws the line above. */
      padding: var(--af-space-1) 0 var(--af-space-3);
      display: flex;
      flex-direction: column;
      gap: var(--af-space-2);
    }
    /* The head reaches one row padding past the column, so its layers frame the meter evenly. */
    .bhead {
      margin: 0 calc(-1 * var(--af-space-4));
    }
    .bhead span {
      font: var(--af-type-meta);
      color: var(--af-text-2);
      font-variant-numeric: tabular-nums;
    }
    .budget.tight .bhead span {
      color: var(--af-warning-text);
    }
    /* the apply button and the help link stand one above the other, never in a wrapping row: the link is a full touch
       target tall, so its hit area cannot overlap the button's whatever the width or the language */
    .fix {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--af-text-action-gap);
    }
    .fix > .fix-help {
      display: inline-flex;
      align-items: center;
      min-height: var(--af-target-min);
    }
    .budget .line {
      margin: 0;
      font: var(--af-type-meta);
      color: var(--af-text-2);
      font-variant-numeric: tabular-nums;
      transition: opacity var(--af-dur-base) var(--af-ease-std);
    }
    .budget.tight .line {
      color: var(--af-warning-text);
    }
    .budget.over .line,
    .budget .line.err {
      color: var(--af-danger-text);
    }
    .budget.stale .line {
      opacity: var(--af-dim-stale);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: var(--af-space-2);
    }
    /* a failed save says why in a sentence: it takes a row of its own above the buttons */
    .actions .err {
      flex: 1 1 100%;
      margin: 0;
      font: var(--af-type-meta);
      color: var(--af-danger-text);
    }
    .footer {
      width: 100%;
    }
    /* the sheet footer on a phone (af-sheet): Abbrechen and Speichern in equal halves, an error on its own row */
    @media (width < 600px) {
      .actions {
        gap: var(--af-space-3);
      }
      .actions af-button {
        flex: 1 1 calc((100% - var(--af-space-3)) / 2);
        min-width: fit-content;
      }
    }
  `,
];
