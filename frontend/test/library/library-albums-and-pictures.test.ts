// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sizeContext } from "../../src/data/layout";
import { createMockTransport } from "../../src/data/mock";
import type { ImageEntry } from "../../src/api/contract";
import { Store, storeContext } from "../../src/data/store";
import { setLanguage } from "../../src/i18n";
import { parseRoute } from "../../src/nav";
import "../../src/views/library/strings";

beforeAll(async () => {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  setLanguage("de");
  await import("../../src/views/library/library-view");
}, 30_000);
afterEach(() => document.body.replaceChildren());

type View = HTMLElement & { route: unknown; updateComplete: Promise<boolean>; requestUpdate: () => void };

async function settle(view: View): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    await new Promise((r) => setTimeout(r, 10));
    await view.updateComplete;
  }
}

async function mount(size: "wide" | "narrow" = "wide", path = "/library") {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0 }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  const view = document.createElement("af-view-library") as unknown as View;
  view.route = parseRoute(path);
  host.append(view);
  document.body.append(host);
  await settle(view);
  return { store, view, update: vi.spyOn(store.actions, "updateImage"), rename: vi.spyOn(store.actions, "updateAlbum"), toast: vi.spyOn(store, "toast") };
}

/** The "Zu Album" dialog's album rows. */
const rows = (view: View): HTMLElement[] => [...view.shadowRoot!.querySelectorAll<HTMLElement>(".picker af-list-item")];

// "/library" with { kind: list } is the route parseRoute gives; the album scope is /library/album/<id>
describe("Zu Album picker", () => {
  it("lists every album as a list item, the component that takes focus and Enter, with its count", async () => {
    const { store, view } = await mount();
    Object.assign(view, { pickAlbum: ["img-0004"] });
    await settle(view);
    expect(rows(view).map((r) => r.dataset.album)).toEqual(store.state.albums.map((a) => a.id));
    expect(view.shadowRoot!.querySelectorAll(".picker label")).toHaveLength(0);
    const first = store.state.albums[0]!;
    expect(rows(view)[0]!.querySelector(".c")?.textContent).toBe(String(first.image_ids.length));
  });

  it("adds only the pictures not yet in the album and counts those in the toast", async () => {
    const { store, view, update, toast } = await mount();
    const album = store.state.albums[0]!;
    const images = store.library({ view: "all" })!.images;
    const inside = images.find((i) => i.albums.includes(album.id))!;
    const outside = images.find((i) => !i.albums.includes(album.id))!;
    Object.assign(view, { pickAlbum: [inside.id, outside.id] });
    await settle(view);
    rows(view)[0]!.dispatchEvent(new CustomEvent("af-activate", { bubbles: true, composed: true }));
    await settle(view);
    expect(update.mock.calls.map((c) => c[0])).toEqual([outside.id]);
    expect(toast.mock.calls.at(-1)?.[0]).toBe(`1 Bild zu „${album.name}“ hinzugefügt`);
  });

  it("says the pictures are already there instead of claiming it added them", async () => {
    const { store, view, update, toast } = await mount();
    const album = store.state.albums[0]!;
    const inside = store
      .library({ view: "all" })!
      .images.filter((i) => i.albums.includes(album.id))
      .slice(0, 2);
    Object.assign(view, { pickAlbum: inside.map((i) => i.id) });
    await settle(view);
    rows(view)[0]!.dispatchEvent(new CustomEvent("af-activate", { bubbles: true, composed: true }));
    await settle(view);
    expect(update).not.toHaveBeenCalled();
    expect(toast.mock.calls.at(-1)?.[0]).toBe(`Die 2 Bilder sind schon in „${album.name}“`);
  });
});

type Menu = HTMLElement & { items: { id: string }[] };
const actions = (view: View): Menu | null => view.shadowRoot!.querySelector<Menu>("af-menu.album-actions");
const renameDialog = (view: View) => view.shadowRoot!.querySelector('[data-action="rename-album"]')!.closest("af-dialog") as HTMLElement & { open: boolean };

