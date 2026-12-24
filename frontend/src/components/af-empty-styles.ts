/** The empty state's styles (af-empty). */
import { css } from "lit";

export const emptyStyles = css`
  :host {
    display: grid;
    min-height: 100%;
    /* a page state on the screen edge brings its own gutter (attribute edge: its parent has no inline padding, as in the
       editor, the engine or an unknown frame), so its headline and button never touch the edge; one inside a
       padded parent adds none. --af-empty-inline overrides both (the outlet's padded column and a sheet body: 0) */
    padding: var(--af-space-8) var(--af-empty-inline, 0px);
    grid-template-columns: minmax(0, max-content);
    align-content: safe center;
    justify-content: safe center;
    animation: fade var(--af-dur-fast) var(--af-ease-out) both;
  }
  :host([edge]) {
    padding-inline: var(--af-empty-inline, var(--af-gutter));
  }
  :host([tier="section"]) {
    display: block;
    min-height: 0;
    padding: var(--af-space-4) 0;
  }
  /* one centred column, the object first: beside the pictures the statement hung at the page's edge (owner) */
  .group {
    display: flex;
    flex-direction: column;
    gap: var(--af-space-10);
    min-width: 0;
  }
  :host(:not([tier="section"], [size="narrow"], [start])) .group {
    align-items: center;
    text-align: center;
  }
  :host(:not([tier="section"], [size="narrow"], [start])) .actions {
    justify-content: center;
  }
  /* a numbered list keeps its left edge, the numbers would float otherwise */
  ol {
    text-align: start;
  }
  .object {
    flex: none;
  }
  .object:not(.has) {
    display: none;
  }
  .statement {
    display: flex;
    flex-direction: column;
    /* a fixed width, not the text's own: every page state starts on the same x, whatever the length of its
       text. Never wider than its column, whatever the column is */
    flex: 0 1 auto;
    width: var(--af-statement-max);
    min-width: 0;
    max-width: min(100%, var(--af-statement-max));
    /* a long file name in a headline breaks instead of widening the page */
    overflow-wrap: anywhere;
  }
  .art {
    margin-bottom: var(--af-space-4);
    color: var(--af-text-3);
  }
  .art[hidden] {
    display: none;
  }
  h2 {
    margin: 0 0 var(--af-space-2);
    font: var(--af-type-feature);
    text-wrap: balance;
  }
  p {
    margin: 0;
    font: var(--af-type-body);
    color: var(--af-text-2);
    text-wrap: pretty;
  }
  p.lead {
    color: var(--af-text);
    margin-bottom: var(--af-space-2);
  }
  p.closing {
    margin-top: var(--af-space-3);
  }
  ol {
    margin: var(--af-space-4) 0 0;
    padding-left: var(--af-space-6);
    font: var(--af-type-body);
    color: var(--af-text-2);
  }
  li + li {
    margin-top: var(--af-space-1);
  }
  .hint {
    margin-top: var(--af-space-3);
    font: var(--af-type-meta);
    color: var(--af-text-2);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--af-space-2);
    margin-top: var(--af-space-6);
  }
  .after {
    margin-top: var(--af-space-8);
  }
  /* a line of words after the actions (the formats, the drag hint) is the quietest line of the page, at every width */
  slot[name="after"]::slotted(span) {
    font: var(--af-type-meta);
    color: var(--af-text-2);
  }
  /* narrow: the statement's children join the group in the reading order headline, text, object, causes, actions */
  :host([size="narrow"]) .group {
    align-items: stretch;
    gap: 0;
  }
  :host([size="narrow"]) .statement {
    display: contents;
  }
  :host([size="narrow"]) :is(h2, .lead, .text) {
    order: 1;
  }
  :host([size="narrow"]) .object {
    order: 2;
    align-self: center;
    margin-block: var(--af-object-gap);
  }
  :host([size="narrow"]) :is(ol, .closing, .hint) {
    order: 3;
  }
  /* a page's actions stack full width; a section's one action keeps its own width on the left, like a text link */
  :host([size="narrow"]:not([tier="section"])) .actions {
    order: 4;
    flex-direction: column;
    align-items: stretch;
  }
  :host([size="narrow"]) .after {
    order: 5;
  }
  :host([size="narrow"]:not([tier="section"])) .actions ::slotted(*) {
    display: flex;
    width: 100%;
    min-height: var(--af-target-min);
  }
  /* stack: the object above the statement at every width, one centred column near the top of the free area */
  :host([stack]) {
    align-content: start;
    padding-top: var(--af-space-16);
  }
  :host([stack][size="narrow"]) {
    padding-top: var(--af-space-6);
  }
  :host([stack]) .group {
    flex-direction: column;
    align-items: stretch;
    gap: 0;
    text-align: center;
  }
  :host([stack]) .statement {
    flex: none;
    align-self: center;
  }
  :host([stack]) .object {
    order: 0;
    align-self: center;
    margin: 0 0 var(--af-space-10);
  }
  :host([stack]) p {
    text-wrap: balance;
  }
  :host([stack]) .actions {
    justify-content: center;
  }
  :host([stack]) .after {
    margin-top: var(--af-space-4);
  }
  /* section: one sentence and its actions in the same row; actions that do not fit move under the sentence, never past the edge */
  :host([tier="section"]) .group {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-start;
    gap: var(--af-space-4);
  }
  /* section at narrow: the sentence, then the full width actions below it (a row would push 44 px buttons off the edge) */
  :host([tier="section"][size="narrow"]) .group {
    flex-direction: column;
    align-items: stretch;
    gap: var(--af-space-3);
  }
  :host([tier="section"]) .statement {
    display: contents;
  }
  /* the sentence and its guide link share one block that carries the type; the heading holds only the headline */
  :host([tier="section"]) .sentence {
    font: var(--af-type-ui);
    color: var(--af-text-2);
  }
  :host([tier="section"]) h2 {
    display: inline;
    margin: 0;
    font: inherit;
    color: inherit;
  }
  :host([tier="section"]) .actions {
    margin-top: 0;
    flex: 0 1 auto;
    min-width: 0;
  }
  /* start: the state stands beside other content (an info column): the statement and its actions keep the start edge
     and the column's width, nothing is centred or wider than the column */
  :host([start]) {
    grid-template-columns: minmax(0, 1fr);
  }
  :host([start]) .statement {
    width: auto;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :host {
      animation-duration: var(--af-dur-base);
    }
  }
`;
