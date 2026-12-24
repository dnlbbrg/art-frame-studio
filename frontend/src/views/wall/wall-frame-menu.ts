import type { MenuItem } from "../../components/af-menu";
import { t } from "../../i18n";
import "./strings";

/** What changes a frame on the wall: its buttons' menu and the phone's sheet. `slots`: the photo has default spots. */
export function frameMenuItems(slots: boolean, removable: boolean): MenuItem[] {
  return [
    { id: "rotate", label: t("wall.rotate"), icon: "rotate", shortcut: "R" },
    ...(slots ? [{ id: "slot", label: t("wall.defaultSlot"), icon: "wall" }] : []),
    ...(removable ? [{ id: "remove", label: t("wall.removeFromPlace"), icon: "trash", destructive: true }] : []),
  ];
}

/** The right click menu of a frame: what anyone may do first, what changes the wall after a divider. */
export function contextMenuItems(admin: boolean, slots: boolean, removable: boolean): MenuItem[] {
  return [
    { id: "pick", label: t("frame.pickImage"), icon: "library" },
    { id: "details", label: t("wall.ctxDetails"), icon: "info" },
    ...(admin
      ? [{ id: "move", label: t("wall.ctxMove"), icon: "edit" }, ...frameMenuItems(slots, removable).map((item) => (item.id === "remove" ? { ...item, shortcut: t("wall.keyDelete") } : item))]
      : []),
  ];
}
