import type { ReactiveController, ReactiveControllerHost } from "lit";

/** The inner control of an `af-icon-button` host, which is what takes focus. */
export const control = (host: Element | null): HTMLElement | null => host?.shadowRoot?.querySelector("button") ?? null;

interface Box {
  left: number;
  top: number;
  width: number;
}

/**
 * The cell an arrow key, Home or End leads to in the tray's wrapped grid, judged by where the cells are drawn: one
 * cell sideways, the nearest one a row up or down, the first or the last. The same cell when there is nowhere to go,
 * -1 for any other key.
 */
export function tileMove(key: string, boxes: readonly Box[], from: number): number {
  const last = boxes.length - 1;
  if (key === "Home") return last < 0 ? -1 : 0;
  if (key === "End") return last;
  if (key === "ArrowLeft") return Math.max(0, from - 1);
  if (key === "ArrowRight") return Math.min(last, from + 1);
  if (key !== "ArrowUp" && key !== "ArrowDown") return -1;
  const here = boxes[from];
  if (!here) return -1;
  const rows = [...new Set(boxes.map((b) => Math.round(b.top)))].sort((a, b) => a - b);
  const row = rows[rows.indexOf(Math.round(here.top)) + (key === "ArrowUp" ? -1 : 1)];
  if (row === undefined) return from;
  const middle = here.left + here.width / 2;
  let best = from;
  let gap = Infinity;
  boxes.forEach((b, i) => {
    if (Math.round(b.top) !== row || Math.abs(b.left + b.width / 2 - middle) >= gap) return;
    gap = Math.abs(b.left + b.width / 2 - middle);
    best = i;
  });
  return best;
}

/**
 * One tab stop for the tray's pictures, however many it has loaded: the picture last focused (the first at the
 * start), with its enlarge button. The arrow keys, Home and End move between the pictures, so a keyboard user passes
 * the whole list with one Tab.
 */
export class TrayRoving implements ReactiveController {
  private stop = "";

  constructor(private readonly host: ReactiveControllerHost & HTMLElement) {
    host.addController(this);
  }

  hostConnected(): void {
    this.host.addEventListener("keydown", this.onKey);
    this.host.addEventListener("focusin", this.onFocusIn);
  }

  hostDisconnected(): void {
    this.host.removeEventListener("keydown", this.onKey);
    this.host.removeEventListener("focusin", this.onFocusIn);
  }

  /** Puts the focus on a picture; on the tab stop, else the search, when that picture is no longer listed. */
  focus(id: string, options: FocusOptions): void {
    const root = this.host.shadowRoot;
    const tile = root?.querySelector<HTMLElement>(`.cell[data-id="${CSS.escape(id)}"] .tile`) ?? root?.querySelector<HTMLElement>(".tile:not([no-tab])");
    (tile ?? control(root?.querySelector(".search-toggle") ?? null))?.focus(options);
  }

  /** Whether this picture holds the tab stop: the one last focused while it is still listed, else the first. */
  isStop(id: string, images: readonly { id: string }[]): boolean {
    return id === (images.some((i) => i.id === this.stop) ? this.stop : images[0]?.id);
  }

  private readonly onFocusIn = (e: FocusEvent): void => {
    const id = e.composedPath().find((n): n is HTMLElement => n instanceof HTMLElement && n.classList.contains("cell"))?.dataset.id;
    if (!id || id === this.stop) return;
    this.stop = id;
    this.host.requestUpdate();
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const tile = e.composedPath()[0];
    if (!(tile instanceof HTMLElement) || !tile.classList.contains("tile")) return;
    const cells = [...(this.host.shadowRoot?.querySelectorAll<HTMLElement>(".cell[data-id]") ?? [])];
    const to = tileMove(
      e.key,
      cells.map((c) => c.getBoundingClientRect()),
      cells.indexOf(tile.closest<HTMLElement>(".cell") as HTMLElement),
    );
    if (to < 0) return;
    e.preventDefault();
    cells[to]?.querySelector<HTMLElement>(".tile")?.focus();
  };
}
