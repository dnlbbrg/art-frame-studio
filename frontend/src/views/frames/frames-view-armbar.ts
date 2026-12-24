/** The bar of an armed library picture on the Rahmen page: which picture waits for a frame, and the way out. */
import { css, html, type TemplateResult } from "lit";
import type { ImageEntry } from "../../api/contract";
import { t } from "../../i18n";
import "../../components/af-button";
import "../../components/af-image";
import "./strings";

export function armbar(image: ImageEntry, cancel: (e: MouseEvent) => void): TemplateResult {
  const title = image.title?.trim();
  return html`<div class="armrow">
    <div class="armbar" role="status">
      <af-image src=${image.thumb_url} avg-color=${image.avg_color} alt="" eager></af-image>
      <span>${title ? t("frames.arm.prompt", { title }) : t("frames.arm.promptPicture")}</span>
      <af-button variant="quiet" @click=${cancel}>${t("action.cancel")}</af-button>
    </div>
  </div>`;
}

export const armbarStyles = css`
  /* the row pinned to the page's end; beside the tray it takes the board's columns, so the bar never covers a picture */
  .armrow {
    position: sticky;
    bottom: calc(var(--af-space-4) + var(--af-safe-bottom));
    z-index: var(--af-z-selection-bar);
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    margin: calc(-1 * (var(--af-control-h-lg) + var(--af-space-4) * 2)) 0 var(--af-space-4);
    padding-inline: var(--af-gutter);
    pointer-events: none;
  }
  :host([side]) .armrow {
    padding-inline: var(--fr-inline);
  }
  .armbar {
    display: flex;
    align-items: center;
    gap: var(--af-space-3);
    width: min(var(--af-measure), 100%);
    padding: var(--af-space-2) var(--af-space-2) var(--af-space-2) var(--af-space-3);
    background: var(--af-surface-raised);
    border-radius: var(--af-radius-md);
    box-shadow: var(--af-shadow-float);
    font: var(--af-type-ui);
    pointer-events: auto;
    animation: rise var(--af-dur-base) var(--af-ease-out);
  }
  .armbar af-image {
    flex: none;
    width: var(--af-thumb-xs);
    height: var(--af-thumb-sm);
    border-radius: var(--af-radius-xs);
  }
  .armbar span {
    flex: 1;
    min-width: 0;
    text-wrap: pretty;
  }
  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(var(--af-shift-under));
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .armbar {
      animation: none;
    }
  }
`;