describe("album actions where no rail shows", () => {
  it("offers rename, ZIP and delete next to the album name on a phone, and leaves them to the rail on wide", async () => {
    const { store, view } = await mount("narrow", "/library/album/album-natur");
    expect(actions(view)?.items.map((i) => i.id)).toEqual(["rename", "zip", "delete"]);
    actions(view)!.dispatchEvent(new CustomEvent("af-select", { detail: { id: "delete" } }));
    await settle(view);
    expect((view as unknown as { confirm: unknown }).confirm).toEqual({ kind: "album", id: "album-natur", name: store.album("album-natur")!.name });
    const wide = await mount("wide", "/library/album/album-natur");
    expect(actions(wide.view)).toBeNull();
  });

  it("renames in a dialog with the new album dialog's name rule", async () => {
    const { store, view, rename } = await mount("narrow", "/library/album/album-natur");
    actions(view)!.dispatchEvent(new CustomEvent("af-select", { detail: { id: "rename" } }));
    await settle(view);
    expect(renameDialog(view).open).toBe(true);
    const field = renameDialog(view).querySelector("af-field") as HTMLElement & { value: string; error: boolean };
    expect(field.value).toBe(store.album("album-natur")!.name);
    field.dispatchEvent(new CustomEvent("af-input", { detail: "familie" }));
    await settle(view);
    expect(field.error).toBe(true);
    const primary = renameDialog(view).querySelector<HTMLElement & { disabled: boolean }>('[data-action="rename-album"]')!;
    expect(primary.disabled).toBe(true);
    field.dispatchEvent(new CustomEvent("af-input", { detail: "Wald und Wiese" }));
    await settle(view);
    primary.click();
    await settle(view);
    expect(rename).toHaveBeenCalledWith("album-natur", { name: "Wald und Wiese" });
    expect(renameDialog(view).open).toBe(false);
  });

  it("opens the same dialog from the rail on wide, with the old name and nothing to save yet", async () => {
    const { store, view, rename } = await mount("wide", "/library/album/album-natur");
    const row = railMenu(view, "album-natur")!;
    row.dispatchEvent(new CustomEvent("af-select", { detail: { id: "rename" } }));
    await settle(view);
    expect(renameDialog(view).open).toBe(true);
    const field = renameDialog(view).querySelector("af-field") as HTMLElement & { value: string };
    const primary = renameDialog(view).querySelector<HTMLElement & { disabled: boolean }>('[data-action="rename-album"]')!;
    expect(field.value).toBe(store.album("album-natur")!.name);
    expect(primary.disabled).toBe(true);
    expect(primary.textContent?.trim()).toBe("Speichern");
    field.dispatchEvent(new CustomEvent("af-input", { detail: "Wald" }));
    await settle(view);
    primary.click();
    await settle(view);
    expect(rename).toHaveBeenCalledWith("album-natur", { name: "Wald" });
  });

  it("has no album actions for a non-admin", async () => {
    const { store, view } = await mount("narrow", "/library/album/album-natur");
    store.state.isAdmin = false;
    view.requestUpdate();
    await settle(view);
    expect(actions(view)).toBeNull();
  });
});

describe("purge confirm", () => {
  it("speaks of one picture when one is purged and of the pictures when several are", async () => {
    const { view } = await mount("wide", "/library/trash");
    const confirm = (): HTMLElement => view.shadowRoot!.querySelector("af-confirm")!;
    Object.assign(view, { confirm: { kind: "purge", ids: ["img-0020"] } });
    await settle(view);
    expect(confirm().getAttribute("heading")).toBe("Dieses Bild endgültig löschen?");
    expect(confirm().getAttribute("text")).toBe("Das Bild wird endgültig gelöscht. Das lässt sich nicht rückgängig machen.");
    Object.assign(view, { confirm: { kind: "purge", ids: ["img-0020", "img-0022"] } });
    await settle(view);
    expect(confirm().getAttribute("text")).toBe("Die Bilder werden endgültig gelöscht. Das lässt sich nicht rückgängig machen.");
    // a protected frame copy among them says it is gone from the library for good, in its own words
    Object.assign(view, { confirm: { kind: "purge", ids: ["img-0021"] } });
    await settle(view);
    expect(confirm().getAttribute("text")).toMatch(/^Das ist die Kopie eines Bildes vom Rahmen\./);
  });
});

