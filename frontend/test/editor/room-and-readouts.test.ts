// @vitest-environment happy-dom
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../src/editor/strings";
import { isSide } from "../../src/editor/engine";
import { deepActiveElement } from "../../src/styles/focus";
import { mountRig, settle, stubStudioEnvironment, type Rig } from "../support/editor-rig";
import { readFlatCss } from "../support/css-text";

const css = readFlatCss(join(__dirname, "../../src/editor"), "studio-fit.css");

/** The panel's size as the layout getters report it, and the observers that hear about a change. */
let size = { w: 1000, h: 700 };
let observers: (() => void)[] = [];
beforeEach(() => {
  stubStudioEnvironment();
  size = { w: 1000, h: 700 };
  observers = [];
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => size.w });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => size.h });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly cb: () => void) {}
      observe(el: Element): void {
        if (el.id === "app") observers.push(this.cb);
      }
      disconnect(): void {}
    },
  );
});
afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const menuRow = (rig: Rig, text: string): HTMLElement | undefined => [...rig.root.querySelectorAll<HTMLElement>(".menu af-list-item")].find((r) => r.textContent!.includes(text));

describe("zoom field and its menu", () => {
  it("shows the level chosen from the menu while the focus is back on the menu button", async () => {
    const rig = await mountRig({ natural: [400, 300], orig: [1600, 1200] });
    rig.d.setTool("crop");
    rig.d.setItem("zoom");
    const field = rig.$("#zoomFig") as HTMLElement & { value: string; updateComplete: Promise<unknown> };
    await field.updateComplete;
    // in a browser :focus-within holds for a host whose shadow tree has the focus, happy-dom does not follow it there
    const matches = field.matches.bind(field);
    field.matches = (q: string) => (q === ":focus-within" ? field.shadowRoot!.activeElement !== null : matches(q));
    const chevron = field.shadowRoot!.querySelector<HTMLButtonElement>("button.menu")!;
    chevron.focus();
    chevron.click();
    menuRow(rig, "200")!.dispatchEvent(new CustomEvent("af-activate"));
    await settle();
    expect(deepActiveElement()).toBe(chevron);
    expect(field.value).toBe("200");
  });
});

describe("frame list", () => {
  it("scrolls between its heading and its foot and never outgrows the editor", () => {
    expect(css).toMatch(/\.tpick \{ display: flex; flex-direction: column; max-height: calc\(100% - var\(--af-space-4\)\); \}/);
    expect(css).toMatch(/\.tpick \.tp-all \{[^}]*min-height: 0; overflow-y: auto;/);
    expect(css).toMatch(/\.tpick :is\(\.tp-h, \.tp-foot\) \{ flex: none;/);
  });

  it("takes the focus into its first row once that row has drawn", async () => {
    const rig = await mountRig();
    rig.d.targetPicker();
    await settle();
    expect(deepActiveElement()?.getRootNode()).toBe(rig.root.querySelector(".tp-row")!.shadowRoot);
  });
});

describe("side layout", () => {
  it("is a phone held sideways, not an upright phone, a tablet or a desktop", () => {
    expect([isSide(844, 390), isSide(667, 375), isSide(932, 430)]).toEqual([true, true, true]);
    expect([isSide(390, 844), isSide(320, 400), isSide(1024, 600), isSide(844, 0), isSide(480, 320)]).toEqual([false, false, false, false, false]);
    expect([isSide(568, 320), isSide(600, 360)]).toEqual([true, true]);
  });

  const state = (rig: Rig) => {
    const app = rig.$("#app");
    return { size: app.dataset.size, short: app.hasAttribute("data-short"), side: app.hasAttribute("data-side") };
  };

  it("wears the short narrow chrome on its side and drops it again upright", async () => {
    size = { w: 844, h: 390 };
    const rig = await mountRig();
    expect(state(rig)).toEqual({ size: "narrow", short: true, side: true });
    expect(rig.$("#actions").parentElement!.className).toBe("tb-r");
    size = { w: 390, h: 844 };
    observers.at(-1)!();
    expect(state(rig)).toEqual({ size: "narrow", short: false, side: false });
    size = { w: 932, h: 430 };
    observers.at(-1)!();
    expect(state(rig)).toEqual({ size: "narrow", short: true, side: true });
  });

  it("follows a rotation between a short upright phone and its side, where nothing else changes", async () => {
    size = { w: 375, h: 600 };
    const rig = await mountRig();
    expect(state(rig)).toEqual({ size: "narrow", short: true, side: false });
    size = { w: 667, h: 375 };
    observers.at(-1)!();
    expect(state(rig)).toEqual({ size: "narrow", short: true, side: true });
    size = { w: 375, h: 600 };
    observers.at(-1)!();
    expect(state(rig)).toEqual({ size: "narrow", short: true, side: false });
  });

  it("puts the console beside the stage under one top bar", () => {
    expect(css).toMatch(/#app\[data-side\] \{ grid-template-columns: minmax\(calc\(4 \* var\(--af-space-16\)[^;]*; grid-template-rows: auto minmax\(0, 1fr\); \}/);
    expect(css).toMatch(/#app\[data-side\] \.topbar \{ grid-column: 1 \/ -1; \}/);
    expect(css).toMatch(/#app\[data-side\] \.console \{ grid-area: 2 \/ 2;/);
    expect(css).toMatch(/#app\[data-side\]\.clean, #app\[data-side\]\.no-img \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  });
});

describe("help link in a crowded bar", () => {
  it("moves into the more menu once the mark has left the bar", async () => {
    const rig = await mountRig();
    rig.$("#btnMore").click();
    expect(menuRow(rig, "Anleitung")).toBeUndefined();
    rig.$("#btnMore").click();
    rig.$(".c-title af-help").style.display = "none"; // what studio-fit.css does on a tablet and a short phone
    rig.$("#btnMore").click();
    expect(menuRow(rig, "Anleitung")).toBeDefined();
  });

  it("leaves the bar of a tablet and of a short phone", () => {
    expect(css).toContain('#app:is([data-size="medium"], [data-size="narrow"][data-short]) .c-title af-help { display: none; }');
  });
});
