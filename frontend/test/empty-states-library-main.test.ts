// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ImageEntry } from "../src/api/contract";
import { sizeContext, type PanelSize } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import type { Transport } from "../src/data/transport";
import { setLanguage } from "../src/i18n";
import { parseRoute } from "../src/nav";
import "../src/views/library/strings";
import type { LibRail } from "../src/views/library/lib-rail";
import type { JobContext } from "../src/views/library/uploads";

beforeAll(async () => {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  setLanguage("de");
  await import("../src/views/library/library-view");
  await import("../src/views/library/lib-rail");
});
afterEach(() => {
  document.body.replaceChildren();
  setLanguage("de");
});

type View = HTMLElement & {
  route: unknown;
  updateComplete: Promise<boolean>;
  queue: { options: { upload: (file: File, ctx: JobContext) => Promise<ImageEntry> } };
  addFiles: (files: File[]) => void;
  onSearch: (value: string) => void;
  format: string;
};

interface Rig {
  store: Store;
  view: View;
  routes: string[];
}

async function mount(path: string, options: { fixture?: string; size?: PanelSize; call?: (type: string, payload: unknown, next: () => Promise<unknown>) => Promise<unknown> } = {}): Promise<Rig> {
  const mock = createMockTransport({ delayScale: 0, fixture: options.fixture ?? "default" });
  const transport: Transport = {
    call: ((type: string, payload: unknown) => {
      const next = (): Promise<unknown> => mock.call(type as never, payload as never);
      return options.call ? options.call(type, payload, next) : next();
    }) as Transport["call"],
    subscribe: (h) => mock.subscribe(h),
    upload: (f, o) => mock.upload(f, o),
    uploadBackground: (f, n, o) => mock.uploadBackground(f, n, o),
  };
  const store = new Store();
  await store.start(transport);
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: options.size ?? "wide" });
  const routes: string[] = [];
  host.addEventListener("af-navigate", (e) => routes.push((e as CustomEvent<string>).detail));
  const view = document.createElement("af-view-library") as unknown as View;
  view.route = parseRoute(path);
  host.append(view);
  document.body.append(host);
  await settle(view);
  return { store, view, routes };
}

async function settle(view: View, rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise((r) => setTimeout(r, 10));
    await view.updateComplete;
  }
}

const root = (view: View): ShadowRoot => view.shadowRoot!;
const empty = (view: View): HTMLElement => root(view).querySelector("af-empty")!;
const buttons = (view: View): HTMLElement[] => [...empty(view).querySelectorAll<HTMLElement>("af-button")];
const label = (el: Element): string => (el.textContent ?? "").trim();
const variant = (el: Element): string | null => el.getAttribute("variant");
const png = (name: string): File => new File(["x"], `${name}.png`, { type: "image/png" });

describe("C1 to C2: nothing to show yet", () => {
  it("C1: the library has no images", async () => {
    const { view } = await mount("/library", { fixture: "nopictures" });
    const state = empty(view);
    expect(state.getAttribute("headline")).toBe("Noch keine Bilder");
    const [primary, quiet] = buttons(view);
    expect(label(primary!)).toBe("Bilder hochladen");
    expect(variant(primary!)).toBe("primary");
    expect(label(quiet!)).toBe("Aus Medien importieren");
    expect(variant(quiet!)).toBe("quiet");
    // the formats line stands in the after slot (wide only) and nothing is drawn in the object slot
    expect(state.querySelector('[slot="after"]')?.textContent).toContain("JPEG, PNG, HEIC oder WebP");
    expect(state.querySelector('[slot="object"] svg, [slot="object"] af-scene')).toBeNull();
    let picked = 0;
    root(view).querySelector<HTMLInputElement>("input.files")!.click = () => (picked += 1);
    primary!.click();
    expect(picked).toBe(1);
  });

  it("C1: the formats line is left out on a phone and the frames' real pictures show as content", async () => {
    const { view } = await mount("/library", { fixture: "nopictures", size: "narrow" });
    expect(empty(view).querySelector('[slot="after"]')).toBeNull();
    expect(empty(view).querySelectorAll('[slot="object"] af-frame[src]').length).toBeGreaterThan(0);
  });

  it("C1: english headline", async () => {
    setLanguage("en");
    const { view } = await mount("/library", { fixture: "nopictures" });
    expect(empty(view).getAttribute("headline")).toBe("No images yet");
  });

  it("C2: an album has no image yet", async () => {
    const { view, routes } = await mount("/library/album/album-urlaub");
    expect(empty(view).getAttribute("headline")).toBe("Noch nichts in Urlaub 2026");
    const [primary, second] = buttons(view);
    expect(label(primary!)).toBe("Hochladen");
    expect(variant(primary!)).toBe("primary");
    expect(label(second!)).toBe("Aus der Bibliothek hinzufügen");
    expect(variant(second!)).toBe("secondary");
    // the library's own pictures stand in the object slot
    expect(empty(view).querySelectorAll('[slot="object"] af-thumb').length).toBeGreaterThan(0);
    second!.click();
    expect(routes.at(-1)).toMatch(/\/library$/);
  });
});

