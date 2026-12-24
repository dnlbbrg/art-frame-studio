// @vitest-environment happy-dom
import { wallViewStylesRows } from "../src/views/wall/wall-view-styles-rows";
import { ContextProvider } from "@lit/context";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMockTransport } from "../src/data/mock";
import { layerPhaseContext, type LayerPhase } from "../src/data/activity";
import { sizeContext, type PanelSize } from "../src/data/layout";
import { Store, storeContext } from "../src/data/store";
import type { AfViewWall } from "../src/views/wall/wall-view";
import type { Placement } from "../src/api/contract";
import { SIZE } from "../src/styles/sizes";
import { frameLook, homeLongest, slotScale } from "../src/data/frame-specs";
import { DEFAULT_SHAPE, heightFor, WALL_OBJECTS } from "../src/views/wall/geometry";
import { FakeResizeObserver, all, hosts, mount, settle, toolIcons } from "./helpers/wall-view-rig";

describe("wall view", () => {
  it("shows a link retry button in the hint band of a failed save and retries on click", async () => {
    const { view } = await mount("default");
    const v = view as unknown as { save: string; flush: () => Promise<boolean> };
    const flush = vi.spyOn(v, "flush").mockResolvedValue(true);
    await (view as unknown as { enterEdit: () => Promise<void> }).enterEdit();
    v.save = "error";
    await settle(view);
    const retry = view.shadowRoot!.querySelector<HTMLElement>('.stage-hint.failed > af-button[variant="link"]');
    expect(retry).not.toBeNull();
    retry!.click();
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("offers edit, present and the place menu to an admin", async () => {
    const { view } = await mount("default");
    expect(toolIcons(view)).toEqual(["edit", "fullscreen", "more"]);
  });

  it("hides the edit tools and the add-place button for a non-admin", async () => {
    const { view } = await mount("nonadmin");
    expect(toolIcons(view)).toEqual(["fullscreen"]);
    expect(all(view.shadowRoot!, ".add-place")).toHaveLength(0);
  });

  it("drops the place bar when there are no frames: the empty state carries the setup actions", async () => {
    const { view } = await mount("empty");
    expect(view.shadowRoot!.querySelector(".bar")).toBeNull();
    expect(all(view.shadowRoot!, ".add-place")).toHaveLength(0);
    expect(all(view.shadowRoot!, "af-empty af-button[variant=primary]")[0]?.textContent?.trim()).toBe("Open the integration");
  });

  it("offers creating a place as the first wall's primary action when frames exist but no places", async () => {
    const { view, store } = await mount("default");
    for (const p of [...store.state.places]) await store.actions.deletePlace(p.id);
    await settle(view);
    expect(view.shadowRoot!.querySelector(".bar")).toBeNull();
    expect(all(view.shadowRoot!, "af-wall-first af-button[variant=primary]")[0]?.textContent?.trim()).toBe("Create the wall");
  });

  it.each(["wide", "medium"] as const)("centres the whole edit hint above the stage on %s, never in the edit row", async (size) => {
    const { view } = await mount("default", size);
    (all(view.shadowRoot!, 'af-icon-button[icon="edit"]')[0] as HTMLElement).click();
    await settle(view);
    expect(view.shadowRoot!.querySelector(".bar .hint")).toBeNull();
    const parts = [...view.shadowRoot!.querySelectorAll(".stage-area > .stage-hint.hint > span, .stage-area > .stage-hint > .hint > span")].map((s) => s.textContent);
    expect(parts).toEqual(["Drag to move.", "Corners to resize.", "Arrow keys to nudge.", "Shift for big steps."]);
  });

  it("scales every frame card to the frame-mini slot", async () => {
    const { view, store } = await mount("default", "narrow");
    const longest = homeLongest(store.state.frames);
    const expected = new Set(store.state.frames.map((f) => slotScale(frameLook(f.info), SIZE.frameMini, longest)));
    const cards = [...view.shadowRoot!.querySelectorAll<HTMLElement & { scale: number }>(".row .card af-frame")];
    expect(cards.length).toBeGreaterThan(0);
    for (const c of cards) expect(expected.has(c.scale)).toBe(true);
  });

  it("top-aligns the narrow frame cards around a fixed image box, so a portrait card never pushes the others down", async () => {
    const { view } = await mount("default", "narrow");
    const ctor = view.constructor as unknown as { elementStyles: { cssText: string }[] };
    const css = ctor.elementStyles.map((s) => s.cssText).join("\n");
    const card = /\n\s*\.card \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(card).toMatch(/align-self:\s*flex-start/);
    expect(card).toContain("width: var(--af-frame-mini)");
    expect(/\n\s*\.bar \{([^}]*)\}/.exec(css)?.[1]).toContain("min-height: var(--af-toolbar-h)");
    expect(css).toMatch(/\.card \.frame-wrap \{[^}]*align-items:\s*flex-end/);
    expect(css).toMatch(/\.card \.frame-wrap \{[^}]*height:\s*var\(--_frame-box\)/);
    // the focus ring and the press scale wrap the frame, never the empty part of the box under a landscape frame
    const box = /\.card \.frame-wrap \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(box).not.toMatch(/transform|transition/);
    // the card is an af-thumb: its focus ring is the tile's own (picture focus), not a copy
    expect(css).not.toMatch(/\.card:focus-visible/);
    expect(css).toMatch(/\.card:active \.frame-wrap > af-frame \{[^}]*transform:\s*scale\(var\(--af-press-scale\)\)/);
  });

  it("adds a frame to a wall whose slots are all taken without putting it on the furniture", async () => {
    const { view, store } = await mount("default");
    const v = view as unknown as { place?: { background_id: string }; draft: Placement[]; addFrame(id: string): void };
    const bgId = v.place!.background_id;
    const slots = store.background(bgId)!.default_slots;
    v.draft = slots.map((s, i) => ({ device_id: `taken${i}`, ...s, rotation: 0 }));
    const id = store.state.frames[0]!.info.device_id;
    v.addFrame(id);
    const added = v.draft.find((p) => p.device_id === id)!;
    const box = { x: added.x, y: added.y, w: added.width, h: heightFor(added.width, DEFAULT_SHAPE) };
    const on = (WALL_OBJECTS[bgId] ?? []).filter((o) => box.x < o.x + o.w && o.x < box.x + box.w && box.y < o.y + o.h && o.y < box.y + box.h);
    expect(WALL_OBJECTS[bgId]?.length).toBeGreaterThan(0);
    expect(on.map((o) => o.name)).toEqual([]);
  });

  it("marks the selected frame's label so it can fade while the frame menu covers it", async () => {
    const { view, store } = await mount("default");
    (all(view.shadowRoot!, 'af-icon-button[icon="edit"]')[0] as HTMLElement).click();
    await settle(view);
    const stage = all(view.shadowRoot!, "af-wall-stage")[0] as HTMLElement & { updateComplete: Promise<boolean> };
    const id = store.state.places[0]!.placements[0]!.device_id;
    stage.dispatchEvent(new CustomEvent("wall-select", { detail: id, bubbles: true, composed: true }));
    await settle(view);
    await stage.updateComplete;
    expect([...stage.shadowRoot!.querySelectorAll("af-wall-label.selected")].map((l) => l.getAttribute("data-id"))).toEqual([id]);
  });

  it("slots the empty state's actions straight into af-empty, so its narrow rule stacks them full width", async () => {
    const { view } = await mount("empty", "narrow");
    const empty = all(view.shadowRoot!, "af-empty")[0]!;
    expect(empty.querySelector(".empty-actions")).toBeNull();
    expect([...empty.children].map((b) => `${b.localName}:${b.getAttribute("variant")}`)).toEqual(["af-button:primary", "af-help:null"]);
    const ctor = customElements.get("af-view-wall") as unknown as { elementStyles: { cssText: string }[] };
    expect(ctor.elementStyles.map((s) => s.cssText).join("\n")).not.toContain("empty-actions");
  });

  it("opens the frame menu below the selection box, not beside the tool cluster", async () => {
    const { view, store } = await mount("default");
    (all(view.shadowRoot!, 'af-icon-button[icon="edit"]')[0] as HTMLElement).click();
    await settle(view);
    const stage = all(view.shadowRoot!, "af-wall-stage")[0] as HTMLElement & { updateComplete: Promise<boolean> };
    stage.dispatchEvent(new CustomEvent("wall-select", { detail: store.state.places[0]!.placements[0]!.device_id, bubbles: true, composed: true }));
    await settle(view);
    await stage.updateComplete;
    const menu = stage.shadowRoot!.querySelector(".slot.selected af-menu")!;
    expect(menu.getAttribute("anchor")).toBe(".slot");
    expect(menu.getAttribute("placement")).toBe("bottom-end");
  });

  it("lets the narrow edit stage take the shape of the box between the bars", async () => {
    // the wall measures the router outlet layer it scrolls in
    const main = document.createElement("section");
    main.className = "layer";
    document.body.append(main);
    try {
      const { view } = await mount("default", "narrow", main);
      (view as unknown as { enterEdit(): Promise<void> }).enterEdit();
      await settle(view);
      const area = view.shadowRoot!.querySelector<HTMLElement>(".page.editing .stage-area")!;
      Object.defineProperty(area, "clientWidth", { value: 390 });
      Object.defineProperty(area, "clientHeight", { value: 600 });
      view.requestUpdate();
      await settle(view);
      const stage = all(view.shadowRoot!, "af-wall-stage")[0] as unknown as { aspect: number };
      expect(stage.aspect).toBe(0.65);
    } finally {
      main.remove();
    }
  });

  it("pins the add-place button outside the tabs and offers a send path on narrow", async () => {
    const { view } = await mount("default", "narrow");
    const add = all(view.shadowRoot!, ".add-place")[0]!;
    expect(add.parentElement?.classList.contains("places")).toBe(true);
    expect(all(view.shadowRoot!, ".row-head af-button")).toHaveLength(1);
  });

  it("keeps the frame row heading and its help mark in one group that wraps rather than cuts", async () => {
    const { view } = await mount("default", "narrow");
    expect(view.shadowRoot!.querySelectorAll(".row-head h2 > .tail > af-help")).toHaveLength(1);
    const rule = wallViewStylesRows.cssText.replace(/\s+/g, " ").match(/\.row-head h2 \.tail \{([^}]*)\}/)![1]!;
    expect(rule).toContain("white-space: nowrap");
  });

  it("puts edit, present and the place menu into the shell toolbar on narrow", async () => {
    const specs: { actions: { id: string }[] }[] = [];
    document.addEventListener("af-toolbar-set", (e) => specs.push((e as CustomEvent).detail), { once: true });
    const { view } = await mount("default", "narrow");
    await settle(view);
    expect(specs.at(-1)?.actions.map((a) => a.id)).toEqual(["edit", "present", "more"]);
    expect(toolIcons(view)).toEqual([]);
  });

  it("says under the send button why sending is blocked", async () => {
    const { view } = await mount("budget100");
    await settle(view);
    const picker = all(view.shadowRoot!, "af-wall-picker")[0] as HTMLElement & { updateComplete: Promise<boolean> };
    await picker.updateComplete;
    const why = picker.shadowRoot!.querySelector(".why");
    expect(why?.classList.contains("alert")).toBe(true);
    expect(why?.textContent).toMatch(/^Request budget used up\. Sending works again from midnight, in (\d+\u00a0hours?( and \d+\u00a0minutes?)?|\d+\u00a0minutes?)\.$/);
  });

  it('asks for a frame once when none is chosen: no dangling "For", no second copy under the button', async () => {
    const { view } = await mount("default");
    await settle(view);
    const picker = all(view.shadowRoot!, "af-wall-picker")[0] as HTMLElement & { updateComplete: Promise<boolean>; frameId: string };
    picker.frameId = "";
    await picker.updateComplete;
    const root = picker.shadowRoot!;
    expect(root.querySelector(".for-line .meta")).toBeNull();
    expect(root.querySelector(".for-line .name")?.textContent).toBe("Choose a frame on the wall, or just an image");
    expect(root.querySelector(".why")?.textContent ?? "").not.toMatch(/choose a frame/i);
  });

  it("nudges the selected frame with the arrow keys and undoes it", async () => {
    const { view, store } = await mount("default");
    const before = store.state.places[0]!.placements[0]!;
    (all(view.shadowRoot!, 'af-icon-button[icon="edit"]')[0] as HTMLElement).click();
    await settle(view);
    const stage = all(view.shadowRoot!, "af-wall-stage")[0] as HTMLElement & { updateComplete: Promise<boolean> };
    stage.dispatchEvent(new CustomEvent("wall-select", { detail: before.device_id, bubbles: true, composed: true }));
    await settle(view);
    const viewport = stage.shadowRoot!.querySelector(".viewport")!;
    const press = (key: string): void => void viewport.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, composed: true }));
    press("ArrowRight");
    await settle(view);
    const moved = (stage as unknown as { placements: { device_id: string; x: number; y: number; rotation: number }[] }).placements.find((p) => p.device_id === before.device_id)!;
    expect(moved.x).toBeGreaterThan(before.x);
    // Turning changes the frame's own orientation setting, not the placement.
    const mounting = store.frame(before.device_id)!.info.mounting;
    press("r");
    await settle(view);
    await vi.waitFor(() => expect(store.frame(before.device_id)!.info.mounting).toBe((mounting + 90) % 360));
    const rotated = (stage as unknown as { placements: { device_id: string; rotation: number }[] }).placements.find((p) => p.device_id === before.device_id)!;
    expect(rotated.rotation).toBe(0);
    const undoButton = all(view.shadowRoot!, 'af-icon-button[icon="undo"]')[0] as HTMLElement;
    expect(undoButton.hasAttribute("disabled")).toBe(false);
    undoButton.click();
    await settle(view);
    await vi.waitFor(() => expect(store.frame(before.device_id)!.info.mounting).toBe(mounting));
  });
});

