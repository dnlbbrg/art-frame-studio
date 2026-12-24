// @vitest-environment happy-dom
/**
 * Selecting a frame by touch and by its right click menu, and what the stage keeps its labels off. A selection is only
 * cleared by a press and a click on bare wall.
 */
import { describe, expect, it, vi } from "vitest";
import type { Placement } from "../src/api/contract";
import type { AfWallStage } from "../src/views/wall/wall-stage";
import { mount, settle } from "./helpers/wall-view-rig";

const obstacles = vi.hoisted(() => [] as { x: number; y: number; w: number; h: number }[][]);
vi.mock("../src/views/wall/labels", async (original) => {
  const real = await original<typeof import("../src/views/wall/labels")>();
  return {
    ...real,
    placeWallLabel: (...args: Parameters<typeof real.placeWallLabel>) => {
      obstacles.push([...args[3]]);
      return real.placeWallLabel(...args);
    },
  };
});

type Internals = { selectedId: string; editing: boolean; enterEdit: () => Promise<void> };

async function rig(size: "wide" | "narrow" = "wide") {
  const { view } = await mount("default", size);
  await settle(view);
  const v = view as unknown as Internals;
  const stage = view.shadowRoot!.querySelector("af-wall-stage") as AfWallStage;
  const root = stage.shadowRoot!;
  const slots = () => [...root.querySelectorAll<HTMLElement>(".slot")];
  const rest = async (): Promise<void> => {
    await settle(view);
    await stage.updateComplete;
    await settle(view);
  };
  return { view, v, stage, root, slots, rest };
}

const press = (el: Element): void => void el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerType: "touch", button: 0 }));

describe("a touch the system cancels", () => {
  type Draft = Internals & { draft: Placement[]; canUndo: boolean; dirty: boolean };

  async function editing() {
    const r = await rig("narrow");
    const v = r.view as unknown as Draft;
    await v.enterEdit();
    await r.rest();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 600, 400));
    (HTMLElement.prototype as { setPointerCapture?: unknown }).setPointerCapture ??= () => undefined;
    const slot = r.slots()[1]!;
    press(slot);
    await r.rest();
    const at = (type: string, el: Element, pointerId: number, clientX: number, clientY: number) =>
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, pointerType: "touch", pointerId, button: 0, clientX, clientY }));
    return { ...r, v, at, id: slot.dataset.id!, before: structuredClone(v.draft) };
  }

  for (const [gesture, start] of [
    ["drag", "slot"],
    ["corner resize", "handle"],
    ["pinch", "pinch"],
  ] as const) {
    it(`puts the frame back after a ${gesture}: nothing to undo, nothing to save`, async () => {
      const { v, root, at, id, before, rest } = await editing();
      const slot = root.querySelector(`.slot[data-id="${id}"]`)!;
      const target = start === "handle" ? slot.querySelector("af-resize-handle")! : slot;
      const viewport = root.querySelector(".viewport")!;
      at("pointerdown", target, 1, 100, 100);
      if (start === "pinch") at("pointerdown", slot, 2, 200, 100);
      at("pointermove", viewport, 1, start === "pinch" ? 40 : 170, start === "pinch" ? 100 : 150);
      await rest();
      expect(v.draft, "the preview moved it").not.toEqual(before);
      at("pointercancel", viewport, 1, 170, 150);
      await rest();
      expect(v.draft).toEqual(before);
      expect([v.canUndo, v.dirty]).toEqual([false, false]);
      vi.restoreAllMocks();
    });
  }

  for (const second of ["corner", "other frame"] as const) {
    it(`keeps a drag as one undo step when a second finger lands on ${second === "corner" ? "a corner" : "another frame"}`, async () => {
      const { v, stage, root, at, id, before, rest } = await editing();
      (stage as unknown as { zoom: unknown }).zoom = null; // a tablet does not zoom into the selected frame
      const viewport = root.querySelector(".viewport")!;
      at("pointerdown", root.querySelector(`.slot[data-id="${id}"]`)!, 1, 100, 100);
      at("pointermove", viewport, 1, 170, 150);
      await rest();
      const moved = structuredClone(v.draft);
      expect(moved).not.toEqual(before);
      at("pointerdown", second === "corner" ? root.querySelector(`.slot[data-id="${id}"] af-resize-handle`)! : root.querySelector(`.slot:not([data-id="${id}"])`)!, 2, 300, 100);
      await rest();
      at("pointercancel", viewport, 2, 300, 100);
      at("pointerup", viewport, 1, 170, 150);
      await rest();
      expect(v.draft).toEqual(moved);
      expect([v.canUndo, v.dirty]).toEqual([true, true]);
      vi.restoreAllMocks();
    });
  }

  it("holds a due autosave back while a drag is only previewed", async () => {
    const { v, root, at, id, before, rest, view } = await editing();
    const sent: Placement[][] = [];
    const inner = view as unknown as { scheduleSave: () => void; store: { value: { actions: { setPlacements: unknown } } } };
    inner.store.value.actions.setPlacements = async (_id: string, placements: Placement[]) => void sent.push(placements);
    vi.useFakeTimers();
    try {
      const viewport = root.querySelector(".viewport")!;
      inner.scheduleSave();
      at("pointerdown", root.querySelector(`.slot[data-id="${id}"]`)!, 1, 100, 100);
      at("pointermove", viewport, 1, 170, 150);
      await vi.advanceTimersByTimeAsync(5000);
      expect(sent).toEqual([]);
      at("pointercancel", viewport, 1, 170, 150);
      await vi.advanceTimersByTimeAsync(5000);
      expect(sent).toEqual([before]);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
    expect(v.draft).toEqual(before);
    await rest();
  });
});

