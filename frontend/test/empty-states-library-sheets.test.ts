// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { FrameEntry, ImageEntry } from "../src/api/contract";
import { sizeContext } from "../src/data/layout";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import type { LibImport } from "../src/views/library/lib-import";
import type { LibSend } from "../src/views/library/lib-send";
import type { LibViewer } from "../src/views/library/lib-viewer";
import type { BrowseNode } from "../src/views/library/media-browse";
import "../src/views/library/strings";

const NOW = Date.UTC(2026, 11, 10, 12);
const NBSP = " ";

beforeAll(async () => {
  setLanguage("de");
  await Promise.all([import("../src/views/library/lib-viewer"), import("../src/views/library/lib-send"), import("../src/views/library/lib-import")]);
});
afterEach(() => {
  document.body.replaceChildren();
  setLanguage("de");
});

const image = (over: Partial<ImageEntry> = {}): ImageEntry =>
  ({
    id: "img-1",
    title: "Lichtung",
    albums: [],
    focal: [0.5, 0.5],
    width: 1200,
    height: 1600,
    created_at: "2026-11-01T10:00:00Z",
    trashed_at: null,
    image_url: "/p.jpg",
    thumb_url: "",
    avg_color: "#ccc",
    protected: false,
    ...over,
  }) as unknown as ImageEntry;

const frame = (id: string, name: string, online: boolean, url: string | null, seen = "2026-12-10T09:58:00.000Z"): FrameEntry =>
  ({
    info: {
      device_id: id,
      name,
      model: "m",
      generation: 1,
      firmware: null,
      capabilities: { upload: "supported" },
      mounting: 0,
      mat_percent: 6,
      contain_background: "blur",
      size_class: "13.3",
      size_class_set: false,
      frame_color: "black",
      frame_color_set: false,
    },
    status: { online, observed_at: seen, reported: null } as unknown as FrameEntry["status"],
    current_url: url,
    avg_color: null,
    current_title: null,
    confirm_stats: null,
    next_change: null,
    temporary: null,
    poll_interval_s: 60,
  }) as FrameEntry;

const inside = (host: Element, selector: string): HTMLElement | null => host.shadowRoot!.querySelector(selector);

async function viewer(img: ImageEntry): Promise<LibViewer> {
  const v = document.createElement("lib-viewer") as LibViewer;
  v.image = img;
  v.trashed = !!img.trashed_at;
  v.admin = true;
  v.neighbours = { prev: null, next: null, index: 0, total: 3 };
  document.body.append(v);
  await v.updateComplete;
  return v;
}