describe("wall tray and delivery dock (WALL-1, WALL-2)", () => {
  const css = async (): Promise<string> => {
    await import("../src/views/wall/wall-picker");
    const ctor = customElements.get("af-wall-picker") as unknown as { elementStyles: { cssText: string }[] };
    return ctor.elementStyles
      .map((s) => s.cssText)
      .join("\n")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\s+/g, " ");
  };
  const block = (text: string, selector: string): string => /\{([^}]*)\}/.exec(text.slice(text.indexOf(` ${selector} {`)))?.[1] ?? "";

  it("gives the tray the whole row: no width reserved for the dock, the strip keeps at least the tile-max width", async () => {
    const text = await css();
    const tray = block(text, ".tray");
    expect(tray).toContain("grid-template-columns: clamp(var(--af-tile-min), 26%, var(--af-tile-max)) minmax(var(--af-tile-max), 1fr) auto");
    expect(tray).toContain("padding: 0 var(--_inline)");
    expect(text).not.toContain("--wall-dock-reserve");
  });

  it("draws the tray height from size tokens", async () => {
    expect(block(await css(), ".tray")).toContain("height: calc(var(--af-thumb-lg) + var(--af-space-2))");
  });

  it("never clamps the send reason and fades the strip's ends over the edge-fade token", async () => {
    const text = await css();
    expect(block(text, ".why")).not.toMatch(/line-clamp|overflow: hidden/);
    expect(block(text, ".strip")).toContain("var(--af-mask) var(--af-fade-edge), var(--af-mask) calc(100% - var(--af-fade-edge))");
  });

  /** Mount with a dock beside the view (as in the shell) and a layer phase the test can change. */
  async function mountWithDock(size: PanelSize): Promise<{ view: AfViewWall; dock: HTMLElement; phase: ContextProvider<typeof layerPhaseContext>; host: HTMLElement }> {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "default" }));
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    new ContextProvider(host, { context: sizeContext, initialValue: size });
    const phase = new ContextProvider(host, { context: layerPhaseContext, initialValue: "active" as LayerPhase });
    const dock = document.createElement("af-dock");
    const view = document.createElement("af-view-wall") as AfViewWall;
    view.route = { section: "wall", params: [], path: "/wall", query: {} };
    host.append(view);
    document.body.append(dock, host);
    hosts.push(host, dock);
    await settle(view);
    return { view, dock, phase, host };
  }
  const lift = (dock: HTMLElement): string => dock.style.getPropertyValue("--af-selbar-lift");

  it.each(["wide", "medium"] as const)("lifts the dock 16 px above the 104 px tray on %s", async (size) => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.localName === "af-wall-picker" ? 104 : 0;
    });
    const { view, dock } = await mountWithDock(size);
    await settle(view);
    expect(lift(dock)).toBe("96px");
    vi.restoreAllMocks();
  });

  it("lifts the dock once the tray has its height, though the view itself does not update again", async () => {
    let trayHeight = 0;
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.localName === "af-wall-picker" ? trayHeight : 0;
    });
    const { view, dock } = await mountWithDock("wide");
    await settle(view);
    expect(lift(dock), "the tray is still empty").toBe("");
    const picker = view.shadowRoot!.querySelector("af-wall-picker")!;
    const watcher = FakeResizeObserver.all.find((o) => o.targets.includes(picker));
    expect(watcher, "the tray is watched").toBeDefined();
    trayHeight = 104;
    watcher!.callback();
    expect(lift(dock)).toBe("96px");
    vi.restoreAllMocks();
  });

  it("keeps the dock at the bottom on narrow, where there is no tray", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(104);
    const { view, dock } = await mountWithDock("narrow");
    await settle(view);
    expect(lift(dock)).toBe("");
    vi.restoreAllMocks();
  });

  it("drops the lift while editing (the tray folds away) and restores it after", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.localName === "af-wall-picker" ? 104 : 0;
    });
    const { view, dock } = await mountWithDock("wide");
    await settle(view);
    const edit = all(view.shadowRoot!, 'af-icon-button[icon="edit"]')[0] as HTMLElement;
    edit.click();
    await settle(view);
    expect(lift(dock)).toBe("");
    edit.click();
    await settle(view);
    await vi.waitFor(() => expect(lift(dock)).toBe("96px"));
    vi.restoreAllMocks();
  });

  it("drops the lift during the presentation", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.localName === "af-wall-picker" ? 104 : 0;
    });
    const { view, dock } = await mountWithDock("wide");
    await settle(view);
    (all(view.shadowRoot!, 'af-icon-button[icon="fullscreen"]')[0] as HTMLElement).click();
    await settle(view);
    expect(lift(dock)).toBe("");
    vi.restoreAllMocks();
  });

  it("gives the dock back when the page leaves the screen and when it disconnects", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.localName === "af-wall-picker" ? 104 : 0;
    });
    const { view, dock, phase, host } = await mountWithDock("wide");
    await settle(view);
    expect(lift(dock)).toBe("96px");
    phase.setValue("outgoing");
    await settle(view);
    expect(lift(dock)).toBe("");
    phase.setValue("active");
    await settle(view);
    expect(lift(dock)).toBe("96px");
    host.remove();
    expect(lift(dock)).toBe("");
    vi.restoreAllMocks();
  });
});

