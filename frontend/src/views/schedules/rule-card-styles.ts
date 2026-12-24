import { css } from "lit";
import { formStyles } from "./editor-form-styles";

/** The look of a rule card: the shared form styles and what only the card has. */
export const ruleCardStyles = [
  formStyles,
  css`
    :host {
      display: block;
      border: var(--af-border);
      border-radius: var(--af-radius-md);
      overflow: hidden;
    }
    :host + af-rule-card {
      margin-top: var(--af-space-3);
    }
    .meta-err {
      color: var(--af-danger-text);
    }
    .body {
      display: flex;
      flex-direction: column;
      gap: var(--af-space-4);
      /* the row's detail slot already insets by --af-row-inset: a second inset here narrowed the month grid below the target size */
      padding: var(--af-space-3) 0 var(--af-space-4);
    }
    /* the action is as wide as its words: stretched, a tap on the empty space beside it removed the schedule */
    .remove {
      align-self: start;
    }
    .picker {
      border: var(--af-border-strong);
      border-radius: var(--af-radius-md);
      background: var(--af-surface-raised);
    }
    .field-row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--af-space-3);
      align-items: baseline;
    }
    /* the chosen album reads in the same type as its "Ändern" link, so word and action sit on one line */
    .field-row .value {
      font: var(--af-type-ui);
      color: var(--af-text);
    }
    .field-row .value.meta-err {
      color: var(--af-danger-text);
    }
    /* the day menu and the time field share the row in equal halves; the group heading above names both. Where a half is
       too narrow for a weekday, the time takes a line of its own */
    .until-row > * {
      flex: 1 1 calc(var(--af-space-12) * 3);
      min-width: 0;
    }
    .month-wrap {
      display: flex;
      flex-direction: column;
      gap: var(--af-space-2);
    }
  `,
];
