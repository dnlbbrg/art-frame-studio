// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { DeliveryEntry, FrameEntry, ImageEntry } from "../src/api/contract";
import { sizeContext, type PanelSize } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { PanelError, type Transport } from "../src/data/transport";
import { setLanguage } from "../src/i18n";
import { DUR } from "../src/styles/motion";
import { FIRST_TILES, orientationOf, pictureState, type AfFramePicker, type AfPickerUpload } from "../src/views/frames/frame-picker";
import "../src/views/frames/frame-picker";

(HTMLElement.prototype as { animate?: unknown }).animate = undefined;

interface Options {
  /** Answer every library page with no images. */
  empty?: boolean;
  /** Fail uploads with this message. */
  uploadError?: string;
  /** Answer library pages after this many ms. */
  libraryDelay?: number;
}

interface Rig {
  store: Store;
  host: HTMLElement;
  sends: unknown[];
  uploads: { name: string; albumId: string | null | undefined }[];
}

async function rig(size: PanelSize, options: Options = {}): Promise<Rig> {
  const mock = createMockTransport({ delayScale: 0 });
  const sends: unknown[] = [];
  const uploads: Rig["uploads"] = [];
  const transport: Transport = {
    call: (async (type: string, payload: unknown) => {
      if (type === "artframe_studio/send") sends.push(payload);
      if (type === "artframe_studio/library/list" && options.empty) return { images: [], next_cursor: null, total: 0 };
      if (type === "artframe_studio/library/list" && options.libraryDelay) await new Promise((ok) => setTimeout(ok, options.libraryDelay));
      return mock.call(type as never, payload as never);
    }) as Transport["call"],
    subscribe: (h) => mock.subscribe(h),
    upload: async (f, o) => {
      uploads.push({ name: f.name, albumId: o?.albumId });
      if (options.uploadError) throw new PanelError(options.uploadError, "x");
      return mock.upload(f, o);
    },
    uploadBackground: (f, n, o) => mock.uploadBackground(f, n, o),
  };
  const store = new Store();
  await store.start(transport);
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  document.body.append(host);
  return { store, host, sends, uploads };
}

async function settle(el: { updateComplete: Promise<unknown> }, rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await el.updateComplete;
    await new Promise((ok) => setTimeout(ok, 0));
  }
}

async function picker(r: Rig, frame?: FrameEntry, setup: (p: AfFramePicker) => void = () => {}): Promise<AfFramePicker> {
  const el = document.createElement("af-frame-picker") as AfFramePicker;
  el.deviceId = (frame ?? r.store.state.frames[0]!).info.device_id;
  setup(el);
  r.host.append(el);
  el.open = true;
  await settle(el, 10);
  return el;
}

const $ = <T extends Element = HTMLElement>(p: Element, sel: string): T | null => p.shadowRoot?.querySelector<T>(sel) ?? null;
const $$ = (p: Element, sel: string): HTMLElement[] => [...(p.shadowRoot?.querySelectorAll<HTMLElement>(sel) ?? [])];
type SendEl = HTMLElement & { disabled: boolean; busy: boolean; targets: { name: string; orientation: string }[]; updateComplete: Promise<boolean> };
const sendEl = (p: AfFramePicker) => $<SendEl>(p, "af-send-button.send")!;
/** The picker's send action is the shared split button: a click on its main door sends. */
const sendButton = (p: AfFramePicker) =>
  Object.assign(sendEl(p), {
    click: () => sendEl(p).shadowRoot!.querySelector<HTMLElement>("button.main")!.click(),
  });

beforeAll(() => setLanguage("de"));

describe("picker helpers", () => {
  it("knows the orientation from the info or the mounting", () => {
    const f = (mounting: number, orientation?: "portrait" | "landscape") => ({ info: { mounting, orientation } }) as FrameEntry;
    expect(orientationOf(f(0))).toBe("portrait");
    expect(orientationOf(f(180))).toBe("portrait");
    expect(orientationOf(f(90))).toBe("landscape");
    expect(orientationOf(f(270))).toBe("landscape");
    expect(orientationOf(f(0, "landscape"))).toBe("landscape");
  });

  it("marks the picture on screen, the ones sent before, and nothing else", () => {
    const sent = new Set(["a", "b"]);
    expect(pictureState("a", "a", sent)).toBe("shown");
    expect(pictureState("b", "a", sent)).toBe("onFrame");
    expect(pictureState("c", "a", sent)).toBe("");
    expect(pictureState("c", null, new Set())).toBe("");
  });
});