describe("the stage keeps clear of the floating dock bar (WALL-1, WALL-2)", () => {
  /** Mount with a dock whose collapsed bar is `bar` px tall (0: no deliveries, no bar). */
  async function mountWithBar(size: PanelSize, bar: number): Promise<AfViewWall> {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "default" }));
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    new ContextProvider(host, { context: sizeContext, initialValue: size });
    // an undefined af-dock with just the collapsed bar stands in for the shell's dock
    const dock = document.createElement("af-dock");
    const summary = document.createElement("div");
    summary.className = "summary";
    summary.getBoundingClientRect = () => ({ x: 600, y: 600, left: 600, top: 600, right: 940, bottom: 600 + bar, width: bar ? 340 : 0, height: bar, toJSON: () => ({}) }) as DOMRect;
    dock.attachShadow({ mode: "open" }).append(summary);
    document.body.append(dock);
    hosts.push(dock);
    const view = document.createElement("af-view-wall") as AfViewWall;
    view.route = { section: "wall", params: [], path: "/wall", query: {} };
    host.append(view);
    document.body.append(host);
    hosts.push(host);
    await settle(view);
    await settle(view);
    return view;
  }
  const reserve = (view: AfViewWall): string => view.shadowRoot!.querySelector<HTMLElement>(".stage-area")!.getAttribute("style") ?? "";
  afterEach(() => vi.restoreAllMocks());

  it.each(["wide", "medium"] as const)("ends the stage above the 48 px bar in view mode on %s", async (size) => {
    const view = await mountWithBar(size, 48);
    // 48 px bar, 24 px inset (or the 16 px float above the tray) and a 16 px gap
    expect(reserve(view)).toBe("padding-bottom:max(var(--af-space-6), 88px)");
  });

  it("keeps the same room while editing, where the bar sits at the bottom", async () => {
    const view = await mountWithBar("wide", 48);
    (all(view.shadowRoot!, 'af-icon-button[icon="edit"]')[0] as HTMLElement).click();
    await settle(view);
    expect(reserve(view)).toBe("padding-bottom:max(var(--af-space-6), 88px)");
  });

  it("keeps the same strip free before the first delivery, so the stage never jumps when the dock appears", async () => {
    const view = await mountWithBar("wide", 0);
    expect(reserve(view)).toBe("padding-bottom:max(var(--af-space-6), calc(var(--af-space-12) + 40px))");
  });

  it("reserves nothing on narrow, where the stage flows and the dock sits under the page", async () => {
    const view = await mountWithBar("narrow", 48);
    expect(reserve(view)).toBe("");
  });
});

