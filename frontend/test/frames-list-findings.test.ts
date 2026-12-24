// @vitest-environment happy-dom
/**
 * The Rahmen page, its library tray and "Bild wählen": settings never act unseen, the arm bar keeps to the board and
 * gives the focus back, the tray speaks to the pointer in use and names its search scope.
 */
import { ContextProvider } from "@lit/context";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sizeContext } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { setLanguage, t } from "../src/i18n";
import { AfFramePicker } from "../src/views/frames/frame-picker";
import type { AfFramesTray } from "../src/views/frames/frames-tray";
import { AfViewFrames } from "../src/views/frames/frames-view";
import { cssOf } from "./frames-css";

(HTMLElement.prototype as { animate?: unknown }).animate = undefined;

afterEach(() => {
  document.body.innerHTML = "";
  setLanguage("de");
  vi.unstubAllGlobals();
});

async function settle(el: { updateComplete: Promise<unknown> }, rounds = 10): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await el.updateComplete;
    await new Promise((ok) => setTimeout(ok, 0));
  }
}

async function mount<T extends HTMLElement & { updateComplete: Promise<unknown> }>(tag: string, setup: (el: T, store: Store) => void = () => {}): Promise<{ el: T; store: Store }> {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0 }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  document.body.append(host);
  const el = document.createElement(tag) as T;
  setup(el, store);
  host.append(el);
  await settle(el);
  return { el, store };
}

const $ = (el: Element, selector: string): HTMLElement | null => el.shadowRoot!.querySelector<HTMLElement>(selector);
const set = (el: object, values: Record<string, unknown>): void => void Object.assign(el, values);

describe("picker: a search without hits keeps the chosen picture's options", () => {
  it("preview, fit and 'only for a while' stay while Send is live", async () => {
    const { el } = await mount<AfFramePicker>("af-frame-picker", (p, store) => (p.deviceId = store.state.frames[0]!.info.device_id));
    el.open = true;
    await settle(el);
    $(el, "af-thumb.tile")!.click();
    await settle(el);
    set(el, { search: "zzzz" });
    await settle(el);
    expect($(el, "af-thumb.tile")).toBeNull();
    for (const part of [".side af-frame", ".side af-segmented", ".side af-checkbox"]) expect($(el, part), part).toBeTruthy();
    expect(($(el, "af-send-button") as HTMLElement & { disabled: boolean }).disabled).toBe(false);
  });
});

describe("arm bar", () => {
  async function armed(): Promise<{ view: AfViewFrames; tray: AfFramesTray; tile: HTMLElement; cancel: HTMLElement }> {
    const { el: view } = await mount<AfViewFrames>("af-view-frames", (v) => set(v, { route: { section: "frames", params: [], path: "/frames", query: {} }, basePath: "/af" }));
    (view as unknown as { measure(w: number): void }).measure(1280);
    await settle(view);
    const tray = $(view, "af-frames-tray") as AfFramesTray;
    await settle(tray);
    const tile = tray.shadowRoot!.querySelectorAll<HTMLElement>("af-thumb.tile")[2]!;
    tile.click();
    await settle(view);
    const cancel = $(view, ".armbar af-button")!;
    cancel.shadowRoot!.querySelector("button")!.focus();
    return { view, tray, tile, cancel };
  }

  for (const [way, leave] of [
    ["Cancel", (cancel: HTMLElement) => cancel.shadowRoot!.querySelector("button")!.click()],
    ["Escape", () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))],
  ] as const) {
    it(`${way} from inside the bar gives the focus back to the armed picture`, async () => {
      const { view, tray, tile, cancel } = await armed();
      leave(cancel);
      await settle(view);
      expect($(view, ".armbar")).toBeNull();
      expect(tray.shadowRoot!.activeElement).toBe(tile);
    });
  }

  it("beside the tray it takes the board's columns, so it covers no picture", () => {
    expect(cssOf(AfViewFrames)).toMatch(/:host\(\[side\]\) \.board\.with-tray,\s*:host\(\[side\]\) \.armrow\s*\{[^}]*grid-template-columns/);
  });
});

describe("tray wording", () => {
  for (const lang of ["de", "en"] as const) {
    it(`${lang}: a screen without hover is told to tap, a mouse to drag or click`, async () => {
      setLanguage(lang);
      const mouse = await mount<AfFramesTray>("af-frames-tray");
      expect($(mouse.el, ".hint")!.textContent).toBe(t("frames.tray.hint"));
      vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(hover: none)", addEventListener() {}, removeEventListener() {} }));
      const touch = await mount<AfFramesTray>("af-frames-tray");
      expect($(touch.el, ".hint")!.textContent).toBe(t("frames.tray.hintTouch"));
    });

    it(`${lang}: an empty search reads as in the picker and names the album it stayed in`, async () => {
      setLanguage(lang);
      const { el, store } = await mount<AfFramesTray>("af-frames-tray");
      set(el, { query: "zzzz", searchOpen: true });
      await settle(el);
      expect($(el, ".state af-empty")!.getAttribute("headline")).toBe(t("frames.picker.empty.title", { query: "zzzz" }));
      expect($(el, ".state af-button")!.textContent!.trim()).toBe(t("frames.picker.empty.action"));
      const album = store.state.albums[0]!;
      set(el, { album: album.id });
      await settle(el);
      const headline = $(el, ".state af-empty")!.getAttribute("headline")!;
      expect(headline).toBe(t("frames.tray.noMatchAlbum", { query: "zzzz", album: album.name }));
      expect(headline).toContain(album.name);
    });
  }
});
