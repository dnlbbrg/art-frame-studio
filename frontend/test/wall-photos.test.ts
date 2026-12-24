// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { BackgroundEntry } from "../src/api/contract";
import { sizeContext } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { cropStyle, defaultCrop, measuredWidth, moveBox, OWN_PHOTO_MM, resizeBox } from "../src/views/wall/geometry";
import { photoDeleteText } from "../src/views/wall/delete-text";
import type { AfWallBackgrounds } from "../src/views/wall/wall-panels";
import { draftOf, measureOf, PHOTO_ACCEPT, type AfWallPhotos } from "../src/views/wall/wall-photos";
import type { AfViewWall } from "../src/views/wall/wall-view";

class FakeResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts.splice(0)) h.remove();
});

beforeAll(async () => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
  await import("../src/views/wall/wall-view");
});

const tick = () => new Promise((r) => setTimeout(r, 0));

async function settle(...els: { updateComplete: Promise<boolean> }[]): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await Promise.all(els.map((e) => e.updateComplete));
    await tick();
  }
}

async function host<T extends HTMLElement>(tag: string, setup?: (el: T) => void): Promise<{ el: T; store: Store }> {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0, fixture: "wallscale" }));
  const div = document.createElement("div");
  new ContextProvider(div, { context: storeContext, initialValue: store });
  new ContextProvider(div, { context: sizeContext, initialValue: "wide" });
  const el = document.createElement(tag) as T;
  setup?.(el);
  div.append(el);
  document.body.append(div);
  hosts.push(div);
  await (el as unknown as { updateComplete: Promise<boolean> }).updateComplete;
  return { el, store };
}

const jpeg = (name = "flur.jpg") => new File([new Uint8Array([0xff, 0xd8, 1])], name, { type: "image/jpeg" });

/** The managed chooser with the store's walls, as the background sheet shows it. */
async function chooser(): Promise<{
  el: AfWallBackgrounds;
  photos: AfWallPhotos;
  store: Store;
  picked: string[];
}> {
  const { el, store } = await host<AfWallBackgrounds>("af-wall-backgrounds", (e) => (e.manage = true));
  el.backgrounds = store.state.backgrounds;
  const picked: string[] = [];
  el.addEventListener("af-change", (e) => picked.push((e as CustomEvent<string>).detail));
  await settle(el);
  const photos = el.shadowRoot!.querySelector("af-wall-photos") as AfWallPhotos;
  await settle(photos);
  return { el, photos, store, picked };
}

const $ = <T extends Element = HTMLElement>(root: Element, sel: string) => root.shadowRoot!.querySelector(sel) as T | null;

/** The editor's original loads: the crop step then knows the photo's size. */
async function load(photos: AfWallPhotos, w: number, h: number): Promise<void> {
  const img = $<HTMLImageElement>(photos, ".board img")!;
  Object.defineProperty(img, "naturalWidth", { value: w });
  Object.defineProperty(img, "naturalHeight", { value: h });
  img.dispatchEvent(new Event("load"));
  await settle(photos);
}

async function input(photos: AfWallPhotos, sel: string, value: string): Promise<void> {
  $(photos, sel)!.dispatchEvent(new CustomEvent("af-input", { detail: value }));
  await settle(photos);
}

async function choose(photos: AfWallPhotos, sel: string, id: string): Promise<void> {
  $(photos, sel)!.dispatchEvent(new CustomEvent("af-change", { detail: id }));
  await settle(photos);
}