describe("narrow place switch slides the stage strip (WALL-4)", () => {
  interface Call {
    el: Element;
    keyframes: Keyframe[];
    options: KeyframeAnimationOptions;
  }
  let calls: Call[] = [];
  let reduced = false;

  async function mountNarrow(): Promise<{ view: AfViewWall; store: Store; go: (index: number) => Promise<void> }> {
    calls = [];
    HTMLElement.prototype.animate = function (this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
      calls.push({ el: this, keyframes, options });
      return { finished: Promise.resolve(), cancel() {}, playState: "finished" } as unknown as Animation;
    } as unknown as typeof HTMLElement.prototype.animate;
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduced && q.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
    const { view, store } = await mount("default", "narrow");
    await settle(view);
    const places = [...store.state.places].sort((a, b) => a.order - b.order);
    const go = async (index: number): Promise<void> => {
      const id = places[index]!.id;
      view.route = { section: "wall", params: [id], path: `/wall/${id}`, query: {} };
      await settle(view);
      await vi.waitFor(() => expect((view as unknown as { ghost: unknown }).ghost).toBeNull(), { timeout: 2000 });
      await settle(view);
    };
    return { view, store, go };
  }
  const slides = (tag: string): Call[] => calls.filter((c) => (c.el as HTMLElement).localName === "af-wall-stage" && ((c.el as HTMLElement).classList.contains("ghost") ? "ghost" : "live") === tag);

  afterEach(() => {
    reduced = false;
    vi.unstubAllGlobals();
  });

  it.each([
    ["forward", 1, -1],
    ["back", 0, 1],
  ] as const)("a tab tap %s moves old and new place as one strip over --af-dur-base, without opacity", async (_label, target, sign) => {
    const { view, go } = await mountNarrow();
    if (target === 0) await go(1);
    calls = [];
    await go(target);
    const ghost = slides("ghost").at(-1)!;
    const live = slides("live").at(-1)!;
    expect(ghost, "the old place slides out").toBeDefined();
    expect(live, "the new place slides in").toBeDefined();
    const w = (view.shadowRoot!.querySelector(".swap") as HTMLElement).clientWidth || 1;
    expect(ghost.keyframes).toEqual([{ transform: "translateX(0px)" }, { transform: `translateX(${sign * w}px)` }]);
    expect(live.keyframes).toEqual([{ transform: `translateX(${-sign * w}px)` }, { transform: "none" }]);
    for (const c of [ghost, live]) {
      expect(c.options.duration).toBe(200);
      expect(c.options.fill).toBe("backwards");
      expect(c.keyframes.some((k) => "opacity" in k)).toBe(false);
    }
    expect(view.shadowRoot!.querySelector("af-wall-stage.ghost")).toBeNull();
  });

  it("the still old place mirrors the live narrow stage (cropped, 4 : 3, no labels)", async () => {
    const { go } = await mountNarrow();
    await go(1);
    const ghost = slides("ghost").at(-1)!.el as unknown as { crop: boolean; aspect: number; labels: boolean };
    expect([ghost.crop, ghost.aspect, ghost.labels]).toEqual([true, 4 / 3, false]);
  });

  it("the still old place keeps the wall scale the user set, so no frame changes size during the switch", async () => {
    const { store, go } = await mountNarrow();
    const places = [...store.state.places].sort((a, b) => a.order - b.order);
    store.state = { ...store.state, places: store.state.places.map((p) => (p.id === places[0]!.id ? { ...p, wall_width_mm: 2345, wall_width_set: true } : p)) };
    await go(1);
    const ghost = slides("ghost").at(-1)!.el as unknown as { wallMm: number | null };
    expect(ghost.wallMm).toBe(2345);
  });

  it("a released swipe carries on from the finger over --af-dur-slow", async () => {
    const { view, store } = await mountNarrow();
    const places = [...store.state.places].sort((a, b) => a.order - b.order);
    (view as unknown as { pendingSlide: unknown }).pendingSlide = { dir: 1, dx: -60 };
    calls = [];
    view.route = { section: "wall", params: [places[1]!.id], path: "/wall", query: {} };
    await settle(view);
    await vi.waitFor(() => expect(slides("live").length).toBeGreaterThan(0));
    const w = (view.shadowRoot!.querySelector(".swap") as HTMLElement).clientWidth || 1;
    expect(slides("ghost").at(-1)!.keyframes[0]).toEqual({ transform: "translateX(-60px)" });
    expect(slides("live").at(-1)!.keyframes[0]).toEqual({ transform: `translateX(${-60 + w}px)` });
    expect(slides("live").at(-1)!.options.duration).toBe(280);
  });

  it("cuts without any slide under reduced motion", async () => {
    reduced = true;
    const { view, go } = await mountNarrow();
    calls = [];
    await go(1);
    expect(slides("ghost")).toHaveLength(0);
    expect(slides("live")).toHaveLength(0);
    expect(view.shadowRoot!.querySelector("af-wall-stage.ghost")).toBeNull();
  });

  const cardIds = (root: ParentNode): string[] => [...root.querySelectorAll(".row .card af-frame-label")].map((el) => el.getAttribute("device-id") ?? "");
  const listFades = (): Call[] => calls.filter((c) => (c.el as HTMLElement).localName === "section" && (c.el as HTMLElement).classList.contains("frames-here"));

  it.each([
    ["forward with frames on both sides", 0, 1, ["AA0000000003", "AA0000000002"], ["AA0000000001"]],
    ["back with frames on both sides", 1, 0, ["AA0000000001"], ["AA0000000003", "AA0000000002"]],
  ] as const)("cross-fades the list under the stage on a switch %s: out 100 ms with the old frames, in 140 ms with the new", async (_label, from, to, before, after) => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.localName === "section" ? 248 : 0;
    });
    const { view, go } = await mountNarrow();
    if (from !== 0) await go(from);
    const seen: { opacity: unknown; cards: string[]; minHeight: string; inert: boolean; stageMoving: boolean }[] = [];
    const base = HTMLElement.prototype.animate;
    HTMLElement.prototype.animate = function (this: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
      if (this.localName === "section") {
        const stageMoving = calls.some((c) => (c.el as HTMLElement).localName === "af-wall-stage");
        seen.push({ opacity: keyframes[0]?.opacity, cards: cardIds(this), minHeight: this.style.minHeight, inert: this.inert, stageMoving });
      }
      return base.call(this, keyframes, options);
    } as typeof HTMLElement.prototype.animate;
    calls = [];
    await go(to);
    const fades = listFades();
    expect(fades.map((c) => c.keyframes)).toEqual([
      [{ opacity: 1 }, { opacity: 0 }],
      [{ opacity: 0 }, { opacity: 1 }],
    ]);
    expect(fades.map((c) => c.options.duration)).toEqual([100, 140]);
    // the list fade starts before the new place renders, ahead of the stage slide
    expect(seen[0]?.stageMoving).toBe(false);
    expect(seen[0]).toMatchObject({ opacity: 1, cards: before, minHeight: "248px", inert: true });
    expect(seen[1]).toMatchObject({ opacity: 0, cards: after, minHeight: "248px", inert: false });
    const section = view.shadowRoot!.querySelector<HTMLElement>("section.frames-here")!;
    expect(cardIds(section)).toEqual(after);
    expect(section.style.minHeight, "the held height is given back").toBe("");
    HTMLElement.prototype.animate = base;
    vi.restoreAllMocks();
  });

  it("fades the list out and away when the new place has no frames, and in again when it gets one back", async () => {
    const { view, store } = await mountNarrow();
    await store.actions.createPlace("Flur", store.state.backgrounds[0]!.id);
    await settle(view);
    const show = async (id: string): Promise<void> => {
      view.route = { section: "wall", params: [id], path: `/wall/${id}`, query: {} };
      await settle(view);
      await vi.waitFor(() => expect((view as unknown as { ghost: unknown }).ghost).toBeNull(), { timeout: 2000 });
      await settle(view);
    };
    const empty = store.state.places.find((p) => p.placements.length === 0)!;
    calls = [];
    await show(empty.id);
    expect(listFades().map((c) => c.keyframes)).toEqual([[{ opacity: 1 }, { opacity: 0 }]]);
    expect(view.shadowRoot!.querySelector("section.frames-here")).toBeNull();
    calls = [];
    await show("place-wohnzimmer");
    expect(listFades().map((c) => c.keyframes)).toEqual([[{ opacity: 0 }, { opacity: 1 }]]);
    expect(cardIds(view.shadowRoot!.querySelector("section.frames-here")!)).toEqual(["AA0000000003", "AA0000000002"]);
  });

  it("renders the new place into the live stage only where the slide starts it, never under the old place", async () => {
    const { view, go } = await mountNarrow();
    const stage = view.shadowRoot!.querySelector<HTMLElement & { placements: { device_id: string }[]; update: (c: Map<string, unknown>) => void }>("af-wall-stage:not(.ghost)")!;
    const renders: { ids: string[]; transform: string; ghost: boolean }[] = [];
    const update = stage.update.bind(stage);
    stage.update = (changed) => {
      if (changed.has("placements")) renders.push({ ids: stage.placements.map((p) => p.device_id), transform: stage.style.transform, ghost: !!view.shadowRoot!.querySelector("af-wall-stage.ghost") });
      update(changed);
    };
    calls = [];
    await go(1);
    expect(renders[0]).toEqual({ ids: ["AA0000000001"], transform: "translateX(1px)", ghost: true });
    expect(stage.style.transform, "the slide takes over the offset").toBe("");
    expect(slides("live").at(-1)!.keyframes[0]).toEqual({ transform: "translateX(1px)" });
  });

  it("keeps the list as it is under reduced motion: no fade, the new frames at once", async () => {
    reduced = true;
    const { view, go } = await mountNarrow();
    calls = [];
    await go(1);
    expect(listFades()).toHaveLength(0);
    expect(cardIds(view.shadowRoot!.querySelector("section.frames-here")!)).toEqual(["AA0000000001"]);
  });

  it("keys the frame row by frame, so a card never cross-fades another frame's picture", async () => {
    const { view, go } = await mountNarrow();
    const before = [...view.shadowRoot!.querySelectorAll(".row .card af-frame")];
    await go(1);
    const after = [...view.shadowRoot!.querySelectorAll(".row .card af-frame")];
    expect(after.length).toBeGreaterThan(0);
    expect(after.some((el) => before.includes(el))).toBe(false);
  });
});

