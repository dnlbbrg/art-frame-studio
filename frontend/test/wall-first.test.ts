// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createMockTransport } from "../src/data/mock";
import { sizeContext } from "../src/data/layout";
import { shapeOf } from "../src/data/frame-specs";
import { Store, storeContext } from "../src/data/store";
import { localName, setLanguage } from "../src/i18n";
import { firstWallPlacements } from "../src/views/wall/wall-first";
import type { AfWallFirst } from "../src/views/wall/wall-first";
import type { AfWallStage } from "../src/views/wall/wall-stage";
import { PanelError } from "../src/data/transport";

class FakeResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeAll(async () => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
  await import("../src/views/wall/wall-first");
  setLanguage("de", "24");
});

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts.splice(0)) h.remove();
});

async function first(fixture: string): Promise<{ el: AfWallFirst; store: Store }> {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0, fixture: fixture as never }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const el = document.createElement("af-wall-first") as AfWallFirst;
  host.append(el);
  document.body.append(host);
  hosts.push(host);
  for (let i = 0; i < 4; i += 1) {
    await el.updateComplete;
    await new Promise((ok) => setTimeout(ok, 0));
  }
  return { el, store };
}

const stage = (el: AfWallFirst): AfWallStage => el.shadowRoot!.querySelector("af-wall-stage")!;

describe("first wall", () => {
  it("previews the real frames on exactly the positions the wall is created with", async () => {
    const { el, store } = await first("wallNone");
    const bg = store.state.backgrounds.find((b) => b.id === "wand-sideboard")!;
    const ids = store.state.frames.map((f) => f.info.device_id);
    const expected = firstWallPlacements(bg, ids, (id) => shapeOf(store.frame(id)!.info));
    expect(stage(el).placements).toEqual(expected);
    expect(stage(el).background).toBe(bg.url);
    expect(stage(el).interactive).toBe(false);
  });

  it("hangs the frames beside the mirror at mid height, never in the ceiling corners", async () => {
    const { el, store } = await first("wallNone");
    const bg = store.state.backgrounds.find((b) => b.id === "wand-sideboard")!;
    const ceiling = Math.min(...bg.default_slots.map((s) => s.y));
    const placements = stage(el).placements;
    expect(placements).toHaveLength(4);
    for (const p of placements) expect(p.y).toBeGreaterThan(ceiling + 0.05);
  });

  it("shows pictures only: no label bars on the preview, a plain Vorschau tag above it", async () => {
    const { el } = await first("wallNone");
    expect(stage(el).labels).toBe(false);
    expect(stage(el).progress).toBe(false);
    expect(el.shadowRoot!.querySelector(".tag")!.textContent).toBe("Vorschau");
  });

  it("offers the wall photos as a radiogroup and previews the chosen one", async () => {
    const { el, store } = await first("wallNone");
    const group = el.shadowRoot!.querySelector("af-wall-backgrounds")!;
    expect(group.getAttribute("label")).toBe("Wandfoto");
    const other = store.state.backgrounds.find((b) => b.id !== "wand-sideboard")!;
    group.dispatchEvent(new CustomEvent("af-change", { detail: other.id }));
    await el.updateComplete;
    expect(stage(el).background).toBe(other.url);
    expect(el.shadowRoot!.querySelector(".caption")!.textContent).toBe(`Vorschau. Deine 4 Rahmen auf „${localName(other.name)}“, jeder mit dem Bild, das er gerade zeigt.`);
  });

  it("creates the place with the chosen photo and hangs the frames as previewed", async () => {
    const { el, store } = await first("wallNone");
    const calls: unknown[][] = [];
    const actions = store.actions as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const { createPlace, setPlacements } = actions;
    actions.createPlace = (...a) => (calls.push(["create", ...a]), createPlace!.apply(actions, a));
    actions.setPlacements = (...a) => (calls.push(["place", ...a]), setPlacements!.apply(actions, a));
    (el.shadowRoot!.querySelector("af-button.go") as HTMLElement).click();
    for (let i = 0; i < 6; i += 1) await new Promise((ok) => setTimeout(ok, 0));
    // one request: the wall comes with its frames or not at all
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual(["create", "Meine Wand", "wand-sideboard", stage(el).placements]);
    expect(store.state.places).toHaveLength(1);
  });

  it("leaves the first-run screen as it is and says why when the wall cannot be created", async () => {
    const { el, store } = await first("wallNone");
    const toasts: string[] = [];
    store.toast = (text: string) => toasts.push(text);
    const transport = (store as unknown as { transport: { call: (type: string, payload: unknown) => Promise<unknown> } }).transport;
    const call = transport.call.bind(transport);
    transport.call = (type, payload) => (type === "artframe_studio/place/create" ? Promise.reject(new PanelError("Zeitüberschreitung", "x")) : call(type, payload));
    (el.shadowRoot!.querySelector("af-button.go") as HTMLElement).click();
    for (let i = 0; i < 6; i += 1) await new Promise((ok) => setTimeout(ok, 0));
    expect(toasts).toEqual(["Das hat nicht geklappt: Zeitüberschreitung"]);
    expect(store.state.places).toEqual([]);
  });

  it("names the new wall in the current language", async () => {
    setLanguage("en", "24");
    try {
      const { el, store } = await first("wallNone");
      const names: unknown[] = [];
      const actions = store.actions as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
      const { createPlace } = actions;
      actions.createPlace = (...a) => (names.push(a[0]), createPlace!.apply(actions, a));
      (el.shadowRoot!.querySelector("af-button.go") as HTMLElement).click();
      for (let i = 0; i < 6; i += 1) await new Promise((ok) => setTimeout(ok, 0));
      expect(names[0]).toBe("My wall");
    } finally {
      setLanguage("de", "24");
    }
  });

  it("shows the own photo tile to an admin only", async () => {
    const admin = await first("wallNone");
    expect(admin.el.shadowRoot!.querySelector("af-wall-backgrounds")?.hasAttribute("manage")).toBe(true);
    expect(admin.el.shadowRoot!.querySelector("af-button.go")).not.toBeNull();
    const member = await first("wallNoneNonAdmin");
    expect(member.el.shadowRoot!.querySelector("af-wall-backgrounds")?.hasAttribute("manage")).toBe(false);
    expect(member.el.shadowRoot!.querySelector("af-button.go")).toBeNull();
  });
});