describe("own photo geometry, the same rules as places.py", () => {
  it("turns a line of known length into the wall's width", () => {
    // a line across the whole photo is the wall width; half of it at 1.5 m makes a 3 m wall
    expect(measuredWidth({ x1: 0, y1: 0.5, x2: 1, y2: 0.5, mm: 4100 })).toBe(4100);
    expect(measuredWidth({ x1: 0.25, y1: 0.5, x2: 0.75, y2: 0.5, mm: 1500 })).toBe(3000);
    // a vertical line: the photo is 3 : 2, so its full height is two thirds of its width
    expect(measuredWidth({ x1: 0.5, y1: 0, x2: 0.5, y2: 1, mm: 2000 })).toBe(3000);
    expect(measuredWidth({ x1: 0.5, y1: 0.5, x2: 0.51, y2: 0.5, mm: 860 })).toBeNull();
    expect(measuredWidth({ x1: 0, y1: 0.5, x2: 1, y2: 0.5, mm: 400 })).toBeNull();
    expect(measuredWidth({ x1: 0, y1: 0.5, x2: 1, y2: 0.5, mm: 25000 })).toBeNull();
  });

  it("cuts the largest centred 3 : 2 part and keeps boxes on the photo", () => {
    expect(defaultCrop(3000, 1000)).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 });
    const tall = defaultCrop(800, 1200);
    expect([tall.x, tall.w, tall.y, tall.h].map((v) => +v.toFixed(4))).toEqual([0, 1, 0.2778, 0.4444]);
    expect(moveBox({ x: 0.5, y: 0.5, w: 0.4, h: 0.4 }, 0.5, -0.9)).toEqual({
      x: 0.6,
      y: 0,
      w: 0.4,
      h: 0.4,
    });
    expect(resizeBox({ x: 0.2, y: 0.2, w: 0.3, h: 0.3 }, 0.21, 2)).toEqual({
      x: 0.2,
      y: 0.2,
      w: 0.05,
      h: 0.8,
    });
    // with a shape the box keeps it and stops at the photo's bottom
    const kept = resizeBox({ x: 0, y: 0.5, w: 0.2, h: 0.2 }, 1, 1, 1);
    expect([kept.w, kept.h]).toEqual([0.5, 0.5]);
    expect(cropStyle({ x: 0.25, y: 0, w: 0.5, h: 1 })).toEqual({
      left: "-50.000%",
      top: "0.000%",
      width: "200.000%",
      height: "100.000%",
    });
  });

  it("starts an unmeasured photo at 3 m of wall and saves a width as a line across the photo", () => {
    const bg: BackgroundEntry = {
      id: "own",
      name: { de: "Flur", en: "Flur" },
      shipped: false,
      url: "",
      default_slots: [],
    };
    const d = draftOf(bg, null);
    expect([d.mode, d.widthM, d.free]).toEqual(["width", OWN_PHOTO_MM / 1000, null]);
    expect(measureOf({ ...d, widthM: 3.6 })).toEqual({
      x1: 0,
      y1: 0.5,
      x2: 1,
      y2: 0.5,
      mm: 3600,
    });
    const line = { x1: 0.1, y1: 0.4, x2: 0.3, y2: 0.4, mm: 860 };
    const back = draftOf({ ...bg, measure: line }, null);
    expect([back.mode, back.lineCm]).toEqual(["line", 86]);
    expect(measureOf(back)).toEqual(line);
  });
});

describe("own photos in the wall photo chooser", () => {
  it("offers an upload tile that takes the camera and a menu on own photos only", async () => {
    const { el, photos, store } = await chooser();
    expect($(el, "af-thumb.add")?.textContent).toContain("Your own photo");
    expect($<HTMLInputElement>(photos, "input[type=file]")!.accept).toBe(PHOTO_ACCEPT);
    expect(PHOTO_ACCEPT).toBe("image/*");
    expect(el.shadowRoot!.querySelectorAll(".own-menu").length).toBe(0);
    await store.actions.uploadBackground(jpeg(), "Flur");
    el.backgrounds = store.state.backgrounds;
    await settle(el);
    const menus = el.shadowRoot!.querySelectorAll(".own-menu");
    expect(menus.length).toBe(1);
    expect(menus[0]!.getAttribute("label")).toBe("Options for Flur");
  });

  it("shows no upload tile and no menu without manage", async () => {
    const { el, store } = await host<AfWallBackgrounds>("af-wall-backgrounds");
    await store.actions.uploadBackground(jpeg(), "Flur");
    el.backgrounds = store.state.backgrounds;
    await settle(el);
    expect($(el, "af-thumb.add")).toBeNull();
    expect($(el, ".own-menu")).toBeNull();
    expect($(el, "af-wall-photos")).toBeNull();
  });

  it("opens the file picker from the tile", async () => {
    const { el, photos } = await chooser();
    let clicked = 0;
    $(photos, "input[type=file]")!.addEventListener("click", () => clicked++);
    $(el, "af-thumb.add")!.click();
    expect(clicked).toBe(1);
  });

  it("takes a dropped photo, opens its editor at the crop, and chooses it once the editor closes", async () => {
    const { el, photos, store, picked } = await chooser();
    const grid = $(el, ".grid")!;
    const over = new Event("dragover", { cancelable: true }) as DragEvent;
    Object.defineProperty(over, "dataTransfer", {
      value: { types: ["Files"], dropEffect: "none" },
    });
    grid.dispatchEvent(over);
    await settle(el);
    expect(el.dropping).toBe(true);
    expect($(el, "af-thumb.add")?.textContent).toContain("Drop the photo here");
    const drop = new Event("drop", { cancelable: true }) as DragEvent;
    Object.defineProperty(drop, "dataTransfer", {
      value: { types: ["Files"], files: [jpeg()] },
    });
    grid.dispatchEvent(drop);
    await settle(el, photos);
    expect(el.dropping).toBe(false);
    const own = store.state.backgrounds.find((b) => !b.shipped)!;
    expect(own.name).toEqual({ de: "My wall", en: "My wall" });
    expect($(photos, "af-dialog")!.hasAttribute("open")).toBe(true);
    expect($<HTMLElement & { value: string }>(photos, "af-segmented.steps")!.value).toBe("crop");
    expect(picked).toEqual([]);
    $(photos, "af-dialog")!.dispatchEvent(new CustomEvent("af-close"));
    await settle(photos);
    expect(picked).toEqual([own.id]);
  });

  it("refuses a file that is no photo without uploading it", async () => {
    const { photos, store } = await chooser();
    await photos.add(new File(["x"], "notes.txt", { type: "text/plain" }));
    expect(store.state.backgrounds.some((b) => !b.shipped)).toBe(false);
    expect(store.state.toasts.at(-1)?.text).toBe("That is not a photo. Use a JPEG, PNG, WebP or HEIC.");
  });
});

