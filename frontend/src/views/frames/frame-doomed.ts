import { css, html, nothing, type TemplateResult } from "lit";
import { t } from "../../i18n";
import "../../components/af-confirm";
import "../../components/af-help";
import "../../components/af-icon";
import "../../components/af-image";

/** The picture a confirmation is about, in the dialog's slot: its thumbnail and title, and what is safe about it. */
export const doomedStyles = css`
  .doomed {
    display: flex;
    align-items: center;
    gap: var(--af-space-3);
    margin-top: var(--af-space-4);
    padding: var(--af-space-3);
    background: var(--af-surface-sunken);
    border-radius: var(--af-radius-sm);
  }
  .doomed af-image {
    flex: none;
    width: var(--af-thumb-short);
    height: var(--af-thumb-long);
    border-radius: var(--af-radius-xs);
  }
  .doomed-text {
    min-width: 0;
  }
  .doomed-title {
    font: var(--af-type-picture);
    overflow-wrap: anywhere;
  }
  .doomed-saved {
    display: flex;
    align-items: center;
    gap: var(--af-space-1);
    margin-top: var(--af-space-1);
    color: var(--af-success-text);
    font: var(--af-type-meta);
  }
`;

export function renderDoomed(thumb: string, title: string | null, saved: boolean): TemplateResult {
  return html`<div class="doomed">
    <af-image src=${thumb} alt="" eager></af-image>
    <div class="doomed-text">
      <div class="doomed-title">${title ?? t("common.untitled")}</div>
      ${saved ? html`<div class="doomed-saved"><af-icon name="check" size="16"></af-icon>${t("frames.delete.saved")}</div>` : nothing}
    </div>
  </div>`;
}

export interface DeleteOldest {
  open: boolean;
  busy: boolean;
  frame: string;
  oldest: { album_id: number; proxied_thumb_url: string; title: string | null } | null | undefined;
  onCancel: () => void;
  onConfirm: () => void;
}

/** The question before a frame's oldest picture goes for good: the picture itself, and a button that is held. */
export function renderDeleteOldest(d: DeleteOldest): TemplateResult {
  return html`<af-confirm
    ?open=${d.open}
    ?busy=${d.busy}
    heading=${t("frames.delete.title", { frame: d.frame })}
    text=${t("frames.delete.text")}
    confirm-label=${t("frames.delete.confirm")}
    irreversible
    about=${d.oldest?.album_id ?? ""}
    @af-cancel=${d.onCancel}
    @af-confirm=${d.onConfirm}
  >
    <af-help text topic="help.frame.deleteOldest"></af-help>
    ${d.oldest ? renderDoomed(d.oldest.proxied_thumb_url, d.oldest.title, true) : nothing}
  </af-confirm>`;
}
