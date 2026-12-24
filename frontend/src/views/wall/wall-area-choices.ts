import { html, nothing, type TemplateResult } from "lit";
import type { Place } from "../../api/contract";
import { areaChoices } from "../../data/house";
import { t } from "../../i18n";
import "../../components/af-button";
import "./strings";
import { PLACE_NAME_MAX } from "./model";

/**
 * One tap fills the name with a Home Assistant room no place is named after yet; nothing when HA has none. Each room
 * is a button (pressed while it is the name), so the rooms read as something to tap, not as plain text.
 */
export function areaButtons(home: Parameters<typeof areaChoices>[0], places: readonly Place[], draft: string, choose: (name: string) => void): TemplateResult | typeof nothing {
  const groups = areaChoices(home, places);
  if (!groups.length) return nothing;
  const headings = groups.length > 1 || !!groups[0]?.floor;
  const chosen = draft.trim().toLocaleLowerCase();
  return html`<div class="areas-group" role="group" aria-labelledby="areas-label">
    <span class="group-hint" id="areas-label">${t("wall.areasLabel")}</span>
    ${groups.map(
      (g) =>
        html`${headings ? html`<span class="floor">${g.floor?.name ?? t("wall.areasOther")}</span>` : nothing}
          <div class="areas">
            ${g.areas.map((a) => {
              const name = a.name.slice(0, PLACE_NAME_MAX);
              const on = name.trim().toLocaleLowerCase() === chosen;
              return html`<af-button size="sm" icon=${on ? "check" : "plus-small"} toggle ?pressed=${on} @click=${() => choose(name)}>${a.name}</af-button>`;
            })}
          </div>`,
    )}
  </div>`;
}
