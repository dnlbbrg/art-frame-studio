// @vitest-environment happy-dom
/**
 * The place dialogs, edit mode and its keyboard, the narrow long press and
 * the removal toast, driven through the wall view the way a user drives them.
 */
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../src/components/af-menu";
import type { Placement } from "../src/api/contract";
import { layerPhaseContext, type LayerPhase } from "../src/data/activity";
import type { FixtureName } from "../src/data/fixtures";
import { sizeContext, type PanelSize } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import { shapeOf } from "../src/data/frame-specs";
import { atWallScale, wallScale } from "../src/views/wall/geometry";
import type { AfViewWall } from "../src/views/wall/wall-view";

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
  // happy-dom keeps a removed focus target as the active element; drop the focus before the hosts go
  (document.activeElement as HTMLElement | null)?.blur?.();
  for (const h of hosts.splice(0)) h.remove();
  vi.restoreAllMocks();
});

/** Hands the focus to a plain button in the document (removed with the hosts). */
function focusSink(): void {
  const sink = document.createElement("button");
  document.body.append(sink);
  hosts.push(sink);
  sink.focus();
}

const settle = async (el: { updateComplete: Promise<unknown> }, n = 4): Promise<void> => {
  for (let i = 0; i < n; i += 1) {
    await el.updateComplete;
    await new Promise((ok) => setTimeout(ok, 0));
  }
};

interface Mounted {
  view: AfViewWall;
  store: Store;
  host: HTMLElement;
  phase: ContextProvider<typeof layerPhaseContext>;
  toasts: string[];
  navigated: string[];
}

async function mount(fixture: FixtureName = "default", size: PanelSize = "wide"): Promise<Mounted> {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0, fixture }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  const phase = new ContextProvider(host, { context: layerPhaseContext, initialValue: "active" as LayerPhase });
  const view = document.createElement("af-view-wall") as AfViewWall;
  view.route = { section: "wall", params: [], path: "/wall", query: {} };
  const navigated: string[] = [];
  view.addEventListener("af-navigate", (e) => navigated.push((e as CustomEvent<string>).detail));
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
  return { view, store, host, phase, toasts, navigated };
}

type Internals = {
  onMore: (e: CustomEvent<{ id: string }>) => void;
  nameDraft: string;
  editing: boolean;
  frameMenuFor: string;
  shownPlace: string;
  places: { id: string; name: string; placements: Placement[] }[];
};
const inner = (view: AfViewWall): Internals => view as unknown as Internals;
const root = (view: AfViewWall): ShadowRoot => view.shadowRoot!;
const more = async (view: AfViewWall, id: string): Promise<void> => {
  inner(view).onMore(new CustomEvent("af-select", { detail: { id } }));
  await settle(view);
};
/** Every place request from now on fails with `reason`. */
const failPlaces = (store: Store, reason = "Zeitüberschreitung"): void => {
  const transport = (store as unknown as { transport: { call: (type: string, payload: unknown) => Promise<unknown> } }).transport;
  const call = transport.call.bind(transport);
  transport.call = (type, payload) => (type.startsWith("artframe_studio/place/") ? Promise.reject(new Error(reason)) : call(type, payload));
};
const placeCalls = (store: Store): string[] => {
  const transport = (store as unknown as { transport: { call: (type: string, payload: unknown) => Promise<unknown> } }).transport;
  const seen: string[] = [];
  const call = transport.call.bind(transport);
  transport.call = (type, payload) => {
    if (type.startsWith("artframe_studio/place/")) seen.push(type);
    return call(type, payload);
  };
  return seen;
};
const footer = (dialog: Element, label: string): HTMLElement & { disabled: boolean } =>
  [...dialog.querySelectorAll<HTMLElement & { disabled: boolean }>('af-button[slot="footer"]')].find((b) => b.textContent?.trim() === label)!;
const sorted = (store: Store) => store.state.places.slice().sort((a, b) => a.order - b.order);
const stage = (view: AfViewWall) => root(view).querySelector<HTMLElement & { updateComplete: Promise<unknown>; placements: Placement[] }>("af-wall-stage:not(.ghost)")!;
const shortcut = (view: AfViewWall, key: string): void => void view.dispatchEvent(new CustomEvent("af-shortcut", { detail: key }));
const key = (init: KeyboardEventInit): void => void window.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));

