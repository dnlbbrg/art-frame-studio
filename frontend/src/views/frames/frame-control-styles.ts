/** The frame detail's control bar: pick, edit, step and more. A floating bar beside the picture, a bar on the page ground on a phone. */
import { css } from "lit";

export const frameControlStyles = css`
  .control-dock {
    display: flex;
    justify-content: center;
  }
  .control {
    display: flex;
    align-items: center;
    gap: var(--af-space-1);
    max-width: 100%;
    padding: var(--af-space-1);
    background: var(--af-surface-raised);
    border-radius: var(--af-radius-md);
    box-shadow: var(--af-shadow-float);
  }
  .control .sep {
    flex: none;
    width: var(--af-line-w);
    height: var(--af-icon-lg);
    margin: 0 var(--af-space-1);
    background: var(--af-line);
  }
  /* the help mark keeps the bar's gap on its far side too, so the "…" fill never touches it */
  .control af-help {
    margin-inline-end: var(--af-space-1);
  }
  /* the position, when the frame's album gives one (Gen 1 frames without a list have none: the
     chevrons then sit together, no hole between them) */
  .pos.pending {
    visibility: hidden;
  }
  .pos {
    min-width: var(--af-counter-w);
    padding: 0 var(--af-space-1);
    text-align: center;
    font: var(--af-type-ui);
    color: var(--af-text-2);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  /* the bar pinned to the bottom covers the page's scroll end: a key focus stops above it */
  .one {
    --af-scroll-clear-bottom: calc(var(--af-target-min) + var(--af-space-4) + var(--af-safe-bottom));
  }
  /* a phone: the control is a bar on the page ground, full width with a hairline on top. Pinned to
     the bottom it is chrome the page scrolls under, never a floating card half over the job ticket */
  .one .control-dock {
    position: sticky;
    bottom: 0;
    z-index: var(--af-z-sticky);
    margin-top: var(--af-space-4);
    padding: var(--af-space-2) var(--fr-inline) calc(var(--af-space-2) + var(--af-safe-bottom));
    background: var(--af-surface-ground);
    box-shadow: 0 calc(-1 * var(--af-line-w)) 0 var(--af-line);
  }
  /* the delivery card floats in the strip under the pinned bar: page ground there too, no page running on below the bar */
  .one .control-dock::after {
    content: "";
    position: absolute;
    inset: 100% 0 auto;
    height: var(--af-dock-h, 0px);
    background: inherit;
  }
  /* scrolled past, the bar lies in the page and what follows it lies on that ground, never under it */
  .one .control-dock ~ * {
    position: relative;
    z-index: var(--af-z-sticky);
  }
  /* sticky makes a stacking context: while the menu sheet is open the bar rises above the dock */
  .one .control-dock:focus-within {
    z-index: var(--af-z-sheet);
  }
  /* on a phone the bar is tight: no gaps, so the position fits between the stepping buttons */
  .one .control {
    width: 100%;
    gap: 0;
    padding: 0;
    background: none;
    box-shadow: none;
  }
  /* the labels never shrink: a button that cannot say its word turns icon only (see COMPACT) */
  .one .control :is(.pick, .edit) {
    flex: none;
  }
  /* two labelled buttons (a docked settings panel keeps this column wide enough for both words) keep the bar's
     gap, which the tight phone bar sets to nothing */
  .one .control .pick + af-button.edit {
    margin-inline-start: var(--af-space-2);
  }
  /* the icon buttons carry their own padding: the hairlines need no margin of their own on a phone */
  .one .control .sep {
    margin: 0;
  }
  /* the position is the fact: it keeps its full width, the gap around it absorbs the rest */
  .one .pos {
    flex: 1 0 auto;
    min-width: max-content;
    padding: 0;
  }
  /* no position (a Gen 1 frame without its list): the chevrons sit together at the end */
  .one .control:not(:has(.pos)) :is(.pick, .edit) + .sep {
    margin-left: auto;
  }
`;