describe("frame picker (DIALOGS-3)", () => {
  for (const size of ["wide", "medium", "narrow"] as const) {
    it(`names the frame and how it hangs in the header (${size})`, async () => {
      const r = await rig(size);
      for (const frame of r.store.state.frames.slice(0, 2)) {
        const p = await picker(r, frame);
        const sheet = $<HTMLElement & { sub: string; heading: string }>(p, size === "narrow" ? "af-sheet" : "af-dialog")!;
        expect(sheet.heading).toBe("Bild wählen");
        const how = orientationOf(frame) === "landscape" ? "Querformat" : "Hochformat";
        expect(sheet.sub).toBe(`Für ${frame.info.name}, hängt im ${how}`);
        p.remove();
      }
    });
  }

  it("wide: album rail, captioned grid and the frame preview side by side", async () => {
    const r = await rig("wide");
    const p = await picker(r);
    expect($(p, ".rail af-filter-register")?.getAttribute("variant")).toBe("list");
    expect($(p, ".side af-frame")).toBeTruthy();
    expect($(p, ".side af-segmented")).toBeTruthy();
    expect($(p, ".side .help")?.textContent).toMatch(/Füllt den Rahmen im (Hoch|Quer)format, die Ränder werden beschnitten\./);
    const tiles = $$(p, ".tile");
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) expect(tile.querySelector(".cap .picture-title")?.textContent?.length).toBeGreaterThan(0);
  });

  it("medium: albums as a register above the grid, no rail", async () => {
    const r = await rig("medium");
    const p = await picker(r);
    expect($(p, ".rail")).toBeNull();
    expect($(p, ".layout.medium .tools af-filter-register")?.getAttribute("variant")).toBe("inline");
  });

  it("narrow: nothing chosen, the footer is the reason line and Abbrechen and Senden only (the grid keeps the room)", async () => {
    const r = await rig("narrow");
    const p = await picker(r);
    const foot = $(p, ".nfoot")!;
    expect([...foot.children].map((c) => c.className)).toEqual(["summary", "actions"]);
    expect(foot.querySelector("af-frame, af-segmented, af-switch, af-checkbox")).toBeNull();
    const buttons = [...foot.querySelectorAll(".actions > *")].map((b) => b.localName);
    expect(buttons).toEqual(["af-button", "af-send-button"]);
    expect(foot.querySelector(".actions af-button")?.textContent?.trim()).toBe("Abbrechen");
  });

  it("narrow: a chosen picture opens preview and options above Abbrechen and Senden, deselecting by album closes them", async () => {
    const r = await rig("narrow");
    const p = await picker(r);
    $$(p, ".tile")[0]!.click();
    await settle(p);
    const foot = $(p, ".nfoot")!;
    expect([...foot.children].map((c) => c.className)).toEqual(["dock", "actions"]);
    expect(foot.querySelector(".dock af-frame")?.getAttribute("src")).toBeTruthy();
    expect(foot.querySelector(".dock af-segmented")).toBeTruthy();
    expect(foot.querySelector(".dock af-checkbox")).toBeTruthy();
    $(p, "af-filter-register")!.dispatchEvent(new CustomEvent("af-change", { detail: r.store.state.albums[0]!.id }));
    await settle(p);
    expect([...$(p, ".nfoot")!.children].map((c) => c.className)).toEqual(["summary", "actions"]);
  });

  it("narrow: opened for a while, the checkbox is on once the options show", async () => {
    const r = await rig("narrow");
    const p = await picker(r, undefined, (el) => (el.temporary = true));
    $$(p, ".tile")[0]!.click();
    await settle(p);
    expect($<HTMLElement & { checked: boolean }>(p, ".dock af-checkbox:not(.keep)")!.checked).toBe(true);
  });

  it("narrow: says why Senden waits while nothing is chosen, and drops the line once a picture is", async () => {
    const r = await rig("narrow");
    const p = await picker(r);
    expect(sendButton(p).disabled).toBe(true);
    expect($(p, ".nfoot .summary")?.textContent?.trim()).toBe("Wähle zuerst ein Bild");
    $$(p, ".tile")[0]!.click();
    await settle(p);
    expect(sendButton(p).disabled).toBe(false);
    expect($(p, ".nfoot .summary")).toBeNull();
  });

  it("narrow: the budget reason stays while a picture is chosen", async () => {
    const r = await rig("narrow");
    r.store.state = { ...r.store.state, usage: { ...r.store.state.usage, share: 10, used_today: 10 } };
    const p = await picker(r);
    $$(p, ".tile")[0]!.click();
    await settle(p);
    expect($(p, ".nfoot .summary.reason")).toBeTruthy();
  });

  it("narrow: Abbrechen and Senden share the row in equal halves, Abbrechen bordered", async () => {
    const r = await rig("narrow");
    const p = await picker(r);
    const css = ([(p.constructor as typeof HTMLElement & { styles: unknown }).styles].flat(Infinity) as { cssText?: string }[])
      .map((x) => x.cssText ?? "")
      .join(" ")
      .replace(/\s+/g, " ");
    expect(css).toMatch(/\.nfoot \.actions \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
    const cancel = $$(p, ".nfoot .actions af-button")[0]!;
    expect(cancel.getAttribute("variant") ?? "secondary").toBe("secondary");
  });

  it("captions: on screen now, on the frame before, otherwise the album", async () => {
    const r = await rig("wide");
    const frame = r.store.state.frames[0]!;
    const images = (await r.store.loadLibrary({ view: "all", album: null, query: "" })).images;
    const [a, b, c] = images as [ImageEntry, ImageEntry, ImageEntry];
    const base = r.store.state.deliveries[0] as DeliveryEntry;
    const d = (id: string, image: string, phase: DeliveryEntry["phase"]): DeliveryEntry => ({ ...base, id, device_id: frame.info.device_id, image_id: image, phase });
    r.store.state = { ...r.store.state, deliveries: [d("1", a.id, "shown"), d("2", b.id, "replaced"), d("3", c.id, "failed")] };
    const p = await picker(r, frame);
    const caption = (id: string) => $(p, `.tile[data-id="${id}"] .state`)?.textContent ?? "";
    expect(caption(a.id)).toBe("Wird gerade angezeigt");
    expect(caption(b.id)).toBe("Auf dem Rahmen");
    expect(caption(c.id)).not.toMatch(/angezeigt|Auf dem Rahmen/);
  });

  it("sends nothing until a picture is chosen, then the chosen picture", async () => {
    const r = await rig("wide");
    const p = await picker(r);
    expect(sendButton(p).disabled).toBe(true);
    expect($(p, ".summary")?.textContent).toContain("Wähle zuerst ein Bild");
    const tile = $$(p, ".tile")[1]!;
    tile.click();
    await settle(p);
    expect(tile.getAttribute("aria-checked")).toBe("true");
    expect(sendButton(p).disabled).toBe(false);
    expect($(p, ".summary")?.textContent).toMatch(/, füllend\./);
    sendButton(p).click();
    await settle(p);
    expect(r.sends.at(-1)).toMatchObject({ image_ids: [tile.dataset.id], fit: "cover", temporary_seconds: null });
  });

  for (const fit of ["cover", "contain"] as const) {
    for (const temporary of [false, true]) {
      it(`sends with ${fit}, ${temporary ? "only for a while" : "for good"}, and previews it`, async () => {
        const r = await rig("wide");
        const p = await picker(r);
        $$(p, ".tile")[0]!.click();
        $<HTMLElement & { value: string }>(p, "af-segmented")!.dispatchEvent(new CustomEvent("af-change", { detail: fit }));
        if (temporary) $(p, "af-checkbox")!.dispatchEvent(new CustomEvent("af-change", { detail: true }));
        await settle(p);
        expect($(p, ".side af-frame")?.getAttribute("fit")).toBe(fit);
        expect($(p, ".side .help")?.textContent).toContain(fit === "cover" ? "Füllt den Rahmen" : "Zeigt das ganze Bild");
        expect($(p, ".summary")?.textContent).toContain(fit === "cover" ? "füllend" : "eingepasst");
        sendButton(p).click();
        await settle(p);
        expect(r.sends.at(-1)).toMatchObject({ fit, temporary_seconds: temporary ? 3600 : null });
      });
    }
  }

  it("starts with only for a while on when opened that way", async () => {
    const r = await rig("wide");
    const p = await picker(r, undefined, (el) => (el.temporary = true));
    expect($<HTMLElement & { checked: boolean }>(p, "af-checkbox")!.checked).toBe(true);
  });

  it("previews the chosen picture in the frame, an empty frame before a choice (never a picture next to 'Wähle zuerst ein Bild')", async () => {
    const r = await rig("wide");
    const frame = r.store.state.frames.find((f) => f.current_url)!;
    const p = await picker(r, frame);
    expect($(p, ".side af-frame")?.getAttribute("src")).toBe("");
    expect($(p, ".side af-frame")?.getAttribute("avg-color")).toBe("");
    expect($(p, ".summary")?.textContent).toContain("Wähle zuerst ein Bild");
    const tile = $$(p, ".tile")[2]!;
    tile.click();
    await settle(p);
    expect($(p, ".side af-frame")?.getAttribute("src")).toBe(
      r.store.image(tile.dataset.id!)?.image_url ?? r.store.library({ view: "all", album: null, query: "" })?.images.find((i) => i.id === tile.dataset.id)?.image_url,
    );
    expect($(p, ".side af-frame")?.getAttribute("orientation")).toBe(orientationOf(frame));
  });

  it("holds sending while the budget is used up and says why", async () => {
    const r = await rig("wide");
    r.store.state = { ...r.store.state, usage: { ...r.store.state.usage, share: 10, used_today: 10 } };
    const p = await picker(r);
    $$(p, ".tile")[0]!.click();
    await settle(p);
    expect(sendButton(p).disabled).toBe(true);
    expect($(p, ".summary.reason")).toBeTruthy();
  });

  it("closes on Abbrechen", async () => {
    for (const size of ["wide", "narrow"] as const) {
      const r = await rig(size);
      const p = await picker(r);
      let closed = 0;
      p.addEventListener("af-close", () => (closed += 1));
      const cancel = $$(p, "af-button").find((b) => b.textContent?.trim() === "Abbrechen")!;
      cancel.click();
      expect(closed, size).toBe(1);
    }
  });

  it("sends through the shared af-send-button, the one frame named in its label", async () => {
    for (const size of ["wide", "narrow"] as const) {
      const r = await rig(size);
      const p = await picker(r);
      const el = sendEl(p);
      expect(el.localName).toBe("af-send-button");
      expect($(p, "af-button.send")).toBeNull();
      expect(el.targets).toHaveLength(1);
      expect(el.targets[0]!.name).toBe(r.store.frameName(r.store.state.frames[0]!.info.device_id));
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector(".main")!.getAttribute("aria-label")).toContain(el.targets[0]!.name);
    }
  });

  it("draws no chevron door: the one fixed frame has no list to open", async () => {
    for (const size of ["wide", "narrow"] as const) {
      const p = await picker(await rig(size));
      const el = sendEl(p);
      await el.updateComplete;
      expect(el.hasAttribute("single"), size).toBe(true);
      expect(el.shadowRoot!.querySelector("button[aria-haspopup]"), size).toBeNull();
      expect(el.shadowRoot!.querySelectorAll("button"), size).toHaveLength(1);
    }
  });

  it("lets album titles wrap instead of cutting them", async () => {
    const r = await rig("wide");
    const p = await picker(r);
    const css = ([(p.constructor as typeof HTMLElement & { styles: unknown }).styles].flat(Infinity) as { cssText?: string }[]).map((s) => s.cssText ?? "").join(" ");
    expect(css).not.toMatch(/-webkit-line-clamp|text-overflow: ellipsis/);
  });
});

