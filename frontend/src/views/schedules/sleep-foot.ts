/** The footer of the two sleep sheets: why the house refused on a row of its own, in sight, above the buttons. */
import { css, html, nothing, type TemplateResult } from "lit";

export function renderFoot(error: string, actions: TemplateResult): TemplateResult {
  return html`<div slot="footer" class="foot">${error ? html`<p class="error" role="alert">${error}</p>` : nothing}${actions}</div>`;
}

export const footStyles = css`
  .foot {
    flex: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--af-space-2);
  }
  .error {
    flex: 1 1 100%;
    margin: 0;
    font: var(--af-type-meta);
    color: var(--af-accent-text);
  }
  /* on a phone the buttons share the row in equal halves, as in every sheet (af-sheet) */
  @media (width < 600px) {
    .foot {
      gap: var(--af-space-3);
    }
    .foot af-button {
      flex: 1 1 calc((100% - var(--af-space-3)) / 2);
      min-width: fit-content;
    }
  }
`;