describe("rename", () => {
  it("opens prefilled, keeps Save off for an unchanged or taken name, renames and closes", async () => {
    const { view, store } = await mount();
    const first = sorted(store)[0]!;
    await more(view, "rename");
    const dialog = root(view).querySelector('af-dialog[heading="Wand umbenennen"]')!;
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(dialog.querySelector("af-field")?.getAttribute("label")).toBe("Name");
    expect(inner(view).nameDraft).toBe(first.name);
    expect(footer(dialog, "Speichern").disabled, "unchanged").toBe(true);
    inner(view).nameDraft = sorted(store)[1]!.name;
    await settle(view);
    expect(footer(dialog, "Speichern").disabled, "taken").toBe(true);
    expect(dialog.querySelector("af-field")?.getAttribute("helper")).toBe("Diesen Namen gibt es schon.");
    const calls = placeCalls(store);
    inner(view).nameDraft = "Flur";
    await settle(view);
    footer(dialog, "Speichern").click();
    await settle(view);
    expect(calls).toEqual(["artframe_studio/place/update"]);
    expect(store.place(first.id)?.name).toBe("Flur");
    expect(dialog.hasAttribute("open")).toBe(false);
  });

  it("closes an unchanged name with Enter without a request", async () => {
    const { view, store } = await mount();
    await more(view, "rename");
    const calls = placeCalls(store);
    const field = root(view).querySelector('af-dialog[heading="Wand umbenennen"] af-field')!;
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await settle(view);
    expect(calls).toEqual([]);
    expect(root(view).querySelector('af-dialog[heading="Wand umbenennen"]')!.hasAttribute("open")).toBe(false);
  });

  it("says why a rename failed in a red toast and keeps the dialog open", async () => {
    const { view, store, toasts } = await mount();
    const first = sorted(store)[0]!;
    await more(view, "rename");
    failPlaces(store);
    inner(view).nameDraft = "Flur";
    await settle(view);
    const dialog = root(view).querySelector('af-dialog[heading="Wand umbenennen"]')!;
    footer(dialog, "Speichern").click();
    await settle(view);
    expect(toasts).toEqual(["Das hat nicht geklappt: Unerwarteter Fehler. Genaueres steht im Protokoll von Home Assistant."]);
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(store.place(first.id)?.name).toBe(first.name);
  });
});

describe("reorder", () => {
  const rows = (view: AfViewWall) => [...root(view).querySelectorAll('af-dialog[heading="Reihenfolge der Wände"] ul.names li')];
  const arrows = (li: Element) => [...li.querySelectorAll<HTMLElement & { disabled: boolean }>("af-icon-button")];

  it("lists the walls in order with the ends disabled, and moves one down", async () => {
    const { view, store } = await mount();
    const before = sorted(store).map((p) => p.name);
    await more(view, "order");
    expect(rows(view).map((li) => li.querySelector("span")?.textContent)).toEqual(before);
    expect(arrows(rows(view)[0]!)[0]!.disabled, "first cannot go up").toBe(true);
    expect(arrows(rows(view).at(-1)!)[1]!.disabled, "last cannot go down").toBe(true);
    arrows(rows(view)[0]!)[1]!.click();
    await settle(view);
    expect(sorted(store).map((p) => p.name)).toEqual([before[1], before[0], ...before.slice(2)]);
    expect(rows(view).map((li) => li.querySelector("span")?.textContent)).toEqual([before[1], before[0], ...before.slice(2)]);
  });

  it("offers the order only with two or more walls", async () => {
    const { view } = await mount("wallBare");
    const items = (view as unknown as { moreItems(): { id: string }[] }).moreItems().map((m) => m.id);
    expect(items).not.toContain("order");
  });

  it("says why a move failed in a red toast", async () => {
    const { view, store, toasts } = await mount();
    const before = sorted(store).map((p) => p.id);
    await more(view, "order");
    failPlaces(store);
    arrows(rows(view)[0]!)[1]!.click();
    await settle(view);
    expect(toasts).toEqual(["Das hat nicht geklappt: Unerwarteter Fehler. Genaueres steht im Protokoll von Home Assistant."]);
    expect(sorted(store).map((p) => p.id)).toEqual(before);
  });
});

