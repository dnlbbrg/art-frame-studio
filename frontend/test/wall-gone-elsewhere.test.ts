// @vitest-environment happy-dom
/**
 * A wall deleted in another browser: whatever was open for it (edit mode, a dialog) closes with a note instead of
 * moving on to the next wall, and the frame panel and photo choice keep their places for the eye and the keyboard.
 */
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Place } from "../src/api/contract";
import { layerPhaseContext, type LayerPhase } from "../src/data/activity";
import { sizeContext } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import { deepActiveElement } from "../src/styles/focus";
import type { AfViewWall } from "../src/views/wall/wall-view";

// happy-dom knows no :focus-visible: every focus in these tests is a keyboard's
vi.mock("../src/styles/focus", async (original) => ({ ...(await original<object>()), showsFocusRing: () => true }));

beforeAll(async () => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
  await import("../src/views/wall/wall-view");
  setLanguage("de", "24");
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const settle = async (el: { updateComplete: Promise<unknown> }, n = 8): Promise<void> => {
  for (let i = 0; i < n; i += 1) {
    await el.updateComplete;
    await new Promise((ok) => setTimeout(ok, 0));
  }
};

type Internals = {
  editing: boolean;
  shownPlace: string;
  nameDraft: string;
  renameOpen: boolean;
  orderOpen: boolean;
  backgroundOpen: boolean;
  enterEdit: () => Promise<void>;
  onMore: (e: CustomEvent<{ id: string }>) => void;
};
const inner = (view: AfViewWall): Internals => view as unknown as Internals;

async function mount() {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0, fixture: "default" }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  new ContextProvider(host, { context: layerPhaseContext, initialValue: "active" as LayerPhase });
  const view = document.createElement("af-view-wall") as AfViewWall;
  view.route = { section: "wall", params: [], path: "/wall", query: {} };
  const chrome: boolean[] = [];
  view.addEventListener("af-chrome-hide", (e) => chrome.push((e as CustomEvent<boolean>).detail));
  host.append(view);
  document.body.append(host);
  const toasts: string[] = [];
  vi.spyOn(store, "toast").mockImplementation((text) => {
    toasts.push(text);
    return undefined as never;
  });
  await settle(view);
  const sorted = [...store.state.places].sort((a, b) => a.order - b.order);
  return { view, store, chrome, toasts, sorted };
}

/** The `places` live event of another browser. */
const elsewhere = (store: Store, places: Place[]): void => store.applyEvent({ type: "places", places });
const NOTE = "Diese Wand wurde anderswo gelöscht.";
const PHOTO_NOTE = "Die Wand für dieses Foto wurde gelöscht. Du findest das Foto bei „Hintergrund ändern“.";

