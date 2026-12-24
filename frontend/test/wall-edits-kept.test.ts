// @vitest-environment happy-dom
/**
 * Wall edits are never lost silently and the wall dialogs act on their own wall: a save that fails keeps the draft
 * (Done, another tab, leaving the page, a delete), a place that changed on the server reaches the open draft, a tab
 * clicked during a switch is shown, a no-op change is no undo step, and a rename or delete dialog keeps its wall.
 */
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Place, Placement } from "../src/api/contract";
import { layerPhaseContext, type LayerPhase } from "../src/data/activity";
import { shapeOf } from "../src/data/frame-specs";
import { sizeContext } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import { atWallScale, wallScale } from "../src/views/wall/geometry";
import type { AfViewWall } from "../src/views/wall/wall-view";
import { PanelError } from "../src/data/transport";

class FakeResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeAll(async () => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
  (HTMLElement.prototype as { setPointerCapture?: unknown }).setPointerCapture ??= () => undefined;
  await import("../src/views/wall/wall-view");
  setLanguage("de", "24");
});

const hosts: HTMLElement[] = [];
afterEach(() => {
  (document.activeElement as HTMLElement | null)?.blur?.();
  for (const h of hosts.splice(0)) h.remove();
  vi.restoreAllMocks();
});

const settle = async (el: { updateComplete: Promise<unknown> }, n = 4): Promise<void> => {
  for (let i = 0; i < n; i += 1) {
    await el.updateComplete;
    await new Promise((ok) => setTimeout(ok, 0));
  }
};

type Transport = { call: (type: string, payload: unknown) => Promise<unknown> };
const transportOf = (store: Store): Transport => (store as unknown as { transport: Transport }).transport;

async function mount() {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0, fixture: "default" }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const phase = new ContextProvider(host, { context: layerPhaseContext, initialValue: "active" as LayerPhase });
  const view = document.createElement("af-view-wall") as AfViewWall;
  view.route = { section: "wall", params: [], path: "/wall", query: {} };
  const navigated: string[] = [];
  const chrome: boolean[] = [];
  view.addEventListener("af-navigate", (e) => navigated.push((e as CustomEvent<string>).detail));
  view.addEventListener("af-chrome-hide", (e) => chrome.push((e as CustomEvent<boolean>).detail));
  host.append(view);
  document.body.append(host);
  hosts.push(host);
  const toasts: string[] = [];
  const toast = store.toast.bind(store);
  vi.spyOn(store, "toast").mockImplementation((text, options) => {
    toasts.push(text);
    return toast(text, options);
  });
  await settle(view);
  return { view, store, phase, navigated, chrome, toasts };
}

type Internals = {
  editing: boolean;
  dirty: boolean;
  canUndo: boolean;
  save: string;
  shownPlace: string;
  nameDraft: string;
  onMore: (e: CustomEvent<{ id: string }>) => void;
  onChange: (e: CustomEvent<{ placements: Placement[]; commit: boolean }>) => void;
  submitRename: () => Promise<void>;
  chooseBackground: (id: string) => Promise<void>;
};
const inner = (view: AfViewWall): Internals => view as unknown as Internals;
const root = (view: AfViewWall): ShadowRoot => view.shadowRoot!;
const stage = (view: AfViewWall) => root(view).querySelector<HTMLElement & { placements: Placement[]; updateComplete: Promise<unknown> }>("af-wall-stage:not(.ghost)")!;
const sorted = (store: Store) => store.state.places.slice().sort((a, b) => a.order - b.order);
const route = (view: AfViewWall, id: string): void => void (view.route = { section: "wall", params: [id], path: `/wall/${id}`, query: {} });
const shortcut = (view: AfViewWall, key: string): void => void view.dispatchEvent(new CustomEvent("af-shortcut", { detail: key }));
const setPlaces = (store: Store, places: Place[]): void => (store as unknown as { set(p: object): void }).set({ places });