describe("the own photo editor", () => {
  async function fresh() {
    const c = await chooser();
    await c.photos.add(jpeg());
    await settle(c.photos);
    return { ...c, id: c.store.state.backgrounds.find((b) => !b.shipped)!.id };
  }

  it("moves and sizes the 3 : 2 crop on the original and saves it", async () => {
    const { photos, store, id } = await fresh();
    await load(photos, 3000, 1000);
    const box = $(photos, ".box.crop")!;
    expect(box.getAttribute("aria-label")).toBe("Move the crop");
    expect(box.style.left).toBe("25.000%");
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true }));
    await settle(photos);
    expect($(photos, ".box.crop")!.style.left).toBe("35.000%");
    // the handle keeps 3 : 2: on a 3 : 1 photo a crop half as wide as before is half as tall
    $(photos, ".box.crop af-resize-handle")!.dispatchEvent(new CustomEvent("af-nudge", { detail: { dx: -1, dy: 0, big: true } }));
    await settle(photos);
    const crop = (photos as unknown as { draft: { crop: { w: number; h: number } } }).draft.crop;
    expect([+crop.w.toFixed(4), +crop.h.toFixed(4)]).toEqual([0.4, 0.8]);
    $(photos, "af-button.save")!.click();
    await settle(photos);
    expect(store.background(id)!.crop).toEqual({
      x: 0.35,
      y: 0,
      w: crop.w,
      h: crop.h,
    });
    expect(store.state.toasts.at(-1)?.text).toBe("Wall photo saved");
    expect($(photos, "af-dialog")!.hasAttribute("open")).toBe(false);
  });

  it("explains the 3 m default and saves a typed wall width", async () => {
    const { photos, store, id } = await fresh();
    await choose(photos, "af-segmented.steps", "scale");
    const field = $<HTMLElement & { unit: string; helper: string }>(photos, "af-field.width")!;
    expect([field.unit, field.helper]).toEqual(["m", "Measured from edge to edge of the photo. Without it we assume 3\u00a0m."]);
    expect($(photos, ".result")!.textContent!.trim()).toBe("The photo then shows about 3.0 m of wall.");
    await input(photos, "af-field.width", "4.5");
    expect($(photos, ".result")!.textContent!.trim()).toBe("The photo then shows about 4.5 m of wall.");
    $(photos, "af-button.save")!.click();
    await settle(photos);
    expect(store.background(id)!.measure).toEqual({
      x1: 0,
      y1: 0.5,
      x2: 1,
      y2: 0.5,
      mm: 4500,
    });
    expect(store.background(id)!.width_mm).toBe(4500);
  });

  it("measures a known distance with two points and a length", async () => {
    const { photos, store, id } = await fresh();
    await choose(photos, "af-segmented.steps", "scale");
    await choose(photos, "af-segmented:not(.steps)", "line");
    expect($(photos, ".help + af-field.length")).not.toBeNull();
    expect(photos.shadowRoot!.textContent).toContain("a door is usually 86\u00a0cm wide");
    const handles = [...photos.shadowRoot!.querySelectorAll(".point af-resize-handle")];
    expect(handles.map((h) => h.getAttribute("label"))).toEqual(["Start of the line", "End of the line"]);
    // the end point dragged to 80 % across: the line spans half the photo
    const board = $(photos, ".board")!;
    board.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      width: 600,
      height: 400,
      right: 600,
      bottom: 400,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    handles[1]!.dispatchEvent(
      new PointerEvent("pointerdown", {
        clientX: 420,
        clientY: 240,
        bubbles: true,
      }),
    );
    board.dispatchEvent(new PointerEvent("pointermove", { clientX: 480, clientY: 240 }));
    board.dispatchEvent(new PointerEvent("pointerup"));
    await settle(photos);
    expect($(photos, "svg.line line.ink")!.getAttribute("x2")).toBe("80");
    await input(photos, "af-field.length", "86");
    expect($(photos, ".result")!.textContent!.trim()).toBe("The photo then shows about 1.7 m of wall.");
    $(photos, "af-button.save")!.click();
    await settle(photos);
    expect(store.background(id)!.measure).toEqual({
      x1: 0.3,
      y1: 0.6,
      x2: 0.8,
      y2: 0.6,
      mm: 860,
    });
    expect(store.background(id)!.width_mm).toBe(1720);
  });

  it("says when a measure gives no wall and does not save it", async () => {
    const { photos, store, id } = await fresh();
    await choose(photos, "af-segmented.steps", "scale");
    await input(photos, "af-field.width", "40");
    const result = $(photos, ".result")!;
    expect(result.classList.contains("bad")).toBe(true);
    expect(result.textContent!.trim()).toBe("That gives no wall between 0.5 and 20\u00a0m. Check the length or move the points further apart.");
    expect($(photos, "af-button.save")!.hasAttribute("disabled")).toBe(true);
    $(photos, "af-button.save")!.click();
    await settle(photos);
    expect(store.background(id)!.measure).toBeNull();
  });

  it("marks the free wall, clears it again, and renames the photo", async () => {
    const { photos, store, id } = await fresh();
    await input(photos, "af-field.name", "Flur");
    await choose(photos, "af-segmented.steps", "free");
    expect($(photos, ".box.free")).toBeNull();
    $(photos, "af-button.free-mark")!.click();
    await settle(photos);
    expect($(photos, ".box.free")!.getAttribute("aria-label")).toBe("Move the free wall");
    $(photos, "af-button.save")!.click();
    await settle(photos);
    expect(store.background(id)!.name).toEqual({ de: "Flur", en: "Flur" });
    expect(store.background(id)!.free_areas).toEqual([{ x: 0.1, y: 0.05, w: 0.8, h: 0.6 }]);
    photos.edit(id);
    await settle(photos);
    // saved once, it has a scale (the 3 m it showed) and opens there
    expect($<HTMLElement & { value: string }>(photos, "af-segmented.steps")!.value).toBe("scale");
    await choose(photos, "af-segmented.steps", "free");
    $(photos, "af-button.free-all")!.click();
    await settle(photos);
    $(photos, "af-button.save")!.click();
    await settle(photos);
    expect(store.background(id)!.free_areas).toEqual([]);
  });

  it("does not save an empty name", async () => {
    const { photos } = await fresh();
    await input(photos, "af-field.name", "  ");
    expect($(photos, "af-field.name")!.hasAttribute("error")).toBe(true);
    expect($(photos, "af-button.save")!.hasAttribute("disabled")).toBe(true);
  });

  it("opens a measured photo at its scale and replaces the photo, starting crop and scale over", async () => {
    const { photos, store, id } = await fresh();
    await store.actions.updateBackground(id, {
      measure: { x1: 0, y1: 0.5, x2: 1, y2: 0.5, mm: 3600 },
    });
    photos.edit(id);
    await settle(photos);
    expect($<HTMLElement & { value: string }>(photos, "af-segmented.steps")!.value).toBe("scale");
    let clicked = 0;
    const file = $<HTMLInputElement>(photos, "input[type=file]")!;
    file.addEventListener("click", () => clicked++);
    $(photos, "af-button.replace")!.click();
    expect(clicked).toBe(1);
    Object.defineProperty(file, "files", {
      value: [jpeg("neu.jpg")],
      configurable: true,
    });
    file.dispatchEvent(new Event("change"));
    await settle(photos);
    expect(store.state.backgrounds.filter((b) => !b.shipped).map((b) => b.id)).toEqual([id]);
    expect(store.background(id)!.measure).toBeNull();
    expect($<HTMLElement & { value: string }>(photos, "af-segmented.steps")!.value).toBe("crop");
  });
});