describe("C3 to C4: albums", () => {
  it("C3: there is no album yet", async () => {
    const rail = document.createElement("lib-rail") as LibRail;
    rail.albums = [];
    document.body.append(rail);
    await rail.updateComplete;
    expect(rail.shadowRoot!.querySelector(".none")?.textContent).toBe("Noch keine Alben. Ein Album sammelt Bilder für eine Diashow.");
    rail.albums = [{ id: "a", name: "A", cover_image_id: null, image_ids: [], created_at: "2026-01-01T00:00:00Z" }];
    await rail.updateComplete;
    expect(rail.shadowRoot!.querySelector(".none")).toBeNull();
  });

  it("C4: every album is empty and the library has images", async () => {
    const { view, routes } = await mount("/library", { fixture: "albumsallempty" });
    const line = empty(view);
    expect(line.getAttribute("tier")).toBe("section");
    expect(line.getAttribute("headline")).toBe("Deine 3 Alben sind leer. Diashows zeigen nur Bilder aus einem Album.");
    const action = buttons(view)[0]!;
    expect(label(action)).toBe("Bilder für ein Album auswählen");
    expect(variant(action)).not.toBe("primary");
    action.click();
    expect(routes.length).toBe(1);
    expect(root(view).querySelector("lib-grid")).not.toBeNull();
  });
});

