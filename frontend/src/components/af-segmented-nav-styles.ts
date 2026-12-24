import { css } from "lit";

/** The section navigation's look: links, in-page tabs with their fade edges and chevrons, and the numbered steps. */
export const segmentedNavStyles = css`
  :host {
    display: block;
    align-self: stretch;
    --af-mark-level: var(--af-place-mark);
  }
  [role="tablist"] {
    display: contents;
  }
  nav {
    position: relative;
    display: flex;
    justify-content: var(--af-nav-justify, flex-start);
    gap: var(--af-nav-gap, var(--af-space-4));
    height: 100%;
  }
  a,
  button {
    position: relative;
    display: inline-flex;
    border: 0;
    background: transparent;
    cursor: pointer;
    align-items: center;
    height: 100%;
    padding: 0 var(--af-space-1);
    color: var(--af-rest);
    font: var(--af-type-ui);
    text-decoration: none;
    white-space: nowrap;
    transition: var(--af-state-transition);
    -webkit-tap-highlight-color: transparent;
  }
  a[aria-current="page"],
  button[aria-selected="true"] {
    color: var(--af-text);
    font: var(--af-type-ui-strong);
  }
  :host([mode="tabs"]) nav {
    overflow-x: auto;
  }
  /* tabs: the scroller reaches one space step past the host on both sides for the focus rings and gives it back
     with the margin; the clip keeps the right side from showing a sliver of the next tab beside the chevron. The end
     padding is one step wider: the clip sits one step inside the scroller, so the last item's ring (the "+ Ort"
     button) stays inside it */
  :host([mode="tabs"]) {
    position: relative;
    min-width: 0;
    clip-path: inset(0 0 0 calc(-1 * var(--af-space-2)));
  }
  :host([mode="tabs"]) nav {
    padding-inline: var(--af-space-2) var(--af-space-4);
    margin-inline: calc(-1 * var(--af-space-2));
    /* the fade ends where a chevron starts; the scroller reaches one step past the host, the chevron at the end does not */
    --_cover-start: var(--af-control-h-sm);
    --_cover-end: calc(var(--af-control-h-sm) + var(--af-space-2));
    scroll-padding-inline: calc(var(--_cover-start) + var(--af-fade-edge)) calc(var(--_cover-end) + var(--af-fade-edge));
  }
  button:active:not([aria-selected="true"]) {
    opacity: var(--af-press-opacity);
  }
  /* steps: a numbered round marker before the label, a tick once the step is done; wraps instead of scrolling */
  :host([mode="steps"]) nav {
    flex-wrap: wrap;
    gap: var(--af-space-1) var(--af-space-2);
    height: auto;
  }
  :host([mode="steps"]) button {
    gap: var(--af-space-2);
    height: auto;
    min-height: var(--af-target-min);
    padding: 0 var(--af-space-2);
    color: var(--af-text-3);
  }
  :host([mode="steps"]) button.done {
    color: var(--af-text-2);
  }
  :host([mode="steps"]) button[aria-current="step"] {
    color: var(--af-text);
    font: var(--af-type-ui-strong);
  }
  .num {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: var(--af-icon-size);
    height: var(--af-icon-size);
    border: var(--af-line-w) solid currentColor;
    border-radius: var(--af-radius-round);
    font: var(--af-type-meta);
    font-variant-numeric: tabular-nums;
    --af-icon-px: var(--af-icon-xs);
  }
  .done .num {
    border-color: var(--af-text);
    background: var(--af-text);
    color: var(--af-surface-ground);
  }
  /* a mark that something inside the tab was changed; the open tab shows its own mark instead */
  .dot {
    flex: none;
    align-self: center;
    position: relative;
    top: calc(-1 * var(--af-space-2));
    width: var(--af-space-2);
    height: var(--af-space-2);
    margin-left: var(--af-space-1);
    border-radius: var(--af-radius-round);
    background: var(--af-text-2);
  }
  .trailing {
    flex: none;
    display: inline-flex;
    align-items: center;
  }
  .trailing[hidden] {
    display: none;
  }
  /* the chevrons stand on the bar, not on a picture: bar ground behind them, so no label shows through */
  .chev {
    position: absolute;
    top: 50%;
    z-index: var(--af-z-local-2);
    background: var(--af-surface-ground);
    border-radius: var(--af-control-radius, var(--af-radius-sm));
    transform: translateY(-50%);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--af-dur-fast) var(--af-ease-std);
  }
  /* the back chevron starts where the clip does (one space step before the host), or the end of a tab cut by the scroll shows beside it */
  .chev.back {
    left: calc(-1 * var(--af-space-2));
  }
  .chev.fwd {
    right: 0;
  }
  /* shown whenever there is more to scroll to, not only on hover: on touch it is the cue that a cut tab continues */
  .chev.on {
    opacity: 1;
    pointer-events: auto;
  }
  /* on touch the chevrons are 44 px themselves: the host's clip at its edge and the scroller would cut a hit area
     that reaches past a smaller square */
  @media (pointer: coarse) {
    .chev {
      --af-icon-button-w: var(--af-target-min);
      --af-icon-button-h: var(--af-target-min);
    }
    :host([mode="tabs"]) nav {
      --_cover-start: var(--af-target-min);
      --_cover-end: calc(var(--af-target-min) + var(--af-space-2));
    }
  }
  /* label and count share one baseline; the count stands --af-count-gap after the label's text, its inline
     padding counted in */
  .face {
    display: inline-flex;
    align-items: baseline;
    border-radius: var(--af-radius-xs);
  }
  .face .count {
    margin-inline-start: calc(var(--af-count-gap) - var(--af-space-0));
  }
  .label {
    position: relative;
    display: inline-flex;
    flex-direction: column;
    padding: var(--af-space-1) var(--af-space-0);
    border-radius: var(--af-radius-xs);
    transition: var(--af-state-transition);
  }
  /* a hidden 600 copy reserves the width of the chosen weight, so choosing never shifts the row */
  .label::after {
    content: attr(data-text);
    height: 0;
    overflow: hidden;
    visibility: hidden;
    font: var(--af-type-ui-strong);
  }
  /* hover previews the mark in the preview grey; it is always there at opacity 0, so nothing shifts */
  a::after,
  button::after {
    content: "";
    position: absolute;
    left: var(--af-space-1);
    right: var(--af-space-1);
    bottom: 0;
    height: var(--af-rule-w);
    background: var(--_rule, var(--af-place-mark));
    opacity: 0;
    transition: opacity var(--af-dur-state) var(--af-ease-state);
  }
  /* until the travelling rule is placed the current tab draws its own */
  nav:not([data-placed]) a[aria-current="page"]::after,
  nav:not([data-placed]) button[aria-selected="true"]::after {
    opacity: 1;
  }
  /* hover: the mark preview alone, the label keeps its rest grey (one cue) */
  @media (hover: hover) {
    a:not([aria-current="page"]):hover::after,
    button:not([aria-selected="true"]):hover::after {
      --_rule: var(--af-mark-preview);
      opacity: 1;
    }
  }
  /* pressed: the label settles and the mark takes its final colour; nothing is painted behind it */
  a:active:not([aria-current="page"]),
  button:active:not([aria-selected="true"]) {
    color: var(--af-text);
  }
  a:active:not([aria-current="page"])::after,
  button:active:not([aria-selected="true"])::after {
    --_rule: var(--af-place-mark);
    opacity: 1;
  }
  a:active .label,
  button:active .label {
    transform: translateY(var(--af-press-shift));
  }
  a:focus-visible,
  button:focus-visible {
    outline: none;
    box-shadow: none;
  }
  /* a tab's ring encloses its label and its count (.face), not the label alone */
  a:focus-visible .label,
  :host([mode="steps"]) button:focus-visible .label,
  button:focus-visible .face {
    outline: var(--af-rule-w) solid var(--af-focus);
    outline-offset: var(--af-focus-offset);
    box-shadow: var(--af-focus-ring);
  }
  .rule {
    position: absolute;
    left: 0;
    bottom: 0;
    width: var(--af-line-w);
    height: var(--af-rule-w);
    background: var(--af-place-mark);
    transform-origin: left center;
    opacity: 0;
    pointer-events: none;
  }
`;