/** Place requests fail with the reason set last (empty: they work again). */
function failPlaces(store: Store): (reason: string) => void {
  const transport = transportOf(store);
  const call = transport.call.bind(transport);
  let reason = "";
  transport.call = (type, payload) => (reason && type.startsWith("artframe_studio/place/") ? Promise.reject(new PanelError(reason, "x")) : call(type, payload));
  return (next) => void (reason = next);
}
const placeCalls = (store: Store): string[] => {
  const transport = transportOf(store);
  const seen: string[] = [];
  const call = transport.call.bind(transport);
  transport.call = (type, payload) => (seen.push(type), call(type, payload));
  return seen.filter((t) => t.startsWith("artframe_studio/place/"));
};

const key = (view: AfViewWall, k: string): void =>
  void stage(view)
    .shadowRoot!.querySelector(".viewport")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, composed: true }));
const select = async (view: AfViewWall, id: string): Promise<void> => {
  stage(view).dispatchEvent(new CustomEvent("wall-select", { detail: id, bubbles: true, composed: true }));
  await settle(view);
};
/** Enters edit mode and moves the first frame to the right with the arrow key; returns where it was. */
async function nudgeFirst(view: AfViewWall): Promise<Placement> {
  shortcut(view, "e");
  await settle(view);
  const p = stage(view).placements[0]!;
  await select(view, p.device_id);
  key(view, "ArrowRight");
  await settle(view);
  return p;
}
const done = (view: AfViewWall): void => void ([...root(view).querySelectorAll("af-button")].find((b) => b.textContent?.trim() === "Fertig") as HTMLElement).click();
const drawn = (view: AfViewWall, id: string): Placement => stage(view).placements.find((p) => p.device_id === id)!;
const SAVE_ERROR = "Die Wand konnte nicht gespeichert werden: offline";

describe("a save that fails keeps the edits", () => {
  it("Fertig stays in edit mode with the draft and the retry, and leaves once the save works", async () => {
    const { view, store } = await mount();
    const placeId = inner(view).shownPlace;
    const reason = failPlaces(store);
    const before = await nudgeFirst(view);
    reason("offline");
    done(view);
    await settle(view);
    expect(inner(view).editing).toBe(true);
    expect(drawn(view, before.device_id).x).toBeGreaterThan(before.x);
    expect(root(view).querySelector("span.save.error")).not.toBeNull();
    reason("");
    done(view);
    await settle(view);
    expect(inner(view).editing).toBe(false);
    expect(store.place(placeId)!.placements.find((p) => p.device_id === before.device_id)!.x).toBeGreaterThan(before.x);
  });

  it("another tab stays on the wall with its draft, says why, and opens once the save works", async () => {
    const { view, store, navigated, toasts } = await mount();
    const [first, second] = sorted(store);
    const reason = failPlaces(store);
    const before = await nudgeFirst(view);
    reason("offline");
    route(view, second!.id);
    await settle(view, 8);
    expect(inner(view).shownPlace).toBe(first!.id);
    expect(inner(view).editing).toBe(true);
    expect(drawn(view, before.device_id).x).toBeGreaterThan(before.x);
    expect(navigated.at(-1)).toBe(`/wall/${first!.id}`);
    expect(toasts).toEqual([SAVE_ERROR]);
    route(view, first!.id);
    await settle(view);
    reason("");
    route(view, second!.id);
    await settle(view, 8);
    expect(inner(view).shownPlace).toBe(second!.id);
    expect(store.place(first!.id)!.placements.find((p) => p.device_id === before.device_id)!.x).toBeGreaterThan(before.x);
  });

  it("leaving the page says why in a red toast and keeps the edit mode for the way back", async () => {
    const { view, store, phase, toasts, chrome } = await mount();
    const reason = failPlaces(store);
    const before = await nudgeFirst(view);
    reason("offline");
    phase.setValue("outgoing");
    await settle(view);
    expect(toasts).toEqual([SAVE_ERROR]);
    expect(inner(view).editing).toBe(true);
    expect(chrome.at(-1), "the other page gets its navigation back").toBe(false);
    phase.setValue("active");
    await settle(view);
    expect(chrome.at(-1)).toBe(true);
    expect(drawn(view, before.device_id).x).toBeGreaterThan(before.x);
  });

  it("a failed delete keeps the unsaved edits and the edit mode", async () => {
    const { view, store } = await mount();
    // happy-dom loses the focused frame under an opening dialog and throws in its focus handling
    vi.spyOn(stage(view) as unknown as { focusFrame: () => void }, "focusFrame").mockImplementation(() => undefined);
    const reason = failPlaces(store);
    const before = await nudgeFirst(view);
    reason("offline");
    inner(view).onMore(new CustomEvent("af-select", { detail: { id: "delete" } }));
    await settle(view);
    expect(inner(view).editing).toBe(true);
    expect(inner(view).dirty).toBe(true);
    expect(drawn(view, before.device_id).x).toBeGreaterThan(before.x);
  });

  it("a background chosen in edit mode waits for the save, and stops with the reason when it fails", async () => {
    const { view, store, toasts } = await mount();
    const reason = failPlaces(store);
    await nudgeFirst(view);
    reason("offline");
    const calls = placeCalls(store);
    await inner(view).chooseBackground("wand-regal");
    expect(calls).not.toContain("artframe_studio/place/update");
    expect(toasts).toEqual([SAVE_ERROR]);
  });
});