describe("C5 to C8: no hit", () => {
  it("C5: search finds nothing", async () => {
    const { view } = await mount("/library");
    view.onSearch("Qwertz");
    await settle(view, 30);
    expect(empty(view).getAttribute("headline")).toBe("Keine Bilder zu „Qwertz“");
    expect(empty(view).getAttribute("text")).toContain("Titeln, Dateinamen, Alben");
    const clear = buttons(view)[0]!;
    expect(label(clear)).toBe("Suche löschen");
    expect(variant(clear)).toBe("secondary");
    expect(empty(view).querySelectorAll('[slot="object"] af-thumb').length).toBeGreaterThan(0);
    clear.click();
    await settle(view, 30);
    expect(root(view).querySelector("af-empty")).toBeNull();
  });

  // trunk searches titles, file names, descriptions, tags, albums and frames, so the copy names the fields and no
  // longer counts titles; what stays from the QA finding is that a search in a source never quotes the library's total
  it("C5: a search in a source names what is searched and quotes no library-wide count", async () => {
    const { view, store } = await mount("/library/source/upload");
    const total = store.library({ view: "all" })!.total ?? 0;
    view.onSearch("Qwertz");
    await settle(view, 30);
    const text = empty(view).getAttribute("text")!;
    expect(text).toBe("Gesucht wird in Titeln, Dateinamen, Alben, Fotografen und Rahmennamen. Prüfe die Schreibweise oder nimm weniger Wörter.");
    expect(text).not.toContain(String(total));
  });

  it("C6: no image came from the frames", async () => {
    const { view, routes } = await mount("/library/imports", { fixture: "nopictures" });
    const state = empty(view);
    expect(state.getAttribute("headline")).toBe("Noch keine Bilder von den Rahmen");
    const go = buttons(view).find((b) => label(b) === "Zu allen Bildern")!;
    expect(variant(go)).toBe("secondary");
    go.click();
    expect(routes.at(-1)).toMatch(/\/library$/);
  });

  it("C7: the filters leave nothing", async () => {
    const { view, routes } = await mount("/library/album/album-urlaub", { fixture: "filtersnone" });
    expect(root(view).querySelector("af-empty")).toBeNull();
    view.format = "portrait";
    await settle(view);
    expect(empty(view).getAttribute("headline")).toBe("Kein Bild passt zu beiden Filtern");
    expect(empty(view).getAttribute("text")).toBe("Hochformat und Album Urlaub 2026 ergeben zusammen nichts. Nimm einen Filter heraus.");
    const reset = buttons(view).find((b) => label(b) === "Filter zurücksetzen")!;
    expect(variant(reset)).toBe("secondary");
    reset.click();
    expect(routes.at(-1)).toMatch(/\/library$/);
  });

  it("C7: the active filters stay as removable buttons and the pictures sit under Alle Bilder", async () => {
    const { view, routes } = await mount("/library/album/album-urlaub", { fixture: "filtersnone" });
    view.format = "portrait";
    await settle(view);
    const chips = [...root(view).querySelectorAll(".filters af-button")];
    expect(chips.map((c) => label(c))).toEqual(["Hochformat", "Urlaub 2026"]);
    expect(chips.every((c) => c.getAttribute("trailing-icon") === "close")).toBe(true);
    const group = root(view).querySelector(".pics-group")!;
    expect(group.querySelector(".pics-title")!.textContent).toBe("Alle Bilder");
    expect(group.querySelector(".pics")).not.toBeNull();
    (chips[0] as HTMLElement).click();
    await settle(view);
    expect(view.format).toBe("all");
    (chips[1] as HTMLElement).click();
    expect(routes.at(-1)).toMatch(/\/library$/);
  });

  it("C7: a format filter alone in all images is reset in place", async () => {
    const { view } = await mount("/library", { fixture: "filtersnone" });
    view.format = "pano";
    await settle(view);
    expect(empty(view).getAttribute("headline")).toBe("0 Panoramen");
    buttons(view)[0]!.click();
    await settle(view);
    expect(view.format).toBe("all");
  });

  it("C8: the trash is empty", async () => {
    const { view, routes } = await mount("/library/trash", { fixture: "nopictures" });
    expect(empty(view).getAttribute("headline")).toBe("Der Papierkorb ist leer");
    const go = buttons(view)[0]!;
    expect(label(go)).toBe("Zu allen Bildern");
    expect(variant(go)).toBe("secondary");
    go.click();
    expect(routes.at(-1)).toMatch(/\/library$/);
  });
});

describe("C9 to C10: errors", () => {
  it("C9: the library does not load", async () => {
    const { view } = await mount("/library", {
      call: async (type, _payload, next) => {
        if (type === "artframe_studio/library/list") throw new Error("socket closed");
        return next();
      },
    });
    const error = root(view).querySelector("af-inline-error")!;
    expect(error.getAttribute("headline")).toBe("Die Bibliothek ließ sich nicht laden");
    expect(error.getAttribute("message")).toBe("Home Assistant hat nicht rechtzeitig geantwortet. Deine Bilder sind nicht betroffen.");
    // the technical message never reaches the copy
    expect(error.hasAttribute("detail")).toBe(false);
    expect(root(view).textContent).not.toContain("socket closed");
  });

  it("C10: the image does not exist", async () => {
    const { view, routes } = await mount("/library/image/does-not-exist");
    await settle(view, 30);
    const state = empty(view);
    expect(state.getAttribute("headline")).toBe("Bild nicht gefunden");
    const back = buttons(view)[0]!;
    expect(label(back)).toBe("Zur Bibliothek");
    expect(variant(back)).toBe("primary");
    back.click();
    expect(routes.at(-1)).toMatch(/\/library$/);
  });

  it("C10: an image in the trash opens the viewer instead (C11)", async () => {
    const probe = await mount("/library/trash");
    const trashed = probe.store.library({ view: "trash" })!.images[0]!;
    document.body.replaceChildren();
    const { view } = await mount(`/library/image/${trashed.id}`);
    await settle(view, 30);
    expect(root(view).querySelector("lib-viewer")).not.toBeNull();
    expect(root(view).querySelector(".layer af-empty")).toBeNull();
  });
});

