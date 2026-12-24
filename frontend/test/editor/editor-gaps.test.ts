// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sizeContext } from "../../src/data/layout";
import { createMockTransport } from "../../src/data/mock";
import { Store, storeContext } from "../../src/data/store";
import type { AfStudio } from "../../src/editor/af-studio";
import "../../src/editor/af-studio";
import { Dial } from "../../src/editor/controls";
import "../../src/editor/strings";
import { setLanguage } from "../../src/i18n";
import "../../src/views/library/strings";
import { cropOf, mountRig, mountZoomable, pointer, settle, stageKey, stubStudioEnvironment, type Rig } from "../support/editor-rig";

vi.mock("../../src/editor/gl", async (orig) => ({ ...(await orig<typeof import("../../src/editor/gl")>()), analyseTilt: () => ({ found: false, angle: 0 }) }));

beforeEach(stubStudioEnvironment);
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const handle = (r: Rig, h: string): Element => r.root.querySelector(`[data-h="${h}"]`)!;
const zoom = (r: Rig): number => r.d.solve().s / r.d.solve().sFill0;
const labels = (r: Rig): string[] => r.d.S.hist.slice(1).map((s: { label: string }) => s.label);
const tap = (r: Rig, wobble = 0): void => {
  pointer(handle(r, "se"), "pointerdown", 1, 800, 575);
  if (wobble) pointer(r.area, "pointermove", 1, 800 - wobble, 575 - wobble);
  pointer(r.area, "pointerup", 1, 800 - wobble, 575 - wobble);
};

describe("a crop handle that did not move", () => {
  it.each([0, 1.5])("changes nothing on a tap that wobbles by %s px", async (wobble) => {
    const r = await mountZoomable();
    tap(r, wobble);
    expect(labels(r)).toEqual([]);
    expect(r.d.S.rec.crops["4:3"]).toBeNull();
    expect(r.api.isDirty()).toBe(false);
  });

  it("leaves no zoom behind once the picture is straightened back", async () => {
    const r = await mountZoomable();
    r.d.setAngle(30);
    expect(zoom(r)).toBeGreaterThan(1.3);
    tap(r);
    r.d.setAngle(0);
    expect(zoom(r)).toBeCloseTo(1, 3);
  });

  it("stores fill, not the cover zoom, when a drag in the overview ends at the cover scale", async () => {
    const r = await mountZoomable();
    r.d.setAngle(30);
    r.d.zoomAt(2, 500, 350, { snap: false });
    r.d.setOverview(true);
    pointer(handle(r, "se"), "pointerdown", 1, 600, 450, "mouse");
    // Alt grows the box about its centre, up to the cover scale
    r.area.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 1500, clientY: 1200, altKey: true, bubbles: true }));
    pointer(r.area, "pointerup", 1, 1500, 1200, "mouse");
    expect(r.d.S.rec.crops["4:3"].z).toBe(1);
  });

  it("adds no step of its own when a twist starts on it", async () => {
    const r = await mountZoomable();
    pointer(handle(r, "w"), "pointerdown", 1, 300, 350);
    pointer(r.area, "pointerdown", 2, 700, 350);
    for (let i = 1; i <= 10; i += 1) pointer(r.area, "pointermove", 2, 700, 350 + i * 15);
    pointer(r.area, "pointerup", 1, 300, 350);
    pointer(r.area, "pointerup", 2, 700, 500);
    expect(r.d.S.hist).toHaveLength(2);
  });
});

describe("a move with no room", () => {
  it("records nothing when a filling picture is dragged along its full side", async () => {
    const r = await mountZoomable();
    pointer(r.area, "pointerdown", 1, 500, 350, "mouse");
    for (let i = 1; i <= 10; i += 1) pointer(r.area, "pointermove", 1, 500, 350 + i * 15, "mouse");
    pointer(r.area, "pointerup", 1, 500, 500, "mouse");
    expect(labels(r)).toEqual([]);
    expect(r.d.S.rec.crops["4:3"]).toBeNull();
    expect(r.api.isDirty()).toBe(false);
  });

  it.each([
    ["Shift+ArrowDown", "ArrowDown", { shiftKey: true }],
    ["Alt+ArrowDown", "ArrowDown", { altKey: true }],
    ["minus", "-", {}],
  ])("records nothing for the %s key at the limit", async (_name, key, mods) => {
    const r = await mountZoomable();
    r.area.focus();
    stageKey(r, key, mods);
    vi.advanceTimersByTime(900);
    expect(labels(r)).toEqual([]);
    expect(r.api.isDirty()).toBe(false);
  });
});

