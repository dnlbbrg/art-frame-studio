import { css } from "lit";

/** The styles of the library grid (lib-grid) (part 1 of 2, in cascade order). */
export const libGridStyles = css`
  :host {
    display: block;
    position: relative;
  }
  .surface {
    position: relative;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  .grid {
    padding-top: var(--top-pad);
    padding-bottom: var(--bottom-pad);
  }
  /* justified rows: a flex line per row, explicit cell widths from the row model */
  .row {
    display: flex;
    gap: var(--gap);
    margin-bottom: var(--row-gap);
  }
  .row:last-child {
    margin-bottom: 0;
  }
  .cell {
    position: relative;
    flex: none;
    min-width: 0;
    outline: none;
  }
  .cell.fresh {
    animation: tile-in var(--af-dur-slow) var(--af-ease-out) both;
  }
  @keyframes tile-in {
    from {
      opacity: 0;
      transform: translateY(calc(-1 * var(--af-shift-sibling))) scale(var(--af-press-scale));
    }
  }
  /* the picture band: the tile (af-thumb) and everything drawn on it */
  .pic {
    position: relative;
  }
  /* af-thumb brings the neutral focus, hover and press layers, the check and the selected ring: next to a
     picture they are never the red ink (Look v3) and nothing grey sits behind a chosen picture */
  .tile {
    width: 100%;
  }
  .art {
    position: absolute;
    inset: 0;
  }
  .art img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
    transition: opacity var(--af-dur-image) var(--af-ease-std);
    -webkit-user-drag: none;
  }
  .art img.loaded {
    opacity: 1;
  }
  /* a fresh arrival flashes a ring once */
  .cell.pulse .pic::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: var(--af-z-local-2);
    border: var(--af-border-select);
    border-radius: var(--af-radius-xs);
    animation: ring calc(2 * var(--af-dur-sweep)) var(--af-ease-out) both;
    pointer-events: none;
  }
  @keyframes ring {
    0%,
    70% {
      opacity: 1;
    }
    100% {
      opacity: 0;
    }
  }
  /* The tile's overlay contract: one corner per meaning, so nothing ever stacks.
     Top start: the selection check (af-thumb) or, on hover and focus, the labelled send action; top end: the
     "…" menu, restore in the trash, cancel on an upload; bottom start: words about the picture (the crop hint
     over the frame chip); bottom end: the lock. The two rows are flex lines, so their parts share no pixel. A tile too
     narrow for its words and the lock side by side drops the lock under them: a day count is never cut short. */
  .foot {
    position: absolute;
    z-index: var(--af-z-local-3);
    left: var(--af-space-2);
    right: var(--af-space-2);
    bottom: var(--af-space-2);
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--af-space-1) var(--af-space-2);
    pointer-events: none;
  }
  .foot .words {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--af-space-1);
    min-width: 0;
  }
  .chip {
    display: inline-flex;
    align-items: center;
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
    text-overflow: ellipsis;
    pointer-events: none;
  }
  /* the crop sentence wraps on a tile too narrow for it, as the frame chip does: it is never cut at the tile edge */
  .chip.cropped {
    height: auto;
    min-height: var(--af-chip-height);
    white-space: normal;
    hyphens: auto;
  }
  .chip.warn {
    background: var(--af-warning);
    color: var(--af-text-on-warning);
  }
  /* a frame's name wraps into a second line on a tile too narrow for one, and the lock drops under the chips instead
     of squeezing the name; a word wider than the tile breaks. A longer name ends in an ellipsis there, so the badge
     stays clear of the tile's buttons; its title says it whole */
  .chip.frame {
    gap: var(--af-space-1);
    height: auto;
    min-height: var(--af-chip-height);
    font: var(--af-type-caption);
    white-space: normal;
  }
  .chip.frame .name {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    min-width: 0;
    overflow: hidden;
    overflow-wrap: anywhere;
    hyphens: auto;
  }
  .chip.frame af-frame {
    flex: none;
    --af-icon-px: var(--af-icon-xs);
  }
  /* the lock explains itself in its tooltip: it takes the pointer, a click on it still opens the picture */
  .foot af-tooltip {
    flex: none;
    margin-left: auto;
    pointer-events: auto;
  }
  .foot af-tooltip + af-tooltip {
    margin-left: 0;
  }
  .chip.lock {
    width: var(--af-chip-height);
    padding: 0;
    justify-content: center;
    --af-icon-px: var(--af-icon-xs);
  }
  /* the top row: the send action at its start, the menu (or restore) at its end. It stays in the last pointed or
     focused tile and shows while that tile is under the pointer or holds the focus; a touch screen and the trash
     show it always. Only opacity: a menu opened from it lives in the top layer and keeps its own look. */
  .actions {
    position: absolute;
    z-index: var(--af-z-local-4);
    left: var(--af-space-2);
    right: var(--af-space-2);
    top: var(--af-space-2);
    display: flex;
    align-items: center;
    gap: var(--af-space-1);
    pointer-events: none;
    transition: opacity var(--af-dur-fast) var(--af-ease-out);
  }
  .actions:not(.always) {
    opacity: 0;
  }
  .cell:hover .actions,
  .cell:focus-within .actions {
    opacity: 1;
  }
  .actions > * {
    pointer-events: auto;
  }
  .actions .send,
  .actions .send-mid,
  .actions .send-mid af-button {
    min-width: 0;
  }
  /* words are never cut. Fallback order: the whole words ("An Büro senden"), then the short "Senden" whose
     tooltip names the frame (with its icon, else without), then the icon alone on a tile too small for "Senden"
     next to the menu (below about 116 px, 124 px on the phone); the menu always names it first */
  .actions .send.cut,
  .actions .send-mid,
  .actions .send-short {
    display: none;
  }
  .actions .send.cut + .send-mid {
    display: inline-flex;
  }
  /* the short step is for tight tiles: it keeps the inset of the chips on the picture, so "Senden" fits next to
     the menu on the phone's three column grid */
  .actions .send-mid af-button {
    --af-button-pad-x: calc(var(--af-space-1) + var(--af-space-0));
  }
  .actions .send.cut + .send-mid.cut {
    display: none;
  }
  .actions .send-mid.cut + .send-short {
    display: inline-flex;
  }
  .actions .end {
    flex: none;
    margin-left: auto;
  }
  /* a protected copy shows its editor beside the menu, so the lock never reads as "not editable" */
  .actions .edit {
    flex: none;
    margin-left: auto;
  }
  .actions .edit + .end {
    margin-left: 0;
  }
  .cell.tight .actions > [class*="send"] {
    display: none;
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }
  .art.flat,
  .art.pending {
    background: var(--af-pressed);
    overflow: hidden;
  }
  .art.pending::before {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: 40%;
    background: linear-gradient(90deg, transparent, var(--af-surface-sunken), transparent);
    animation: pending-band var(--af-dur-shimmer) var(--af-ease-linear) infinite;
  }
  @keyframes pending-band {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(250%);
    }
  }
  .caption {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--af-space-2);
    height: var(--caption-h);
    padding-top: var(--af-space-2);
    box-sizing: border-box;
  }
  /* picture titles wrap to two lines like the Frames tray; words break at syllables (the shell sets lang).
     A longer title ends on its last whole word plus an ellipsis (fitTitles), never cut inside one. */
  .caption .name {
    flex: 1 1 auto;
    min-width: 0;
    font: var(--af-type-picture);
    max-height: 2lh;
    overflow: hidden;
    overflow-wrap: normal;
    hyphens: auto;
    hyphenate-limit-chars: 14 4 4; /* a shorter word moves to the next line whole */
  }
`;