describe("a place that changes on the server reaches the open draft", () => {
  const placeOf = (store: Store, view: AfViewWall): Place => store.place(inner(view).shownPlace)!;

  it("a frame hung there meanwhile stays on the wall when this draft saves", async () => {
    const { view, store } = await mount();
    shortcut(view, "e");
    await settle(view);
    const place = placeOf(store, view);
    const extra: Placement = { device_id: "AA0000000004", x: 0.5, y: 0.3, width: 0.12, rotation: 0 };
    setPlaces(
      store,
      store.state.places.map((p) => (p.id === place.id ? { ...p, placements: [...p.placements, extra] } : p)),
    );
    await settle(view);
    expect(stage(view).placements.map((p) => p.device_id)).toContain(extra.device_id);
    await select(view, stage(view).placements[0]!.device_id);
    key(view, "ArrowRight");
    await settle(view);
    done(view);
    await settle(view);
    expect(store.place(place.id)!.placements.map((p) => p.device_id)).toContain(extra.device_id);
  });

  it("a frame removed there goes from the draft, and one moved here keeps its place", async () => {
    const { view, store } = await mount();
    const before = await nudgeFirst(view);
    const place = placeOf(store, view);
    const gone = place.placements.find((p) => p.device_id !== before.device_id)!;
    setPlaces(
      store,
      store.state.places.map((p) => (p.id === place.id ? { ...p, placements: p.placements.filter((x) => x.device_id !== gone.device_id) } : p)),
    );
    await settle(view);
    expect(stage(view).placements.map((p) => p.device_id)).not.toContain(gone.device_id);
    expect(drawn(view, before.device_id).x).toBeGreaterThan(before.x);
  });

  it("a new photo refits the wall: the draft starts over on it and says that edits were not kept", async () => {
    const { view, store, toasts } = await mount();
    await nudgeFirst(view);
    const place = placeOf(store, view);
    const refit: Place = { ...place, background_id: "wand-regal", placements: place.placements.map((p) => ({ ...p, x: 0.3, y: 0.3 })) };
    setPlaces(
      store,
      store.state.places.map((p) => (p.id === place.id ? refit : p)),
    );
    await settle(view);
    const bg = store.background("wand-regal")!;
    const shape = (id: string) => (store.frame(id) ? shapeOf(store.frame(id)!.info) : undefined);
    expect(stage(view).placements).toEqual(atWallScale(structuredClone(refit.placements), shape, wallScale(refit, bg), false, bg.free_areas ?? []));
    expect(toasts).toEqual(["Diese Wand wurde anderswo geändert. Deine letzten Änderungen daran wurden nicht übernommen."]);
    expect(inner(view).dirty).toBe(false);
  });
});

