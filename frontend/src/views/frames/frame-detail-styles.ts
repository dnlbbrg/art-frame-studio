/** The frame detail page itself: the two layouts, the stage, its caption and the notices. */
import { css } from "lit";

export const frameDetailStyles = css`
  :host {
    display: block;
    min-width: 0;
    container-type: inline-size;
  }
  a {
    color: inherit;
  }
  .detail {
    min-height: var(--_fill, 0px);
  }
  /* a frame that is gone: the page of the list without frames (title on the gutter, the statement centred in the free area) */
  .missing {
    display: flex;
    flex-direction: column;
    min-height: var(--_fill, 0px);
    padding: var(--af-page-top) var(--fr-inline) var(--af-page-end);
  }
  .missing af-empty {
    flex: 1;
  }
  /* ------------------------------------------------------------ wide: wall left, page ground right */
  /* the wall and the page ground run under the shell's dock padding to the bottom edge, so the
     stage column never ends above the dock while the side column runs on (no seam under the dock) */
  .detail.wide {
    display: grid;
    grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
    align-items: start;
    min-height: calc(var(--_fill, 0px) + var(--af-dock-h, 0px));
    margin-bottom: calc(-1 * var(--af-dock-h, 0px));
  }
  .wide .stage-col {
    position: sticky;
    top: 0;
    display: flex;
    flex-direction: column;
    height: var(--_fill, 100vh);
    min-height: var(--af-stage-min-h);
    padding: var(--af-space-6) var(--af-space-8) var(--af-space-6) var(--fr-inline);
  }
  /* a switch to another frame: the facts wait for its battery forecast, then fade in once */
  .holding.wide .side > :not(.nav-row),
  .holding.one > :not(.top):not(.control-dock) {
    opacity: 0;
  }
  .wide .side {
    align-self: stretch;
    min-width: 0;
    padding: var(--af-space-6) var(--fr-inline) calc(var(--af-space-16) + var(--af-dock-h, 0px)) var(--af-space-10);
    background: var(--af-surface-ground);
    box-shadow: calc(-1 * var(--af-line-w)) 0 0 var(--af-line);
  }
  .stage {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 0;
  }
  .stage af-frame {
    --af-frame-w: var(--frame-w, 60%);
  }
  .caption {
    text-align: center;
    padding: var(--af-space-3) 0 var(--af-space-4);
  }
  .picture {
    margin: 0;
    font: var(--af-type-picture-lg);
    text-wrap: balance;
  }
  /* an unknown picture is no headline: where it came from is a plain line (the frame's name heads the page) */
  .source {
    margin: 0;
    font: var(--af-type-ui);
    font-weight: var(--af-weight-regular);
    color: var(--af-text-2);
  }
  .meta {
    font: var(--af-type-meta);
    color: var(--af-text-2);
  }
  .caption .meta,
  .caption .why {
    margin: var(--af-space-1) 0 0;
  }
  .caption .why {
    font: var(--af-type-ui);
    font-weight: var(--af-weight-regular);
    overflow-wrap: anywhere;
    text-wrap: balance;
  }
  /* "Steht auf dem Kopf? Umdrehen": one tap next to the picture, tapped again it turns back */
  .flip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0 var(--af-space-1);
    margin-top: var(--af-space-2);
    font: var(--af-type-meta);
    color: var(--af-text-2);
  }
  /* ------------------------------------------------------------ one column */
  .detail.one {
    display: flex;
    flex-direction: column;
  }
  .one .top {
    padding: var(--af-space-4) var(--fr-inline) 0;
  }
  /* one column: the stage is as tall as the frame (sized by stageRoom) plus its caption */
  .one .stage {
    margin-top: var(--af-space-4);
  }
  /* the first section's divider keeps the section gap below the control bar */
  .one .body {
    padding: 0 var(--fr-inline) var(--af-space-12);
  }
  /* the frame's name in the page type on every width (the narrow token is smaller) */
  h1 {
    margin: 0;
    font: var(--af-type-page);
    overflow-wrap: anywhere;
  }
  /* the summary stands above the picture and wraps rather than cut the size; the rest of the description stands under it */
  .one .about {
    margin: var(--af-space-1) 0 0;
    font: var(--af-type-meta);
    color: var(--af-text-2);
  }
  .one .below {
    margin-top: var(--af-space-3);
    font: var(--af-type-meta);
    color: var(--af-text-2);
  }
  /* one type role for the whole note under the picture */
  .one .below .hangs {
    margin: 0;
    font: inherit;
  }
  .hangs,
  .where {
    margin: var(--af-space-1) 0 0;
    font: var(--af-type-ui);
    font-weight: var(--af-weight-regular);
    color: var(--af-text-2);
  }
  /* never reported: the statement sits on the page ground beside the frame, not centred in the whole area */
  .one af-empty.never {
    margin-inline: var(--fr-inline);
  }
  af-empty.never {
    min-height: 0;
    padding: var(--af-space-6) 0 0;
    align-content: start;
  }
  /* ------------------------------------------------------------ notices and tickets */
  /* the notices close the header block: a flow of their own (sectionStyles), the first one at the flow gap */
  .notices {
    display: flex;
    flex-direction: column;
    margin-top: var(--af-info-flow);
  }
  .notices:empty {
    display: none;
  }
  .one .notices {
    margin: var(--af-info-flow) var(--fr-inline) 0;
  }
  /* a ticket on the page is an in-page card(raised, --af-border, no shadow), not a floating
     layer: the flat ticket drops its float shadow and radius, the host draws the border and the corner; the clip
     keeps the float shadow of the one line receipt form, which flat does not reset, inside the card */
  .notices af-ticket {
    width: 100%;
    border: var(--af-border);
    border-radius: var(--af-radius-md);
    overflow: clip;
  }
  .more-jobs-list {
    padding-block-end: var(--af-space-2);
  }
`;
