import { css } from "lit";

/** The tray, wall row, edit bar and empty state styles of the wall view, after `wallViewStyles`. */
export const wallViewStylesRows = css`
  /* ---------------------------------------------------------------- tray (folds away in edit mode) */
  .tray-wrap {
    display: grid;
    grid-template-rows: 1fr;
    transition: grid-template-rows var(--af-dur-base) var(--af-ease-std);
  }
  .tray-wrap > .clip {
    min-height: 0;
    overflow: hidden;
  }
  .tray-wrap.folded {
    grid-template-rows: 0fr;
  }
  .tray-wrap af-wall-picker {
    transition: opacity var(--af-dur-fast) var(--af-ease-std);
  }
  .tray-wrap.folded af-wall-picker {
    opacity: 0;
  }
  /* a wall without frames: a calm statement bar in the tray's place, the same height as the tray, so the
     photo above keeps its size in every state; narrow wraps it to as many lines as it needs */
  .place-empty {
    display: flex;
    align-items: center;
    gap: var(--af-space-6);
    height: calc(var(--af-thumb-lg) + var(--af-space-2));
    padding: 0 var(--_inline);
    background: var(--af-surface-raised);
    border-top: var(--af-border);
  }
  .place-empty .say {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--af-space-1);
  }
  .place-empty .say strong {
    font: var(--af-type-ui-strong);
    color: var(--af-text);
  }
  .place-empty .say span {
    font: var(--af-type-body);
    color: var(--af-text-2);
    text-wrap: pretty;
  }
  .place-empty af-button {
    flex: none;
  }
  :host([size="narrow"]) .place-empty {
    height: auto;
    min-height: calc(var(--af-thumb-lg) + var(--af-space-2));
    padding-block: var(--af-space-3);
    flex-wrap: wrap;
    gap: var(--af-space-3) var(--af-space-6);
    padding-inline: var(--af-gutter);
  }
  :host([size="narrow"]) .place-empty .say {
    flex-basis: 100%;
  }
  /* ---------------------------------------------------------------- narrow frame row */
  .row-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--af-space-3);
    padding: var(--af-space-6) var(--af-gutter) var(--af-space-2);
  }
  /* heading and help mark run as one line of text: a heading that does not fit beside the button wraps to a second line (never cut),
     and the mark follows the last word (the tail holds both) instead of standing at the end of the box */
  .row-head h2 {
    margin: 0;
    min-width: 0;
    font: var(--af-type-subhead);
  }
  .row-head h2 .tail {
    white-space: nowrap;
  }
  .row-head af-button {
    flex: none;
  }
  .row {
    display: flex;
    gap: var(--af-space-4);
    /* the row ends the narrow wall: the same page end as every other screen. The row clips (it
       scrolls sideways), so its top keeps room for the selection and focus ring (2 px at 4 px). */
    padding: var(--af-space-2) var(--af-gutter) calc(var(--af-page-end) + var(--af-safe-bottom));
    overflow-x: auto;
    scroll-snap-type: x proximity;
    scroll-padding: 0 var(--af-gutter);
    scrollbar-width: none;
    overscroll-behavior-x: contain;
  }
  .row::-webkit-scrollbar {
    display: none;
  }
  .plain-wall .row {
    padding-bottom: var(--af-space-8);
  }
  /* the household's frames stand on the page ground under the statement, never on a grey band */
  .plain-wall {
    margin-top: var(--af-space-8);
  }
  :host([size="narrow"]) .plain-wall {
    margin: var(--af-space-6) 0 0;
  }
  .plain-wall .row-head {
    padding-top: var(--af-space-4);
  }
  /* the card is an af-thumb: the frame sits on the bottom of a box as tall as the row's tallest frame, so every drawing
     stands on one baseline and every name and status line sits at one fixed gap under its drawing */
  .card {
    flex: none;
    align-self: flex-start;
    width: var(--af-frame-mini);
    text-align: left;
    scroll-snap-align: start;
  }
  .card af-frame {
    pointer-events: none;
  }
  .card .frame-wrap {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    /* the tallest frame this row draws (set by the view), so no frame has more room above it than another needs */
    height: var(--_frame-box);
  }
  /* the press and the focus ring belong to the frame itself, not to the portrait box around a
     landscape frame */
  .card .frame-wrap > af-frame {
    transition: transform var(--af-dur-press) var(--af-ease-std);
  }
  .card:active .frame-wrap > af-frame {
    transform: scale(var(--af-press-scale));
  }
  .card af-frame-label {
    width: 100%;
  }
  /* ---------------------------------------------------------------- narrow edit bar */
  /* replaces the bottom navigation; it sticks to the bottom of the scroll area, so the dock bar
     (in flow below the content on narrow) stays above the hidden navigation and is never covered */
  .edit-bar {
    position: sticky;
    bottom: 0;
    z-index: var(--af-z-selection-bar);
    display: flex;
    align-items: center;
    gap: var(--af-space-2);
    min-height: calc(var(--af-space-16) + var(--af-safe-bottom));
    margin-top: auto;
    padding: 0 var(--af-space-3) var(--af-safe-bottom);
    background: var(--af-surface-raised);
    border-top: var(--af-border);
    animation: bar-in var(--af-dur-slow) var(--af-ease-out);
  }
  .edit-bar .grow {
    flex: 1;
    min-width: 0;
  }
  .edit-bar .save {
    padding: 0;
  }
  /* a shrunk help mark would lose half its touch target under Fertig */
  .edit-bar af-help {
    flex: none;
  }
  /* a phone: only with this spacing does a 320 px row hold the tools, the full help mark, the save mark and Fertig */
  @media (width < 480px) {
    .edit-bar {
      gap: var(--af-space-1);
      padding-inline: var(--af-space-2);
    }
  }
  /* "Nicht gespeichert" and "Erneut versuchen" never fit between the tools and Fertig on a phone: a failed save takes a line
     of its own above the tools (the help mark waits, so the tools and Fertig keep one line down to 320 px) */
  .edit-bar.failed {
    flex-wrap: wrap;
    min-height: 0;
    padding-block: var(--af-space-2) calc(var(--af-space-2) + var(--af-safe-bottom));
  }
  .edit-bar.failed .grow {
    order: -1;
    flex-basis: 100%;
  }
  /* the spacer sits on the first line, so Fertig pushes itself to the right edge of the second one */
  .edit-bar.failed > af-button {
    margin-inline-start: auto;
  }
  @keyframes bar-in {
    from {
      transform: translateY(100%);
    }
  }
  /* ---------------------------------------------------------------- empty states */
  /* one placement rule: the content column's left edge, 48 px under the bar */
  .empty-wrap {
    max-width: calc(var(--af-measure) + 2 * var(--_inline));
    padding: var(--af-space-12) var(--_inline);
  }
  /* the no wall pages own the whole body: the statement (and the row under it) is centred in the free area */
  .body:has(> .empty-wrap) {
    display: flex;
    flex-direction: column;
  }
  .body > .empty-wrap {
    flex: 1 0 auto;
    display: flex;
    flex-direction: column;
    justify-content: safe center;
  }
  .body > .empty-wrap > af-empty {
    min-height: 0;
  }
  /* the plain wall: the statement starts top left on the gutter, the household's frames follow right under it */
  .empty-wrap.wide {
    max-width: none;
  }
  .empty-wrap.top {
    justify-content: flex-start;
    padding-inline: 0;
  }
  /* headline, text, button and the frames row below share the gutter edge: the wrap adds no inline padding of its own */
  .empty-wrap.top af-empty {
    padding: var(--af-space-8) var(--af-gutter) 0;
  }
  .empty-wrap.top + .plain-wall,
  .empty-wrap.top .plain-wall {
    margin-top: 0;
  }
  :host([size="narrow"]) .empty-wrap.wide {
    padding-inline: 0;
  }
  :host([size="narrow"]) .empty-wrap.wide af-empty {
    padding-inline: var(--af-gutter);
  }
  :host([size="narrow"]) .empty-wrap {
    padding: var(--af-space-8) var(--af-gutter);
  }
  .names {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .names li {
    display: flex;
    align-items: center;
    gap: var(--af-space-2);
    min-height: var(--af-space-12);
    border-bottom: var(--af-border);
    font: var(--af-type-ui);
  }
  .names li:last-child {
    border-bottom: 0;
  }
  .names li span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .new-place {
    display: flex;
    flex-direction: column;
    gap: var(--af-space-5);
  }
  .new-place .areas-group {
    margin-top: calc(-1 * var(--af-space-3));
  }
  .new-place .areas {
    display: flex;
    flex-wrap: wrap;
    gap: var(--af-space-2);
  }
  .areas-group .floor {
    display: block;
    margin: var(--af-space-3) 0 var(--af-space-2);
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  .group-label {
    display: block;
    font: var(--af-type-ui-strong);
  }
  .group-hint {
    display: block;
    margin-bottom: var(--af-space-3);
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  @media (prefers-reduced-motion: reduce) {
    .edit-tools,
    .edit-bar {
      animation: fade-in var(--af-dur-fast) var(--af-ease-linear);
    }
    .tray-wrap {
      transition: none;
    }
  }
`;
