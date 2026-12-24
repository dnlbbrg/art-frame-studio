import { html, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import type { Place } from "../../api/contract";
import { t } from "../../i18n";
import "../../components/af-icon-button";
import "./strings";

/**
 * The walls in their order, each with its two arrows. Keyed by wall, so an arrow stays with its wall when the order
 * changes and never becomes the arrow of the wall that took its row.
 */
export function orderList(places: readonly Place[], busy: boolean, move: (id: string, dir: -1 | 1) => void): TemplateResult {
  const arrow = (p: Place, dir: -1 | 1, off: boolean): TemplateResult =>
    html`<af-icon-button
      icon="next"
      data-dir=${dir}
      style="rotate:${dir * 90}deg"
      label=${t(dir < 0 ? "wall.moveUp" : "wall.moveDown", { name: p.name })}
      ?disabled=${off || busy}
      @click=${() => move(p.id, dir)}
    ></af-icon-button>`;
  return html`<ul class="names">
    ${repeat(
      places,
      (p) => p.id,
      (p, i) => html`<li data-id=${p.id}><span>${p.name}</span>${arrow(p, -1, i === 0)}${arrow(p, 1, i === places.length - 1)}</li>`,
    )}
  </ul>`;
}

/** The arrow of a wall that was just used, or its other one when the wall reached that end. */
export function orderArrow(root: ParentNode, id: string, dir: -1 | 1): Element | null {
  const [same, other] = [dir, -dir].map((d) => root.querySelector(`li[data-id="${CSS.escape(id)}"] af-icon-button[data-dir="${d}"]`));
  return (same?.hasAttribute("disabled") ? other : same) ?? null;
}
