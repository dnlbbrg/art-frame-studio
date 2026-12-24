// @vitest-environment happy-dom
/**
 * Wall: rows that had no test, and the fixes made when they got one.
 */
import { ContextProvider } from "@lit/context";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createMockTransport } from "../src/data/mock";
import type { FixtureName } from "../src/data/fixtures";
import { sizeContext, type PanelSize } from "../src/data/layout";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import type { AfViewWall } from "../src/views/wall/wall-view";
import type { AfWallFirst } from "../src/views/wall/wall-first";
import type { AfWallBackgrounds } from "../src/views/wall/wall-panels";
import type { AfWallPhotos } from "../src/views/wall/wall-photos";

class FakeResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeAll(async () => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
  await import("../src/views/wall/wall-view");
  setLanguage("de", "24");
});

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts.splice(0)) h.remove();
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

async function mount<T extends HTMLElement & { updateComplete: Promise<unknown> }>(tag: string, fixture: FixtureName, size: PanelSize = "wide"): Promise<{ el: T; store: Store }> {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0, fixture }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  const el = document.createElement(tag) as T;
  if (tag === "af-view-wall") (el as unknown as AfViewWall).route = { section: "wall", params: [], path: "/wall", query: {} };
  host.append(el);
  document.body.append(host);
  hosts.push(host);
  await settle(el);
  return { el, store };
}

type WallInternals = { onMore: (e: CustomEvent<{ id: string }>) => void; openNewPlace: () => Promise<void>; backgroundDraft: string };
const internals = (view: AfViewWall): WallInternals => view as unknown as WallInternals;
const photo = (name = "wand.jpg", type = "image/jpeg"): File => new File([new Uint8Array([1, 2, 3])], name, { type });
/** The upload of a background chooser: trunk's tile and its af-wall-photos (upload, editor, numbered names). The
 * sheet's chooser uses the view's editor, which stays when the sheet closes. */
async function photosIn(root: ShadowRoot, selector: string): Promise<AfWallPhotos> {
  const grid = root.querySelector<AfWallBackgrounds>(`${selector} af-wall-backgrounds`)!;
  await settle(grid);
  if (selector === "af-sheet") return root.querySelector<AfWallPhotos>("af-wall-photos.place-photos")!;
  return grid.shadowRoot!.querySelector<AfWallPhotos>("af-wall-photos")!;
}

/** Closing the editor opened after an upload puts the photo in place, as trunk's flow does. */
async function closeEditor(photos: AfWallPhotos, view: HTMLElement & { updateComplete: Promise<unknown> }): Promise<void> {
  await settle(photos);
  photos.shadowRoot!.querySelector("af-dialog")!.dispatchEvent(new CustomEvent("af-close"));
  await settle(view);
  await settle(photos, 6);
}

// merged with trunk: the earlier separate "Eigenes Foto hochladen" button gave way to trunk's upload tile in the chooser
// (af-wall-photos), which uploads, opens the photo editor and hands the photo over when the editor closes
describe("own wall photo beyond the first wall (the background sheet offers the upload)", () => {
  it("the background sheet uploads an own photo and puts it behind the shown place", async () => {
    const { el: view, store } = await mount<AfViewWall>("af-view-wall", "default");
    internals(view).onMore(new CustomEvent("af-select", { detail: { id: "background" } }));
    await settle(view);
    const photos = await photosIn(view.shadowRoot!, "af-sheet");
    expect(photos, "the sheet offers the upload").not.toBeNull();
    const shownId = store.state.places.slice().sort((a, b) => a.order - b.order)[0]!.id;
    // happy-dom keeps focus on a node the sheet re-rendered away and then throws on reading it; a browser moves
    // focus to the body itself, so the test hands it to a plain button first
    focusSink();
    await photos.add(photo());
    await closeEditor(photos, view);
    const own = store.state.backgrounds.find((b) => !b.shipped);
    expect(own).toBeDefined();
    expect(store.place(shownId)?.background_id).toBe(own!.id);
  });

  it("the new place dialog uploads an own photo and chooses it for the new place", async () => {
    const { el: view, store } = await mount<AfViewWall>("af-view-wall", "default");
    await internals(view).openNewPlace();
    await settle(view);
    const photos = await photosIn(view.shadowRoot!, ".new-place");
    expect(photos, "the dialog offers the upload").not.toBeNull();
    await photos.add(photo());
    await closeEditor(photos, view);
    const own = store.state.backgrounds.find((b) => !b.shipped)!;
    expect(internals(view).backgroundDraft).toBe(own.id);
    const grid = view.shadowRoot!.querySelector<HTMLElement & { value: string }>(".new-place af-wall-backgrounds")!;
    expect(grid.value).toBe(own.id);
  });

  it("is never offered to a non-admin", async () => {
    const { el: view } = await mount<AfViewWall>("af-view-wall", "nonadmin");
    internals(view).onMore(new CustomEvent("af-select", { detail: { id: "background" } }));
    await settle(view);
    const grid = view.shadowRoot!.querySelector<AfWallBackgrounds>("af-wall-backgrounds");
    if (grid) await settle(grid);
    expect(grid?.shadowRoot?.querySelector("af-wall-photos") ?? null).toBeNull();
    expect(grid?.shadowRoot?.querySelector("af-thumb.add") ?? null).toBeNull();
  });

  it("a file that is no image says so in words on the first wall, never as a dictionary key", async () => {
    const { el: first, store } = await mount<AfWallFirst>("af-wall-first", "wallNone");
    const photos = await photosIn(first.shadowRoot!, "");
    expect(photos).not.toBeNull();
    await photos.add(photo("notes.pdf", "application/pdf"));
    const text = store.state.toasts.at(-1)?.text ?? "";
    expect(text).toBe("Das ist kein Foto. Nimm ein JPEG, PNG, WebP oder HEIC.");
    expect(text).not.toMatch(/^[a-z]+(\.[a-zA-Z]+)+$/);
  });

  it("a photo the server cannot read names the reason, not its error code", async () => {
    const { el: first, store } = await mount<AfWallFirst>("af-wall-first", "wallNone");
    const photos = await photosIn(first.shadowRoot!, "");
    // the mock answers a file that is no image/* type with the server's "unreadable" code; the name passes the type check
    await photos.add(photo("wand.jpg", "application/octet-stream"));
    expect(store.state.toasts.at(-1)?.text).toBe("Das Foto ließ sich nicht hochladen: Bild nicht lesbar");
  });
});

describe("a member's wall without any wall yet names no wall that is not there", () => {
  it("calls the row 'Deine Rahmen' and asks for one of the frames, not for a frame on the wall", async () => {
    const { el: view } = await mount<AfViewWall>("af-view-wall", "wallNoneNonAdmin");
    expect(view.shadowRoot!.querySelector("#row-head")?.textContent?.trim()).toBe("Deine Rahmen");
    const picker = view.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>("af-wall-picker.tray")!;
    await settle(picker);
    const text = picker.shadowRoot!.textContent ?? "";
    expect(text).toContain("Einen deiner Rahmen wählen");
    expect(text).not.toContain("auf der Wand");
  });

  it("keeps the wall's own words where a wall is shown", async () => {
    const { el: view } = await mount<AfViewWall>("af-view-wall", "default", "narrow");
    expect(view.shadowRoot!.querySelector("#row-head")?.textContent?.trim()).toBe("Rahmen an dieser Wand");
  });
});

describe("wall places row help", () => {
  it("carries no second help mark for presenting", () => {
    const src = readFileSync(join(__dirname, "../src/views/wall/wall-view.ts"), "utf8");
    expect(src).not.toContain("help.wall.present");
  });
});
