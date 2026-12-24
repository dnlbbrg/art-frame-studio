// @vitest-environment happy-dom
// Handing the focus back to a tile: no jump for one that shows (L6), a far one is rendered first, and a finished job never scrolls.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ImageEntry } from "../../src/api/contract";
import type { GridItem, LibGrid } from "../../src/views/library/lib-grid";
import "../../src/views/library/lib-grid";

afterEach(() => document.body.replaceChildren());

const items = Array.from({ length: 300 }, (_, n): GridItem => ({
  kind: "image",
  key: `img-${n}`,
  image: { id: `img-${n}`, title: "", albums: [], width: 1200, height: 1600, thumb_url: "" } as unknown as ImageEntry,
}));

async function grid() {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  const el = document.createElement("lib-grid") as LibGrid;
  el.items = items;
  document.body.append(el);
  await el.updateComplete;
  const scroller = {
    scrollTop: 0,
    clientHeight: 600,
    scrollTo: vi.fn(({ top }: { top: number }) => (scroller.scrollTop = top)),
    getBoundingClientRect: () => ({ top: 0 }) as DOMRect,
    removeEventListener: () => {},
  };
  (el as unknown as { scroller: unknown }).scroller = scroller;
  el.shadowRoot!.querySelector<HTMLElement>(".surface")!.getBoundingClientRect = () => ({ top: -scroller.scrollTop }) as DOMRect;
  return { el, scroller };
}

const tile = (el: LibGrid, key: string): Element | null => el.shadowRoot!.querySelector(`.cell[data-key="${key}"] .tile`);

describe("focusKeyed", () => {
  it("leaves the scroll position for a tile that shows in part, and only then", async () => {
    const { el, scroller } = await grid();
    scroller.scrollTop = 100;
    el.focusKeyed("img-0", true);
    expect(scroller.scrollTo).not.toHaveBeenCalled();
    el.focusKeyed("img-0");
    expect(scroller.scrollTo).toHaveBeenCalledWith({ top: 0 });
  });

  it("scrolls when only the margin above or the caption below a tile is in view", async () => {
    const { el, scroller } = await grid();
    const { layout } = el as unknown as { layout: { cells: { y: number; h: number }[] } };
    const { y, h } = layout.cells[20]!;
    for (const top of [y - scroller.clientHeight - 10, y + h + 5]) {
      scroller.scrollTo.mockClear();
      scroller.scrollTop = top;
      el.focusKeyed("img-20", true);
      expect(scroller.scrollTo).toHaveBeenCalledTimes(1);
    }
  });

  it("renders and focuses a tile far outside the window", async () => {
    const { el } = await grid();
    expect(tile(el, "img-250")).toBeNull();
    el.focusKeyed("img-250", true);
    await el.updateComplete;
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).not.toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(tile(el, "img-250"));
  });
});

describe("handOn", () => {
  it("takes a neighbour when the arrived picture is not rendered, without scrolling there", async () => {
    const { el, scroller } = await grid();
    const job = { id: "1", state: "uploading", title: "a", progress: 0.5 } as unknown as Extract<GridItem, { kind: "job" }>["job"];
    el.items = [{ kind: "job", key: "job:1", job }, ...items];
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>('.cell[data-key="job:1"] .tile')!.focus();
    expect(el.shadowRoot!.activeElement).not.toBeNull();
    el.handOn({ ...job, state: "done", image: { id: "img-299" } as ImageEntry });
    el.items = [...items];
    await el.updateComplete;
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(tile(el, "img-0"));
    expect(scroller.scrollTo).not.toHaveBeenCalled();
  });
});
