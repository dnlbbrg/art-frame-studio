import { css } from "lit";
import { dropFrameStyles } from "./drop-frame";
import { objectStyles } from "./library-objects";

/** The styles of the library view (af-view-library). */
export const libraryViewStyles = css`
  :host {
    display: block;
    /* the search bar is pinned to the top of the scroller: a key focus stops below it */
    --af-scroll-clear-top: calc(var(--af-space-12) + var(--af-space-1));
  }
  /* The viewer and the studio are absolute layers over the scroller (the shell's main), so the host stays static. */
  .list {
    position: relative;
  }
  .list[hidden] {
    display: none;
  }
  /* the shell's content column, kept here because the narrow grid runs edge to edge (bleed) */
  .page {
    box-sizing: border-box;
    padding-block: var(--af-page-top) var(--af-page-end);
    padding-inline: var(--af-edge);
  }
  /* narrow: the title lives in the shell toolbar and the grid runs edge to edge (5.4.1) */
  :host([size="narrow"]) .page {
    padding: 0 0 var(--af-page-end);
  }
  .cols {
    display: grid;
    grid-template-columns: var(--af-rail) minmax(0, 1fr);
    gap: var(--af-space-8);
    align-items: start;
  }
  .cols.single {
    grid-template-columns: minmax(0, 1fr);
  }
  /* the rail hangs by the row inset: its headings and icons meet the page title's edge */
  lib-rail {
    margin-inline-start: calc(-1 * var(--af-row-inset));
    position: sticky;
    top: var(--af-space-4);
    max-height: calc(100dvh - var(--af-toolbar-h) - var(--af-space-8));
    overflow: auto;
  }
  /* stale tiles of the previous scope dim only when loading takes longer than the exit time */
  .main lib-grid {
    transition: opacity var(--af-dur-fast) var(--af-ease-std);
  }
  .main.stale lib-grid {
    opacity: var(--af-dim-stale);
    transition-delay: var(--af-dur-exit);
  }
  .main {
    min-width: 0;
  }
  /* a page tier state sits in the middle of the free area under the toolbar, not at its top */
  .main:has(> .state) {
    min-height: calc(100dvh - var(--af-toolbar-h) - var(--af-page-top) - var(--af-space-16) * 5 - var(--af-space-4));
    display: flex;
    flex-direction: column;
  }
  .main > af-empty.state {
    flex: 1;
  }
  /* a scope switch stacks the leaving page and the new one in one cell while they cross-fade */
  .heads,
  .mains {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
  }
  .heads > .head,
  .mains > .main {
    grid-area: 1 / 1;
  }
  .actions {
    display: flex;
    gap: var(--af-space-2);
  }
  /* a menu trigger inside a line box stands on a baseline of its own, a hair off a plain button's: a control high line with
     the trigger on its top puts both on one baseline, so the header, the rail and the grid do not move between pages */
  .actions af-menu {
    line-height: var(--af-control-h);
  }
  .actions af-menu af-button {
    vertical-align: top;
  }
  .bar {
    position: sticky;
    top: 0;
    z-index: var(--af-z-local-5);
    display: flex;
    flex-wrap: wrap; /* what does not fit wraps whole, the search never gives up its floor */
    align-items: center;
    gap: var(--af-space-2);
    padding: var(--af-space-2) 0;
    background: var(--af-surface-ground);
    min-height: var(--af-space-12);
  }
  /* the shared search field: no box, a bottom rule (4.6); never narrower than its placeholder (the activity search's floor) */
  .search {
    flex: 1;
    min-width: calc(var(--af-toolbar-field-w) * 0.75);
    max-width: var(--af-search-max);
  }
  /* narrow: album menu, count and sort in one target high row under the toolbar */
  .top {
    position: sticky;
    top: 0;
    z-index: var(--af-z-local-5);
    background: var(--af-surface-ground);
    border-bottom: var(--af-border);
  }
  .top .row {
    display: flex;
    align-items: flex-start; /* the filter icon stays beside the name when the count takes a second line */
    gap: var(--af-space-1);
    min-height: var(--af-target-min);
    /* the album menu's box stands on the page edge, never in the gutter (a quiet button never hangs) */
    padding: 0 var(--af-space-1) 0 var(--af-gutter);
  }
  /* the filter icon button ends the row: its icon stands on the gutter (44 px target, 4 px inset). Without it the
     count ends the row and keeps the full gutter itself */
  .top .row.text-end {
    padding-inline-end: var(--af-gutter);
  }
  /* a long album name ends in an ellipsis: the album's menu, the count and the filter stay on screen */
  af-menu.scope {
    min-width: 0;
    max-width: 100%;
  }
  af-menu.scope af-button {
    max-width: 100%;
  }
  /* a count that does not fit beside the scope's name takes the line under it: the name keeps the whole first line */
  .top .lead {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--af-space-1);
    min-width: 0;
  }
  .top .who {
    display: flex;
    align-items: center;
    gap: var(--af-space-1);
    min-width: 0;
    max-width: 100%;
  }
  .top .count {
    flex: 1 0 auto;
    color: var(--af-text-2);
    font: var(--af-type-meta);
    font-variant-numeric: tabular-nums;
    padding-block: var(--af-space-1);
    text-align: end;
  }
  .top .search {
    max-width: none;
    padding: 0 var(--af-space-4) var(--af-space-2);
    animation: fade var(--af-dur-fast) var(--af-ease-out) both;
  }
  /* the sentence takes the full row and its action stands under it, on the sentence's edge (a phone has no room beside it) */
  .top .note {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--af-space-2);
    padding: 0 var(--af-space-4) var(--af-space-2);
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  .grow {
    flex: 1;
    margin-inline-start: calc(-1 * var(--af-space-2)); /* no gap of its own: "Auswählen" fits a tablet's row */
  }
  lib-grid {
    margin-top: var(--af-space-3);
  }
  .state {
    padding: var(--af-space-8) 0;
  }
  :host([size="narrow"]) .state {
    padding: var(--af-space-8) var(--af-space-4);
  }
  /* one line above the grid (a section tier state or a notice). Wide: the page gutter already insets it, so it stands on
     the content edge like the search field and its rule spans the toolbar; narrow runs edge to edge and insets itself */
  .line {
    padding: var(--af-space-3) 0 0;
  }
  :host([size="narrow"]) .line {
    padding-inline: var(--af-space-4);
  }
  :host([size="narrow"]) .rejected {
    padding: 0 var(--af-space-4);
  }
  .rejected .act,
  .line.stack af-button {
    margin-top: var(--af-space-1);
  }
  .line.stack {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }
  ${objectStyles}
  ${dropFrameStyles}
  .mains.drop.invalid lib-grid {
    opacity: var(--af-disabled-opacity);
  }
  /* a file drag: one line that says what happens, on the content edge like the search field (wide: the page gutter insets it) */
  .drop-line {
    padding: var(--af-space-3) 0 0;
    font: var(--af-type-feature);
  }
  :host([size="narrow"]) .drop-line {
    padding-inline: var(--af-space-4);
  }
  .drop-line small {
    display: block;
    margin-top: var(--af-space-1);
    color: var(--af-text-2);
    font: var(--af-type-ui);
  }
  .layer {
    position: absolute;
    inset: 0;
    z-index: var(--af-z-sheet);
    background: var(--af-surface-ground);
  }
  /* narrow: the viewer covers the shell toolbar and the dock, so its own header is the only header row (5.4.3) */
  :host([size="narrow"]) lib-viewer.layer {
    position: fixed;
  }
  /* wide selection bar (5.4 multi-select): inverse ground, centred over the grid column */
  .selbar {
    position: fixed;
    z-index: var(--af-z-selection-bar);
    left: var(--selbar-x, 50%);
    bottom: var(--af-space-6);
    translate: -50% 0;
    display: flex;
    align-items: center;
    gap: var(--af-space-1);
    height: var(--af-toolbar-h);
    /* grows to its content (a fixed box at left:50% would shrink to half the window); compact labels take over when even this overflows */
    max-width: calc(100vw - 2 * var(--af-space-6));
    width: max-content;
    padding: 0 var(--af-space-2) 0 var(--af-space-5);
    border-radius: var(--af-radius-md);
    background: var(--af-surface-inverse);
    color: var(--af-text-on-inverse);
    box-shadow: var(--af-shadow-float);
    animation: bar-in var(--af-dur-base) var(--af-ease-out) both;
  }
  @keyframes bar-in {
    from {
      opacity: 0;
      transform: translateY(var(--af-shift-toast));
    }
  }
  .selbar .n {
    flex: none;
    display: grid;
    margin-right: var(--af-space-1);
    font: var(--af-type-ui-strong);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  af-icon-button.filter.on {
    box-shadow: var(--af-rule-under);
  }
  .selbar .n small {
    color: var(--af-inverse-quiet);
    font: var(--af-type-meta);
  }
  .selbar af-button {
    flex: none;
  }
  .selbar .sep {
    flex: none;
    width: var(--af-line-w);
    height: var(--af-space-6);
    margin: 0 var(--af-space-2);
    background: var(--af-inverse-rule);
  }
  /* narrow: the bar takes the bottom navigation's place, icon over label (4.3.1), the full width: its actions share it */
  :host([size="narrow"]) .selbar {
    left: 0;
    right: 0;
    width: auto;
    bottom: 0;
    translate: none;
    display: block;
    height: auto;
    max-width: none;
    padding: 0;
    border-radius: 0;
    background: var(--af-surface-raised);
    color: var(--af-text);
    box-shadow: none;
    animation-name: bar-up;
  }
  @keyframes bar-up {
    from {
      transform: translateY(100%);
    }
  }
  /* narrow picker: helper or count on the left, the primary add action on the right, same height as the nav */
  :host([size="narrow"]) .selbar.fill {
    display: flex;
    align-items: center;
    gap: var(--af-space-3);
    box-sizing: content-box;
    height: var(--af-bottom-nav-h);
    padding: 0 var(--af-space-4) var(--af-safe-bottom);
  }
  .selbar.fill .n {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--af-text-2);
    font: var(--af-type-ui);
  }
  .selbar.fill af-button {
    flex: none;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  /* the album rows are list items like "Neues Album" under them, so both line up and take the keyboard. They stand on the
     dialog's inset where its title starts and the row fill reaches the panel's edge (a ring drawn outside would be cut) */
  .picker,
  .new {
    --af-row-inset: var(--af-sheet-inset);
    --af-focus-offset: calc(-1 * var(--af-rule-w));
    --af-focus-ring: none;
  }
  .picker {
    display: grid;
  }
  .picker .c {
    color: var(--af-text-3);
    font: var(--af-type-meta);
  }
  .new {
    margin-top: var(--af-space-1);
  }
  .new-album {
    display: flex;
    flex-direction: column;
    gap: var(--af-space-5);
  }
  .sr {
    position: absolute;
    width: var(--af-line-w);
    height: var(--af-line-w);
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
  @media (prefers-reduced-motion: reduce) {
    .selbar,
    .top .search {
      animation: none;
    }
  }
`;