describe("first wall on a desktop screen", () => {
  const css = (el: AfWallFirst): string =>
    [(el.constructor as typeof AfWallFirst).styles]
      .flat(Infinity)
      .map((s) => (s as { cssText?: string }).cssText ?? "")
      .join(" ")
      .replace(/\s+/g, " ");

  it("offers the photos three to a row, so the choice and the one button stay on a 800 px screen", async () => {
    const { el } = await first("wallNone");
    const group = el.shadowRoot!.querySelector("af-wall-backgrounds")!;
    expect(group.hasAttribute("compact")).toBe(true);
    const source = [(group.constructor as unknown as { styles: unknown }).styles]
      .flat(Infinity)
      .map((x) => (x as { cssText?: string }).cssText ?? "")
      .join(" ")
      .replace(/\s+/g, " ");
    expect(source).toMatch(/:host\(\[compact\]\) \.grid \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  });

  it("keeps the two columns under the heading, the photo choice and the preview starting on one line", async () => {
    const { el } = await first("wallNone");
    expect(el.shadowRoot!.querySelector(".head h2")).not.toBeNull();
    expect(el.shadowRoot!.querySelector(".pick .head"), "the heading is above both columns").toBeNull();
    expect(css(el)).toMatch(/grid-template-areas: "head head" "pick preview"/);
    expect(css(el)).toMatch(/\.first \{[^}]*align-items: start/);
    expect(css(el), "the preview is not centred against the tall column").not.toMatch(/\.preview \{[^}]*align-self: center/);
  });

  it("stacks preview, heading and choice on a narrower panel, where the tiles stay two to a row", async () => {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "wallNone" as never }));
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    new ContextProvider(host, { context: sizeContext, initialValue: "narrow" });
    const el = document.createElement("af-wall-first") as AfWallFirst;
    host.append(el);
    document.body.append(host);
    hosts.push(host);
    for (let i = 0; i < 4; i += 1) await el.updateComplete;
    expect(el.shadowRoot!.querySelector("af-wall-backgrounds")!.hasAttribute("compact")).toBe(false);
    expect(css(el)).toMatch(/\[size="narrow"\]\) \.first \{[^}]*grid-template-areas: "preview" "head" "pick"/);
  });
});