describe("C11: image in the trash", () => {
  const trashed = (): ImageEntry => image({ trashed_at: new Date(Date.now() - 8 * 86_400_000).toISOString() });

  it("C11: says where the picture is, with the deletion date and the days left", async () => {
    const v = await viewer(trashed());
    const empty = inside(v, "af-empty")!;
    expect(empty.getAttribute("headline")).toBe("Dieses Bild liegt im Papierkorb");
    expect(empty.getAttribute("text")).toContain(`Noch 22${NBSP}Tage lässt es sich wiederherstellen.`);
    expect(empty.getAttribute("text")).toMatch(/^Du hast es am \d+\. \p{L}+ gelöscht\./u);
  });

  it("C11: keeps the picture dimmed in the object slot and the restore as the primary action", async () => {
    const v = await viewer(trashed());
    const img = inside(v, "af-empty img[slot=object]")!;
    expect(img.classList.contains("trashed")).toBe(true);
    expect(v.shadowRoot!.querySelector("aside af-button[variant=primary]")?.textContent?.trim()).toBe("Wiederherstellen");
    const restore = vi.fn();
    v.addEventListener("lib-restore", restore);
    (v.shadowRoot!.querySelector("aside af-button[variant=primary]") as HTMLElement).click();
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it("C11: the quiet action closes the viewer; the English headline reads in English", async () => {
    setLanguage("en");
    const v = await viewer(trashed());
    expect(inside(v, "af-empty")!.getAttribute("headline")).toBe("This image is in the trash");
    const quiet = inside(v, "af-empty af-button[variant=quiet]")!;
    expect(quiet.textContent?.trim()).toBe("Go to the library");
    const close = vi.fn();
    v.addEventListener("lib-close", close);
    quiet.click();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("C11: an image outside the trash shows no statement", async () => {
    const v = await viewer(image());
    expect(inside(v, "af-empty")).toBeNull();
    expect(inside(v, ".holder .photo")).not.toBeNull();
  });
});

async function send(frames: FrameEntry[]): Promise<{ el: LibSend; store: Store }> {
  const store = new Store({ now: () => NOW });
  for (const f of frames) store.applyFrame(f);
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const el = document.createElement("lib-send") as LibSend;
  el.images = [image()];
  host.append(el);
  document.body.append(host);
  el.open = true;
  await el.updateComplete;
  return { el, store };
}

describe("C15: no frame can receive", () => {
  const offline = (): FrameEntry[] => [frame("A1", "Sofa", false, "/a.jpg"), frame("A2", "Flur", false, "/b.jpg")];

  it("C15: the statement is a notice above the per-frame rows, which stay selectable", async () => {
    const { el } = await send(offline());
    const notice = inside(el, "af-notice")!;
    expect(notice.getAttribute("text")).toBe("Gerade kann kein Rahmen Bilder empfangen");
    expect(notice.getAttribute("detail")).toContain(`Alle 2${NBSP}Rahmen sind seit`);
    expect(inside(el, "af-empty")).toBeNull();
    // the sheet sizes to its content and the notice carries no second help mark next to the sheet's
    expect(inside(el, "af-dialog")!.getAttribute("detent")).toBe("fit");
    expect(inside(el, "af-notice af-help")).toBeNull();
    // two frames: none is chosen yet, both stay choosable and the send waits for a choice
    expect(el.shadowRoot!.querySelectorAll("af-list-item[checkable]")).toHaveLength(2);
    expect(inside(el, "af-button[variant=primary]")!.hasAttribute("disabled")).toBe(true);
    // one frame: it is chosen at once and its row follows the notice
    document.body.replaceChildren();
    const single = await send([frame("A1", "Sofa", false, "/a.jpg")]);
    const row = single.el.shadowRoot!.querySelector("af-list-item")!;
    expect(row).not.toBeNull();
    expect(inside(single.el, "af-notice")!.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(inside(single.el, "af-button[variant=primary]")!.hasAttribute("disabled")).toBe(false);
  });

  it("C15: the action checks again through the store's bootstrap", async () => {
    const { el, store } = await send(offline());
    const bootstrap = vi.spyOn(store, "bootstrap").mockResolvedValue(true);
    const action = inside(el, "af-notice af-button")!;
    expect(action.getAttribute("variant")).toBe("quiet");
    expect(action.textContent?.trim()).toBe("Erneut prüfen");
    expect(action.getAttribute("icon")).toBe("rotate");
    action.click();
    expect(bootstrap).toHaveBeenCalledTimes(1);
  });

  it("C15: a frame that answers keeps the normal list; English headline", async () => {
    const live = await send([frame("A1", "Sofa", false, null), frame("A2", "Flur", true, null)]);
    expect(inside(live.el, "af-notice")).toBeNull();
    document.body.replaceChildren();
    setLanguage("en");
    const { el } = await send(offline());
    expect(inside(el, "af-notice")!.getAttribute("text")).toBe("No frame can receive images right now");
  });
});

const dir = (title: string, id: string, children?: BrowseNode[]): BrowseNode => ({
  title,
  media_content_id: id,
  media_class: "directory",
  can_expand: true,
  can_play: false,
  thumbnail: null,
  ...(children ? { children } : {}),
});

async function importer(browse: (id?: string) => Promise<BrowseNode>): Promise<LibImport> {
  const el = document.createElement("lib-import") as LibImport;
  el.browse = browse;
  document.body.append(el);
  el.open = true;
  await vi.waitFor(async () => {
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("af-progress-line")).toBeNull();
  });
  return el;
}
const enter = async (el: LibImport, child: BrowseNode): Promise<void> => {
  (el as unknown as { enter(c: BrowseNode): void }).enter(child);
  await vi.waitFor(async () => {
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("af-progress-line")).toBeNull();
  });
};

describe("D: import sheet", () => {
  it("D1: no media source at all offers Home Assistant's media browser", async () => {
    const el = await importer(async () => dir("Medien", "media-source://", []));
    const empty = inside(el, "af-empty")!;
    expect(empty.getAttribute("headline")).toBe("Keine Bildquelle in Home Assistant");
    const action = empty.querySelector("af-button")!;
    expect(action.getAttribute("variant")).toBe("primary");
    expect(action.getAttribute("href")).toBe("/media-browser");
    expect(action.getAttribute("trailing-icon")).toBe("external");
    expect(action.textContent?.trim()).toBe("Medien öffnen");
  });

  it("D1: the empty import sheet fits its content, with no crumb label and no footer", async () => {
    const el = await importer(async () => dir("Medien", "media-source://", []));
    expect(inside(el, "af-dialog")!.getAttribute("detent")).toBe("fit");
    expect(inside(el, ".crumbs")).toBeNull();
    expect(el.shadowRoot!.querySelector("[slot=footer]")).toBeNull();
  });

  it("D2: a folder without images says so and goes up one level", async () => {
    const calls: (string | undefined)[] = [];
    const sub = dir("Urlaub 2024", "media-source://media_source/local/urlaub");
    const el = await importer(async (id) => {
      calls.push(id);
      return id ? dir("Urlaub 2024", id, []) : dir("Medien", "media-source://", [sub]);
    });
    await enter(el, sub);
    const empty = inside(el, "af-empty")!;
    expect(empty.getAttribute("headline")).toBe("In „Urlaub 2024“ liegen keine Bilder");
    const up = empty.querySelector("af-button")!;
    expect(up.getAttribute("variant")).toBe("secondary");
    expect(up.textContent?.trim()).toBe("Eine Ebene höher");
    up.click();
    await vi.waitFor(() => expect(calls.at(-1)).toBeUndefined());
    await vi.waitFor(async () => {
      await el.updateComplete;
      expect(inside(el, ".crumbs .here")?.textContent?.trim()).toBe("Medien");
    });
  });

  it("D3: sources that hand out no files give an inline error and a way back to the sources", async () => {
    const cams = dir("Kamera", "media-source://camera/entrance");
    const el = await importer(async (id) => (id ? dir("Kamera", id, [dir("Eingang", "media-source://camera/a"), dir("Garage", "media-source://camera/b")]) : dir("Medien", "media-source://", [cams])));
    await enter(el, cams);
    const error = inside(el, "af-inline-error")!;
    expect(error.getAttribute("message")).toBe("Diese Quelle gibt keine Bilddaten heraus");
    expect(error.getAttribute("detail")).toBe("Home Assistant listet die Bilder, liefert die Dateien aber nicht aus.");
    const back = inside(el, "af-button.other")!;
    expect(back.textContent?.trim()).toBe("Andere Quelle wählen");
    expect(back.getAttribute("icon")).toBe("back");
    back.click();
    await vi.waitFor(async () => {
      await el.updateComplete;
      expect(inside(el, ".crumbs .here")?.textContent?.trim()).toBe("Medien");
    });
  });

  it("D3: at the sources root the action lists the sources again", async () => {
    const calls: (string | undefined)[] = [];
    const el = await importer(async (id) => {
      calls.push(id);
      return dir("Medien", "media-source://", [dir("Kamera", "media-source://camera/entrance")]);
    });
    await vi.waitFor(async () => {
      await el.updateComplete;
      expect(inside(el, "af-button.other")?.textContent?.trim()).toBe("Andere Quelle wählen");
    });
    const before = calls.length;
    inside(el, "af-button.other")!.click();
    await vi.waitFor(() => expect(calls.length).toBe(before + 1));
  });

  it("D4: a folder that fails to load says so without the technical message and retries", async () => {
    const sub = dir("Urlaub 2024", "media-source://media_source/local/urlaub");
    let fail = true;
    const browse = vi.fn(async (id?: string) => {
      if (!id) return dir("Medien", "media-source://", [sub]);
      if (fail) throw new Error("socket closed");
      return dir("Urlaub 2024", id, []);
    });
    const el = await importer(browse);
    await enter(el, sub);
    const error = inside(el, "af-inline-error")!;
    expect(error.getAttribute("message")).toBe("Der Ordner ließ sich nicht laden");
    expect(error.getAttribute("detail")).toBe("Die Medienquelle hat nicht geantwortet.");
    expect(el.shadowRoot!.textContent).not.toContain("socket closed");
    fail = false;
    error.dispatchEvent(new CustomEvent("af-retry", { bubbles: true, composed: true }));
    await vi.waitFor(async () => {
      await el.updateComplete;
      expect(inside(el, "af-inline-error")).toBeNull();
    });
    expect(browse).toHaveBeenLastCalledWith("media-source://media_source/local/urlaub");
  });

  it("D1: loading shows words and a line, never grey blocks; English headline", async () => {
    setLanguage("en");
    let release: (n: BrowseNode) => void = () => undefined;
    const el = document.createElement("lib-import") as LibImport;
    el.browse = () => new Promise((r) => (release = r));
    document.body.append(el);
    el.open = true;
    await vi.waitFor(async () => {
      await el.updateComplete;
      expect(inside(el, "af-progress-line")).not.toBeNull();
    });
    expect(inside(el, ".sk")).toBeNull();
    release(dir("Medien", "media-source://", []));
    await vi.waitFor(async () => {
      await el.updateComplete;
      expect(inside(el, "af-empty")?.getAttribute("headline")).toBe("No image source in Home Assistant");
    });
  });
});
