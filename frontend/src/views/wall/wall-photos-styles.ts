import { css } from "lit";

/** The own photo editor: the photo with its crop box, measured line and free wall (see wall-photos). */
export const wallPhotosStyles = css`
  :host {
    display: contents;
  }
  /* the framed dialog leaves the inline inset to its content: the same as its title */
  .editor {
    display: flex;
    flex-direction: column;
    gap: var(--af-space-4);
    padding: 0 var(--af-space-6);
  }
  .help {
    margin: 0;
    font: var(--af-type-meta);
    color: var(--af-text-2);
    text-wrap: pretty;
  }
  .result {
    margin: 0;
    font: var(--af-type-ui);
  }
  .result.bad {
    color: var(--af-danger-text);
  }
  /* the photo: the whole original in the crop step, its 3 : 2 crop otherwise; at most 0.6 of a measure and 36 % of the screen
     tall, so the controls below stay in view */
  .board {
    position: relative;
    align-self: center;
    width: min(100%, calc(var(--af-measure) * 0.6 * var(--_ar)), calc(36vh * var(--_ar)));
    aspect-ratio: var(--_ar);
    overflow: hidden;
    border-radius: var(--af-radius-xs);
    background: var(--af-surface-sunken);
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .board img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    -webkit-user-drag: none;
  }
  .board img.cropped {
    inset: auto;
  }
  /* the crop and the free wall: an outlined box, the rest of the photo under the scrim */
  .box {
    position: absolute;
    outline: var(--af-rule-w) solid var(--af-wall-selected);
    box-shadow:
      0 0 0 calc(var(--af-rule-w) + var(--af-line-w)) var(--af-wall-selected-edge),
      0 0 0 calc(var(--af-measure) * 4) var(--af-scrim);
    cursor: move;
    touch-action: none;
  }
  .point {
    position: absolute;
    width: 0;
    height: 0;
  }
  svg.line {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }
  svg.line line {
    vector-effect: non-scaling-stroke;
  }
  svg.line .edge {
    stroke: var(--af-wall-selected-edge);
    stroke-width: calc(var(--af-rule-w) * 2 + var(--af-line-w) * 2);
  }
  svg.line .ink {
    stroke: var(--af-wall-selected);
    stroke-width: var(--af-rule-w);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--af-space-3);
  }
  .photo-actions {
    padding-top: var(--af-space-2);
    border-top: var(--af-border);
  }
`;
