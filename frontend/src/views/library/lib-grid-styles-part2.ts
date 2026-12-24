import { css } from "lit";

/** The styles of the library grid (lib-grid) (part 2 of 2, in cascade order). */
export const libGridStylesPart2 = css`
  .caption .name.untitled {
    color: var(--af-text-3);
  }
  .caption .side {
    flex: 0 1 auto;
    max-width: 45%;
    color: var(--af-text-3);
    font: var(--af-type-meta);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .caption .state {
    font: var(--af-type-meta);
    color: var(--af-text-2);
  }
  .caption .state.bad {
    color: var(--af-danger-text);
  }
  .caption .state .swatch {
    --swatch: var(--af-danger);
    margin-right: var(--af-space-2);
  }
  /* upload states */
  .cell.queued .art {
    opacity: var(--af-dim-stale);
  }
  .scrim {
    position: absolute;
    z-index: var(--af-z-local-2);
    inset: auto 0 0 0;
    height: var(--af-scrim-height);
    background: linear-gradient(transparent, var(--af-on-image-scrim));
    pointer-events: none;
  }
  .status {
    position: absolute;
    z-index: var(--af-z-local-3);
    left: var(--af-space-2);
    right: var(--af-space-2);
    bottom: var(--af-space-2);
    color: var(--af-on-image);
    font: var(--af-type-meta);
    font-weight: var(--af-weight-strong);
    text-align: left;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    pointer-events: none;
  }
  /* The failure panel is the only red on an upload tile; progress stays neutral. */
  .fail {
    position: absolute;
    z-index: var(--af-z-local-4);
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--af-space-2);
    padding: var(--af-space-3);
    /* the tile keeps the board; the red icon and the message mark the failure (no wash, no edge strip) */
    background: var(--af-surface-sunken);
    border-radius: var(--af-radius-xs);
    color: var(--af-text-2);
    text-align: center;
    --af-icon-px: var(--af-icon-size);
    animation: fade-in var(--af-dur-base) var(--af-ease-out) both;
  }
  .fail af-icon {
    color: var(--af-danger-text);
  }
  .fail .msg {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    overflow: hidden;
    color: var(--af-text);
    font: var(--af-type-meta);
    text-wrap: balance;
  }
  /* the buttons never leave the tile or cover its message: they shrink with it (icon buttons on a phone) */
  .fail .btns {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--af-space-1);
    max-width: 100%;
  }
  .fail .btns > af-button {
    max-width: 100%;
  }
  .caption .state.bad {
    display: flex;
    align-items: baseline;
    min-width: 0;
  }
  /* pre, not nowrap: a space at the cut between stem and tail stays ("am See.jpg", not "amSee.jpg") */
  .file {
    display: flex;
    min-width: 0;
    max-width: 100%;
    font: var(--af-type-meta);
    white-space: pre;
  }
  .file .stem {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .file .tail {
    flex: none;
  }
  .fail .file {
    color: var(--af-text-2);
  }
  :host([narrow]) .fail {
    /* no gap and no room above and below: four lines of the reason, the name and the buttons fill the smallest tile */
    gap: 0;
    padding: 0 var(--af-space-1);
  }
  /* a phone tile is 105px wide: the icon's room goes to the reason, which carries the red instead */
  :host([narrow]) .fail > af-icon {
    display: none;
  }
  :host([narrow]) .fail .file {
    font: var(--af-type-caption);
  }
  /* never shrinks: a flex item with hidden overflow would lose its lines and the ellipsis with them */
  /* in a justified row beside a wide picture the tile is as low as 112px: the reason gives up lines (--lines, from the
     cell's height) before the name or the buttons leave the tile */
  :host([narrow]) .fail .msg {
    -webkit-line-clamp: var(--lines, 4);
    line-clamp: var(--lines, 4);
    flex: none;
    max-width: 100%;
    color: var(--af-danger-text);
    font: var(--af-type-caption);
    overflow-wrap: anywhere;
    hyphens: auto;
  }
  .bar {
    position: absolute;
    z-index: var(--af-z-local-3);
    left: 0;
    right: 0;
    bottom: 0;
    height: var(--af-sweep-w);
    overflow: hidden;
    background: color-mix(in srgb, var(--af-on-image) var(--af-sweep-track-share), transparent);
  }
  /* Progress runs over the dark scrim at the foot of the picture: a neutral white line in both themes.
     Red is kept for a failed upload (the .fail panel), never next to a picture in progress. */
  .bar i {
    position: absolute;
    inset: 0;
    background: var(--af-picture-progress, var(--af-on-image));
    transform: scaleX(var(--p, 0));
    transform-origin: left center;
    transition:
      transform var(--af-dur-base) var(--af-ease-linear),
      background-color var(--af-dur-base) var(--af-ease-std);
  }
  .bar.processing i {
    inset: 0 auto 0 0;
    width: 38%;
    transform: none;
    background: linear-gradient(90deg, transparent, var(--af-picture-progress, var(--af-on-image)), transparent);
    animation: band var(--af-dur-shimmer) var(--af-ease-linear) infinite;
  }
  .bar.done i {
    background: var(--af-success);
    transform: scaleX(1);
    animation: bar-out calc(2 * var(--af-dur-base)) var(--af-ease-std) var(--af-dur-exit) both;
  }
  @keyframes band {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(270%);
    }
  }
  @keyframes bar-out {
    to {
      opacity: 0;
    }
  }
  .job-actions {
    position: absolute;
    z-index: var(--af-z-local-4);
    right: var(--af-space-2);
    top: var(--af-space-2);
    display: flex;
    gap: var(--af-space-1);
  }
  .skeleton {
    height: 100%;
    border-radius: var(--af-radius-xs);
    background: var(--af-surface-sunken);
    position: relative;
    overflow: hidden;
  }
  .skeleton::after {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: 40%;
    background: linear-gradient(90deg, transparent, var(--af-pressed), transparent);
    animation: band var(--af-dur-shimmer) var(--af-ease-linear) infinite;
  }
  .sk-line {
    height: var(--af-space-3);
    width: 60%;
    margin-top: var(--af-space-3);
    background: var(--af-surface-sunken);
    border-radius: var(--af-radius-xs);
  }
  .marquee {
    position: absolute;
    z-index: var(--af-z-local-5);
    border: var(--af-line-w) solid var(--af-picture-select);
    background: var(--af-layer-hover);
    pointer-events: none;
  }
  /* narrow grids have no captions; titles show in the viewer (5.4.1) */
  :host([narrow]) .caption {
    display: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .cell.fresh {
      animation: none;
    }
    .actions {
      transition: none;
    }
    .art.pending::before {
      animation: none;
      opacity: var(--af-dim-stale);
    }
    .skeleton::after,
    .bar.processing i {
      animation: none;
      width: 100%;
      opacity: var(--af-disabled-opacity);
    }
    .art img {
      transition: none;
    }
  }
`;