describe("C12 to C14 and L2: uploads and loading", () => {
  const reject = (view: View): void => {
    view.queue.options.upload = async (file) => {
      if (file.name.startsWith("big")) throw Object.assign(new Error("x"), { code: "too_large" });
      return { id: file.name, title: file.name, created_at: new Date().toISOString(), albums: [] } as unknown as ImageEntry;
    };
  };

  it("C12: an upload is partly rejected", async () => {
    const { view } = await mount("/library", { fixture: "uploadrejected" });
    reject(view);
    view.addFiles([png("a"), png("b"), png("big1"), new File(["x"], "Rechnung.pdf", { type: "application/pdf" })]);
    await settle(view, 30);
    const notice = root(view).querySelector("af-notice[rule]")!;
    expect(notice.getAttribute("tone")).toBe("danger");
    expect(notice.getAttribute("text")).toBe("2 von 4 Dateien nicht hochgeladen");
    expect(notice.getAttribute("detail")).toBe("Die anderen 2 sind angekommen und stehen vorn in der Bibliothek.");
    expect(label(notice.querySelector("af-button")!)).toBe("Andere Dateien wählen");
    const rows = [...root(view).querySelectorAll(".rejected af-notice:not([rule])")].map((n) => `${n.getAttribute("text")}: ${n.getAttribute("detail")}`);
    expect(rows).toEqual(["big1.png: Größer als 40 MB", "Rechnung.pdf: Kein Bild (PDF)"]);
    // the notice leaves with the next upload
    view.addFiles([png("c")]);
    await settle(view, 30);
    expect(root(view).querySelector("af-notice[rule]")).toBeNull();
  });

  const drag = (types: string[]): Event => {
    const e = new Event("dragenter", { cancelable: true });
    Object.defineProperty(e, "dataTransfer", { value: { types: ["Files"], items: types.map((type) => ({ kind: "file", type })) } });
    return e;
  };

  it("C13: files are dragged over the page", async () => {
    const { view } = await mount("/library");
    window.dispatchEvent(drag(["image/jpeg"]));
    await settle(view, 5);
    const mains = root(view).querySelector(".mains")!;
    expect(mains.classList.contains("drop")).toBe(true);
    expect(mains.classList.contains("invalid")).toBe(false);
    expect(root(view).querySelector(".drop-line")?.textContent).toContain("Loslassen zum Hochladen");
    window.dispatchEvent(new Event("dragleave"));
    await settle(view, 5);
    expect(root(view).querySelector(".mains")!.classList.contains("drop")).toBe(false);
  });

  it("C13: a refused drag draws no outline against the tiles and the field has one rule", async () => {
    const { libraryViewStyles } = await import("../src/views/library/library-view-styles");
    const css = libraryViewStyles.cssText;
    expect(css).toMatch(/\.mains\.drop\.invalid::after,\s*\.mains\.drop\.invalid::before\s*\{\s*display:\s*none;/);
    // one rule under the toolbar: the search field keeps its own underline, the bar draws none
    const bar = /\.bar\s*\{([^}]*)\}/.exec(css)![1];
    expect(bar).not.toMatch(/border-bottom/);
    expect(css).not.toMatch(/--af-search-rule/);
  });

  it("C13: the dragged files are not images", async () => {
    const { view } = await mount("/library");
    window.dispatchEvent(drag(["application/pdf"]));
    await settle(view, 5);
    const mains = root(view).querySelector(".mains")!;
    expect(mains.classList.contains("invalid")).toBe(true);
    const line = root(view).querySelector("af-notice.line")!;
    expect(line.getAttribute("text")).toBe("Hier landen nur Bilder");
    expect(line.getAttribute("detail")).toBe("Diese Dateien sind keine Bilder. Möglich sind JPEG, PNG, HEIC und WebP.");
    // no action on this state
    expect(line.querySelector("af-button")).toBeNull();
    window.dispatchEvent(new Event("dragleave"));
  });

  it("C14: the disk is nearly full", async () => {
    const { view, routes } = await mount("/library", { fixture: "disklow" });
    expect(empty(view).getAttribute("headline")).toBe("Kein Platz mehr für neue Bilder");
    expect(empty(view).getAttribute("text")).toBe("Auf dem Datenträger von Home Assistant sind nur noch 120 MB frei. Leere den Papierkorb oder schaffe auf dem System Platz.");
    const open = buttons(view)[0]!;
    expect(label(open)).toBe("Papierkorb öffnen");
    expect(variant(open)).toBe("primary");
    open.click();
    expect(routes.at(-1)).toMatch(/\/library\/trash$/);
  });

  it("C14: an upload fails with disk_full on a library that has images", async () => {
    const { view } = await mount("/library");
    view.queue.options.upload = async () => {
      throw Object.assign(new Error("x"), { code: "disk_full" });
    };
    view.addFiles([png("a")]);
    await settle(view, 30);
    expect(empty(view).getAttribute("tier")).toBe("section");
    expect(empty(view).getAttribute("headline")).toBe("Kein Platz mehr für neue Bilder");
  });

  it("L2: the library loads for the first time", async () => {
    const { view } = await mount("/library", {
      call: (type, _payload, next) => (type === "artframe_studio/library/list" ? new Promise(() => undefined) : next()),
    });
    await new Promise((r) => setTimeout(r, 250));
    await view.updateComplete;
    const line = root(view).querySelector("af-progress-line")!;
    expect(line.getAttribute("text")).toBe("Bilder werden geladen");
    expect(root(view).querySelector("[data-skeleton]")).toBeNull();
    // the count is unknown while loading: the header shows no false "0 Bilder"
    expect(root(view).querySelector("af-page-header")!.getAttribute("fact") ?? "").toBe("");
  });
});

