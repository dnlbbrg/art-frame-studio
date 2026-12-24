import { css, html, nothing, type TemplateResult } from "lit";

/**
 * The sign of work inside a control: a thin line along its bottom edge, a travelling segment while nobody knows how
 * long it takes, a bar that fills once the progress is known. It lies over the control, so nothing changes its size.
 * The control needs `position: relative`; the line takes the ink of its text.
 */
export const busyLineStyles = css`
  .run {
    position: absolute;
    inset: calc(-1 * var(--af-line-w));
    border-radius: inherit;
    overflow: hidden;
    pointer-events: none;
    animation: run-in var(--af-dur-fast) var(--af-ease-out);
  }
  .run i {
    position: absolute;
    inset: auto auto 0 0;
    width: var(--af-busy-seg);
    height: var(--af-busy-h);
    background: currentColor;
    animation: run var(--af-dur-segment) var(--af-ease-linear) infinite;
  }
  .run.known i {
    width: 100%;
    animation: none;
    transform: scaleX(var(--_done));
    transform-origin: left center;
    transition: transform var(--af-dur-base) var(--af-ease-out);
  }
  @keyframes run-in {
    from {
      opacity: 0;
    }
  }
  @keyframes run {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(calc(100% * 100 / 36));
    }
  }
  @keyframes run-still {
    50% {
      opacity: var(--af-disabled-opacity);
    }
  }
  /* reduced motion: the whole line breathes, a known progress still grows in steps */
  @media (prefers-reduced-motion: reduce) {
    .run i {
      width: 100%;
      animation: run-still var(--af-dur-pulse) var(--af-ease-linear) infinite;
    }
    .run.known i {
      transition: none;
    }
  }
`;

/** `progress` from 0 to 1, or null while it is not known. */
export function busyLine(shown: boolean, progress: number | null = null): TemplateResult | typeof nothing {
  if (!shown) return nothing;
  if (progress === null) return html`<span class="run" aria-hidden="true"><i></i></span>`;
  return html`<span class="run known" aria-hidden="true" style=${`--_done:${Math.min(1, Math.max(0, progress))}`}><i></i></span>`;
}