describe("deleting an own photo", () => {
  it("names the places that move to the default wall, moves them and says so", async () => {
    const { photos, store } = await chooser();
    const own = await store.actions.uploadBackground(jpeg(), "Flur");
    await store.actions.updatePlace("place-slats", { background_id: own.id });
    await store.actions.updatePlace("place-attic", { background_id: own.id });
    expect(photoDeleteText(store.state, own.id)).toBe("Esszimmer and Dachboden then show the wall “Sideboard with mirror”. Your frames move onto free wall there.");
    const gone: unknown[] = [];
    photos.addEventListener("wall-photo-deleted", (e) => gone.push((e as CustomEvent).detail));
    await photos.deletePhoto(own.id);
    await settle(photos);
    expect(store.background(own.id)).toBeUndefined();
    expect(store.state.places.filter((p) => ["place-slats", "place-attic"].includes(p.id)).map((p) => p.background_id)).toEqual(["wand-sideboard", "wand-sideboard"]);
    expect(store.state.toasts.at(-1)?.text).toBe("Wall photo “Flur” deleted. Esszimmer and Dachboden now show the wall “Sideboard with mirror”.");
    expect(gone).toEqual([{ id: own.id, moved: ["place-slats", "place-attic"] }]);
  });

  it("holds the button in the editor, with what it does beside it, and closes the editor of the deleted photo", async () => {
    const { photos, store } = await chooser();
    const own = await store.actions.uploadBackground(jpeg(), "Flur");
    photos.edit(own.id);
    await settle(photos);
    const button = $(photos, "af-hold-button.delete")!;
    expect(button.hasAttribute("irreversible")).toBe(true);
    expect(button.closest(".editor")!.textContent).toContain("The photo is removed. No wall uses it.");
    button.dispatchEvent(new CustomEvent("af-hold"));
    await settle(photos);
    expect(store.background(own.id)).toBeUndefined();
    expect($(photos, "af-dialog")!.hasAttribute("open")).toBe(false);
  });

  it("never deletes or edits a shipped wall", async () => {
    const { photos, store } = await chooser();
    await photos.deletePhoto("wand-sideboard");
    photos.edit("wand-sideboard");
    await settle(photos);
    expect(store.background("wand-sideboard")).toBeDefined();
    expect($(photos, "af-dialog")!.hasAttribute("open")).toBe(false);
  });
});