describe("delete", () => {
  it("is held with its consequence beside it, deletes the shown wall and goes to the next one", async () => {
    const { view, store, navigated } = await mount();
    const [first, second] = sorted(store);
    const item = (view as unknown as { moreItems: () => MenuItem[] }).moreItems().find((i) => i.id === "delete")!;
    expect(item.hold).toBe("short");
    expect(item.hint).toBe("Die Wand verschwindet. Deine Rahmen und Bilder bleiben erhalten. Gelöscht wird auch: 1\u00a0Diashow.");
    await more(view, "delete");
    await settle(view);
    expect(store.place(first!.id)).toBeUndefined();
    expect(navigated.at(-1)).toBe(`/wall/${second!.id}`);
  });

  it("deletes the last wall and goes to the bare wall page", async () => {
    const { view, store, navigated } = await mount("wallBare");
    expect(store.state.places).toHaveLength(1);
    await more(view, "delete");
    await settle(view);
    expect(store.state.places).toHaveLength(0);
    expect(navigated.at(-1)).toBe("/wall");
  });

  it("leaves edit mode without saving the draft of the wall it deletes", async () => {
    const { view, store } = await mount();
    const first = sorted(store)[0]!;
    // happy-dom loses the focused frame when the deleted wall's stage goes away and then throws in the confirm's
    // focus handling; the focus is not what this test is about
    vi.spyOn(stage(view) as unknown as { focusFrame: () => void }, "focusFrame").mockImplementation(() => undefined);
    shortcut(view, "e");
    await settle(view);
    expect(inner(view).editing).toBe(true);
    const calls = placeCalls(store);
    await more(view, "delete");
    await settle(view);
    expect(inner(view).editing).toBe(false);
    expect(calls).toEqual(["artframe_studio/place/delete"]);
    expect(store.place(first.id)).toBeUndefined();
  });

  it("says why a delete failed in a red toast and keeps the wall", async () => {
    const { view, store, toasts } = await mount();
    const first = sorted(store)[0]!;
    failPlaces(store);
    await more(view, "delete");
    await settle(view);
    expect(toasts).toEqual(["Das hat nicht geklappt: Unerwarteter Fehler. Genaueres steht im Protokoll von Home Assistant."]);
    expect(store.place(first.id)).toBeDefined();
  });
});

describe("enter and leave edit mode", () => {
  const nudgeFirst = async (view: AfViewWall): Promise<Placement> => {
    const s = stage(view);
    const p = s.placements[0]!;
    s.dispatchEvent(new CustomEvent("wall-select", { detail: p.device_id, bubbles: true, composed: true }));
    await settle(view);
    s.shadowRoot!.querySelector(".viewport")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, composed: true }));
    await settle(view);
    return p;
  };

  it("the E key enters edit mode and leaves it again, only for an admin", async () => {
    const { view } = await mount();
    shortcut(view, "e");
    await settle(view);
    expect(inner(view).editing).toBe(true);
    expect(root(view).querySelector(".edit-tools")).not.toBeNull();
    shortcut(view, "e");
    await settle(view);
    expect(inner(view).editing).toBe(false);
    const member = await mount("nonadmin");
    shortcut(member.view, "e");
    await settle(member.view);
    expect(inner(member.view).editing).toBe(false);
  });

  it("Fertig leaves edit mode and saves the change at once", async () => {
    const { view, store } = await mount();
    shortcut(view, "e");
    await settle(view);
    const before = await nudgeFirst(view);
    const done = [...root(view).querySelectorAll("af-button")].find((b) => b.textContent?.trim() === "Fertig") as HTMLElement;
    done.click();
    await settle(view);
    expect(inner(view).editing).toBe(false);
    const saved = store.place(inner(view).shownPlace)!.placements.find((p) => p.device_id === before.device_id)!;
    expect(saved.x).toBeGreaterThan(before.x);
  });

  it("leaving the page (navigation) saves the change and ends edit mode", async () => {
    const { view, store, phase } = await mount();
    shortcut(view, "e");
    await settle(view);
    const before = await nudgeFirst(view);
    phase.setValue("outgoing");
    await settle(view);
    expect(inner(view).editing).toBe(false);
    const saved = store.place(inner(view).shownPlace)!.placements.find((p) => p.device_id === before.device_id)!;
    expect(saved.x).toBeGreaterThan(before.x);
  });

  it("a page torn down mid edit still saves", async () => {
    const { view, store, host } = await mount();
    shortcut(view, "e");
    await settle(view);
    const placeId = inner(view).shownPlace;
    const before = await nudgeFirst(view);
    host.remove();
    await new Promise((ok) => setTimeout(ok, 0));
    await new Promise((ok) => setTimeout(ok, 0));
    expect(store.place(placeId)!.placements.find((p) => p.device_id === before.device_id)!.x).toBeGreaterThan(before.x);
  });
});

