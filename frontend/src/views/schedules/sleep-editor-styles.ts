import { css } from "lit";
import { baseStyles } from "../../styles/base";
import { footStyles } from "./sleep-foot";

/** Styles split out of sleep-editor.ts to keep the component file small. */
export const sleepEditorStyles = [
  baseStyles,
  footStyles,
  css`
    .form {
      display: flex;
      flex-direction: column;
      gap: var(--af-space-5);
    }
    .label {
      margin-bottom: var(--af-space-2);
      font: var(--af-type-ui-strong);
    }
    .win {
      display: flex;
      flex-direction: column;
      gap: var(--af-space-3);
    }
    .win-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font: var(--af-type-ui-strong);
    }
    .quick {
      display: flex;
      flex-wrap: wrap;
      gap: var(--af-space-1);
    }
    .form > af-button {
      align-self: flex-start;
    }
    /* the scope choice is a row of the menu: it hangs by the row inset, its words start on the content edge */
    .scope {
      margin-inline: calc(-1 * var(--af-row-inset));
    }
    .times {
      display: grid;
      /* a text input has a min-content width of about 20 characters: plain 1fr pushed Bis past the sheet at 390 */
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: var(--af-space-3);
    }
    .help {
      margin: 0;
      font: var(--af-type-meta);
      color: var(--af-text-2);
    }
    .help.err {
      color: var(--af-accent-text);
    }
    .scope {
      display: block;
    }
    .result {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--af-space-2);
      padding-top: var(--af-space-4);
      border-top: var(--af-border);
    }
    .result .sentence {
      margin: 0;
      font: var(--af-type-ui-strong);
    }
    .result p {
      margin: 0;
      font: var(--af-type-meta);
      color: var(--af-text-2);
      max-width: var(--af-measure);
    }
    .warn {
      display: flex;
      align-items: flex-start;
      gap: var(--af-space-2);
      font: var(--af-type-ui);
      color: var(--af-text);
    }
    .warn af-icon {
      flex: none;
      color: var(--af-accent-text);
    }
    .delete {
      align-self: flex-start;
    }
  `,
];
