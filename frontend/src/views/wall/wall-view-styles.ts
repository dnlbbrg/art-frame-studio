import { css } from "lit";

/** The styles of the wall view (`af-view-wall`). */
export const wallViewStyles = css`
  :host {
    display: block;
    min-width: 0;
    /* the content column's edge (OWN2): bar and tray line up with every other view, the stage
       between them is the one documented full-bleed exception */
    --_inline: var(--af-edge);
  }
  /* wide and medium: the wall runs under the shell's dock padding and keeps the dock clear itself
     (the dock floats above the tray, see syncDockLift, and the stage ends above the dock bar, see
     measureDock), so the stage never resizes when the dock opens or closes */
  :host(:not([size="narrow"])) {
    margin-bottom: calc(-1 * var(--af-dock-h, 0px));
  }
  .page {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr) auto;
    height: 100%;
    min-height: 0;
  }
  .page > .bar {
    grid-row: 1;
  }
  .page > .stage-area,
  .page > .body {
    grid-row: 2;
  }
  .page > .tray-wrap,
  .page > .place-empty {
    grid-row: 3;
  }
  .body {
    min-height: 0;
    overflow-y: auto;
  }
  /* the shell sets display on its view slot, so the page (not the host) is the flex column */
  :host([size="narrow"]) .page {
    display: flex;
    flex-direction: column;
    height: auto;
    min-height: var(--_fill, 0px);
  }
  /* ---------------------------------------------------------------- place bar */
  .bar {
    position: relative;
    z-index: var(--af-z-wall-ui);
    display: flex;
    align-items: stretch;
    gap: var(--af-space-4);
    min-height: var(--af-toolbar-h);
    padding: 0 var(--_inline);
    background: var(--af-surface-ground);
    border-bottom: var(--af-border);
  }
  :host([size="narrow"]) .bar {
    position: sticky;
    top: 0;
    min-height: var(--af-space-12);
    padding: 0 var(--_inline);
    gap: var(--af-space-1);
  }
  :host([size="narrow"]) .places > af-help:last-child {
    margin-inline-end: var(--af-help-hang);
  }
  .places {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: stretch;
    margin-bottom: calc(-1 * var(--af-line-w));
  }
  af-wall-tabs {
    min-width: 0;
    max-width: 100%;
  }
  /* the first tab's word and the last help icon's glyph meet the page edges, not their hit boxes */
  .places > af-wall-tabs:first-child {
    margin-inline-start: var(--af-tab-hang);
    /* the hang is a negative margin: the strip may be as wide as the row plus it, or its last word is cut a few px short of the row's end */
    max-width: calc(100% - var(--af-tab-hang));
  }
  .tools > af-help:last-child {
    margin-inline-end: var(--af-help-hang);
  }
  .places > af-help {
    flex: none;
    align-self: center;
  }
  .add-place {
    flex: none;
    align-self: center;
  }
  /* narrow: "+" stays pinned at the right end, outside the scroller, behind its own hairline; the
     tabs scroll and fade out before it instead of crowding a clipped tab */
  .add-place.pinned {
    display: inline-flex;
    align-items: center;
  }
  af-wall-tabs + .add-place.pinned {
    height: var(--af-control-h-sm);
    margin-left: var(--af-space-1);
    padding-left: var(--af-space-1);
    border-left: var(--af-border);
  }
  .tools,
  .edit-tools {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--af-space-2);
  }
  /* the edit row gives way first: it shrinks 8 times as fast as the tabs, and the only part of it that can shrink is the wall
     width label, so the label collapses before a tab loses room */
  .edit-tools {
    flex: 1 8 auto;
    justify-content: flex-end;
    animation: tools-in var(--af-dur-base) var(--af-ease-out);
  }
  .edit-tools > * {
    flex: none;
  }
  /* the wall width label is the one part that gives way when the tabs and the tools meet (a medium window, four
     walls): it ends in an ellipsis, so the tools never run over the tabs */
  .edit-tools > .scale {
    flex: 0 1 auto;
    min-width: 0;
  }
  .scale-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .scale {
    display: flex;
    align-items: center;
    gap: var(--af-space-2);
    font: var(--af-type-meta);
    color: var(--af-text-2);
  }
  .scale af-field {
    flex: none;
  }
  /* a phone keeps the whole label: where it does not fit beside the stepper, the stepper goes on the next line */
  :host([size="narrow"]) .scale {
    flex-wrap: wrap;
    padding: 0 var(--af-gutter) var(--af-space-3);
  }
  :host([size="narrow"]) .scale-label {
    white-space: normal;
  }
  /* edit mode: the tabs keep their own width and the edit row takes the rest */
  .bar.editing .places {
    flex: 0 1 auto;
  }
  @keyframes tools-in {
    from {
      opacity: 0;
      transform: translateY(calc(-1 * var(--af-space-2)));
    }
  }
  /* the save status has its own slot, as wide as its longest word: the buttons beside it stay where they are while it comes
     and goes. The way out of a failed save (the reason and "Erneut versuchen") stands in the hint band under the row, not here */
  .save-slot {
    flex: none;
    display: flex;
    justify-content: flex-end;
    width: var(--af-save-slot-w);
  }
  .save-slot .save {
    gap: var(--af-space-1);
    padding: 0;
  }
  .save {
    display: inline-flex;
    align-items: center;
    gap: var(--af-space-2);
    min-width: 0;
    padding: 0 var(--af-space-2);
    font: var(--af-type-meta);
    color: var(--af-text-2);
    white-space: nowrap;
  }
  .save .swatch {
    flex: none;
    width: var(--af-mark);
    height: var(--af-mark);
    background: var(--af-success);
    transition: background-color var(--af-dur-base) var(--af-ease-std);
  }
  .save.saving .swatch {
    background: var(--af-sending);
  }
  .save.error {
    color: var(--af-danger-text);
  }
  .save.error .swatch {
    background: var(--af-danger);
  }
  .save af-button {
    --af-link-color: inherit;
  }
  /* ---------------------------------------------------------------- stage */
  .stage-area {
    position: relative;
    min-height: 0;
    padding: var(--af-space-6) var(--_inline);
    background: var(--af-surface-ground);
    transition: padding-bottom var(--af-dur-base) var(--af-ease-std);
  }
  .swap {
    position: relative;
    height: 100%;
    min-height: 0;
  }
  .swap af-wall-stage.ghost {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  :host([size="narrow"]) .stage-area {
    padding: 0;
  }
  /* each stage is its own stack, so the old place (later in the DOM) covers every layer of the new one */
  .swap af-wall-stage {
    height: 100%;
    isolation: isolate;
  }
  /* narrow: the stage strip (old and new place side by side while sliding) stays inside the screen */
  :host([size="narrow"]) .swap {
    touch-action: pan-y;
    overflow-x: clip;
  }
  :host([size="narrow"]) .swap af-wall-stage {
    height: auto;
    --stage-radius: 0;
  }
  /* the wall photo notice: the photo above, the notice under it (the medium band above it, see below) */
  .stage-area:has(> .photo-note, > .stage-hint.band) {
    display: flex;
    flex-direction: column;
  }
  .stage-area:has(> .photo-note, > .stage-hint.band) > .swap {
    flex: 1 1 0;
  }
  /* narrow: the stage is as tall as its photo (height auto), so it takes no share of the column */
  :host([size="narrow"]) .stage-area:has(> .photo-note) > .swap {
    flex: none;
  }
  .photo-note {
    flex: none;
  }
  :host([size="narrow"]) .photo-note {
    padding-inline: var(--af-gutter);
  }
  .corner {
    position: absolute;
    left: calc(var(--_inline) + var(--af-space-3));
    bottom: calc(var(--af-space-6) + var(--af-space-3));
    z-index: var(--af-z-wall-ui);
  }
  :host([size="narrow"]) .corner {
    left: var(--af-space-3);
    bottom: var(--af-space-3);
  }
  /* edit mode: how to use the canvas, centred above the stage on wide and medium.
     The band is 48 px tall, so the whole hint stays on one line at every desktop width; each
     sentence is one unbreakable piece, so a tight medium width wraps between sentences, never drops one */
  .hint {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--af-space-1);
    margin: 0;
    font: var(--af-type-meta);
    color: var(--af-text-2);
    animation: fade-in var(--af-dur-base) var(--af-ease-std) backwards;
    animation-delay: var(--af-dur-fast);
  }
  .hint > span {
    white-space: nowrap;
  }
  /* a failed save takes the hint band: what went wrong, then the way out */
  .hint.failed {
    align-items: baseline;
    color: var(--af-danger-text);
    column-gap: var(--af-space-2);
  }
  .hint.failed af-button {
    --af-link-color: inherit;
  }
  .stage-area:has(> .stage-hint) {
    padding-top: var(--af-space-12);
  }
  .stage-hint {
    position: absolute;
    top: 0;
    left: var(--_inline);
    right: var(--_inline);
    height: var(--af-space-12);
    align-content: center;
    justify-content: center;
    text-align: center;
  }
  /* medium: the hint and the wall width share the band. It stands in the column and grows with its lines; where the hint
     would get less than seven 48px steps beside the control, the control goes under it */
  .stage-area:has(> .stage-hint.band) {
    padding-top: 0;
  }
  .stage-hint.band {
    position: static;
    flex: none;
    height: auto;
    min-height: var(--af-space-12);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--af-space-1) var(--af-space-4);
    padding-block: var(--af-space-1);
  }
  .band > * {
    min-width: 0;
  }
  .band > .hint {
    flex: 1 1 calc(7 * var(--af-space-12));
    justify-content: center;
  }
  .band > .scale {
    flex: none;
  }
  /* narrow: a short line just above the edit bar */
  :host([size="narrow"]) .hint {
    display: block;
    flex: none;
    padding: var(--af-space-3) var(--af-gutter);
    white-space: normal;
    text-align: left;
  }
  /* narrow edit mode: the page is exactly the screen and the stage takes all of it between the
     place bar and the hint, so there is room to drag and scale (the stage window follows its box) */
  :host([size="narrow"]) .page.editing {
    height: var(--_fill, auto);
  }
  :host([size="narrow"]) .page.editing .stage-area {
    flex: 1 1 0;
    overflow: hidden;
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }
`;
