/** The picture viewer's styles (lib-viewer). */
import { css } from "lit";

export const viewerStyles = css`
  :host {
    position: absolute;
    inset: 0;
    z-index: var(--af-z-sheet);
    display: grid;
    /* on a tablet the info column gives the picture its share */
    grid-template-columns: minmax(0, 1fr) min(var(--af-side-sheet), 45%);
    --statement-max: var(--af-statement-max);
    background: var(--af-surface-ground);
    animation: viewer-in var(--af-dur-base) var(--af-ease-out) both;
  }
  /* Narrow: a full screen layer (the library places it over the shell toolbar and the dock). */
  :host([narrow]) {
    display: flex;
    flex-direction: column;
    grid-template-columns: none;
    overflow: hidden;
    --bar-h: calc(var(--af-bottom-nav-h) + var(--af-safe-bottom));
    --peek: var(--af-target-min);
  }
  @keyframes viewer-in {
    from {
      opacity: 0;
      transform: scale(var(--af-press-scale));
    }
  }
  .stage {
    position: relative;
    display: grid;
    /* the column is the stage, not its content: a wide statement wraps inside it instead of being clipped */
    grid-template-columns: minmax(0, 1fr);
    place-items: center;
    min-width: 0;
    min-height: 0;
    padding: var(--af-toolbar-h) var(--af-space-8) var(--af-space-8);
    overflow: hidden;
    touch-action: none;
    container-type: size;
  }
  :host([narrow]) .stage {
    flex: 1;
    padding: var(--af-space-3);
    padding-top: calc(var(--af-toolbar-h) + var(--af-space-3));
    padding-bottom: calc(var(--bar-h) + var(--peek) + var(--af-space-3));
  }
  .photo {
    position: relative;
    display: block;
    /* As large as the stage allows at the picture's own proportion, small sources included. */
    width: min(100cqw, calc(100cqh * var(--ar, 1)));
    height: auto;
    object-fit: contain;
    box-shadow: var(--af-shadow-float);
    transform: translate(var(--tx, 0px), var(--ty, 0px)) scale(var(--zoom, 1));
    transition: transform var(--af-dur-base) var(--af-ease-out);
    -webkit-user-drag: none;
  }
  /* a picture in the trash: the statement's object, dimmed through the stale token, no shadow, no panel */
  .photo.trashed {
    width: calc(var(--af-thumb-lg) * 3);
    max-width: 100%;
    box-shadow: none;
    opacity: var(--af-dim-stale);
    transition: none;
  }
  af-empty.trashed {
    --af-statement-max: 100%;
    grid-column: 1;
    grid-row: 1;
    width: 100%;
    max-width: var(--statement-max);
  }
  .photo.dragging {
    transition: none;
  }
  .photo.in-next {
    animation: slide-next var(--af-dur-slow) var(--af-ease-out) both;
  }
  .photo.in-prev {
    animation: slide-prev var(--af-dur-slow) var(--af-ease-out) both;
  }
  @keyframes slide-next {
    from {
      opacity: 0;
      transform: translateX(var(--af-shift-push));
    }
  }
  @keyframes slide-prev {
    from {
      opacity: 0;
      transform: translateX(calc(-1 * var(--af-shift-push)));
    }
  }
  .holder {
    position: relative;
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    background-size: contain;
  }
  .holder .ground {
    position: absolute;
    inset: 50% auto auto 50%;
    width: var(--af-frame-mini);
    height: calc(var(--af-frame-mini) * 4 / 3);
    translate: -50% -50%;
    border-radius: var(--af-radius-xs);
    background: var(--ground, var(--af-surface-sunken));
    opacity: var(--af-dim-stale);
  }
  /* one toolbar high header row: close, then where we are in the list */
  .head {
    position: absolute;
    inset: 0 0 auto 0;
    z-index: var(--af-z-local-2);
    display: flex;
    align-items: center;
    gap: var(--af-space-2);
    height: var(--af-toolbar-h);
    padding: 0 var(--af-space-3);
    pointer-events: none;
  }
  .head > * {
    pointer-events: auto;
  }
  .head .name {
    display: none;
  }
  :host([narrow]) .head {
    padding: 0 var(--af-space-4) 0 var(--af-space-1);
    background: var(--af-surface-ground);
    border-bottom: var(--af-border);
  }
  :host([narrow]) .head .name {
    display: block;
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font: var(--af-type-subhead);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .step {
    position: absolute;
    top: 50%;
    z-index: var(--af-z-local-2);
    translate: 0 -50%;
  }
  .step.prev {
    left: var(--af-space-3);
  }
  .step.next {
    right: var(--af-space-3);
  }
  .step[hidden] {
    display: none;
  }
  .counter {
    color: var(--af-text-2);
    font: var(--af-type-meta);
    font-variant-numeric: tabular-nums;
  }
  aside {
    display: flex;
    flex-direction: column;
    gap: var(--af-space-5);
    min-height: 0;
    padding: var(--af-space-6);
    overflow: auto;
    background: var(--af-surface-raised);
    border-left: var(--af-border);
  }
  :host([narrow]) aside {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: var(--af-z-local-3);
    max-height: 78%;
    padding: 0 var(--af-space-4) var(--af-space-4);
    border: 0;
    border-radius: var(--af-radius-lg) var(--af-radius-lg) 0 0;
    box-shadow: var(--af-shadow-overlay);
    bottom: var(--bar-h);
    /* closed, only the grabber shows above the action bar */
    transform: translateY(calc(100% - var(--peek)));
    transition: transform var(--af-dur-slow) var(--af-ease-out);
  }
  :host([narrow]) aside.open {
    transform: none;
  }
  /* closed, the content behind the action bar is neither seen nor reached by Tab */
  :host([narrow]) aside:not(.open) > :not(.grabber) {
    visibility: hidden;
    transition: visibility 0s var(--af-ease-linear) var(--af-dur-slow);
  }
  .grabber {
    display: none;
  }
  :host([narrow]) .grabber {
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: center;
    width: 100%;
    height: var(--peek);
    color: var(--af-text-2);
    font: var(--af-type-meta);
    text-align: center;
    cursor: pointer;
  }
  /* the handle takes what the label leaves of the peek: at its own hit height it pushed the label under the bar */
  .grabber af-resize-handle {
    flex: 1 1 0;
    min-height: 0;
  }
  .grabber span {
    display: block;
  }
  /* the title is renamed where it stands: the shared in-place field in the picture font. It hangs by its padding
     and border, so it sits on the column edge at rest, on hover and while typing */
  af-field.title {
    font: var(--af-type-picture-lg);
  }
  .meta,
  .count {
    margin-top: var(--af-space-1);
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  .count:empty {
    margin: 0;
  }
  /* a sub-heading of the info column, its content at the sub-heading gap */
  h3 {
    margin: 0 0 var(--af-info-sub-gap);
    color: var(--af-text);
    font: var(--af-type-sub);
  }
  .albums {
    display: grid;
    gap: 0;
  }
  .album-row {
    display: flex;
    align-items: center;
    gap: var(--af-space-2);
    min-height: var(--af-control-h);
    border-bottom: var(--af-border);
    font: var(--af-type-ui);
  }
  .album-row a {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-decoration: none;
  }
  @media (hover: hover) {
    .album-row a:hover {
      text-decoration: underline;
    }
  }
  /* the previews line up at the top, captions of any length hang below */
  .crops {
    display: flex;
    align-items: flex-start;
    gap: var(--af-space-4);
  }
  .crops figure {
    margin: 0;
  }
  .crops figcaption {
    margin-top: var(--af-space-1);
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  .crops figcaption .word {
    display: block;
    color: var(--af-text);
  }
  .crops + af-button {
    margin-top: var(--af-space-2);
  }
  .crops .p {
    width: var(--af-thumb-lg);
  }
  .crops .l {
    width: var(--af-frame-mini);
  }
  .actions {
    display: grid;
    gap: var(--af-space-2);
    margin-top: auto;
  }
  .actions .row {
    display: flex;
    gap: var(--af-space-2);
  }
  .actions .row af-button {
    flex: 1;
  }
  /* the body step under a sub-heading: regular, so the sub-heading reads above it */
  .on,
  .album-row a {
    font: var(--af-type-ui);
    font-weight: var(--af-weight-regular);
  }
  .bar {
    display: none;
  }
  :host([narrow]) .bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: var(--af-z-local-4);
    display: flex;
    gap: var(--af-space-2);
    align-items: center;
    height: calc(var(--af-bottom-nav-h) + var(--af-safe-bottom));
    padding: 0 var(--af-space-3) var(--af-safe-bottom);
    background: var(--af-surface-ground);
    border-top: var(--af-border);
  }
  :host([narrow]) .bar {
    --af-button-pad-x: var(--af-space-2);
  }
  :host([narrow]) .bar > af-button {
    flex: 1 1 auto;
  }
  /* alone in the bar (a member on a trashed picture), the dots keep their place at its end */
  :host([narrow]) .bar > af-menu {
    margin-inline-start: auto;
  }
  /* the send label names a frame and gives way: it takes its words, then ellipsizes; the others keep theirs */
  :host([narrow]) .bar > af-button[variant="primary"] {
    min-width: 0;
  }
  /* the bar carries edit and more on narrow */
  :host([narrow]) aside .actions {
    display: none;
  }
  @media (prefers-reduced-motion: reduce) {
    :host,
    .photo.in-next,
    .photo.in-prev {
      animation: none;
    }
    .photo,
    :host([narrow]) aside {
      transition: none;
    }
  }
`;
