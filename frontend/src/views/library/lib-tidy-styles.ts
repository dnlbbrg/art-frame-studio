import { css } from "lit";

/** The styles of the tidy sheet (lib-tidy-layer), after the shared duplicate group styles. */
export const tidySheetStyles = css`
  /* the sheet's own body is inset once: this one adds no padding, so the text stands on the heading's edge */
  .body {
    display: flex;
    flex-direction: column;
    gap: var(--af-space-8);
  }
  .lead,
  .plain,
  .detail {
    margin: 0;
    font: var(--af-type-body);
    color: var(--af-text-2);
  }
  h3 {
    margin: 0 0 var(--af-space-1);
    font: var(--af-type-subhead);
    color: var(--af-text);
  }
  .section p {
    margin: 0 0 var(--af-space-2);
    font: var(--af-type-body);
  }
  .titles {
    display: flex;
    flex-direction: column;
    gap: var(--af-space-1);
    margin: var(--af-space-2) 0;
    padding: 0;
    list-style: none;
  }
  .titles li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--af-space-1);
    font: var(--af-type-body);
    color: var(--af-text);
  }
  .titles .before {
    color: var(--af-text-2);
  }
  .titles af-icon {
    flex: none;
    color: var(--af-text-3);
  }
`;
