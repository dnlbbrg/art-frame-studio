/** One row of the studio's menus. */
import { comboHtml, keyOs, type KeyId } from "../components/keycaps";
import { esc } from "./controls";
import { icon } from "./icons";

/** A menu row; `kbd` is its shortcut, drawn with the same caps as the shortcut overview. */
export type MenuEntry = "-" | { label: string; kbd?: KeyId[]; icon?: string; run: () => void };

/** The markup of one menu row (the content of an `af-list-item`): icon, label, then the shortcut's caps at the right edge. */
export function menuRowHtml(it: { label: string; kbd?: KeyId[] | undefined; icon?: string | undefined }, os = keyOs()): string {
  return `${it.icon ? `<span slot="leading">${icon(it.icon, "s16")}</span>` : ""}${esc(it.label)}${it.kbd ? `<span class="kbd" slot="trailing">${comboHtml(it.kbd, os)}</span>` : ""}`;
}