describe("empty picker: upload in place (DIALOGS-4)", () => {
  const file = (name = "neu.jpg", type = "image/jpeg") => new File(["x"], name, { type });
  const upload = (p: AfFramePicker) => $<AfPickerUpload>(p, "af-picker-upload");

  it("empty library: offers upload, button and drop", async () => {
    const r = await rig("wide", { empty: true });
    const p = await picker(r);
    const u = upload(p)!;
    expect(u).toBeTruthy();
    await settle(u);
    expect(u.getAttribute("headline")).toBe("Noch keine Bilder");
    expect($(u, "af-button")?.textContent?.trim()).toBe("Bilder hochladen");
    expect($(u, ".hint")?.textContent).toBe("Oder Bilder hierher ziehen.");
    expect(u.getAttribute("album-id")).toBe("");
  });

  it("member: the empty picker shows the headline only, no button, no drop target, no upload", async () => {
    const r = await rig("wide", { empty: true });
    (r.store as unknown as { set(p: object): void }).set({ isAdmin: false });
    const p = await picker(r);
    const u = upload(p)!;
    await settle(u);
    expect(u.getAttribute("headline")).toBe("Noch keine Bilder");
    expect($(u, "af-button")).toBeNull();
    expect($(u, ".drop")).toBeNull();
    await u.upload([file()]);
    expect(r.uploads).toEqual([]);
  });

  it("empty album: uploads go into that album", async () => {
    const r = await rig("wide", { empty: true });
    const p = await picker(r);
    const album = r.store.state.albums[0]!;
    // the register is hidden while the whole library is empty: the album state is set directly
    (p as unknown as { album: string }).album = album.id;
    await settle(p, 10);
    const u = upload(p)!;
    expect(u.getAttribute("headline")).toBe(`Noch nichts in ${album.name}`);
    expect(u.getAttribute("text")).toBe("Was du hier hochlädst, kommt direkt in dieses Album.");
    await u.upload([file()]);
    expect(r.uploads.at(-1)).toEqual({ name: "neu.jpg", albumId: album.id });
  });

  for (const size of ["wide", "medium", "narrow"] as const) {
    it(`empty search: says what is missing and offers to clear the search, no upload (${size})`, async () => {
      const r = await rig(size, { empty: true });
      const p = await picker(r);
      (p as unknown as { search: string }).search = "zzz";
      await settle(p, 10);
      expect(upload(p)).toBeNull();
      expect($(p, "af-empty")?.getAttribute("headline")).toBe("Kein Bild zu „zzz“");
      expect($(p, "af-empty af-button")?.textContent?.trim()).toBe("Suche löschen");
    });
  }

  it("button: opens the file picker and uploads what was chosen, then selects the one new picture", async () => {
    const r = await rig("wide", { empty: true });
    const p = await picker(r);
    const u = upload(p)!;
    await settle(u);
    const input = $<HTMLInputElement>(u, "input[type=file]")!;
    let opened = 0;
    input.click = () => void (opened += 1);
    $(u, "af-button")!.click();
    expect(opened).toBe(1);
    await u.upload([file()]);
    await settle(p);
    expect(r.uploads.map((x) => x.name)).toEqual(["neu.jpg"]);
    expect((p as unknown as { selected: string }).selected).not.toBe("");
    expect(r.store.state.toasts.at(-1)?.text).toBe("1 Bild hochgeladen");
  });

  it("drop: uploads the dropped images, ends the shell's panel drag, ignores other files", async () => {
    const r = await rig("wide", { empty: true });
    const p = await picker(r);
    const u = upload(p)!;
    await settle(u);
    const zone = $(u, ".drop")!;
    const data = { types: ["Files"], files: [file("a.png", "image/png"), file("b.txt", "text/plain")], dropEffect: "" };
    const drag = (type: string) => {
      const e = new Event(type, { bubbles: true, cancelable: true, composed: true }) as DragEvent;
      Object.defineProperty(e, "dataTransfer", { value: data });
      zone.dispatchEvent(e);
      return e;
    };
    expect(drag("dragover").defaultPrevented).toBe(true);
    await settle(u);
    expect(zone.classList.contains("over")).toBe(true);
    expect($(u, ".hint")?.textContent).toBe("Loslassen zum Hochladen");
    const reachedShell: Event[] = [];
    r.host.addEventListener("drop", (e) => reachedShell.push(e));
    drag("drop");
    await settle(p);
    expect(r.uploads.map((x) => x.name)).toEqual(["a.png"]);
    expect(zone.classList.contains("over")).toBe(false);
    // the shell gets one empty drop (no files, so no second upload)
    expect(reachedShell.length).toBe(1);
    expect((reachedShell[0] as DragEvent).dataTransfer).toBeUndefined();
  });

  it("upload error: tells why in a red toast and selects nothing", async () => {
    const r = await rig("wide", { empty: true, uploadError: "Datei zu groß" });
    const p = await picker(r);
    const u = upload(p)!;
    await u.upload([file()]);
    await settle(p);
    const toast = r.store.state.toasts.at(-1);
    expect(toast?.text).toBe("Nicht hochgeladen: neu.jpg (Datei zu groß)");
    expect(toast?.tone).toBe("red");
    expect((p as unknown as { selected: string }).selected).toBe("");
  });
});