describe("a lone refused file", () => {
  const pdf = (): File => new File(["%PDF"], "Rechnung.pdf", { type: "application/pdf" });
  const notice = (view: View) => view.shadowRoot!.querySelector(".rejected");

  it("names a single picked PDF in the notice above the grid instead of losing it unseen", async () => {
    const { view } = await mount();
    (view as unknown as { addFiles: (f: File[]) => void }).addFiles([pdf()]);
    await settle(view);
    expect(notice(view)).not.toBeNull();
    const texts = [...notice(view)!.querySelectorAll("af-notice")].map((n) => n.getAttribute("text"));
    expect(texts[0]).toBe("Datei nicht hochgeladen");
    expect(texts[1]).toBe("Rechnung.pdf");
  });

  it("takes a pasted PDF into the queue so it is named too", async () => {
    const { view } = await mount();
    const paste = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), { clipboardData: { files: [pdf()] } });
    window.dispatchEvent(paste);
    await settle(view);
    expect(notice(view)).not.toBeNull();
  });
});

describe("album cover from the selection", () => {
  it("says so in a red toast when the server refuses, instead of an unhandled rejection", async () => {
    const { view, rename, toast } = await mount("narrow", "/library/album/album-natur");
    rename.mockRejectedValueOnce(new Error("Netzwerkfehler"));
    const first = (view as unknown as { images: () => { id: string }[] }).images()[0]!.id;
    Object.assign(view, { selecting: true, selected: new Set([first]) });
    await settle(view);
    expect(actions(view)?.items.map((i) => i.id)).toContain("cover");
    actions(view)!.dispatchEvent(new CustomEvent("af-select", { detail: { id: "cover" } }));
    await settle(view);
    expect(rename).toHaveBeenCalledWith("album-natur", { cover_image_id: first });
    expect(toast.mock.calls.at(-1)).toEqual(["Das hat nicht geklappt: Unerwarteter Fehler. Genaueres steht im Protokoll von Home Assistant.", { tone: "red" }]);
  });
});

describe("a trashed picture opened outside the trash", () => {
  it("shows no counter of the list on screen and offers no album to add it to", async () => {
    const { view } = await mount("wide", "/library/image/img-0020");
    const viewer = view.shadowRoot!.querySelector("lib-viewer")!;
    await (viewer as unknown as View).updateComplete;
    expect((viewer as unknown as { trashed: boolean }).trashed).toBe(true);
    expect(viewer.shadowRoot!.querySelector(".counter")).toBeNull();
    const labels = [...viewer.shadowRoot!.querySelectorAll("af-button")].map((b) => b.textContent?.trim());
    expect(labels).not.toContain("Zu Album");
    expect(viewer.shadowRoot!.querySelectorAll(".album-row af-icon-button")).toHaveLength(0);
  });
});

/** Records the links the view clicks (downloads) instead of letting happy-dom follow them. */
function clickedLinks(): HTMLAnchorElement[] {
  const links: HTMLAnchorElement[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    links.push(this);
  });
  return links;
}

type Rail = HTMLElement & { updateComplete: Promise<boolean> };
const railMenu = (view: View, albumId: string): Menu | undefined =>
  [...view.shadowRoot!.querySelector("lib-rail")!.shadowRoot!.querySelectorAll<Menu>("af-menu.more")].find(
    (m) => m.getAttribute("label") === (view as unknown as { store: { value: Store } }).store.value.album(albumId)!.name,
  );