describe("pointer drag and resize on the stage", () => {
  const PHOTO = { left: 0, top: 0, width: 1000, height: 666.67, right: 1000, bottom: 666.67, x: 0, y: 0, toJSON: () => ({}) };
  // Alt holds the snapping off, so the way of the pointer is the way of the frame
  const pointer = (type: string, x: number, y: number, altKey = true): PointerEvent =>
    new PointerEvent(type, { pointerId: 1, pointerType: "mouse", button: 0, clientX: x, clientY: y, altKey, bubbles: true, composed: true });

  async function editing(): Promise<{ view: AfViewWall; s: ReturnType<typeof stage>; viewport: Element }> {
    const { view } = await mount();
    shortcut(view, "e");
    await settle(view);
    const s = stage(view);
    vi.spyOn(s.shadowRoot!.querySelector(".photo")!, "getBoundingClientRect").mockReturnValue(PHOTO as DOMRect);
    return { view, s, viewport: s.shadowRoot!.querySelector(".viewport")! };
  }

  it("a drag moves the frame by the pointer's way across the photo and is one undo step", async () => {
    const { view, s, viewport } = await editing();
    const before = s.placements[0]!;
    const slot = s.shadowRoot!.querySelector(`.slot[data-id="${before.device_id}"]`)!;
    slot.dispatchEvent(pointer("pointerdown", 100, 100));
    viewport.dispatchEvent(pointer("pointermove", 150, 120));
    viewport.dispatchEvent(pointer("pointermove", 200, 140));
    viewport.dispatchEvent(pointer("pointerup", 200, 140));
    await settle(view);
    const after = s.placements.find((p) => p.device_id === before.device_id)!;
    // 100 px of a 1000 px photo is a tenth of its width, 40 px of 666.67 px six hundredths of its height
    expect(after.x - before.x).toBeCloseTo(0.1, 3);
    expect(after.y - before.y).toBeCloseTo(0.06, 3);
    const undo = root(view).querySelector<HTMLElement>('.edit-tools af-icon-button[icon="undo"]')!;
    undo.click();
    await settle(view);
    expect(s.placements.find((p) => p.device_id === before.device_id)!.x).toBeCloseTo(before.x, 4);
  });

  it("a corner drag resizes the frame with its aspect and rescales the whole wall", async () => {
    const { view, s, viewport } = await editing();
    const [first, second] = s.placements as [Placement, Placement];
    s.dispatchEvent(new CustomEvent("wall-select", { detail: first.device_id, bubbles: true, composed: true }));
    await settle(view);
    const handle = s.shadowRoot!.querySelector(`.slot[data-id="${first.device_id}"] af-resize-handle[corner="se"]`)!;
    expect(handle, "the selected frame shows its corner handles").not.toBeNull();
    handle.dispatchEvent(pointer("pointerdown", 300, 300));
    viewport.dispatchEvent(pointer("pointermove", 340, 330));
    viewport.dispatchEvent(pointer("pointermove", 380, 360));
    viewport.dispatchEvent(pointer("pointerup", 380, 360));
    await settle(view);
    const a = s.placements.find((p) => p.device_id === first.device_id)!;
    const b = s.placements.find((p) => p.device_id === second.device_id)!;
    expect(a.width).toBeGreaterThan(first.width);
    // one scale for the wall: the other frame grows by the same factor
    expect(b.width / second.width).toBeCloseTo(a.width / first.width, 2);
  });
});

