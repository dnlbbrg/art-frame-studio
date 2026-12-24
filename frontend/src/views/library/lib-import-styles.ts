import { css } from "lit";

/** The styles of the import dialog (lib-import). */
export const importStyles = css`
  :host {
    display: contents;
  }
  .crumbs {
    position: sticky;
    top: 0;
    z-index: var(--af-z-local-2);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--af-space-1);
    padding: var(--af-space-2) var(--af-space-6);
    background: var(--af-surface-raised);
    font: var(--af-type-meta);
    color: var(--af-text-2);
  }
  .crumbs .here {
    color: var(--af-text);
    font-weight: var(--af-weight-strong);
  }
  .crumbs .sep {
    color: var(--af-text-3);
  }
  .crumbs .all {
    margin-left: auto;
  }
  .pane {
    padding: var(--af-space-2) var(--af-space-6) var(--af-space-6);
    animation: pane-in var(--af-dur-base) var(--af-ease-out) both;
  }
  @keyframes pane-in {
    from {
      opacity: 0;
      transform: translateY(var(--af-space-1));
    }
  }
  /* the action stands under the sentence, past the error's marker and its gap, like the retry of an inline error */
  .other {
    margin: 0 0 var(--af-space-3) calc(var(--af-mark) + var(--af-space-3));
  }
  .glyph {
    display: grid;
    place-items: center;
    width: var(--af-thumb-xs);
    height: var(--af-thumb-xs);
    flex: none;
    overflow: hidden;
    border-radius: var(--af-radius-xs);
    background: var(--af-surface-sunken);
    color: var(--af-text-2);
  }
  .glyph img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  af-list-item[disabled] {
    color: var(--af-text-3);
  }
  /* a folder row hangs by its inset: its picture and words start on the sheet's content edge */
  .pane > af-list-item {
    margin-inline: calc(-1 * var(--af-row-inset));
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: var(--af-space-3) var(--af-space-2);
    margin-top: var(--af-space-2);
  }
  /* af-thumb is the tile: neutral focus, press, check and selected ring come with it */
  af-thumb {
    min-width: 0;
    --af-check-size: var(--af-space-5);
  }
  af-thumb img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  /* two lines like the library grid; a longer title ends on its last whole word plus an ellipsis (fitTitles) */
  .cap {
    display: block;
    height: 2lh;
    font: var(--af-type-picture);
    overflow: hidden;
    overflow-wrap: normal;
    hyphens: auto;
    hyphenate-limit-chars: 14 4 4; /* a shorter word moves to the next line whole */
  }
  .target {
    display: flex;
    align-items: center;
    gap: var(--af-space-2);
    margin-right: auto;
    font: var(--af-type-meta);
    color: var(--af-text-2);
  }
  .pick-hint {
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  :host([narrow]) .grid,
  .narrow .grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  @media (width < 600px) {
    .target,
    .pick-hint {
      flex: 1 1 100%;
    }
    .confirm {
      display: flex;
      width: 100%;
    }
    .grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .crumbs,
    .pane {
      padding-left: var(--af-space-4);
      padding-right: var(--af-space-4);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .pane {
      animation: none;
    }
  }
`;
