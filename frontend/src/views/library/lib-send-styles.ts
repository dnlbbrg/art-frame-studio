/** The send dialog's styles (lib-send). */
import { css } from "lit";

export const sendStyles = css`
  :host {
    display: contents;
  }
  /* wide: the picture on the left (about 40 %), the frames on the right; both start on one line */
  .cols {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    gap: var(--af-space-6);
    align-items: start;
    padding: var(--af-space-4) var(--af-sheet-inset) var(--af-space-6);
  }
  .cols.narrow {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--af-space-6);
  }
  .col {
    display: grid;
    gap: var(--af-space-6);
    align-content: start;
    min-width: 0;
  }
  .block {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--af-space-2);
    align-content: start;
  }
  .label {
    font: var(--af-type-ui-strong);
  }
  /* the preview is as high as its share of the dialog allows and never wider than its column */
  .stage {
    --_h: calc(var(--af-thumb-lg) * 3);
    display: grid;
    justify-items: start;
    gap: var(--af-space-2);
  }
  .stage.narrow {
    --_h: calc(100dvh / 3);
  }
  .stage .crop {
    width: min(100%, calc(var(--_h) * var(--_ar)));
  }
  .caption,
  .hint {
    margin: 0;
    color: var(--af-text-2);
    font: var(--af-type-meta);
    text-wrap: pretty;
  }
  .thumbs {
    display: flex;
    flex-wrap: wrap;
    gap: var(--af-space-2);
  }
  .thumbs .crop {
    width: var(--af-thumb-md);
  }
  .pairs {
    display: grid;
    gap: var(--af-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .pairs li {
    display: flex;
    align-items: center;
    gap: var(--af-space-3);
    min-width: 0;
  }
  .pairs .crop {
    flex: none;
    width: var(--af-thumb-sm);
  }
  .pairs span {
    min-width: 0;
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  .pairs b {
    color: var(--af-text);
    font: var(--af-type-ui);
  }
  .room {
    margin: var(--af-space-3) 0 var(--af-space-1);
    color: var(--af-text-2);
    font: var(--af-type-meta);
  }
  .room:first-child {
    margin-top: 0;
  }
  /* the rows hang by their own inset, so the checkbox, the labels and the notes share the column's left edge */
  .list {
    margin-inline: calc(-1 * var(--af-row-inset));
  }
  .room {
    margin-inline-start: var(--af-row-inset);
  }
  af-list-item {
    display: block;
  }
  /* every preview tile shares one height and sits centred in a lead box as wide as the widest, so every frame
     name starts at one x whether the frame hangs portrait or landscape */
  .lead {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    inline-size: var(--af-thumb-md);
    block-size: var(--af-space-10);
  }
  .lead .crop {
    block-size: 100%;
  }
  .assumed {
    margin: var(--af-space-3) 0 0;
    font: var(--af-type-meta);
    color: var(--af-text-2);
    text-wrap: pretty;
  }
  /* the wrapper takes the sheet footer's row; the button fills it like the cancel beside or above it */
  .send {
    display: inline-flex;
  }
  .send af-button {
    flex: 1;
  }
  /* on a phone the two actions are equal halves, like every sheet footer */
  .send.narrow {
    flex: 1 1 calc((100% - var(--af-space-3)) / 2);
    min-width: fit-content;
  }
  af-notice.offline,
  af-notice.gone {
    margin: var(--af-space-2) var(--af-sheet-inset) 0;
  }
  .empty {
    margin: 0;
    padding: var(--af-space-6) var(--af-sheet-inset);
    color: var(--af-text-2);
  }
  .reveal {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--af-space-2);
    animation: reveal var(--af-dur-base) var(--af-ease-out) both;
  }
  @keyframes reveal {
    from {
      opacity: 0;
      transform: translateY(calc(-1 * var(--af-space-1)));
    }
  }
  .problem {
    color: var(--af-danger-text);
    font: var(--af-type-meta);
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  /* narrow: the helper takes its own line above the buttons */
  .grow.alone {
    flex-basis: 100%;
  }
  @media (prefers-reduced-motion: reduce) {
    .reveal {
      animation: none;
    }
  }
`;