describe("the shown wall is deleted elsewhere", () => {
  it("ends edit mode with a note, keeps the focus on the page and changes no other wall", async () => {
    const { view, store, chrome, toasts, sorted } = await mount();
    const [first, second] = sorted;
    await inner(view).enterEdit();
    await settle(view);
    expect(deepActiveElement()).not.toBe(document.body);
    elsewhere(
      store,
      store.state.places.filter((p) => p.id !== first!.id),
    );
    await settle(view);
    expect(inner(view).editing).toBe(false);
    expect(chrome).toEqual([true, false]);
    expect(toasts).toEqual([NOTE]);
    expect(inner(view).shownPlace).toBe(second!.id);
    expect(deepActiveElement()?.getAttribute("role")).toBe("tab");
    expect(store.place(second!.id)!.placements).toEqual(second!.placements);
  });

  it("closes the rename dialog with a note", async () => {
    const { view, store, toasts, sorted } = await mount();
    inner(view).onMore(new CustomEvent("af-select", { detail: { id: "rename" } }));
    inner(view).nameDraft = "Studio";
    await settle(view);
    elsewhere(
      store,
      store.state.places.filter((p) => p.id !== sorted[0]!.id),
    );
    await settle(view);
    expect(inner(view).renameOpen).toBe(false);
    expect(toasts).toEqual([NOTE]);
  });

  it("closes the photo choice, so no photo goes to another wall", async () => {
    const { view, store, toasts, sorted } = await mount();
    inner(view).onMore(new CustomEvent("af-select", { detail: { id: "background" } }));
    await settle(view);
    elsewhere(
      store,
      store.state.places.filter((p) => p.id !== sorted[0]!.id),
    );
    await settle(view);
    expect(inner(view).backgroundOpen).toBe(false);
    expect(toasts).toEqual([NOTE]);
  });

  for (const [what, open] of [
    ["a frame's sheet", { selectedId: true }],
    ["the picture picker", { selectedId: true, pickerOpen: true }],
    ["the picture picker with no frame chosen", { pickerOpen: true }],
    ["a frame's option sheet", { frameMenuFor: true }],
  ] as [string, Record<string, boolean>][]) {
    it(`closes ${what} with a note, so nothing moves on to a frame of the next wall`, async () => {
      const { view, store, toasts, sorted } = await mount();
      const frame = sorted[0]!.placements[0]!.device_id;
      const state = view as unknown as Record<string, unknown>;
      for (const key of Object.keys(open)) state[key] = key === "pickerOpen" ? true : frame;
      await settle(view);
      elsewhere(
        store,
        store.state.places.filter((p) => p.id !== sorted[0]!.id),
      );
      await settle(view);
      expect([state.selectedId, state.frameMenuFor, state.pickerOpen]).toEqual(["", "", false]);
      expect(toasts).toEqual([NOTE]);
    });
  }

  it("says nothing about a selected frame when this browser deletes the wall itself", async () => {
    const { view, store, toasts, sorted } = await mount();
    const own = view as unknown as { selectedId: string; deletePlace: (p: Place) => Promise<void> };
    own.selectedId = sorted[0]!.placements[0]!.device_id;
    await settle(view);
    await own.deletePlace(sorted[0]!);
    await settle(view);
    expect(store.place(sorted[0]!.id)).toBeUndefined();
    expect(toasts).not.toContain(NOTE);
    expect(own.selectedId).toBe("");
  });

  it("says nothing when nothing was open for it", async () => {
    const { view, store, toasts, sorted } = await mount();
    elsewhere(
      store,
      store.state.places.filter((p) => p.id !== sorted[0]!.id),
    );
    await settle(view);
    expect(toasts).toEqual([]);
  });

  it("closes the order dialog once no wall is left", async () => {
    const { view, store } = await mount();
    inner(view).onMore(new CustomEvent("af-select", { detail: { id: "order" } }));
    await settle(view);
    elsewhere(store, []);
    await settle(view);
    expect(inner(view).orderOpen).toBe(false);
  });
});

