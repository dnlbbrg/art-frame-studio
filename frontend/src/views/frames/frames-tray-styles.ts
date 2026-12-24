/** Styles of the library tray on the Rahmen page (side panel and strip). */
import { css } from "lit";

export const trayStyles = css`
  :host {
    display: block;
    min-width: 0;
  }
  /* beside the board: in view while the frame list scrolls; --_avail (measured) keeps it inside the page */
  :host([layout="side"]) {
    position: sticky;
    top: var(--af-space-6);
  }
  .panel {
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--af-surface-raised);
    border: var(--af-border);
    border-radius: var(--af-radius-md);
  }
  :host([layout="side"]) .panel {
    max-height: max(var(--af-popover-max), var(--_avail, var(--af-stage-min-h)));
  }
  .panel[data-drop="over"] {
    outline: var(--af-border-drop);
    outline-offset: calc(-1 * var(--af-rule-w));
  }
  .head {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--af-space-1);
    padding: var(--af-card-pad) var(--af-card-pad) 0;
  }
  .title-row {
    display: flex;
    align-items: center;
    gap: var(--af-space-3);
    min-height: var(--af-control-h-sm);
  }
  h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font: var(--af-type-section);
  }
  .hint {
    margin: 0;
    font: var(--af-type-meta);
    color: var(--af-text-2);
    text-wrap: pretty;
  }
  .hint.warning {
    color: var(--af-warning-text);
  }
  .tools {
    display: flex;
    align-items: center;
    min-height: var(--af-field-h);
    margin-top: var(--af-space-2);
  }
  .tools > * {
    flex: 1;
    min-width: 0;
  }
  /* the pictures: their own scroll beside the board, one sideways row under it */
  .body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--af-space-4) var(--af-card-pad) var(--af-card-pad);
    scrollbar-width: thin;
  }
  .grid {
    display: grid;
    /* two pictures a row in the side column (three from about 420 px), each large enough to judge */
    grid-template-columns: repeat(auto-fill, minmax(var(--af-frame-mini), 1fr));
    gap: var(--af-space-4) var(--af-space-3);
    align-items: start;
  }
  :host([layout="strip"]) .body {
    overflow: auto hidden;
    scroll-snap-type: x proximity;
    scroll-padding-inline: var(--af-card-pad);
  }
  :host([layout="strip"]) .grid {
    grid-template-columns: none;
    grid-auto-flow: column;
    grid-auto-columns: var(--af-frame-mini);
  }
  :host([layout="strip"]) .cell {
    scroll-snap-align: start;
  }
  .cell {
    position: relative;
    min-width: 0;
    --_ratio: 1 / 1;
  }
  .tile {
    cursor: grab;
    touch-action: manipulation;
    /* a finger holds a picture to lift it: no text selection and no system image menu under that hold */
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  /* the enlarge control: a small round scrim on the picture's top right, a 44 px hit area (af-icon-button) */
  .enlarge {
    position: absolute;
    top: var(--af-space-1);
    right: var(--af-space-1);
    --af-icon-button-radius: var(--af-radius-round);
    opacity: 0;
    transition: opacity var(--af-dur-state) var(--af-ease-state);
  }
  .cell:hover .enlarge,
  .cell:focus-within .enlarge {
    opacity: 1;
  }
  @media (hover: none) {
    .enlarge {
      opacity: 1;
    }
  }
  .tile[disabled] {
    cursor: not-allowed;
  }
  .line {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font: var(--af-type-meta);
    color: var(--af-text-3);
  }
  .line.titled {
    font: var(--af-type-ui-strong);
    color: var(--af-text);
  }
  /* the frame a picture is on now: bottom start of the picture, as on a library tile (4.20.1) */
  .on {
    position: absolute;
    inset: 0 0 auto;
    aspect-ratio: var(--_ratio);
    display: flex;
    align-items: flex-end;
    padding: var(--af-space-1);
    pointer-events: none;
  }
  .mark {
    display: inline-flex;
    align-items: center;
    gap: var(--af-space-1);
    height: var(--af-chip-height);
    max-width: 100%;
    padding: 0 calc(var(--af-space-1) + var(--af-space-0));
    border-radius: var(--af-radius-xs);
    background: var(--af-on-image-scrim);
    color: var(--af-on-image);
    font: var(--af-type-caption);
    line-height: var(--af-chip-height);
    white-space: nowrap;
    overflow: hidden;
  }
  /* the name gives way, the miniature and the count of further frames stay */
  .mark .who {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .mark af-frame {
    flex: none;
  }
  .sk {
    display: grid;
    gap: var(--af-space-2);
  }
  .sk af-skeleton:first-child {
    --af-skeleton-ratio: var(--_ratio);
    --af-skeleton-h: auto;
  }
  .sentinel {
    width: var(--af-line-w);
    height: var(--af-line-w);
  }
  .state {
    padding: var(--af-space-4) var(--af-card-pad) var(--af-card-pad);
  }
  .upload {
    margin-top: var(--af-space-3);
  }
`;