describe("own photos from the place's menu", () => {
  type MenuView = AfViewWall;

  it("offers the upload always and the edit only on an own photo", async () => {
    const { el: view, store } = await host<MenuView>("af-view-wall", (v) => (v.route = { section: "wall", params: [], path: "/wall", query: {} }));
    await settle(view);
    const ids = () => (view as unknown as { moreItems(): { id: string; label: string }[] }).moreItems().map((i) => `${i.id}: ${i.label}`);
    expect(ids()).toContain("photo-upload: Upload your own photo");
    expect(ids().some((i) => i.startsWith("photo-edit"))).toBe(false);
    const own = await store.actions.uploadBackground(jpeg(), "Flur");
    await store.actions.updatePlace(store.state.places[0]!.id, {
      background_id: own.id,
    });
    await settle(view);
    expect(ids()).toContain("photo-edit: Edit wall photo");
    const photos = $<AfWallPhotos>(view, "af-wall-photos.place-photos")!;
    const more = (id: string) => (view as unknown as { onMore(e: CustomEvent<{ id: string }>): void }).onMore(new CustomEvent("af-select", { detail: { id } }));
    more("photo-edit");
    await settle(view, photos);
    expect($(photos, "af-dialog")!.hasAttribute("open")).toBe(true);
    expect($<HTMLElement & { value: string }>(photos, "af-field.name")!.value).toBe("Flur");
    let clicked = 0;
    $(photos, "input[type=file]")!.addEventListener("click", () => clicked++);
    more("photo-upload");
    expect(clicked).toBe(1);
  });

  it("puts a photo uploaded from the menu on the place once its editor closes", async () => {
    const { el: view, store } = await host<MenuView>("af-view-wall", (v) => (v.route = { section: "wall", params: [], path: "/wall", query: {} }));
    await settle(view);
    const photos = $<AfWallPhotos>(view, "af-wall-photos.place-photos")!;
    await photos.add(jpeg());
    await settle(view, photos);
    $(photos, "af-dialog")!.dispatchEvent(new CustomEvent("af-close"));
    await settle(view, photos);
    const own = store.state.backgrounds.find((b) => !b.shipped)!;
    expect(store.state.places.find((p) => p.id === "place-sideboard")!.background_id).toBe(own.id);
  });
});
