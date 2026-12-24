/** The real content of the library's empty states (af-empty's object slot): the library's pictures and the household's frames. */
import { css, html, nothing, type TemplateResult } from "lit";
import { arrivalFor, orientationFor } from "../../data/delivery";
import { frameLook, homeLongest, slotScale } from "../../data/frame-specs";
import type { Store } from "../../data/store";
import { SIZE } from "../../styles/sizes";
import "../../components/af-frame";
import "../../components/af-thumb";

/** How many of the library's own pictures stand in the object slot (wide, narrow). */
const PICTURES_WIDE = 5;
const PICTURES_NARROW = 3;

/** The library's own pictures in a row: real content for the object slot, never a drawing. */
export function picturesRow(store: Store, narrow: boolean, slot = "object"): TemplateResult | typeof nothing {
  const list = (store.library({ view: "all" })?.images ?? []).slice(0, narrow ? PICTURES_NARROW : PICTURES_WIDE);
  if (!list.length) return nothing;
  return html`<div class="pics" slot=${slot || nothing} aria-hidden="true" inert>${list.map((image) => html`<af-thumb .image=${image} ratio="3/4"></af-thumb>`)}</div>`;
}

/** The household's frames with their last picture: real content for the object slot (a frame without one is not drawn). */
export function framesRow(store: Store, narrow: boolean): TemplateResult | typeof nothing {
  const frames = store.state.frames;
  const shown = frames.filter((f) => f.current_url);
  if (!shown.length) return nothing;
  const slot = narrow ? SIZE.frameMini : SIZE.tileMin;
  return html`<div class="household" slot="object" aria-hidden="true" inert>
    ${shown.map((f) => {
      const look = frameLook(f.info);
      return html`<span class="frame-wrap"
        ><af-frame
          shadow
          orientation=${orientationFor(f.info.mounting)}
          .scale=${slotScale(look, slot, homeLongest(frames))}
          gen=${look.gen}
          size=${look.size}
          color=${look.color}
          src=${f.current_url ?? ""}
          avg-color=${f.avg_color ?? ""}
          alt=${f.current_title ?? ""}
          .mat=${f.info.mat_percent}
          state="idle"
          .arrival=${arrivalFor(store.lastDelivery(f.info.device_id), f.confirm_stats, Date.now())}
        ></af-frame
        ><span class="name">${f.info.name}</span></span
      >`;
    })}
  </div>`;
}

export const objectStyles = css`
  /* the library's own pictures and the household's frames stand in the object slot, on the page ground */
  .pics,
  .household {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: center;
    gap: var(--af-space-4);
    max-width: 100%;
  }
  /* one row on the narrowest phone too: the pictures give way, a lone third one would push the actions down */
  .pics {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, var(--af-thumb-lg));
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--af-space-2);
  }
  :host([size="narrow"]) .filters {
    flex-direction: column;
    align-items: stretch;
  }
  .pics-group {
    display: grid;
    gap: var(--af-space-3);
    justify-items: center;
  }
  .pics-title {
    font: var(--af-type-caption);
    color: var(--af-text-2);
  }
  .pics af-thumb {
    width: 100%;
  }
  /* the frames hang on one centre line, their names under them on one common line */
  .household {
    align-items: stretch;
    gap: var(--af-space-8);
  }
  .household .frame-wrap {
    display: grid;
    grid-template-rows: 1fr auto;
    place-items: center;
    gap: var(--af-space-3);
  }
  .household .name {
    width: 0;
    min-width: 100%;
    font: var(--af-type-caption);
    color: var(--af-text-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .household af-frame {
    pointer-events: none;
  }
`;
