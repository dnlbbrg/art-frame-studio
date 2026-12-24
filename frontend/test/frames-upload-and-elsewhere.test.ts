// @vitest-environment happy-dom
/**
 * The frame picker and the frames page when something happens beside the person: a folder or a second drop, several
 * refused uploads, the chosen picture or slideshow changed elsewhere, a later save behind a refused one.
 */
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ImageEntry, Rotation } from "../src/api/contract";
import { sizeContext } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import type { Transport } from "../src/data/transport";
import { setLanguage, t } from "../src/i18n";
import { NoticeFocus } from "../src/views/frames/frame-detail-focus";
import type { AfFramePicker, AfPickerUpload } from "../src/views/frames/frame-picker";
import type { AfFrameSettings } from "../src/views/frames/frame-settings";
import type { AfViewFrames } from "../src/views/frames/frames-view";
import type { AfShowsEditor } from "../src/views/frames/shows-editor";
import "../src/views/frames/frame-picker";
import "../src/views/frames/frame-settings";
import "../src/views/frames/frames-view";
import "../src/views/frames/shows-editor";
import { trayStyles } from "../src/views/frames/frames-tray-styles";

const SOFA = "AA0000000003";
const UPDATE = "artframe_studio/frame/update";

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
  setLanguage("de");
});
afterEach(() => {
  document.body.replaceChildren();
});

interface Options {
  fixture?: string;
  empty?: boolean;
  upload?: (file: File) => Promise<void>;
  update?: (patch: Record<string, unknown>) => Promise<void>;
}

interface Rig {
  store: Store;
  host: HTMLElement;
  uploads: string[];
  /** The connection drops, `change` happens elsewhere unheard, the panel reconnects. */
  away: (change: (call: Transport["call"]) => Promise<unknown>) => Promise<void>;
}

async function rig(options: Options = {}): Promise<Rig> {
  const mock = createMockTransport({ delayScale: 0, ...(options.fixture ? { fixture: options.fixture } : {}) });
  const uploads: string[] = [];
  let deaf = false;
  const transport: Transport = {
    call: (async (type: string, payload: Record<string, unknown>) => {
      if (type === "artframe_studio/library/list" && options.empty) return { images: [], next_cursor: null, total: 0 };
      if (type === UPDATE && options.update) await options.update(payload);
      return mock.call(type as never, payload as never);
    }) as Transport["call"],
    subscribe: (h) => mock.subscribe((e) => (deaf ? undefined : h(e))),
    upload: async (f, o) => {
      uploads.push(f.name);
      await options.upload?.(f);
      return mock.upload(f, o);
    },
    uploadBackground: (f, n, o) => mock.uploadBackground(f, n, o),
  };
  const store = new Store();
  await store.start(transport);
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  document.body.append(host);
  const away: Rig["away"] = async (change) => {
    store.setConnected(false);
    deaf = true;
    await change(mock.call.bind(mock) as Transport["call"]);
    deaf = false;
    store.setConnected(true);
    await store.refreshSigned();
  };
  return { store, host, uploads, away };
}

async function settle(el: { updateComplete: Promise<unknown> }): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await el.updateComplete;
    await new Promise((ok) => setTimeout(ok, 0));
  }
}

const jpg = (name: string): File => new File(["x"], name, { type: "image/jpeg" });
const $ = <T extends Element = HTMLElement>(el: Element, sel: string): T | null => el.shadowRoot!.querySelector<T>(sel);

async function picker(r: { host: HTMLElement; store: Store }): Promise<AfFramePicker> {
  const el = document.createElement("af-frame-picker") as AfFramePicker;
  el.deviceId = r.store.state.frames[0]!.info.device_id;
  r.host.append(el);
  el.open = true;
  await settle(el);
  return el;
}

/** A drop of real entries, as a file manager hands them over. */
function drop(zone: Element, entries: unknown[], files: File[]): void {
  const e = new Event("drop", { bubbles: true, cancelable: true, composed: true });
  const items = entries.map((entry) => ({ kind: "file", webkitGetAsEntry: () => entry }));
  Object.defineProperty(e, "dataTransfer", { value: { types: ["Files"], files, items } });
  zone.dispatchEvent(e);
}

const fileEntry = (f: File): unknown => ({ isFile: true, isDirectory: false, name: f.name, file: (ok: (x: File) => void) => ok(f) });
function folder(name: string, files: File[]): unknown {
  let left = files.map(fileEntry);
  const readEntries = (ok: (batch: unknown[]) => void): void => {
    ok(left);
    left = [];
  };
  return { isFile: false, isDirectory: true, name, createReader: () => ({ readEntries }) };
}

