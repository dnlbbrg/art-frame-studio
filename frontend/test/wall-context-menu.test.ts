// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createMockTransport } from "../src/data/mock";
import type { FixtureName } from "../src/data/fixtures";
import { sizeContext } from "../src/data/layout";
import { Store, storeContext } from "../src/data/store";
import type { AfViewWall } from "../src/views/wall/wall-view";

beforeAll(async () => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  await import("../src/views/wall/wall-view");
});

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts.splice(0)) h.remove();
});

async function mount(fixture: FixtureName): Promise<{ view: AfViewWall; store: Store; stage: HTMLElement }> {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0, fixture }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const view = document.createElement("af-view-wall") as AfViewWall;
  view.route = { section: "wall", params: [], path: "/wall", query: {} };
  host.append(view);
  document.body.append(host);
  hosts.push(host);
  await view.updateComplete;
  await settle(view);
  const stage = view.shadowRoot!.querySelector("af-wall-stage") as HTMLElement;
  return { view, store, stage };
}

const settle = async (view: AfViewWall): Promise<void> => {
  for (let i = 0; i < 3; i++) {
    await view.updateComplete;
    await new Promise((r) => setTimeout(r, 0));
  }
};

const menuOf = (stage: HTMLElement): HTMLElement => stage.shadowRoot!.querySelector("af-menu.context") as HTMLElement;
const slotOf = (stage: HTMLElement): HTMLElement => stage.shadowRoot!.querySelector(".slot") as HTMLElement;
const labels = (stage: HTMLElement): string[] => [...menuOf(stage).shadowRoot!.querySelectorAll(".item .label")].map((el) => el.textContent ?? "");

async function openByRightClick(view: AfViewWall, stage: HTMLElement): Promise<void> {
  slotOf(stage).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true, clientX: 200, clientY: 150 }));
  await settle(view);
}

describe("wall frame context menu", () => {
  it("opens at a right click in view mode with the admin items, the destructive one last after a divider", async () => {
    const { view, stage } = await mount("default");
    await openByRightClick(view, stage);
    expect(labels(stage)).toEqual(["Choose image", "Details", "Move", "Rotate", "To default spot", "Remove from the wall"]);
    const root = menuOf(stage).shadowRoot!;
    expect(root.querySelector("hr + .item.destructive .shortcut")?.textContent).toBe("Del");
  });

  it("offers a non admin only the items that change nothing", async () => {
    const { view, stage } = await mount("nonadmin");
    await openByRightClick(view, stage);
    expect(labels(stage)).toEqual(["Choose image", "Details"]);
  });

  it("removes the frame in view mode and offers undo", async () => {
    const { view, store, stage } = await mount("default");
    const before = store.state.places[0]!.placements.length;
    const id = slotOf(stage).dataset.id!;
    await openByRightClick(view, stage);
    (menuOf(stage).shadowRoot!.querySelector(".item.destructive") as HTMLElement).click();
    await settle(view);
    await vi.waitFor(() => expect(store.state.places[0]!.placements.length).toBe(before - 1));
    expect(store.state.places[0]!.placements.some((p) => p.device_id === id)).toBe(false);
    expect(store.state.toasts.at(-1)?.action?.label).toBe("Undo");
  });

  it("closes on Escape and gives focus back to the frame", async () => {
    const { view, stage } = await mount("default");
    await openByRightClick(view, stage);
    const root = menuOf(stage).shadowRoot!;
    expect(root.querySelector(".pop")).not.toBeNull();
    root.querySelector(".list")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    await settle(view);
    // it shrinks back first, out of reach; then it is gone
    expect(root.querySelector(".pop:not([inert])")).toBeNull();
    await vi.waitFor(() => expect(root.querySelector(".pop")).toBeNull());
    expect(stage.shadowRoot!.activeElement?.closest(".slot")).toBe(slotOf(stage));
  });

  it("opens from the ContextMenu key on a focused frame", async () => {
    const { view, stage } = await mount("default");
    slotOf(stage).dispatchEvent(new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true, composed: true, cancelable: true }));
    await settle(view);
    expect(labels(stage).length).toBe(6);
  });

  it("opens from Shift+F10 too", async () => {
    const { view, stage } = await mount("default");
    slotOf(stage).dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, composed: true, cancelable: true }));
    await settle(view);
    expect(labels(stage).length).toBe(6);
  });
});

describe("selected frame panel", () => {
  async function select(view: AfViewWall, stage: HTMLElement): Promise<HTMLElement> {
    stage.dispatchEvent(new CustomEvent("wall-select", { detail: slotOf(stage).dataset.id, bubbles: true, composed: true }));
    await settle(view);
    return view.shadowRoot!.querySelector("af-wall-frame-detail") as HTMLElement;
  }

  it("has the remove action for an admin and it removes the frame", async () => {
    const { view, store, stage } = await mount("default");
    const before = store.state.places[0]!.placements.length;
    const panel = await select(view, stage);
    const remove = panel.shadowRoot!.querySelector(".remove af-button") as HTMLElement;
    expect(remove.textContent).toContain("Remove from the wall");
    remove.click();
    await settle(view);
    await vi.waitFor(() => expect(store.state.places[0]!.placements.length).toBe(before - 1));
  });

  it("has no remove action for a non admin", async () => {
    const { view, stage } = await mount("nonadmin");
    const panel = await select(view, stage);
    expect(panel).not.toBeNull();
    expect(panel.shadowRoot!.querySelector(".remove")).toBeNull();
  });
});
