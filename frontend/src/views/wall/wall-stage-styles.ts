import { css } from "lit";

/** The styles of the wall stage (`af-wall-stage`). */
export const wallStageStyles = css`
  :host {
    display: block;
    min-width: 0;
    min-height: 0;
  }
  .fit {
    position: relative;
    container-type: size;
    display: grid;
    place-items: center;
    width: 100%;
    user-select: none;
    -webkit-user-select: none;
    touch-action: pan-y;
  }
  :host([fill]) .fit {
    height: 100%;
  }
  :host(:not([fill])) .fit {
    aspect-ratio: var(--aspect);
  }
  .viewport {
    position: relative;
    aspect-ratio: var(--aspect);
    border-radius: var(--stage-radius, var(--af-radius-md));
    background: var(--stage-plain, var(--af-surface-sunken));
  }
  :host([fill]) .viewport {
    width: min(100cqw, 100cqh * var(--aspect));
  }
  :host(:not([fill])) .viewport {
    width: 100%;
  }
  .viewport:not(.edit) {
    overflow: hidden;
  }
  .photo {
    position: absolute;
  }
  .bg {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: inherit;
    background: var(--stage-plain, var(--af-surface-sunken));
  }
  .viewport .bg {
    border-radius: var(--stage-radius, var(--af-radius-md));
  }
  .bg img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
    transition: opacity var(--af-dur-image) var(--af-ease-std);
    pointer-events: none;
    -webkit-user-drag: none;
  }
  .bg img.loaded {
    opacity: 1;
  }
  .bg.prev {
    z-index: var(--af-z-base);
  }
  /* a wall photo that does not load: the page ground with only the floor line, never a grey wall */
  .viewport.missing,
  .viewport.missing .bg {
    background: var(--af-surface-ground);
  }
  .viewport.missing .plain {
    background: linear-gradient(to bottom, transparent 0 86%, var(--af-line-strong) 86% calc(86% + var(--af-line-w)), transparent calc(86% + var(--af-line-w))), var(--af-surface-ground);
  }
  .plain {
    position: absolute;
    inset: 0;
    background:
      linear-gradient(to bottom, transparent 0 86%, var(--stage-floor-fill, var(--af-line-on-text)) 86% 100%),
      linear-gradient(to bottom, transparent 0 86%, var(--stage-floor-line, var(--af-line-strong)) 86% calc(86% + var(--af-line-w)), transparent calc(86% + var(--af-line-w))),
      var(--stage-plain, var(--af-surface-sunken));
  }
  .layer {
    position: absolute;
    inset: 0;
  }
  .slot {
    position: absolute;
    z-index: var(--af-z-raised);
  }
  /* Only a frame the user just placed arrives; a stage never builds up slot by slot on first
     paint or a place switch. Backwards, not both: a finished entrance must
     not leave a transform behind (OWN7). */
  .slot.fresh {
    animation: slot-in var(--af-dur-image) var(--af-ease-out) backwards;
  }
  /* the context menu opens in the top layer at the pointer; the host takes no room */
  af-menu.context {
    display: contents;
  }
  .slot.selected,
  .slot.dragging {
    z-index: var(--af-z-local-3);
  }
  /* a chosen frame: a 2 px ink ring 8 px outside the bezel with a white edge on both sides, so it holds on
     dark and light photos alike */
  .slot.selected::after {
    content: "";
    position: absolute;
    inset: calc(-1 * var(--af-space-2));
    outline: var(--af-rule-w) solid var(--af-wall-selected);
    box-shadow:
      0 0 0 calc(var(--af-rule-w) + var(--af-line-w)) var(--af-wall-selected-edge),
      inset 0 0 0 var(--af-line-w) var(--af-wall-selected-edge);
    pointer-events: none;
  }
  /* a failed delivery keeps a small square on the bezel corner at rest, always the top right one;
     offline shows its mark in the middle of the picture (af-frame) */
  .mark {
    position: absolute;
    top: calc(var(--af-wall-mark-size) / -2);
    right: calc(var(--af-wall-mark-size) / -2);
    z-index: var(--af-z-local-2);
    box-sizing: content-box;
    width: var(--af-wall-mark-size);
    height: var(--af-wall-mark-size);
    border: var(--af-rule-w) solid var(--af-wall-mark-ring);
    background: var(--af-wall-mark);
    box-shadow: var(--af-wall-label-shadow);
    pointer-events: none;
    animation: mark-in var(--af-dur-base) var(--af-ease-out);
  }
  @keyframes mark-in {
    from {
      opacity: 0;
      transform: scale(var(--af-pop-scale));
    }
  }
  @keyframes slot-in {
    from {
      opacity: 0;
      transform: translateY(var(--af-space-2)) scale(var(--af-press-scale));
    }
  }
  .hit {
    position: relative;
    display: block;
    width: 100%;
  }
  :host([editing]) .hit {
    cursor: grab;
    touch-action: none;
  }
  :host([editing]) .slot.dragging .hit {
    cursor: grabbing;
  }
  /* a stage that only shows the wall (presentation, the place cross-fade ghost, previews) is a picture, not a
     disabled control: af-thumb's disabled dim and not-allowed cursor never reach its frames. An editor that
     waits (onboarding before the connection) keeps the dim. */
  :host(:not([editing])) .hit[disabled] {
    opacity: 1;
    cursor: inherit;
  }
  .hit::before {
    /* minimum touch target as hit area, even for small frames */
    content: "";
    position: absolute;
    inset: min(0px, calc((100% - var(--af-target-min)) / 2));
  }
  .lift {
    position: relative;
    transition: transform var(--af-dur-fast) var(--af-ease-std);
  }
  .lift::after {
    content: "";
    position: absolute;
    inset: 0;
    box-shadow: var(--af-shadow-frame-lift);
    opacity: 0;
    transition: opacity var(--af-dur-fast) var(--af-ease-std);
    pointer-events: none;
  }
  .slot.dragging .lift {
    transform: scale(var(--af-lift-scale));
  }
  .slot.dragging .lift::after {
    opacity: 1;
  }
  /* the frame under a dragged picture keeps still (the picture glides into its picture area): the ring marks it */
  .slot.drop .lift::before {
    content: "";
    position: absolute;
    inset: calc(-1 * var(--af-space-1));
    z-index: var(--af-z-local-2);
    /* a mark next to a picture is never red: red is the panel's one accent (Look v3) */
    outline: var(--af-rule-w) solid var(--af-picture-select, var(--af-text));
    outline-offset: 0;
    pointer-events: none;
    animation: fade-in var(--af-dur-fast) var(--af-ease-out);
  }
  af-frame {
    --af-frame-w: 100%;
    pointer-events: none;
  }
  /* a wall photo is a lit room in both themes: the outline of a swapped frame and the progress bar under a
     frame are dark on it, as on paper */
  .photo.on-photo af-frame {
    --af-frame-other-line: var(--af-frame-black);
    --af-in-flight: var(--af-frame-black);
  }
  .handles,
  .chips {
    animation: fade-in var(--af-dur-base) var(--af-ease-std);
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }
  /* one 28 px on-image cluster attached to the top-right handle; its menu opens
     below the selection box, 8 px under the bottom handles (6 px of each 12 px handle stick out,
     hence distance 14), and flips above when there is no room */
  .chips {
    position: absolute;
    z-index: var(--af-z-local-5);
    right: calc(var(--af-mark-lg) / -2);
    bottom: calc(100% + var(--af-mark-lg) / 2 + var(--af-space-2));
    display: flex;
    gap: var(--af-line-w);
    overflow: hidden;
    border-radius: var(--af-radius-sm);
    background: var(--af-on-image-line);
    box-shadow: var(--af-shadow-float);
    --af-control-radius: 0;
    --af-focus-offset: calc(-1 * var(--af-space-0));
    --af-focus-ring: none;
    /* the chips stand side by side: a hit area reaching past one would take a press from its neighbour */
    --af-icon-button-hit: 0px;
  }
  /* on touch the chips are 44 px themselves: the cluster clips its corners, and with them any larger hit area */
  @media (pointer: coarse) {
    .chips af-icon-button {
      --af-icon-button-w: var(--af-target-min);
      --af-icon-button-h: var(--af-target-min);
    }
  }
  .chips.below {
    bottom: auto;
    top: calc(100% + var(--af-mark-lg) / 2 + var(--af-space-2));
  }
  .viewport.zoom {
    overflow: hidden;
  }
  .guides {
    position: absolute;
    inset: 0;
    z-index: var(--af-z-local-6);
    pointer-events: none;
  }
  .guide {
    position: absolute;
    background: var(--af-accent);
    animation: fade-in var(--af-dur-fast) var(--af-ease-out);
  }
  .guide.x {
    width: var(--af-line-w);
  }
  .guide.y {
    height: var(--af-line-w);
  }
  .guide.dashed.x {
    background: repeating-linear-gradient(to bottom, var(--af-accent) 0 var(--af-space-1), transparent var(--af-space-1) var(--af-space-2));
  }
  .guide.dashed.y {
    background: repeating-linear-gradient(to right, var(--af-accent) 0 var(--af-space-1), transparent var(--af-space-1) var(--af-space-2));
  }
  .guide.gap::before,
  .guide.gap::after {
    content: "";
    position: absolute;
    background: var(--af-accent);
  }
  .guide.gap.y::before,
  .guide.gap.y::after {
    left: 0;
    top: calc(-1 * var(--af-space-1));
    width: var(--af-line-w);
    height: var(--af-space-2);
  }
  .guide.gap.y::after {
    left: auto;
    right: 0;
  }
  .guide.gap.x::before,
  .guide.gap.x::after {
    top: 0;
    left: calc(-1 * var(--af-space-1));
    height: var(--af-line-w);
    width: var(--af-space-2);
  }
  .guide.gap.x::after {
    top: auto;
    bottom: 0;
  }
  /* the label layer: af-wall-label places itself with left and top, its entry offset is --dx and --dy */
  .probes {
    position: absolute;
    visibility: hidden;
    pointer-events: none;
  }
  .probe {
    display: block;
  }
  .probe.gap {
    width: var(--af-wall-label-gap);
  }
  .probe.inset {
    width: var(--af-space-2);
  }
  :host([touch]) .probe.inset {
    width: var(--af-space-1);
  }
  .probe.tight {
    width: var(--af-space-1);
  }
  af-wall-label {
    left: 0;
    top: 0;
  }
  .labels-off af-wall-label,
  .labels-off .mark {
    display: none;
  }
  /* the frame menu opens just under the selection box, where the selected frame's label sits:
     fade the label out while the menu is open so no strip of it peeks out between frame and menu */
  .layer:has(.slot.selected af-menu [slot="trigger"][aria-expanded="true"]) af-wall-label.selected {
    opacity: 0;
  }
  @media (prefers-reduced-motion: reduce) {
    .slot.fresh {
      animation: fade-in var(--af-dur-base) var(--af-ease-linear) backwards;
    }
  }
`;