async function emptyZone(r: { host: HTMLElement; store: Store }): Promise<Element> {
  const el = await picker(r);
  const upload = $<AfPickerUpload>(el, "af-picker-upload")!;
  await settle(upload);
  return $(upload, ".drop")!;
}

const toasts = (store: Store): string[] => store.state.toasts.map((x) => x.text);

describe("drops on the picker's empty state", () => {
  it("uploads the pictures of a dropped folder and names what is none", async () => {
    const r = await rig({ empty: true });
    const zone = await emptyZone(r);
    drop(zone, [folder("Urlaub", [jpg("a.jpg"), new File(["x"], "liste.pdf", { type: "application/pdf" })])], [new File([], "Urlaub")]);
    await vi.waitFor(() => expect(toasts(r.store)).toHaveLength(2));
    expect(r.uploads).toEqual(["a.jpg"]);
    expect(toasts(r.store)[1]).toBe("Nicht hochgeladen: liste.pdf (Dateityp wird nicht unterstützt)");
  });

  it("takes a second drop after the running one", async () => {
    let release!: () => void;
    const held = new Promise<void>((ok) => (release = ok));
    const r = await rig({ empty: true, upload: (f) => (f.name === "a.jpg" ? held : Promise.resolve()) });
    const zone = await emptyZone(r);
    drop(zone, [], [jpg("a.jpg")]);
    await vi.waitFor(() => expect(r.uploads).toEqual(["a.jpg"]));
    drop(zone, [], [jpg("b.jpg")]);
    await new Promise((ok) => setTimeout(ok, 10));
    expect(r.uploads, "one batch at a time").toEqual(["a.jpg"]);
    release();
    await vi.waitFor(() => expect(r.uploads).toEqual(["a.jpg", "b.jpg"]));
  });

  it("counts the refused files and names three of them", async () => {
    const r = await rig({ empty: true, upload: () => Promise.reject(new Error("kaputt")) });
    const zone = await emptyZone(r);
    drop(
      zone,
      [],
      [1, 2, 3, 4, 5].map((n) => jpg(`f${n}.jpg`)),
    );
    await vi.waitFor(() => expect(r.uploads).toHaveLength(5));
    await vi.waitFor(() => expect(toasts(r.store)).toHaveLength(1));
    expect(toasts(r.store)[0]).toMatch(/^5 Dateien nicht hochgeladen: f1\.jpg \(.+\), f2\.jpg \(.+\), f3\.jpg \(.+\) und 2 weitere$/);
  });
});