describe("a tab clicked during a place switch", () => {
  it("is shown when the first switch ends", async () => {
    const { view, store } = await mount();
    const [, second, third] = sorted(store);
    route(view, second!.id);
    await view.updateComplete;
    route(view, third!.id);
    await vi.waitFor(() => expect(inner(view).shownPlace).toBe(third!.id), { timeout: 2000 });
  });
});

describe("a change that changes nothing", () => {
  it("an arrow key at the photo's edge is no undo step and no save", async () => {
    const { view } = await mount();
    shortcut(view, "e");
    await settle(view);
    const id = stage(view).placements[0]!.device_id;
    await select(view, id);
    for (let i = 0; i < 80; i += 1) {
      key(view, "ArrowLeft");
      await view.updateComplete;
      await stage(view).updateComplete;
    }
    await settle(view);
    const edge = drawn(view, id).x;
    await (view as unknown as { flush: () => Promise<boolean> }).flush();
    const history = (view as unknown as { history: { record: () => void } }).history;
    const record = vi.spyOn(history, "record");
    key(view, "ArrowLeft");
    await settle(view);
    expect(drawn(view, id).x).toBe(edge);
    expect(record).not.toHaveBeenCalled();
    expect(inner(view).dirty).toBe(false);
    expect(inner(view).save).toBe("saved");
    key(view, "ArrowRight");
    await settle(view);
    expect(drawn(view, id).x, "a key that moves it still saves").toBeGreaterThan(edge);
    expect(inner(view).dirty).toBe(true);
  });

  it("a commit that ended where it began records nothing and saves nothing", async () => {
    const { view, store } = await mount();
    shortcut(view, "e");
    await settle(view);
    const calls = placeCalls(store);
    inner(view).onChange(new CustomEvent("wall-change", { detail: { placements: stage(view).placements, commit: true } }));
    await settle(view);
    expect(inner(view).canUndo).toBe(false);
    expect(inner(view).dirty).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe("a rename or delete dialog keeps its wall", () => {
  const open = async (view: AfViewWall, id: string): Promise<void> => {
    inner(view).onMore(new CustomEvent("af-select", { detail: { id } }));
    await settle(view);
  };

  it("closes when its wall is gone, and a rename then changes no other wall", async () => {
    const { view, store } = await mount();
    const [first, second] = sorted(store);
    await open(view, "rename");
    inner(view).nameDraft = "Studio";
    setPlaces(
      store,
      store.state.places.filter((p) => p.id !== first!.id),
    );
    await settle(view, 8);
    expect(inner(view).shownPlace).toBe(second!.id);
    expect(root(view).querySelector('af-dialog[heading="Wand umbenennen"]')!.hasAttribute("open")).toBe(false);
    const calls = placeCalls(store);
    await inner(view).submitRename();
    expect(calls).toEqual([]);
    expect(store.place(second!.id)!.name).toBe(second!.name);
  });

  it("deletes the wall whose menu was held when another wall is shown meanwhile", async () => {
    const { view, store, navigated } = await mount();
    const [first, second] = sorted(store);
    let go = (): void => undefined;
    const real = store.actions.deletePlace;
    vi.spyOn(store.actions, "deletePlace").mockImplementation(async (id) => {
      await new Promise<void>((ok) => (go = ok));
      return real(id);
    });
    inner(view).onMore(new CustomEvent("af-select", { detail: { id: "delete" } }));
    route(view, second!.id);
    await settle(view, 8);
    go();
    await settle(view, 8);
    expect(store.place(first!.id)).toBeUndefined();
    expect(store.place(second!.id)).toBeDefined();
    expect(navigated).toEqual([]);
  });
});
