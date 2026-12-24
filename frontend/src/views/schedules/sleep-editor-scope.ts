import { html, type TemplateResult } from "lit";
import type { FrameEntry, Place } from "../../api/contract";
import "../../components/af-icon";
import "../../components/af-list-item";
import "../../components/af-menu";
import { t } from "../../i18n";
import { scopeText, type Names } from "./sleep-logic";
import "./strings";

/** "Gilt für": the whole home, a place or one frame. */
export function renderScope(target: string, places: Place[], frames: FrameEntry[], names: Names, choose: (target: string) => void): TemplateResult {
  const items = [
    { id: "home", label: t("sched.sleep.scopeHome") },
    ...places.map((p) => ({ id: `place:${p.id}`, label: scopeText({ target_type: "place", target_id: p.id }, names, places) })),
    ...frames.map((f) => ({ id: `frame:${f.info.device_id}`, label: f.info.name })),
  ].map((i) => ({ ...i, checked: i.id === target }));
  return html`<div>
    <div class="label">${t("sched.sleep.edScope")}</div>
    <af-menu label=${t("sched.sleep.edScope")} .items=${items} @af-select=${(e: CustomEvent<{ id: string }>) => choose(e.detail.id)}>
      <af-list-item slot="trigger" class="scope">
        ${items.find((i) => i.checked)?.label ?? ""}
        <af-icon slot="trailing" name="chevron-down"></af-icon>
      </af-list-item>
    </af-menu>
  </div>`;
}