describe("picker opening (SHEETS-PICKER-OPEN-CLOSE)", () => {
  it("fetches the pictures and builds the first screenful while closed and idle, never the whole grid", async () => {
    const r = await rig("narrow");
    const el = document.createElement("af-frame-picker") as AfFramePicker;
    el.deviceId = r.store.state.frames[0]!.info.device_id;
    r.host.append(el);
    await settle(el);
    await new Promise((ok) => setTimeout(ok, 700));
    await settle(el);
    expect(r.store.library({ view: "all", album: null, query: "" })?.images.length).toBeGreaterThan(FIRST_TILES);
    expect($$(el, ".tile")).toHaveLength(FIRST_TILES);
  });

  it("opens on tiles from the cache, the first screenful at once and the rest after the slide, without a skeleton", async () => {
    const r = await rig("narrow");
    const all = (await r.store.loadLibrary({ view: "all", album: null, query: "" })).images.length;
    expect(all).toBeGreaterThan(FIRST_TILES);
    const el = document.createElement("af-frame-picker") as AfFramePicker;
    el.deviceId = r.store.state.frames[0]!.info.device_id;
    r.host.append(el);
    await settle(el);
    el.open = true;
    await el.updateComplete;
    expect($$(el, ".tile")).toHaveLength(FIRST_TILES);
    expect($(el, "af-skeleton-gate")!.shadowRoot!.querySelector(".skeleton")).toBeNull();
    expect($(el, ".sentinel"), "no next page while it slides in").toBeNull();
    await new Promise((ok) => setTimeout(ok, 520));
    await settle(el);
    expect($$(el, ".tile")).toHaveLength(all);
    expect($(el, ".sentinel")).toBeTruthy();
  });

  for (const delay of [20, 260]) {
    it(`library answers after ${delay} ms: ${delay < DUR.wait ? "the tiles come straight, never a skeleton" : "the skeleton shows after 300 ms and holds 400 ms, then the tiles"}`, async () => {
      const r = await rig("narrow", { libraryDelay: delay });
      const el = document.createElement("af-frame-picker") as AfFramePicker;
      el.deviceId = r.store.state.frames[0]!.info.device_id;
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      const seen: { t: number; skeleton: boolean; tiles: number }[] = [];
      r.host.append(el);
      el.open = true;
      for (let t = 10; t <= 1400; t += 10) {
        await vi.advanceTimersByTimeAsync(10);
        seen.push({ t, skeleton: !!$(el, "af-skeleton-gate")?.shadowRoot?.querySelector(".skeleton"), tiles: $$(el, ".tile").length });
      }
      vi.useRealTimers();
      const shown = seen.filter((s) => s.skeleton);
      if (delay < DUR.wait) expect(shown).toHaveLength(0);
      else {
        expect(shown[0]!.t).toBeGreaterThanOrEqual(DUR.wait - 10);
        expect(shown.at(-1)!.t - shown[0]!.t).toBeGreaterThanOrEqual(DUR.waitMin - 20);
      }
      // once the skeleton is gone the tiles are there: never an empty grid between them
      const after = seen.filter((s) => !s.skeleton && s.t > (shown.at(-1)?.t ?? 0));
      const firstEmpty = after.findIndex((s) => s.tiles === 0);
      if (delay >= DUR.wait) expect(firstEmpty).toBe(-1);
      expect(seen.at(-1)!.tiles).toBeGreaterThan(0);
    });
  }
});