describe("selecting a frame on the wall", () => {
  it("keeps the frame a tap selected when the zoom has moved the click onto bare wall", async () => {
    const { v, root, slots, rest } = await rig("narrow");
    await v.enterEdit();
    await rest();
    const slot = slots()[1]!;
    press(slot);
    await rest();
    // the zoom moved the photo under the finger: the browser clicks what press and release share, the layer
    root.querySelector<HTMLElement>(".layer")!.click();
    await rest();
    expect(v.selectedId).toBe(slot.dataset.id);
    // a tap on bare wall still clears it
    press(root.querySelector(".layer")!);
    root.querySelector<HTMLElement>(".layer")!.click();
    await rest();
    expect(v.selectedId).toBe("");
  });

  const fromMenu = async (label: string) => {
    const r = await rig();
    const slot = r.slots()[1]!;
    slot.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true, clientX: 10, clientY: 10 }));
    await r.rest();
    const menu = r.root.querySelector("af-menu.context")!;
    [...menu.shadowRoot!.querySelectorAll<HTMLElement>(".item")].find((i) => i.textContent!.trim().startsWith(label))!.click();
    await r.rest();
    await r.rest();
    return { ...r, id: slot.dataset.id };
  };

  it("keeps the frame whose right click menu chose an image", async () => {
    const { v, id } = await fromMenu("Choose image");
    expect(v.selectedId).toBe(id);
  });

  it("opens edit mode on the frame the menu moves, with the focus on it", async () => {
    const { v, root, id } = await fromMenu("Move");
    expect(v.editing).toBe(true);
    expect(v.selectedId).toBe(id);
    expect(root.activeElement?.closest<HTMLElement>(".slot")?.dataset.id).toBe(id);
  });

  it("keeps the label off the selected frame's buttons", async () => {
    const { v, stage, root, slots, rest } = await rig();
    await v.enterEdit();
    await rest();
    const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height }) as DOMRect;
    const measured = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("chips") ? rect(11, 22, 57, 28) : rect(0, 0, 900, 600);
    });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
    (stage as unknown as { photoPx: object }).photoPx = { w: 900, h: 600 };
    v.selectedId = slots()[0]!.dataset.id!;
    obstacles.length = 0;
    await rest();
    stage.requestUpdate();
    await rest();
    measured.mockRestore();
    vi.restoreAllMocks();
    expect(root.querySelector(".chips")).not.toBeNull();
    expect(obstacles.at(-1)).toContainEqual({ x: 11, y: 22, w: 57, h: 28 });
  });
});