describe("disk state scope and rejected notice", () => {
  it("C14: a failed upload does not override the search empty state and ends with the next upload", async () => {
    const { view } = await mount("/library");
    view.queue.options.upload = async () => {
      throw Object.assign(new Error("x"), { code: "disk_full" });
    };
    view.addFiles([png("a")]);
    await settle(view, 30);
    expect(empty(view).getAttribute("headline")).toBe("Kein Platz mehr für neue Bilder");
    view.onSearch("Qwertz");
    await settle(view, 30);
    expect(empty(view).getAttribute("headline")).toBe("Keine Bilder zu „Qwertz“");
    view.onSearch("");
    view.queue.options.upload = async (file) => ({ id: file.name, title: file.name, created_at: new Date().toISOString(), albums: [] }) as unknown as ImageEntry;
    view.addFiles([png("b")]);
    await settle(view, 30);
    expect([...root(view).querySelectorAll("af-empty")].map((e) => e.getAttribute("headline"))).not.toContain("Kein Platz mehr für neue Bilder");
  });

  it("C12: a retryable failure keeps its tile and is not listed again, the heading counts it too", async () => {
    const { view } = await mount("/library", { fixture: "uploadrejected" });
    view.queue.options.upload = async (file) => {
      if (file.name.startsWith("big")) throw Object.assign(new Error("x"), { code: "too_large" });
      if (file.name.startsWith("flaky")) throw new Error("socket closed");
      return { id: file.name, title: file.name, created_at: new Date().toISOString(), albums: [] } as unknown as ImageEntry;
    };
    view.addFiles([png("a"), png("big1"), png("flaky")]);
    await settle(view, 30);
    const rows = [...root(view).querySelectorAll(".rejected af-notice:not([rule])")].map((n) => n.getAttribute("text"));
    expect(rows).toEqual(["big1.png"]);
    expect(root(view).querySelector("af-notice[rule]")!.getAttribute("text")).toBe("2 von 3\u00a0Dateien nicht hochgeladen");
    // a later run does not list the rejection of the earlier one
    view.addFiles([png("big2")]);
    await settle(view, 30);
    const next = [...root(view).querySelectorAll(".rejected af-notice:not([rule])")].map((n) => n.getAttribute("text"));
    expect(next).toEqual(["big2.png"]);
  });
});