describe("an own photo uploaded while its wall goes away", () => {
  const jpeg = (): File => new File([new Uint8Array([0xff, 0xd8, 0xff])], "a.jpg", { type: "image/jpeg" });
  const editor = (view: AfViewWall) => view.shadowRoot!.querySelector("af-wall-photos.place-photos")!;
  /** Every open photo editor of the page. */
  const openEditors = (root: ParentNode): Element[] =>
    [...root.querySelectorAll("*")].flatMap((el) => [
      ...(el.localName === "af-wall-photos" && el.shadowRoot!.querySelector("af-dialog[open]") ? [el] : []),
      ...(el.shadowRoot ? openEditors(el.shadowRoot) : []),
    ]);
  const insideClosedSheet = (el: Element): boolean => {
    for (let n: Node | null = el; n; n = n.parentNode ?? (n as ShadowRoot).host ?? null) {
      if (n instanceof Element && n.localName === "af-sheet" && !n.hasAttribute("open")) return true;
    }
    return false;
  };
  const save = async (view: AfViewWall): Promise<void> => {
    await (editor(view).shadowRoot!.querySelector("af-button.save") as unknown as { action: () => Promise<unknown> }).action();
    await settle(view);
  };
  /** "Eigenes Foto hochladen" of the place menu up to the file picker; the result gives it the photo. */
  const pick = (view: AfViewWall): (() => Promise<void>) => {
    const input = editor(view).shadowRoot!.querySelector<HTMLInputElement>("input[type=file]")!;
    inner(view).onMore(new CustomEvent("af-select", { detail: { id: "photo-upload" } }));
    return async () => {
      Object.defineProperty(input, "files", { value: [jpeg()], configurable: true });
      input.dispatchEvent(new Event("change"));
      await settle(view);
    };
  };
  const without = (store: Store, id: string): Place[] => store.state.places.filter((p) => p.id !== id);

  it("keeps the editor opened from the photo choice on screen and puts the photo on no other wall", async () => {
    const { view, store, toasts, sorted } = await mount();
    const [first, second] = sorted;
    inner(view).onMore(new CustomEvent("af-select", { detail: { id: "background" } }));
    await settle(view);
    const drop = new Event("drop", { bubbles: true }) as Event & { dataTransfer?: unknown };
    drop.dataTransfer = { files: [jpeg()] };
    view.shadowRoot!.querySelector("af-sheet af-wall-backgrounds")!.shadowRoot!.querySelector(".grid")!.dispatchEvent(drop);
    await settle(view);
    expect(openEditors(view.shadowRoot!)).toHaveLength(1);
    elsewhere(store, without(store, first!.id));
    await settle(view);
    expect(openEditors(view.shadowRoot!)).toEqual([editor(view)]);
    expect(insideClosedSheet(editor(view))).toBe(false);
    toasts.length = 0;
    await save(view);
    expect(toasts).toContain(PHOTO_NOTE);
    expect(store.place(second!.id)!.background_id).toBe(second!.background_id);
    expect(openEditors(view.shadowRoot!)).toEqual([]);
  });

  for (const when of ["while the file picker is open", "while the editor is open"]) {
    it(`leaves the next wall's photo alone when the wall goes ${when}`, async () => {
      const { view, store, toasts, sorted } = await mount();
      const [first, second] = sorted;
      const choose = pick(view);
      if (when === "while the editor is open") await choose();
      elsewhere(store, without(store, first!.id));
      await settle(view);
      if (when !== "while the editor is open") await choose();
      await save(view);
      expect(toasts).toContain(PHOTO_NOTE);
      expect(store.place(second!.id)!.background_id).toBe(second!.background_id);
    });
  }

  it("names a control in the note that the next wall really has, in both languages", async () => {
    const { view, store, toasts, sorted } = await mount();
    const [first, second] = sorted;
    // a wall with a photo, where no "choose background" button stands on the stage
    expect(store.background(second!.background_id)?.url).toBeTruthy();
    try {
      for (const language of ["de", "en"] as const) {
        setLanguage(language, "24");
        const gone = language === "de" ? first! : store.place(second!.id)!;
        view.route = { section: "wall", params: [gone.id], path: `/wall/${gone.id}`, query: {} };
        await settle(view);
        const choose = pick(view);
        elsewhere(store, without(store, gone.id));
        await settle(view);
        toasts.length = 0;
        await choose();
        await save(view);
        const named = /[„“]([^„“”]+)[“”]/.exec(toasts.join(" "))?.[1];
        const menu = view.shadowRoot!.querySelector<HTMLElement & { items: { label: string }[] }>(".tools af-menu")!;
        expect(menu.items.map((item) => item.label)).toContain(named);
      }
    } finally {
      setLanguage("de", "24");
    }
  });

  it("puts the photo on the wall it was uploaded for, also when another one is shown by then", async () => {
    const { view, store, sorted } = await mount();
    const [first, second] = sorted;
    await pick(view)();
    view.route = { section: "wall", params: [second!.id], path: `/wall/${second!.id}`, query: {} };
    await settle(view);
    expect(inner(view).shownPlace).toBe(second!.id);
    await save(view);
    expect(store.place(first!.id)!.background_id).toMatch(/^custom-/);
    expect(store.place(second!.id)!.background_id).toBe(second!.background_id);
  });
});

describe("deleting an own photo from the choice by keyboard", () => {
  it("puts the focus on the selected tile", async () => {
    const { view, store } = await mount();
    // two own photos: the list is not keyed, the deleted one's menu passes to the other
    const file = (): File => new File([new Uint8Array([0xff, 0xd8, 0xff])], "a.jpg", { type: "image/jpeg" });
    const own = await store.actions.uploadBackground(file(), "Flur");
    await store.actions.uploadBackground(file(), "Diele");
    inner(view).onMore(new CustomEvent("af-select", { detail: { id: "background" } }));
    await settle(view);
    const choice = view.shadowRoot!.querySelector("af-sheet af-wall-backgrounds")!;
    const menu = choice.shadowRoot!.querySelector<HTMLElement>("af-menu.own-menu")!;
    menu.querySelector("af-icon-button")!.shadowRoot!.querySelector<HTMLElement>("button")!.focus();
    menu.dispatchEvent(new CustomEvent("af-select", { detail: { id: "delete" } }));
    await settle(view);
    expect(store.background(own.id)).toBeUndefined();
    const tile = deepActiveElement()!;
    expect(tile.localName).toBe("af-thumb");
    expect(tile.hasAttribute("selected")).toBe(true);
  });
});