describe("undo and redo from the keyboard", () => {
  it("Cmd+Z undoes, Shift+Cmd+Z and Ctrl+Shift+Z redo, and a field keeps its own undo", async () => {
    const { view } = await mount();
    shortcut(view, "e");
    await settle(view);
    const s = stage(view);
    const p = s.placements[0]!;
    s.dispatchEvent(new CustomEvent("wall-select", { detail: p.device_id, bubbles: true, composed: true }));
    await settle(view);
    s.shadowRoot!.querySelector(".viewport")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, composed: true }));
    await settle(view);
    const moved = s.placements.find((x) => x.device_id === p.device_id)!.x;
    expect(moved).toBeGreaterThan(p.x);
    key({ key: "z", metaKey: true });
    await settle(view);
    expect(s.placements.find((x) => x.device_id === p.device_id)!.x).toBeCloseTo(p.x, 6);
    key({ key: "Z", metaKey: true, shiftKey: true });
    await settle(view);
    expect(s.placements.find((x) => x.device_id === p.device_id)!.x).toBeCloseTo(moved, 6);
    key({ key: "z", ctrlKey: true });
    await settle(view);
    expect(s.placements.find((x) => x.device_id === p.device_id)!.x).toBeCloseTo(p.x, 6);
    key({ key: "z", ctrlKey: true, shiftKey: true });
    await settle(view);
    expect(s.placements.find((x) => x.device_id === p.device_id)!.x).toBeCloseTo(moved, 6);
    // typing in a field: its own undo, the wall stays
    const input = document.createElement("input");
    document.body.append(input);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "z", metaKey: true, bubbles: true, composed: true }));
    await settle(view);
    input.remove();
    expect(s.placements.find((x) => x.device_id === p.device_id)!.x).toBeCloseTo(moved, 6);
  });

  it("does nothing outside edit mode", async () => {
    const { view, store } = await mount();
    const before = JSON.stringify(sorted(store).map((p) => p.placements));
    key({ key: "z", metaKey: true });
    await settle(view);
    expect(JSON.stringify(sorted(store).map((p) => p.placements))).toBe(before);
  });
});

describe("long press on the phone", () => {
  it("opens the frame sheet with rotate, default spot and remove for an admin, and removes from it", async () => {
    const { view, store, toasts } = await mount("default", "narrow");
    const s = stage(view);
    const p = s.placements[0]!;
    const slot = s.shadowRoot!.querySelector(`.slot[data-id="${p.device_id}"]`)!;
    slot.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, composed: true }));
    await settle(view);
    expect(inner(view).frameMenuFor).toBe(p.device_id);
    const sheet = [...root(view).querySelectorAll("af-m-actions")].find((m) => m.hasAttribute("open"))!;
    const items = (sheet as unknown as { items: { id: string }[] }).items.map((i) => i.id);
    expect(items).toEqual(["rotate", "slot", "remove"]);
    sheet.dispatchEvent(new CustomEvent("af-action", { detail: { id: "remove" } }));
    await settle(view);
    expect(inner(view).frameMenuFor).toBe("");
    expect(store.place(inner(view).shownPlace)!.placements.some((x) => x.device_id === p.device_id)).toBe(false);
    expect(toasts.at(-1)).toMatch(/ von .* entfernt$/);
  });

  it("opens nothing for a member", async () => {
    const { view } = await mount("nonadmin", "narrow");
    const s = stage(view);
    const slot = s.shadowRoot!.querySelector(".slot")!;
    slot.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, composed: true }));
    await settle(view);
    expect(inner(view).frameMenuFor).toBe("");
  });
});

describe("the removal toast undoes that removal", () => {
  type Act = { onAction: (e: CustomEvent<{ action: string; id: string }>) => void };
  const act = (view: AfViewWall, action: string, id: string): void => (view as unknown as Act).onAction(new CustomEvent("wall-action", { detail: { action, id } }));

  it("brings the removed frame back even after a later change on the wall, and keeps that change", async () => {
    const { view, store } = await mount();
    const placeId = inner(view).shownPlace;
    const place = store.place(placeId)!;
    const [stored, other] = place.placements as [Placement, Placement];
    // where the stage draws it: the stored spot on the wall's one scale and its free wall. Since the shipped walls
    // were rescaled, that lies further from the stored fixture numbers than the old 0.06 allowed
    const bg = store.background(place.background_id);
    const shape = (id: string) => {
      const info = store.frame(id)?.info;
      return info ? shapeOf(info) : undefined;
    };
    const gone = atWallScale(structuredClone(place.placements), shape, wallScale(place, bg), false, bg?.free_areas ?? []).find((p) => p.device_id === stored.device_id)!;
    act(view, "remove", gone.device_id);
    await settle(view);
    // mount() already spies on store.toast; the undo action is on the call that carries one.
    const run = vi.mocked(store.toast).mock.calls.find(([, options]) => options?.action)?.[1]?.action?.run as () => void;
    expect(store.place(placeId)!.placements.map((p) => p.device_id)).toEqual([other.device_id]);
    // a later live change: the other frame goes to its default spot
    act(view, "slot", other.device_id);
    await settle(view);
    const moved = store.place(placeId)!.placements.find((p) => p.device_id === other.device_id)!;
    run();
    await settle(view);
    const now = store.place(placeId)!.placements;
    const back = now.find((p) => p.device_id === gone.device_id);
    // back where it was drawn before the removal
    expect(back, "the removed frame is back").toBeDefined();
    expect(Math.abs(back!.x - gone.x) + Math.abs(back!.y - gone.y)).toBeLessThan(0.002);
    expect(
      now.find((p) => p.device_id === other.device_id),
      "the later change stays",
    ).toEqual(moved);
  });

  it("in edit mode puts the frame back as one more undoable step", async () => {
    const { view, store } = await mount();
    shortcut(view, "e");
    await settle(view);
    const s = stage(view);
    const gone = s.placements[0]!;
    act(view, "remove", gone.device_id);
    await settle(view);
    // mount() already spies on store.toast; the undo action is on the call that carries one.
    const undoToast = vi.mocked(store.toast).mock.calls.find(([, options]) => options?.action)?.[1]?.action?.run;
    expect(s.placements.some((p) => p.device_id === gone.device_id)).toBe(false);
    undoToast!();
    await settle(view);
    expect(s.placements.some((p) => p.device_id === gone.device_id)).toBe(true);
    // twice is still one frame
    undoToast!();
    await settle(view);
    expect(s.placements.filter((p) => p.device_id === gone.device_id)).toHaveLength(1);
  });
});