describe("a chosen picture that goes elsewhere", () => {
  for (const change of ["trashed", "deleted"] as const) {
    it(`is no choice of the picker any more once ${change}`, async () => {
      const r = await rig();
      const el = await picker(r);
      const tile = el.shadowRoot!.querySelectorAll<HTMLElement>(".tile")[1]!;
      const id = tile.dataset.id!;
      tile.click();
      await settle(el);
      const send = (): boolean => ($(el, "af-send-button.send") as HTMLElement & { disabled: boolean }).disabled;
      expect(send()).toBe(false);
      r.store.applyEvent({ type: "library", change, images: [r.store.image(id)!] });
      await settle(el);
      expect(send()).toBe(true);
      expect($(el, ".summary")!.textContent).toContain(t("frames.picker.pickFirst"));
    });
  }

  const sendOf = (el: Element): boolean => ($(el, "af-send-button.send") as HTMLElement & { disabled: boolean }).disabled;
  const gone = {
    trashed: "artframe_studio/library/trash",
    deleted: "artframe_studio/library/purge",
  } as const;

  for (const change of ["trashed", "deleted"] as const) {
    it(`is no choice any more once ${change} while the connection was down`, async () => {
      const r = await rig();
      const el = await picker(r);
      const tile = el.shadowRoot!.querySelectorAll<HTMLElement>(".tile")[1]!;
      const id = tile.dataset.id!;
      tile.click();
      await settle(el);
      // known from a live event too, so the store still holds the old record after the reconnect
      r.store.applyEvent({ type: "library", change: "upsert", images: [r.store.image(id)!] });
      await r.away(async (call) => {
        await call(gone.trashed, { image_ids: [id] } as never);
        if (change === "deleted") await call(gone.deleted, { image_ids: [id] } as never);
      });
      await settle(el);
      expect(sendOf(el)).toBe(true);
      expect($(el, ".summary")!.textContent).toContain(t("frames.picker.pickFirst"));
    });
  }

  for (const [name, happens] of [
    ["a reconnect", async (r: Rig) => r.away(async () => undefined)],
    [
      "a change of pages after which none lists it (another search)",
      async (r: Rig, id: string) => {
        const libraries = Object.fromEntries(Object.entries(r.store.state.libraries).map(([key, c]) => [key, { ...c, images: c.images.filter((i) => i.id !== id) }]));
        r.store.state = { ...r.store.state, libraries };
      },
    ],
  ] as const) {
    it(`stays the choice over ${name}`, async () => {
      const r = await rig();
      const el = await picker(r);
      const tile = el.shadowRoot!.querySelectorAll<HTMLElement>(".tile")[1]!;
      const id = tile.dataset.id!;
      tile.click();
      await settle(el);
      const summary = $(el, ".summary")!.textContent;
      await happens(r, id);
      el.requestUpdate();
      await settle(el);
      expect(sendOf(el)).toBe(false);
      expect($(el, ".summary")!.textContent).toBe(summary);
    });
  }

  it("lets the armed picture go that was trashed while the connection was down", async () => {
    const r = await rig({ fixture: "framepics" });
    const view = document.createElement("af-view-frames") as AfViewFrames;
    Object.assign(view, { route: { section: "frames", params: [], path: "/frames", query: {} }, basePath: "/af" });
    r.host.append(view);
    await settle(view);
    const image = (await r.store.loadLibrary({})).images[0]!;
    $(view, "af-frames-tray")!.dispatchEvent(new CustomEvent<ImageEntry>("tray-arm", { detail: image }));
    await settle(view);
    await r.away((call) => call(gone.trashed, { image_ids: [image.id] } as never));
    await settle(view);
    expect($(view, ".page.armed")).toBeNull();
  });

  it("lets the armed picture of the frames page go", async () => {
    const r = await rig({ fixture: "framepics" });
    const view = document.createElement("af-view-frames") as AfViewFrames;
    Object.assign(view, { route: { section: "frames", params: [], path: "/frames", query: {} }, basePath: "/af" });
    r.host.append(view);
    await settle(view);
    const image = (await r.store.loadLibrary({})).images[0]!;
    $(view, "af-frames-tray")!.dispatchEvent(new CustomEvent<ImageEntry>("tray-arm", { detail: image }));
    await settle(view);
    expect($(view, ".page.armed")).toBeTruthy();
    r.store.applyEvent({ type: "library", change: "trashed", images: [image] });
    await settle(view);
    expect($(view, ".page.armed")).toBeNull();
  });
});