describe("a leaving wall page renders nothing new", () => {
  async function mountPhased(size: PanelSize): Promise<{ view: AfViewWall; phase: ContextProvider<typeof layerPhaseContext>; store: Store }> {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "default" }));
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    new ContextProvider(host, { context: sizeContext, initialValue: size });
    const phase = new ContextProvider(host, { context: layerPhaseContext, initialValue: "active" as LayerPhase });
    const view = document.createElement("af-view-wall") as AfViewWall;
    view.route = { section: "wall", params: [], path: "/wall", query: {} };
    host.append(view);
    document.body.append(host);
    hosts.push(host);
    await settle(view);
    await settle(view);
    return { view, phase, store };
  }
  const counted = (view: AfViewWall): { wall: () => number; tabs: () => number } => {
    const tabs = view.shadowRoot!.querySelector("af-wall-tabs") as unknown as { updated: (c: unknown) => void };
    let w = 0;
    let n = 0;
    const render = (view as unknown as { render: () => unknown }).render.bind(view);
    (view as unknown as { render: () => unknown }).render = () => {
      w += 1;
      return render();
    };
    const updated = tabs.updated.bind(tabs);
    tabs.updated = (c) => {
      n += 1;
      updated(c);
    };
    return { wall: () => w, tabs: () => n };
  };

  it.each([
    ["wide", "outgoing"],
    ["wide", "hidden"],
    ["narrow", "outgoing"],
    ["narrow", "hidden"],
  ] as const)("on %s skips the render, the fit and the place rule when the phase turns %s", async (size, to) => {
    const { view, phase } = await mountPhased(size);
    const count = counted(view);
    const fit = vi.spyOn(view as unknown as { fit: (m: Element) => void }, "fit");
    phase.setValue(to);
    await settle(view);
    expect(count.wall()).toBe(0);
    expect(count.tabs()).toBe(0);
    expect(fit).not.toHaveBeenCalled();
  });

  it("skips a store tick while it leaves, and renders the current state when it comes back", async () => {
    const { view, phase, store } = await mountPhased("wide");
    const count = counted(view);
    phase.setValue("outgoing");
    await settle(view);
    await store.actions.updatePlace("place-wohnzimmer", { name: "Stube" });
    view.requestUpdate();
    await settle(view);
    expect(count.wall()).toBe(0);
    phase.setValue("active");
    await settle(view);
    expect(count.wall()).toBeGreaterThan(0);
    const tabs = view.shadowRoot!.querySelector("af-wall-tabs") as unknown as { tabs: { label: string }[] };
    expect(tabs.tabs.map((x) => x.label)).toContain("Stube");
  });

  it.each(["preparing", "incoming", "active"] as const)("renders on the phase change to %s", async (to) => {
    const { view, phase } = await mountPhased("wide");
    phase.setValue("hidden");
    await settle(view);
    const count = counted(view);
    phase.setValue(to);
    await settle(view);
    expect(count.wall()).toBeGreaterThan(0);
  });

  it("still renders a change of its own while it leaves (the selection it drops closes the frame sheet)", async () => {
    const { view, phase } = await mountPhased("wide");
    (view as unknown as { selectedId: string }).selectedId = "AA0000000003";
    await settle(view);
    expect(view.shadowRoot!.querySelector("af-sheet[open]")).not.toBeNull();
    const count = counted(view);
    phase.setValue("outgoing");
    await settle(view);
    expect(count.wall()).toBe(1);
    expect(view.shadowRoot!.querySelector("af-sheet[open]")).toBeNull();
  });
});
