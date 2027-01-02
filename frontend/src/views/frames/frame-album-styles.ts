import { css } from "lit";

/** The strip of the pictures on a frame: thumbs, their marks and menus, and the notices under it. */
export const albumStyles = css`
  :host {
    display: block;
  }
  /* beside the heading where both fit on one line, else under it */
  .sec-head {
    flex-wrap: wrap;
    row-gap: var(--af-space-1);
  }
  .count {
    font: var(--af-type-meta);
    color: var(--af-text-2);
    font-variant-numeric: tabular-nums;
  }
  .count .almost,
  .count .full {
    color: var(--af-warning-text);
  }
  /* the album as its capacity: five columns across the section, only the stored pictures, free places are said in the count, never drawn */
  .strip {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: var(--af-space-4) var(--af-space-3);
  }
  .item {
    position: relative;
    min-width: 0;
  }
  .item af-tooltip {
    display: block;
  }
  /* the picture's menu, a sibling of its link, on a hover or a focus on the item; without a hover the picture itself opens it */
  .item .whole {
    display: block;
  }
  .whole .cell {
    cursor: pointer;
  }
  .more {
    position: absolute;
    top: var(--af-space-1);
    right: var(--af-space-1);
    opacity: 0;
    transition: opacity var(--af-dur-fast) var(--af-ease-out);
  }
  .item:hover .more,
  .item:focus-within .more,
  .more[open] {
    opacity: 1;
  }
  .cell {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--af-space-2);
    min-width: 0;
    outline-offset: var(--af-focus-offset);
  }
  /* a picture with a copy in the library opens it: a link with the pointer */
  a.cell {
    color: inherit;
    text-decoration: none;
    cursor: pointer;
  }
  /* the copy is in the trash, or the frame lets go of the picture at its next wake: dimmed, with its mark */
  .cell.trashed af-image,
  .cell.pending af-image {
    opacity: var(--af-trashed-opacity);
  }
  .mark {
    position: absolute;
    top: var(--af-space-1);
    left: var(--af-space-1);
    display: grid;
    place-items: center;
    padding: var(--af-space-0);
    border-radius: var(--af-radius-xs);
    background: var(--af-surface-raised);
    color: var(--af-text-2);
  }
  /* kept on the frame: always there, in the corner no other mark and no menu uses */
  .pin {
    top: auto;
    bottom: var(--af-space-1);
    color: var(--af-text);
  }
  .thumb {
    position: relative;
    aspect-ratio: 3 / 4;
    background: var(--af-surface-sunken);
    border-radius: var(--af-radius-xs);
    overflow: hidden;
    box-shadow: var(--af-shadow-thumb);
    transition: transform var(--af-dur-fast) var(--af-ease-std);
  }
  /* the picture mask of every picture in the panel (af-thumb): one state layer over the thumb, the hover cue of a picture */
  a.cell::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: var(--af-radius-xs);
    background: var(--af-layer-hover);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--af-dur-state) var(--af-ease-state);
  }
  @media (hover: hover) {
    a.cell:hover::after {
      opacity: 1;
    }
  }
  .cell:active .thumb {
    transform: scale(var(--af-press-scale));
  }
  /* The proxy turns each thumb as the frame hangs, so a landscape frame shows landscape tiles. */
  /* a landscape tile is only three quarters as tall as it is wide: fewer columns before the height, which is the
     touch target of the picture's menu, falls under the minimum */
  :host([orientation="landscape"]) .strip {
    grid-template-columns: repeat(auto-fill, minmax(max(calc(var(--af-target-min) * 4 / 3), calc((100% - 4 * var(--af-space-3)) / 5)), 1fr));
  }
  :host([orientation="landscape"]) .thumb {
    aspect-ratio: 4 / 3;
  }
  .thumb af-image {
    width: 100%;
    height: 100%;
  }
  /* the shown picture's rule and the focus on a picture are neutral, never the red ink */
  .cell:focus-visible {
    outline: none;
  }
  .cell:focus-visible .thumb {
    box-shadow: var(--af-picture-focus-ring);
  }
  .cell.on .thumb::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: var(--af-sweep-w);
    background: var(--af-picture-select);
    transform-origin: left center;
    animation: draw var(--af-dur-slow) var(--af-ease-out) both;
  }
  @keyframes draw {
    from {
      transform: scaleX(0);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .cell.on .thumb::after {
      animation: none;
    }
  }
  /* the section rhythm: the blocks after the strip follow at the flow gap */
  af-notice,
  af-inline-error,
  af-skeleton-gate {
    margin-top: var(--af-info-flow);
  }
  :is(af-notice, af-inline-error) {
    padding-block: 0;
  }
  .sec-head + * {
    margin-top: 0;
  }
  af-confirm af-progress-line {
    display: block;
    margin-top: var(--af-space-4);
  }
`;