describe("frame sheet", () => {
  async function editor(fixture: string): Promise<{ r: Awaited<ReturnType<typeof rig>>; el: AfShowsEditor; previews: () => number }> {
    const r = await rig({ fixture });
    const spy = vi.spyOn(r.store.actions, "previewRotationUsage");
    const el = document.createElement("af-shows-editor") as AfShowsEditor;
    el.deviceId = SOFA;
    el.basePath = "/af";
    r.host.append(el);
    el.open = true;
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    await settle(el);
    return { r, el, previews: () => spy.mock.calls.length };
  }
  const own = (store: Store): Rotation => store.state.rotations.find((x) => x.target_type === "frame" && x.target_id === SOFA)!;

  it("asks the figures again and drops the old record's way once it was moved elsewhere", async () => {
    const { r, el, previews } = await editor("sourceOwnAlbums");
    const record = own(r.store);
    expect($(el, ".when-edit")).toBeTruthy();
    const before = previews();
    r.store.state = { ...r.store.state, rotations: r.store.state.rotations.map((x) => (x.id === record.id ? { ...x, target_id: "AA0000000001" } : x)) };
    el.requestUpdate();
    await vi.waitFor(() => expect(previews()).toBe(before + 1));
    await settle(el);
    expect($(el, ".when-edit")).toBeNull();
  });

  it("names the unnamed slideshow a migrated sleep time came from", async () => {
    const { r, el } = await editor("sourceOwnAlbums");
    const record = own(r.store);
    const { name: _name, ...unnamed } = record;
    const plan = { id: "old", name: null, origin_rotation_id: record.id, target_type: "home", target_id: null, windows: [], enabled: true } as const;
    const sleep = r.store.state.sleep;
    r.store.state = {
      ...r.store.state,
      rotations: r.store.state.rotations.map((x) => (x.id === record.id ? unnamed : x)),
      sleep: { ...sleep, plans: [{ ...plan, windows: [] }], frames: [{ ...sleep.frames[0]!, device_id: SOFA, plan_ids: ["old"] }] },
    };
    el.requestUpdate();
    await settle(el);
    const line = [...el.shadowRoot!.querySelectorAll(".when .helper")].map((n) => n.textContent).join(" ");
    expect(line).toContain("Ruhezeit aus „");
    expect(line).not.toContain("Ruhezeit aus „“");
  });

  it("shows the last figure again in an emptied interval field, never a 0", async () => {
    const { el } = await editor("sourceOwnAlbums");
    el.shadowRoot!.querySelector<HTMLElement>('af-list-item[data-key="custom"]')!.dispatchEvent(new CustomEvent("af-activate"));
    await settle(el);
    const input = $<HTMLElement>(el, "af-field.interval")!.shadowRoot!.querySelector("input")!;
    const before = input.value;
    input.value = "";
    input.dispatchEvent(new Event("change"));
    await settle(el);
    expect(input.value).toBe(before);
    expect($(el, ".helper.err")).toBeNull();
  });

  it("keeps the white border of a later save while an earlier one of the same value is refused", async () => {
    const answers: { ok: () => void; no: () => void }[] = [];
    const r = await rig({ update: () => new Promise<void>((ok, no) => answers.push({ ok, no: () => no(new Error("refused")) })) });
    const el = document.createElement("af-frame-settings") as AfFrameSettings;
    Object.assign(el, { deviceId: r.store.state.frames[0]!.info.device_id, open: true });
    r.host.append(el);
    await settle(el);
    const slider = $<HTMLElement & { value: number }>(el, "af-slider")!;
    const slide = (v: number): boolean => slider.dispatchEvent(new CustomEvent("af-input", { detail: v }));
    slide(5);
    await vi.waitFor(() => expect(answers).toHaveLength(1), { timeout: 2000 });
    slide(7);
    slide(5);
    answers[0]!.no();
    await settle(el);
    expect(slider.value).toBe(5);
  });
});

describe("a long frame name on a tray picture", () => {
  it("is its own box, so it ends in an ellipsis (a bare text node in a flex row is cut mid letter)", async () => {
    const r = await rig({ fixture: "framepics" });
    const view = document.createElement("af-view-frames") as AfViewFrames;
    Object.assign(view, { route: { section: "frames", params: [], path: "/frames", query: {} }, basePath: "/af" });
    r.host.append(view);
    await settle(view);
    const tray = $<HTMLElement & { updateComplete: Promise<unknown> }>(view, "af-frames-tray")!;
    await vi.waitFor(() => expect($(tray, ".mark .who")).toBeTruthy());
    expect($(tray, ".mark .who")!.textContent!.length).toBeGreaterThan(0);
    expect(trayStyles.toString()).toMatch(/\.mark \.who\s*\{[^}]*text-overflow:\s*ellipsis/);
  });
});

describe("focus after a notice or ticket lost its button", () => {
  function handOver(ring: boolean): FocusOptions | undefined {
    const host = document.createElement("div");
    document.body.append(host);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<div class="notices"><af-notice class="gone"><button>go</button></af-notice></div><div class="control"><af-button></af-button></div>`;
    const next = root.querySelector<HTMLElement>(".control af-button")!;
    const shadow = next.shadowRoot ?? next.attachShadow({ mode: "open" });
    shadow.innerHTML = "<button>next</button>";
    const target = shadow.querySelector("button")!;
    const focus = vi.spyOn(target, "focus");
    const held = root.querySelector<HTMLButtonElement>(".gone button")!;
    held.focus();
    const matches = held.matches.bind(held);
    held.matches = (sel: string) => (sel === ":focus-visible" ? ring : matches(sel));
    const notices = new NoticeFocus(() => root);
    notices.note();
    root.querySelector(".gone")!.remove();
    notices.keep();
    expect(focus).toHaveBeenCalledTimes(1);
    return focus.mock.calls[0]![0];
  }

  it("scrolls the next control into view for a keyboard", () => {
    expect(handOver(true)?.preventScroll ?? false).toBe(false);
  });

  it("does not move the page under a mouse", () => {
    expect(handOver(false)?.preventScroll).toBe(true);
  });
});
