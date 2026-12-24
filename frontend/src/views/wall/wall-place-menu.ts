import { t } from "../../i18n";
import type { MenuItem } from "../../components/af-menu";
import type { ActionItem } from "../mobile/m-actions";
import "./strings";

/** The place menu; the overview keeps its name and stays, so it offers neither rename nor delete. `goes` says what a delete of the place `id` takes along. */
export function placeMenu(overview: boolean, ownPhoto: boolean, several: boolean, goes = "", id = ""): MenuItem[] {
  return [
    ...(overview ? [] : [{ id: "rename", label: t("wall.rename") }]),
    { id: "background", label: t("wall.changeBackground") },
    ...(ownPhoto ? [{ id: "photo-edit", label: t("wall.photo.menuEdit") }] : []),
    { id: "photo-upload", label: t("wall.photo.menuUpload") },
    ...(several ? [{ id: "order", label: t("wall.reorder") }] : []),
    ...(overview ? [] : [{ id: "delete", label: t("wall.delete"), destructive: true, hold: "short" as const, hint: goes, about: id }]),
  ];
}

const ICONS: Record<string, string> = { rename: "pencil", background: "camera", "photo-edit": "crop", "photo-upload": "upload", order: "menu", delete: "trash" };

/** The same menu as the narrow sheet's actions. */
export function placeActions(items: readonly MenuItem[]): ActionItem[] {
  return items.map((m) => ({ id: m.id, label: m.label, icon: ICONS[m.id], note: m.hint, hold: m.hold, about: m.about, destructive: m.destructive }));
}