describe("presentation keys, swipe and idle chrome", () => {
  async function presenting(): Promise<{ present: HTMLElement & { updateComplete: Promise<unknown>; places: unknown; backgrounds: unknown }; events: string[] }> {
    const { host, store } = await mount();
    await import("../src/views/wall/wall-present");
    const present = document.createElement("af-wall-present") as HTMLElement & { updateComplete: Promise<unknown>; places: unknown; backgrounds: unknown };
    present.places = sorted(store);
    present.backgrounds = store.state.backgrounds;
    const events: string[] = [];
    present.addEventListener("wall-present-change", (e) => events.push(`change ${(e as CustomEvent<{ index: number }>).detail.index}`));
    present.addEventListener("wall-present-exit", () => events.push("exit"));
    host.append(present);
    await settle(present);
    return { present, events };
  }
  const chip = (present: HTMLElement): string => [...present.shadowRoot!.querySelectorAll(".chip span")].map((s) => s.textContent).join(" ");

  it("steps through the walls with the arrow keys, wraps around, and leaves with Esc or F", async () => {
    const { present, events } = await presenting();
    expect(chip(present)).toBe("Wohnzimmer 1 von 4");
    key({ key: "ArrowRight" });
    await settle(present);
    expect(chip(present)).toBe("Büro 2 von 4");
    key({ key: "ArrowLeft" });
    await settle(present);
    key({ key: "ArrowLeft" });
    await settle(present);
    expect(chip(present)).toBe("Schlafzimmer 4 von 4");
    key({ key: "Escape" });
    key({ key: "f" });
    expect(events).toEqual(["change 1", "change 0", "change 3", "exit", "exit"]);
  });

  it("a sideways swipe changes the wall, a vertical one does not", async () => {
    const { present } = await presenting();
    const touch = (type: string, x: number, y: number) => new PointerEvent(type, { pointerId: 7, pointerType: "touch", clientX: x, clientY: y, bubbles: true });
    present.dispatchEvent(touch("pointerdown", 300, 400));
    present.dispatchEvent(touch("pointerup", 300, 200));
    await settle(present);
    expect(chip(present)).toBe("Wohnzimmer 1 von 4");
    present.dispatchEvent(touch("pointerdown", 300, 400));
    present.dispatchEvent(touch("pointerup", 150, 410));
    await settle(present);
    expect(chip(present)).toBe("Büro 2 von 4");
  });

  it("fades the controls after 2.5 s without movement and brings them back on a move", async () => {
    const { present } = await presenting();
    vi.useFakeTimers();
    try {
      // a move restarts the idle clock, now on the fake timers
      present.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
      expect(present.classList.contains("idle")).toBe(false);
      vi.advanceTimersByTime(2499);
      expect(present.classList.contains("idle")).toBe(false);
      vi.advanceTimersByTime(2);
      expect(present.classList.contains("idle")).toBe(true);
      present.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
      expect(present.classList.contains("idle")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Ohne Foto, the plain wall", () => {
  it("the background sheet offers it and puts the plain wall behind the shown wall", async () => {
    const { view, store } = await mount();
    await more(view, "background");
    const grid = root(view).querySelector("af-sheet af-wall-backgrounds") as HTMLElement & { updateComplete: Promise<unknown> };
    await settle(grid);
    // the last choice of the radio group; trunk's upload tile follows it outside the choice
    const tiles = [...grid.shadowRoot!.querySelectorAll("af-thumb[radio]")];
    const plain = tiles.at(-1)!;
    expect(plain.getAttribute("label")).toBe("Ohne Foto");
    expect(plain.querySelector('[slot="media"].plain')).not.toBeNull();
    plain.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await settle(view);
    expect(store.place(inner(view).shownPlace)!.background_id).toBe("plain");
    expect(stage(view).getAttribute("background")).toBe("");
    // no photo, so nothing can fail to load: never the "photo missing" notice
    expect(root(view).querySelector(".photo-note")).toBeNull();
    // the admin's quiet way back to a photo, as for any wall without one
    expect(root(view).querySelector(".corner af-button")?.textContent?.trim()).toBe("Hintergrund wählen");
    await more(view, "background");
    await settle(grid);
    expect(grid.shadowRoot!.querySelectorAll("af-thumb[selected]")).toHaveLength(1);
    expect(grid.shadowRoot!.querySelector("af-thumb[selected]")?.getAttribute("label")).toBe("Ohne Foto");
  });

  it("a new wall can start without a photo", async () => {
    const { view, store } = await mount();
    await (view as unknown as { openNewPlace(): Promise<void> }).openNewPlace();
    await settle(view);
    const grid = root(view).querySelector(".new-place af-wall-backgrounds") as HTMLElement & { updateComplete: Promise<unknown> };
    await settle(grid);
    [...grid.shadowRoot!.querySelectorAll("af-thumb[radio]")].at(-1)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    inner(view).nameDraft = "Flur";
    await settle(view);
    const dialog = root(view).querySelector('af-dialog[heading="Neue Wand"]')!;
    footer(dialog, "Anlegen").click();
    await settle(view);
    expect(store.state.places.find((p) => p.name === "Flur")?.background_id).toBe("plain");
  });
});

describe("editing a plain wall: width control, add, drag, width", () => {
  const PHOTO = { left: 0, top: 0, width: 1000, height: 666.67, right: 1000, bottom: 666.67, x: 0, y: 0, toJSON: () => ({}) };
  const pointer = (type: string, x: number, y: number): PointerEvent =>
    new PointerEvent(type, { pointerId: 1, pointerType: "mouse", button: 0, clientX: x, clientY: y, altKey: true, bubbles: true, composed: true });
  type Shaped = { shapeById: (id: string) => { w: number; h: number } | undefined };

  it("a new plain wall has a scale from the start: the width field, frames at their real size, a drag and a new width", async () => {
    const { view, store } = await mount();
    const place = await store.actions.createPlace("Flur", "plain");
    // the plain wall is 3 m wide until the user says otherwise, like an own photo nobody measured
    expect(place.wall_width_mm).toBe(3000);
    view.route = { section: "wall", params: [place.id], path: `/wall/${place.id}`, query: {} };
    await settle(view);
    expect(inner(view).shownPlace).toBe(place.id);
    shortcut(view, "e");
    await settle(view);
    const field = root(view).querySelector<HTMLElement & { value: string }>(".edit-tools .scale af-field");
    expect(field, "the empty plain wall shows the width field").not.toBeNull();
    expect(field!.value).toBe("3");
    const id = store.state.frames[0]!.info.device_id;
    root(view)
      .querySelector(".edit-tools af-menu")!
      .dispatchEvent(new CustomEvent("af-select", { detail: { id } }));
    await settle(view);
    const s = stage(view);
    const shape = (view as unknown as Shaped).shapeById(id)!;
    const added = s.placements.find((p) => p.device_id === id)!;
    expect(added.width).toBeCloseTo(shape.w / 3000, 4);
    // no slots on the plain wall: the first frame hangs in its middle, not in a corner
    expect(added.x + added.width / 2).toBeCloseTo(0.5, 2);
    // a drag moves it like on any photo
    vi.spyOn(s.shadowRoot!.querySelector(".photo")!, "getBoundingClientRect").mockReturnValue(PHOTO as DOMRect);
    const viewport = s.shadowRoot!.querySelector(".viewport")!;
    s.shadowRoot!.querySelector(`.slot[data-id="${id}"]`)!.dispatchEvent(pointer("pointerdown", 100, 100));
    viewport.dispatchEvent(pointer("pointermove", 150, 100));
    viewport.dispatchEvent(pointer("pointerup", 150, 100));
    await settle(view);
    const dragged = s.placements.find((p) => p.device_id === id)!;
    expect(dragged.x - added.x).toBeCloseTo(0.05, 3);
    // a wider wall draws the frame smaller, at its real size again
    field!.dispatchEvent(new CustomEvent("af-input", { detail: "4" }));
    await settle(view);
    expect(s.placements.find((p) => p.device_id === id)!.width).toBeCloseTo(shape.w / 4000, 4);
    const done = [...root(view).querySelectorAll("af-button")].find((b) => b.textContent?.trim() === "Fertig") as HTMLElement;
    done.click();
    await settle(view);
    const saved = store.place(place.id)!;
    expect(saved.wall_width_mm).toBe(4000);
    expect(saved.placements.map((p) => p.device_id)).toEqual([id]);
  });

  it("a new empty wall on an own photo shows the width field at once, 3 m", async () => {
    const { view, store } = await mount();
    const entry = await store.actions.uploadBackground(new File([new Uint8Array([1])], "keller.jpg", { type: "image/jpeg" }), "Keller");
    const place = await store.actions.createPlace("Keller", entry.id);
    expect(place.wall_width_mm).toBe(3000);
    view.route = { section: "wall", params: [place.id], path: `/wall/${place.id}`, query: {} };
    await settle(view);
    shortcut(view, "e");
    await settle(view);
    expect(root(view).querySelector<HTMLElement & { value: string }>(".edit-tools .scale af-field")?.value).toBe("3");
  });

  it("a wall that had a photo keeps its width when it turns plain", async () => {
    const { view, store } = await mount();
    const shown = store.place(inner(view).shownPlace)!;
    const before = wallScale(shown, store.background(shown.background_id));
    expect(before).toBeGreaterThan(0);
    await store.actions.updatePlace(shown.id, { background_id: "plain" });
    await settle(view);
    shortcut(view, "e");
    await settle(view);
    const field = root(view).querySelector<HTMLElement & { value: string }>(".edit-tools .scale af-field");
    expect(Number(field!.value)).toBeCloseTo(Math.round(before! / 100) / 10, 5);
  });
});

describe("own wall photos get their own names", () => {
  // merged with trunk: the upload is trunk's tile in the background chooser (af-wall-photos), whose first name is
  // "Meine Wand"; the rule that a second and third upload get numbers holds there
  it("numbers a second and third upload instead of repeating 'Meine Wand'", async () => {
    const { view, store } = await mount();
    await more(view, "background");
    const grid = root(view).querySelector("af-sheet af-wall-backgrounds") as HTMLElement & { updateComplete: Promise<unknown> };
    await settle(grid);
    const photos = root(view).querySelector("af-wall-photos.place-photos") as HTMLElement & { add(f: File): Promise<void> };
    const file = (): File => new File([new Uint8Array([1, 2, 3])], "wand.jpg", { type: "image/jpeg" });
    // each upload opens the photo editor; closing it hands the photo over, as a person would before the next upload
    for (let i = 0; i < 3; i += 1) {
      // happy-dom keeps focus on a node the sheet re-rendered away and then throws on reading it; a browser moves
      // focus to the body itself, so the test hands it to a plain button first
      focusSink();
      await photos.add(file());
      await settle(photos as unknown as { updateComplete: Promise<unknown> });
      photos.shadowRoot!.querySelector("af-dialog")!.dispatchEvent(new CustomEvent("af-close"));
      await settle(view);
    }
    const names = store.state.backgrounds.filter((b) => !b.shipped).map((b) => (typeof b.name === "string" ? b.name : b.name.de));
    expect(names).toEqual(["Meine Wand", "Meine Wand 2", "Meine Wand 3"]);
  });
});

describe("the wall bar with rooms in Home Assistant", () => {
  it("keeps one row of walls when the frames have rooms: housetidy gives its frames rooms", async () => {
    const { view, store } = await mount("housetidy");
    expect(store.state.frames.some((f) => f.info.area_id)).toBe(true);
    const rows = root(view).querySelectorAll("af-wall-tabs");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.getAttribute("label")).toBe("Wände");
    const labels = ((rows[0] as unknown as { tabs: { label: string }[] }).tabs ?? []).map((x) => x.label);
    expect(labels).toEqual(store.state.places.map((p) => p.name));
    expect(root(view).querySelector(".bar.walls")).toBeNull();
  });
});
