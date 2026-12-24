import { css } from "lit";

/** The text field's look: label, box, helper line, the search, inline and value variants and the menu button. */
export const fieldStyles = css`
  :host {
    display: block;
  }
  label {
    display: block;
    margin-bottom: var(--af-space-1);
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  .box {
    display: flex;
    align-items: center;
    gap: var(--af-space-2);
    height: var(--af-field-h);
    padding: 0 var(--af-field-pad-x);
    background: var(--af-surface-raised);
    border: var(--af-border-strong);
    border-radius: var(--af-radius-sm);
    transition: var(--af-state-transition);
  }
  @media (hover: hover) {
    :host(:not([disabled])) .box:hover {
      border-color: var(--af-text-2);
    }
  }
  /* one ring, not two: the border reads 2 px in the neutral focus ink (the 1 px border plus an
         inset 1 px, no width change), never red and never a glow; only a real error stays red */
  .box:focus-within {
    border-color: var(--af-focus);
    box-shadow: inset 0 0 0 var(--af-line-w) var(--af-focus);
  }
  :host([error]) .box {
    border-color: var(--af-danger);
  }
  :host([error]) .box:focus-within {
    box-shadow: inset 0 0 0 var(--af-line-w) var(--af-danger);
  }
  /* selected text (a rename selects the old name) takes the panel's wash, never the browser's blue */
  input::selection {
    color: var(--af-text);
    background: var(--af-selected-wash);
  }
  input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    font: var(--af-type-body);
    outline: none;
  }
  /* The box draws the one focus ring; the bare input must not add a second one. */
  input:focus-visible {
    outline: none;
    box-shadow: none;
  }
  /* a number: tabular figures, so the figure never jumps while it changes */
  input.num {
    font-variant-numeric: tabular-nums;
  }
  input[type="number"] {
    appearance: textfield;
    -moz-appearance: textfield;
  }
  input[type="number"]::-webkit-inner-spin-button,
  input[type="number"]::-webkit-outer-spin-button {
    appearance: none;
    margin: 0;
  }
  /* The field draws its own clear button; the browser's search cancel would be a second X. */
  input[type="search"]::-webkit-search-cancel-button {
    appearance: none;
    -webkit-appearance: none;
    display: none;
  }
  input::placeholder {
    color: var(--af-text-3);
  }
  .helper {
    margin-top: var(--af-space-1);
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  :host([error]) .helper {
    color: var(--af-danger-text);
  }
  :host([variant="search"]) .box {
    padding: 0;
    background: transparent;
    border: 0;
    border-bottom: var(--af-border-strong);
    border-radius: 0;
  }
  :host([variant="search"]) .box:focus-within {
    outline: none;
    border-bottom-color: var(--af-focus);
    box-shadow: 0 var(--af-line-w) 0 var(--af-focus);
  }
  .lead {
    margin-left: var(--af-space-0);
    color: var(--af-text-2);
  }
  /* inline: the text style of what it renames, no box at rest. The host hangs by the padding and the border on
         every side, so the text stands exactly where plain text would and nothing moves between rest, hover and
         typing (bounding box delta 0); Enter commits, Escape reverts */
  :host([variant="inline"]) {
    margin: calc(-1 * (var(--af-field-pad-block) + var(--af-line-w))) calc(-1 * (var(--af-field-pad-inline) + var(--af-line-w)));
  }
  :host([variant="inline"]) .box {
    height: auto;
    padding: var(--af-field-pad-block) var(--af-field-pad-inline);
    background: transparent;
    border-color: transparent;
  }
  :host([variant="inline"]) input {
    height: auto;
    font: inherit;
    text-overflow: ellipsis;
  }
  @media (hover: hover) {
    :host([variant="inline"]:not([disabled])) .box:hover {
      border-color: var(--af-line-strong);
    }
  }
  :host([variant="inline"]) .box:focus-within {
    background: var(--af-surface-raised);
  }
  /* value: a figure of fixed width with its unit in one box; the figure stands at the unit, so it never jumps */
  :host([variant="value"]) {
    display: inline-block;
    vertical-align: middle;
  }
  :host([variant="value"]) .box {
    gap: var(--af-space-1);
    height: var(--af-value-h);
    font: var(--af-value-font, var(--af-type-ui));
  }
  :host([variant="value"]) input {
    flex: none;
    width: calc(var(--_chars) * var(--af-figure-w));
    font: inherit;
    font-variant-numeric: tabular-nums;
    text-align: end;
  }
  :host([variant="value"]) .unit {
    font: inherit;
  }
  /* a degree sign stands at its figure ("1,5°"), every other unit a space apart ("100 %") */
  :host([variant="value"]) .unit.deg {
    margin-inline-start: calc(-1 * var(--af-space-1));
  }
  /* the menu chevron sits inside the box at its end; its own hover is the state layer */
  .menu {
    display: grid;
    place-items: center;
    width: var(--af-control-h-sm);
    height: var(--af-control-h-sm);
    margin-inline-end: calc(var(--af-space-2) - var(--af-field-pad-x));
    padding: 0;
    border: 0;
    border-radius: var(--af-radius-sm);
    background: transparent;
    color: var(--af-text-2);
    cursor: pointer;
    transition: var(--af-state-transition);
  }
  @media (hover: hover) {
    .menu:hover {
      background-color: var(--af-layer-hover);
    }
  }
  .menu:active {
    background-color: var(--af-layer-pressed);
  }
  /* the small squares at the end of a box keep a 44 px hit area on touch; sideways it only takes the empty rim of the box */
  @media (pointer: coarse) {
    .menu,
    .clear {
      position: relative;
    }
    .menu::after,
    .clear::after {
      content: "";
      position: absolute;
      inset: 50% calc(-1 * var(--af-space-2)) auto 0;
      height: var(--af-target-min);
      transform: translateY(-50%);
    }
  }
  /* in a stepper the plus stands beside the chevron: the chevron's whole square stays its own, whatever the plus's hit area reaches */
  :host([stepper]) .menu {
    position: relative;
    z-index: var(--af-z-local-1);
  }
  @media (pointer: coarse) {
    :host([stepper]) .menu::after {
      inset-inline-end: 0;
    }
  }
  /* number stepper: minus and plus beside the figure, the unit after it */
  .unit {
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  :host([stepper]) .box {
    padding: 0 var(--af-field-pad-tight);
  }
  :host([stepper]) input {
    text-align: center;
  }
  .clear {
    display: grid;
    place-items: center;
    width: var(--af-control-h-sm);
    height: var(--af-control-h-sm);
    padding: 0;
    border: 0;
    border-radius: var(--af-radius-sm);
    background: transparent;
    color: var(--af-text-2);
    cursor: pointer;
    transition: var(--af-state-transition);
  }
  @media (hover: hover) {
    .clear:hover {
      background-color: var(--af-layer-hover);
    }
  }
  .clear:active {
    background-color: var(--af-layer-pressed);
  }
  :host([disabled]) .box {
    opacity: var(--af-disabled-opacity);
  }
`;
