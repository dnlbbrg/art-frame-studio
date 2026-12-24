import { css } from "lit";

/** Look of `af-menu`: the panel, its rows and their states. */
export const menuStyles = css`
  :host {
    display: inline-block;
    position: relative;
  }
  /* The open menu lives in the top layer (popover API): no transformed, contained or clipped
     ancestor (a sheet panel, a page in transition) can trap it or its hits. The UA popover
     box is reset so floating-ui alone places it. */
  .pop {
    position: fixed;
    z-index: var(--af-z-popover);
    inset: 0 auto auto 0;
    margin: 0;
    border: 0;
    overflow: visible;
    color: inherit;
    min-width: var(--af-popover-min);
    max-width: var(--af-popover-max);
    padding: var(--af-space-1);
    background: var(--af-surface-raised);
    border-radius: var(--af-radius-md);
    /* a hairline ring keeps the edge on a dark wall where the shadow is lost */
    box-shadow:
      var(--af-shadow-float),
      0 0 0 var(--af-line-w) var(--af-line);
  }
  .list {
    display: flex;
    flex-direction: column;
  }
  .item {
    display: flex;
    align-items: center;
    gap: var(--af-space-2);
    width: 100%;
    height: var(--af-control-h);
    padding: 0 var(--af-space-3);
    border: 0;
    border-radius: var(--af-radius-sm);
    background: transparent;
    color: var(--af-text-2);
    font: var(--af-type-ui);
    text-align: left;
    cursor: pointer;
    transition: var(--af-state-transition);
  }
  :host([size="narrow"]) .item,
  .sheet-list .item {
    height: var(--af-target-min);
  }
  /* in a sheet the items hang by their padding: their labels stand on the sheet title's edge */
  .sheet-list {
    margin-inline: calc(-1 * var(--af-space-3));
  }
  /* interaction states: hover lays the neutral state layer over the item, pressed the
     stronger one; the label keeps its colour, so the fill is the one cue */
  @media (hover: hover) {
    .item:hover:not([disabled]) {
      background-color: var(--af-layer-hover);
    }
  }
  .item:active:not([disabled]) {
    background-color: var(--af-layer-pressed);
  }
  /* keyboard: the ring sits inside the menu's padding */
  .item:focus-visible {
    outline: var(--af-rule-w) solid var(--af-focus);
    outline-offset: calc(-1 * var(--af-rule-w));
    box-shadow: none;
  }
  .item[aria-checked="true"] {
    color: var(--af-text);
    font: var(--af-type-ui-strong);
  }
  .item[disabled] {
    opacity: var(--af-disabled-opacity);
    cursor: not-allowed;
  }
  .item.destructive,
  .item.destructive:hover,
  .item.destructive:active,
  .item.destructive:focus-visible {
    color: var(--af-destructive-text);
  }
  .heading {
    padding: var(--af-space-2) var(--af-space-3) var(--af-space-1);
    color: var(--af-text-2);
    font: var(--af-type-caption);
  }
  .item.hinted {
    height: auto;
    min-height: var(--af-control-h);
    padding-block: var(--af-space-2);
  }
  /* the icons stand on the line of the item's name, not beside the middle of its explanation */
  .item.hinted af-icon {
    align-self: flex-start;
    margin-top: calc((1lh - var(--af-icon-sm)) / 2);
  }
  .item.hinted .shortcut {
    align-self: flex-start;
  }
  :host([size="narrow"]) .item.hinted,
  .sheet-list .item.hinted {
    min-height: var(--af-target-min);
  }
  /* every second line a row can show lies in one cell */
  .says {
    display: grid;
  }
  .says > * {
    grid-area: 1 / 1;
  }
  .room {
    visibility: hidden;
  }
  /* a finger gets the full target on any width, not only in the phone's sheet */
  @media (pointer: coarse) {
    .item {
      height: var(--af-target-min);
    }
    .item.hinted {
      min-height: var(--af-target-min);
    }
  }
  .item.hinted[disabled] {
    opacity: 1;
  }
  .item.hinted[disabled] af-icon,
  .item.hinted[disabled] .name {
    opacity: var(--af-disabled-opacity);
  }
  .hint {
    display: block;
    color: var(--af-text-2);
    font: var(--af-type-meta);
    white-space: normal;
    text-wrap: pretty;
  }
  .item .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .item af-icon {
    --af-icon-px: var(--af-icon-sm);
  }
  .shortcut {
    color: var(--af-text-3);
    font: var(--af-type-meta);
  }
  hr {
    height: var(--af-line-w);
    margin: var(--af-space-1) 0;
    border: 0;
    background: var(--af-line);
  }
  /* a final action: held in the menu itself, the fill runs under its words */
  .item.hold {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    touch-action: manipulation;
    -webkit-touch-callout: none;
  }
  .item.hold > :not(.fill) {
    position: relative;
  }
  .fill {
    position: absolute;
    inset: 0;
    background: var(--af-hold-fill-quiet);
    transform: scaleX(0);
    transform-origin: left center;
  }
`;