describe("album as ZIP", () => {
  afterEach(() => vi.restoreAllMocks());

  it("offers the ZIP in the rail's album menu and downloads the album's signed link", async () => {
    const { store, view } = await mount("wide", "/library");
    store.state.system = { ...store.state.system!, zip_urls: { "album-natur": "/api/artframe_studio/album/album-natur.zip?authSig=abc" } };
    view.requestUpdate();
    await settle(view);
    const rail = view.shadowRoot!.querySelector<Rail>("lib-rail")!;
    await rail.updateComplete;
    const menu = railMenu(view, "album-natur")!;
    expect(menu.items.map((i) => i.id)).toEqual(["rename", "zip", "delete"]);
    const links = clickedLinks();
    menu.dispatchEvent(new CustomEvent("af-select", { detail: { id: "zip" } }));
    await settle(view);
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/api/artframe_studio/album/album-natur.zip?authSig=abc"]);
  });

  it("offers no ZIP for an empty album and none to a non-admin", async () => {
    const { store, view } = await mount("wide", "/library");
    await settle(view);
    expect(railMenu(view, "album-urlaub")!.items.map((i) => i.id)).toEqual(["rename", "delete"]);
    const phone = await mount("narrow", "/library/album/album-natur");
    phone.store.state.isAdmin = false;
    phone.view.requestUpdate();
    await settle(phone.view);
    expect(actions(phone.view)).toBeNull();
    store.state.isAdmin = false;
    view.requestUpdate();
    await settle(view);
    expect(railMenu(view, "album-natur")).toBeUndefined();
  });
});

type ViewerEl = HTMLElement & { updateComplete: Promise<boolean>; image: ImageEntry };
async function openViewer(id: string) {
  const mounted = await mount("wide", `/library/image/${id}`);
  const viewer = mounted.view.shadowRoot!.querySelector<ViewerEl>("lib-viewer")!;
  await viewer.updateComplete;
  const fire = (name: string, detail: unknown): void => void viewer.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  return { ...mounted, viewer, fire };
}

describe("picture viewer actions", () => {
  afterEach(() => vi.restoreAllMocks());

  it("downloads the picture under its title from the more menu", async () => {
    const { viewer, fire } = await openViewer("img-0002");
    const links = clickedLinks();
    fire("lib-menu", { id: "download", image: viewer.image });
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe(viewer.image.image_url);
    expect(links[0]!.download).toBe(`${viewer.image.title}.webp`);
  });

  it("renames the picture and says so in a red toast when the server refuses", async () => {
    const { viewer, fire, update, toast } = await openViewer("img-0002");
    fire("lib-rename", { id: viewer.image.id, title: "Am Seeufer" });
    await Promise.resolve();
    expect(update).toHaveBeenLastCalledWith(viewer.image.id, { title: "Am Seeufer" });
    update.mockRejectedValueOnce(new Error("Netzwerkfehler"));
    fire("lib-rename", { id: viewer.image.id, title: "Am Seeufer" });
    await new Promise((r) => setTimeout(r, 10));
    expect(toast.mock.calls.at(-1)).toEqual(["Das hat nicht geklappt: Unerwarteter Fehler. Genaueres steht im Protokoll von Home Assistant.", { tone: "red" }]);
  });

  it("moves the picture to the trash from the more menu, closes the viewer and offers undo", async () => {
    const { store, view, viewer, fire, toast } = await openViewer("img-0002");
    const trash = vi.spyOn(store.actions, "trashImages");
    const nav = vi.spyOn(view as unknown as { navigate: (h: string) => void }, "navigate");
    fire("lib-menu", { id: "trash", image: viewer.image });
    await settle(view);
    expect(trash).toHaveBeenCalledWith([viewer.image.id]);
    expect(nav).toHaveBeenCalledWith("/library", "leave");
    const [text, opts] = toast.mock.calls.at(-1)!;
    expect(text).toBe("Bild in den Papierkorb gelegt");
    expect((opts as { action?: { label: string } }).action?.label).toBe("Rückgängig");
  });

  it("removes the picture from an album with the x on the album row", async () => {
    const { store, viewer, update } = await openViewer("img-0002");
    const before = store.image("img-0002")!.albums;
    expect(before).toContain("album-natur");
    const button = [...viewer.shadowRoot!.querySelectorAll<HTMLElement>(".album-row af-icon-button")].find((b) => b.getAttribute("label") === "Aus „Natur“ entfernen")!;
    button.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(update).toHaveBeenCalledWith("img-0002", { albums: before.filter((a) => a !== "album-natur") });
  });

  it("says so in a red toast when removing from an album fails", async () => {
    const { viewer, fire, update, toast } = await openViewer("img-0002");
    update.mockRejectedValueOnce(new Error("Netzwerkfehler"));
    fire("lib-album-remove", { id: viewer.image.id, album: "album-natur" });
    await new Promise((r) => setTimeout(r, 10));
    expect(toast.mock.calls.at(-1)).toEqual(["Das hat nicht geklappt: Unerwarteter Fehler. Genaueres steht im Protokoll von Home Assistant.", { tone: "red" }]);
  });
});