describe("a fine move on a small stage", () => {
  /* a phone: every step below is under half a stage pixel */
  const mountSmall = async (w = 320, h = 240): Promise<Rig> => {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => w });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => h });
    const r = await mountZoomable();
    r.d.zoomAt(2, w / 2, h / 2, { snap: false });
    r.d.S.g.zRaw = null;
    expect(r.d.solve().rect.w).toBeLessThan(500);
    return r;
  };

  it("adds up Alt+arrow presses", async () => {
    const r = await mountSmall();
    r.area.focus();
    const before = cropOf(r).c[0];
    const step = (0.001 * r.d.solve().rect.w) / r.d.solve().s;
    stageKey(r, "ArrowLeft", { altKey: true });
    stageKey(r, "ArrowLeft", { altKey: true });
    vi.advanceTimersByTime(900);
    expect(before - cropOf(r).c[0]).toBeCloseTo(2 * step, 1);
    expect(labels(r)).toContain("Verschieben");
  });

  it.each(["Alt+Up", "a typed value"])("moves the position field by a tenth with %s", async (way) => {
    const r = await mountSmall();
    r.d.setItem("pos");
    const field = r.$("#posX") as HTMLElement & { value: string };
    const before = r.d.solve().c[0] / 400;
    const next = Math.round(before * 1000 + 1) / 10;
    if (way === "Alt+Up") {
      field.value = String(Math.round(before * 1000) / 10);
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true, composed: true, cancelable: true }));
    } else {
      field.value = String(next);
      field.dispatchEvent(new CustomEvent("af-input", { bubbles: true, composed: true }));
    }
    expect((r.d.solve().c[0] / 400) * 100).toBeCloseTo(next, 3);
  });

  it("follows a 1 % step of the zoom dial at 400 %", async () => {
    const r = await mountSmall(200, 150);
    r.d.zoomAt(4, 100, 75, { snap: false });
    r.d.S.g.zRaw = null;
    const top = zoom(r);
    expect(top).toBeGreaterThan(3.9);
    r.d.zoomAt((top - 0.01) / top, 100, 75, { snap: false });
    expect(zoom(r)).toBeCloseTo(top - 0.01, 3);
  });
});

describe("a zoom hidden under the straighten cover", () => {
  it("is gone once the person asks for 100 %", async () => {
    const r = await mountZoomable();
    r.d.zoomAt(1.3, 500, 350, { snap: false });
    r.d.S.g.zRaw = null;
    r.d.setAngle(30);
    r.area.focus();
    stageKey(r, "0");
    r.d.setAngle(0);
    expect(zoom(r)).toBeCloseTo(1, 3);
  });
});

describe("the first send tip", () => {
  it.each(["Escape", "a press outside"])("never leaves the focus on the sending door after %s", async (way) => {
    const r = await mountRig({ forIds: ["P"] });
    const send = r.$("#btnSend");
    send.dispatchEvent(new CustomEvent("af-send", { bubbles: true, composed: true }));
    await settle();
    expect(r.root.querySelector(".popover")).not.toBeNull();
    if (way === "Escape") r.root.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true, cancelable: true }));
    else r.area.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerId: 9, button: 0 }));
    expect(r.root.querySelector(".popover")).toBeNull();
    expect(send.shadowRoot!.activeElement?.classList.contains("main") ?? false).toBe(false);
    expect([send.shadowRoot!.activeElement?.classList.contains("door"), r.root.activeElement?.id === "btnMore"]).toContain(true);
  });
});

describe("the dial's baked in colours", () => {
  it("repaints when a host above switches between light and dark", async () => {
    const painted: string[] = [];
    let ink = "rgb(33, 33, 33)";
    const real = getComputedStyle;
    const host = document.createElement("div");
    document.body.append(host);
    const el = document.createElement("div");
    host.attachShadow({ mode: "open" }).append(el);
    Object.defineProperty(el, "clientWidth", { value: 300 });
    Object.defineProperty(el, "clientHeight", { value: 60 });
    vi.stubGlobal("getComputedStyle", (n: Element) => (n === el ? { color: ink, fontFamily: "x", getPropertyValue: () => "" } : real(n)));
    const ctx = new Proxy({}, { get: () => () => ({ width: 0, addColorStop: () => undefined }), set: (_t, key, value) => (key === "fillStyle" && painted.push(String(value)), true) });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    const dial = new Dial(
      el,
      { min: -45, max: 45, label: "a", ppu: () => 10, pageStep: 5, ticks: { minor: 1, mid: 5, major: 10 }, get: () => 0, set: () => undefined, fig: String } as never,
      { reduced: () => true } as never,
    );
    ink = "rgb(230, 230, 230)";
    painted.length = 0;
    host.toggleAttribute("dark", true);
    await settle();
    expect(painted).toContain(ink);
    dial.dispose();
  });
});

describe("a live language switch in the open editor", () => {
  it("rewrites the editor in the new language and keeps the unsaved edit", async () => {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0 }));
    await store.loadLibrary({ view: "all" });
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
    document.body.append(host);
    const el = document.createElement("af-studio") as AfStudio;
    el.image = Object.values(store.state.libraries)[0]!.images[0]!;
    host.append(el);
    await settle();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the debug hooks are an untyped record
    const d = (): Record<string, any> => el.debug!;
    const q = (sel: string): HTMLElement => el.shadowRoot!.querySelector<HTMLElement>(sel)!;
    d().setAngle(3);
    expect(q("#btnOriginal").textContent).toContain("Original");
    expect(q("#btnSave").textContent).toContain("Speichern");
    setLanguage("en");
    await settle();
    expect(el.shadowRoot!.querySelectorAll("#app")).toHaveLength(1);
    expect(q("#btnSave").textContent).toContain("Save");
    expect(d().S.rec.angle).toBe(3);
    expect(d().S.hist).toHaveLength(2);
    expect(d().S.hist[1].label).toBe("Straighten");
    d().undo();
    expect(d().S.rec.angle).toBe(0);
  });
});
