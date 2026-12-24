/** The typed number fields of the console: their markup, their keys and the write back after a commit. */
import type { AfField } from "../components/af-fields";
import { esc } from "./controls";

/** A labelled number field of the console: the axis word, then the shared value field with its unit. */
export function numField(id: string, axis: string, name: string, unit: string, type: "decimal" | "number", chars = 5): string {
  return `<span class="nf"><span class="ax">${esc(axis)}</span><af-field id="${id}" variant="value" chars="${chars}" type="${type}" unit="${esc(unit)}" accessible-name="${esc(name)}"></af-field></span>`;
}
/** A typed entry can differ from what takes effect (999 degrees, an empty field): once it is committed and drawn, write the value in effect. */
export function afterTyped(el: AfField, write: () => void): void {
  el.renderRoot.addEventListener(
    "change",
    () =>
      void el.updateComplete.then(async () => {
        // the field draws `value` only when it changed since its last draw: empty it first, or a value that equals the old one leaves the typed text standing
        el.value = "";
        await el.updateComplete;
        write();
      }),
  );
}
/** Keys of a typed field: the arrows step (Shift coarse, Alt fine) and Enter ends the typing; no key reaches the studio's shortcuts. */
export function fieldKeys(el: AfField, step: (dir: 1 | -1, e: KeyboardEvent) => void): void {
  el.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        step(e.key === "ArrowUp" ? 1 : -1, e);
      } else if (e.key === "Enter") el.renderRoot.querySelector("input")?.blur();
    },
    true,
  );
  el.addEventListener("keydown", (e) => e.stopPropagation());
}
