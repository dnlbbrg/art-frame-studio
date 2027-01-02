/** The foot of "Bild wählen": the summary and the actions, and on a phone the dock with preview and options above them. */
import { css } from "lit";

export const pickerFootStyles = css`
  /* the reason why it cannot be ticked can take two lines beside the box */
  .keep {
    text-align: start;
  }
  /* ------------------------------------------------------------ footer */
  .foot {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--af-space-3);
    min-width: 0;
  }
  .summary {
    flex: 1 1 var(--af-toolbar-field-w);
    margin: 0;
    min-width: 0;
    color: var(--af-text-2);
    font: var(--af-type-meta);
    text-wrap: pretty;
  }
  .summary.reason {
    color: var(--af-danger-text);
  }
  /* ------------------------------------------------------------ narrow */
  .nbody {
    display: grid;
    gap: var(--af-space-3);
  }
  .nbody .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--af-space-4) var(--af-space-3);
  }
  .dock {
    display: grid;
    grid-template-columns: var(--af-thumb-lg) minmax(0, 1fr);
    align-items: start;
    gap: var(--af-space-2) var(--af-space-4);
    width: 100%;
  }
  .dock af-frame {
    --af-frame-w: calc(var(--af-frame-scale-dock) * var(--_w) / var(--_l));
  }
  /* the tick boxes beside the preview: one under the other on one edge, the group itself in the middle */
  .side .checks {
    max-width: 100%;
    text-align: start;
  }
  .dock .opts {
    display: grid;
    gap: var(--af-space-2);
    min-width: 0;
  }
  .dock .help {
    max-width: none;
  }
  .nfoot {
    display: grid;
    gap: var(--af-space-3);
    width: 100%;
  }
  /* the sheet footer's pattern: two equal columns, bordered Abbrechen and the action */
  .nfoot .actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--af-space-3);
  }
  .nfoot .summary.reason {
    flex: none;
  }
`;
