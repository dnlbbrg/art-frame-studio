/** Which tile gets the keyboard back when the viewer or the editor closes, as after a dialog. */
import type { ImageEntry } from "../../api/contract";
import { deepActiveElement, showsFocusRing } from "../../styles/focus";
import type { LibGrid } from "./lib-grid";

export class ViewerFocus {
  private id = "";
  private at = -1;

  /** The picture on screen in the viewer or the editor, and its place in the list. */
  note(id: string, list: readonly ImageEntry[]): void {
    const at = list.findIndex((i) => i.id === id);
    // a picture that leaves the list while it is open (trashed) keeps the place it had
    if (at >= 0 || id !== this.id) this.at = at;
    this.id = id;
  }

  /**
   * Onto that picture's tile, or the one that took its place (trashed there). Whoever holds the focus keeps it.
   * The focus stays only where it draws a ring: a focused tile holds its hover actions open, which after a
   * mouse click reads as stuck. Tab goes on from that tile either way.
   */
  restore(grid: LibGrid | undefined, list: readonly ImageEntry[]): void {
    if (document.activeElement && document.activeElement !== document.body) return;
    const next = list.find((i) => i.id === this.id) ?? (this.at < 0 ? undefined : list[Math.min(this.at, list.length - 1)]);
    if (!next || !grid) return;
    grid.focusKeyed(next.id, true);
    // queued behind the grid's own focus call
    void grid.updateComplete.then(() => {
      const tile = deepActiveElement();
      if (tile?.localName === "af-thumb" && !showsFocusRing(tile)) tile.blur();
    });
  }
}
