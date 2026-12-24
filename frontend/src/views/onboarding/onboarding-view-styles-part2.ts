import { css } from "lit";

/** The styles of the onboarding view (af-view-onboarding) (part 2 of 2, in cascade order). */
export const onboardingViewStylesPart2 = css`
  .upload-face {
    display: grid;
    place-items: center;
    align-content: center;
    gap: var(--af-space-1);
    /* as high as one square tile beside it: two columns less the gap, halved */
    /* a minimum: where the words need more room than that, the card grows with them */
    min-height: max(var(--af-thumb-lg), (100cqi - var(--_gap)) / 2);
    padding: var(--af-space-3) var(--af-space-4);
    border: var(--af-border-dashed);
    border-radius: var(--af-radius-sm);
    color: var(--af-text);
    font: var(--af-type-meta);
    text-align: center;
    transition: var(--af-state-transition);
  }
  /* hover is the ink border only, no wash */
  @media (hover: hover) {
    .upload:hover:not([disabled]) .upload-face {
      border-color: var(--af-text);
    }
  }
  .upload:active:not([disabled]) .upload-face {
    background: var(--af-layer-pressed);
  }
  .upload-face strong {
    font: var(--af-type-ui-strong);
  }
  .upload-face small {
    color: var(--af-text-2);
    font: var(--af-type-caption);
  }
  .progress {
    width: 70%;
    height: var(--af-sweep-w);
    overflow: hidden;
    background: var(--af-line);
  }
  .progress i {
    display: block;
    height: 100%;
    background: var(--af-accent);
    transform-origin: left center;
    transform: scaleX(var(--p, 0));
    transition: transform var(--af-dur-base) var(--af-ease-linear);
  }
  .targets {
    display: grid;
    margin: 0 0 var(--af-space-5);
    padding: 0;
    border-top: var(--af-border);
    list-style: none;
  }
  /* one leading column for every frame, whatever its orientation, so every name starts at one x */
  .targets .lead {
    display: grid;
    flex: none;
    place-items: center;
    inline-size: var(--af-thumb-xs);
  }
  .reason {
    margin: var(--af-space-2) 0 0;
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  .reason.red {
    color: var(--af-danger-text);
  }
  /* the picture each of the household's frames shows, in the object slot of an empty state */
  .household {
    display: grid;
    grid-template-columns: repeat(2, var(--af-tile-min));
    gap: var(--af-space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .household af-image {
    width: 100%;
    aspect-ratio: 1;
  }
  /* the library pictures the first album will hold, in the object slot of the empty state */
  .preview {
    display: grid;
    grid-template-columns: repeat(3, var(--af-thumb-lg));
    gap: var(--af-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  /* ------------------------------------------------ chapter 4 */
  .auto {
    display: grid;
    /* one column no wider than the page: WebKit otherwise takes the code examples' longest line as its width */
    grid-template-columns: minmax(0, 1fr);
    gap: var(--af-space-12);
  }
  :host([narrow]) .auto {
    gap: var(--af-space-8);
  }
  .card {
    display: grid;
    gap: var(--af-space-6);
    max-width: var(--af-dialog-lg);
    padding: var(--af-space-6);
    border: var(--af-border);
    border-radius: var(--af-radius-md);
    background: var(--af-surface-raised);
  }
  :host([narrow]) .card {
    padding: var(--af-space-4);
  }
  .sentence {
    margin: 0;
    font: var(--af-type-feature);
    text-wrap: balance;
  }
  .sentence em {
    font-style: normal;
    box-shadow: var(--af-rule-under);
  }
  .controls {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--af-space-6);
  }
  :host([narrow]) .controls {
    grid-template-columns: minmax(0, 1fr);
  }
  .albums {
    display: grid;
    margin: 0;
    padding: 0;
    border-top: var(--af-border);
    list-style: none;
  }
  .cost {
    display: grid;
    gap: var(--af-space-3);
  }
  .cost p {
    margin: 0;
    font: var(--af-type-ui);
  }
  .cost p span {
    color: var(--af-text-2);
  }
  .cost p.out span {
    color: var(--af-danger-text);
  }
  .label.for {
    margin-top: var(--af-space-5);
  }
  /* the meter's parts named the way Settings names them */
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--af-space-1) var(--af-space-5);
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--af-text-2);
    font: var(--af-type-meta);
    font-variant-numeric: tabular-nums;
  }
  .legend li {
    display: inline-flex;
    align-items: center;
    gap: var(--af-space-2);
  }
  .legend li.mine {
    color: var(--af-text);
    font-weight: var(--af-weight-strong);
  }
  .legend i {
    flex: none;
    width: var(--af-mark);
    height: var(--af-mark);
  }
  .legend i.used {
    background: var(--af-chart-status);
  }
  .legend i.mine {
    background: var(--af-sending);
  }
  .legend i.mark {
    width: 0;
    height: var(--af-icon-xs);
    border-left: var(--af-line-w) dashed var(--af-text);
  }
  /* the reserve as the meter draws it: a tint of the command colour with its full start edge */
  .legend i.reserve {
    background: var(--af-chart-reserve);
    box-shadow:
      inset var(--af-rule-w) 0 var(--af-chart-command),
      inset 0 0 0 var(--af-line-w) var(--af-chart-command);
  }
  .card-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--af-space-4);
  }
  .examples {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--af-ticket-w)), 1fr)); /* the row up to the right edge */
    gap: var(--af-space-4);
  }
  .example {
    min-width: 0;
    border: var(--af-border);
    border-radius: var(--af-radius-md);
    background: var(--af-surface-raised);
  }
  .example-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--af-space-3);
    padding: var(--af-space-2) var(--af-space-2) var(--af-space-2) var(--af-space-4);
    border-bottom: var(--af-border);
  }
  .example h3 {
    margin: 0;
    font: var(--af-type-sub);
  }
  .copy {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--af-space-1);
    color: var(--af-success-text);
    font: var(--af-type-meta);
  }
  pre {
    margin: 0;
    padding: var(--af-space-4);
    overflow-x: auto;
    font: var(--af-type-code);
    tab-size: 2;
  }
  .examples-intro {
    max-width: var(--af-measure);
    margin-bottom: var(--af-space-5);
  }
  .examples-intro p {
    margin: 0;
    color: var(--af-text-2);
    font: var(--af-type-body);
  }
  /* ------------------------------------------------ closing */
  .end {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    gap: var(--af-space-12);
    align-items: center;
  }
  :host([size="medium"]) .end,
  :host([narrow]) .end {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--af-space-8);
  }
  .end h1 {
    font: var(--af-type-display);
  }
  /* the closing wall is a picture of what was set up, not a control that is off: its frames keep full strength */
  .end af-wall-stage {
    --af-disabled-opacity: 1;
  }
  .end .summary {
    margin: var(--af-space-4) 0 0;
    color: var(--af-text-2);
    font: var(--af-type-meta);
    font-variant-numeric: tabular-nums;
  }
  .end .row {
    margin-top: var(--af-space-8);
  }
  /* narrow: the end actions stack full width, so no quiet button hangs indented on its own line */
  :host([narrow]) .end .row {
    flex-direction: column;
    align-items: stretch;
  }
  /* ------------------------------------------------ footer */
  .foot {
    position: sticky;
    bottom: 0;
    z-index: var(--af-z-sticky);
    display: flex;
    align-items: center;
    gap: var(--af-space-3);
    margin: 0 calc(var(--af-gutter) * -1);
    padding: var(--af-space-3) var(--af-gutter);
    /* Opaque ground under a hairline: content scrolls under the bar, never shows through it (Look v3, no frosted glass). */
    border-top: var(--af-border);
    background: var(--af-surface-ground);
  }
  .foot .grow {
    flex: 1;
  }
  .foot .skip-note {
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  :host([narrow]) .foot {
    padding-bottom: calc(var(--af-space-3) + var(--af-safe-bottom));
  }
  :host([narrow]) .foot .skip-note {
    display: none;
  }
  /* a narrow phone has no room for both labels on one line: the next button then takes a line of its own */
  :host([narrow]) .foot {
    flex-wrap: wrap;
  }
  :host([narrow]) .foot af-button.next {
    flex: 1 0 auto;
  }
  @media (prefers-reduced-motion: reduce) {
    .rule span::after {
      transition: none;
    }
  }
`;
