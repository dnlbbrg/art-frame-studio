import { css } from "lit";

/**
 * The switch's look: a 36 x 20 outlined track with a square knob on a 3 px inset, label left, the whole row is the
 * hit area. Off: no fill, a 1 px edge, the knob at the left. On: the ink track, the knob at the right. Red appears
 * only as the 2 px edge of a change that did not save. One hover cue per state, none while busy, disabled or in error.
 */
export const switchStyles = css`
  :host {
    display: block;
  }
  button {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: var(--af-space-4);
    width: 100%;
    min-height: var(--af-control-h);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--af-text);
    font: var(--af-type-ui);
    text-align: left;
    cursor: pointer;
  }
  @media (pointer: coarse) {
    button {
      min-height: var(--af-target-min);
    }
  }
  .desc {
    grid-column: 1;
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  .track {
    position: relative;
    grid-column: 2;
    grid-row: 1;
    justify-self: end;
    box-sizing: border-box;
    width: var(--af-switch-w);
    height: var(--af-switch-h);
    border: var(--af-line-w) solid var(--af-switch-edge);
    border-radius: var(--af-radius-xs);
    background-color: transparent;
    forced-color-adjust: none;
    transition: var(--af-state-transition);
  }
  .knob,
  .spin {
    position: absolute;
    /* the border is inside the box: the inset counts from the outer edge */
    top: calc(var(--af-switch-inset) - var(--af-line-w));
    left: calc(var(--af-switch-inset) - var(--af-line-w));
    width: var(--af-switch-knob-size);
    height: var(--af-switch-knob-size);
  }
  .knob {
    border-radius: var(--af-radius-xs);
    background-color: var(--af-switch-knob);
    transition:
      transform var(--af-dur-knob-travel) var(--af-ease-out),
      var(--af-state-transition);
  }
  .spin {
    color: var(--af-switch-knob);
  }
  /* on: the fill runs under a transparent edge, so the hover fill alone recolours the whole track (one cue) */
  button[aria-checked="true"] .track {
    background-color: var(--af-switch-on);
    border-color: transparent;
  }
  button[aria-checked="true"] .knob {
    transform: translateX(var(--af-switch-travel));
    background-color: var(--af-switch-knob-on);
  }
  button[aria-checked="true"] .spin {
    transform: translateX(var(--af-switch-travel));
    color: var(--af-switch-knob-on);
  }
  @media (hover: hover) {
    :host(:not([error])) button[aria-checked="false"]:hover:not([aria-disabled="true"], [aria-busy="true"]) .track {
      border-color: var(--af-switch-edge-hover);
    }
    :host(:not([error])) button[aria-checked="true"]:hover:not([aria-disabled="true"], [aria-busy="true"]) .track {
      background-color: var(--af-switch-on-hover);
    }
  }
  /* pressed: the knob stretches toward the other side, its outer edge stays put (af-fields plays the travel) */
  button:active:not([aria-disabled="true"], [aria-busy="true"]) .knob {
    transform: translateX(var(--af-switch-lean)) scaleX(var(--af-knob-long));
    transition-duration: var(--af-dur-knob-press);
  }
  button[aria-checked="true"]:active:not([aria-disabled="true"], [aria-busy="true"]) .knob {
    transform: translateX(calc(var(--af-switch-travel) - var(--af-switch-lean))) scaleX(var(--af-knob-long));
  }
  /* not saved: the one red of the switch. The knob offset keeps the knob still while the edge grows from 1 to 2 px */
  :host([error]) .track {
    border: var(--af-rule-w) solid var(--af-switch-error);
  }
  :host([error]) .knob,
  :host([error]) .spin {
    top: calc(var(--af-switch-inset) - var(--af-rule-w));
    left: calc(var(--af-switch-inset) - var(--af-rule-w));
  }
  button[aria-disabled="true"] {
    opacity: var(--af-disabled-opacity);
    cursor: not-allowed;
  }
  button[aria-busy="true"] {
    cursor: progress;
  }
  /* the ring goes round the track, not the whole row */
  button:focus-visible {
    outline: none;
    box-shadow: none;
  }
  button:focus-visible .track {
    outline: var(--af-rule-w) solid var(--af-switch-focus);
    outline-offset: var(--af-focus-offset);
  }
  /* reduced motion: the knob jumps, the colours still ease */
  @media (prefers-reduced-motion: reduce) {
    .knob {
      transition: var(--af-state-transition);
    }
    button:active:not([aria-disabled="true"], [aria-busy="true"]) .knob {
      transform: none;
    }
    button[aria-checked="true"]:active:not([aria-disabled="true"], [aria-busy="true"]) .knob {
      transform: translateX(var(--af-switch-travel));
    }
  }
`;