describe("upload formats", () => {
  afterEach(() => vi.restoreAllMocks());
  const FILES: [string, string][] = [
    ["Strand.jpg", "image/jpeg"],
    ["Strand.png", "image/png"],
    ["Strand.webp", "image/webp"],
    ["Strand.heic", "image/heic"],
    ["Strand.heif", "image/heif"],
    // HEIC from a phone often comes with no type at all
    ["Strand.HEIC", ""],
  ];

  it.each(FILES)("takes %s (%s) into the upload queue", async (name, type) => {
    const { store, view } = await mount();
    const upload = vi.spyOn(store.actions, "upload");
    (view as unknown as { addFiles: (f: File[]) => void }).addFiles([new File(["x"], name, { type })]);
    await settle(view);
    expect(upload.mock.calls.map((c) => (c[0] as File).name)).toEqual([name]);
    expect(view.shadowRoot!.querySelector(".rejected")).toBeNull();
  });

  it("lets the file picker offer exactly JPEG, PNG, WebP and HEIC", async () => {
    const { view } = await mount();
    expect(view.shadowRoot!.querySelector("input.files")!.getAttribute("accept")).toBe("image/jpeg,image/png,image/webp,image/heic,image/heif");
  });
});

describe("drag and drop", () => {
  afterEach(() => vi.restoreAllMocks());
  const drag = (type: string, files: File[], types = ["Files"]): Event => {
    const e = new Event(type, { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown };
    e.dataTransfer = { types, items: files.map((f) => ({ kind: "file", type: f.type })), files };
    return e;
  };
  const photo = (): File => new File(["x"], "Strand.jpg", { type: "image/jpeg" });
  const pdf = (): File => new File(["%PDF"], "Rechnung.pdf", { type: "application/pdf" });

  it("shows the drop line over an album, takes the dropped picture into that album and clears the line", async () => {
    const { store, view } = await mount("wide", "/library/album/album-natur");
    const upload = vi.spyOn(store.actions, "upload");
    window.dispatchEvent(drag("dragenter", [photo()]));
    await settle(view);
    expect(view.shadowRoot!.querySelector(".drop-line")?.textContent).toContain("Natur");
    const over = drag("dragover", [photo()]);
    window.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    window.dispatchEvent(drag("drop", [photo()]));
    await settle(view);
    expect(upload.mock.calls.map((c) => [(c[0] as File).name, (c[1] as { albumId: string | null }).albumId])).toEqual([["Strand.jpg", "album-natur"]]);
    expect(view.shadowRoot!.querySelector(".drop-line")).toBeNull();
  });

  it("warns while a drag carries no picture and names the dropped file as not uploaded", async () => {
    const { store, view } = await mount();
    const upload = vi.spyOn(store.actions, "upload");
    window.dispatchEvent(drag("dragenter", [pdf()]));
    await settle(view);
    expect(view.shadowRoot!.querySelector(".drop-line")).toBeNull();
    expect(view.shadowRoot!.querySelector("af-notice.line[tone=danger]")).not.toBeNull();
    window.dispatchEvent(drag("drop", [pdf()]));
    await settle(view);
    expect(upload).not.toHaveBeenCalled();
    const texts = [...view.shadowRoot!.querySelectorAll(".rejected af-notice")].map((n) => n.getAttribute("text"));
    expect(texts).toEqual(["Datei nicht hochgeladen", "Rechnung.pdf"]);
  });

  it("ends the drop line when the drag leaves the window, and ignores a drag of tiles", async () => {
    const { view } = await mount();
    window.dispatchEvent(drag("dragenter", [photo()]));
    await settle(view);
    window.dispatchEvent(new Event("dragleave"));
    await settle(view);
    expect(view.shadowRoot!.querySelector(".drop-line")).toBeNull();
    window.dispatchEvent(drag("dragenter", [], ["application/x-artframe-tiles"]));
    await settle(view);
    expect(view.shadowRoot!.querySelector(".drop-line")).toBeNull();
  });
});
