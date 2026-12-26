// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../src/components/af-send-button";
import type { AfSendButton } from "../../src/components/af-send-button";
import "../../src/editor/strings";
import { isShort, mountStudio, studioMarkup } from "../../src/editor/engine";
import { defaultRecipe } from "../../src/editor/recipe";
import { studioTargets } from "../../src/editor/targets";
import { setLanguage } from "../../src/i18n";
import { readFlatCss } from "../support/css-text";

const css = readFlatCss(join(__dirname, "../../src/editor"), "studio.css");
const short = (part: string): string => css.match(new RegExp(`^#app\\[data-size="narrow"\\]\\[data-short\\] ${part} \\{([^}]*)\\}`, "m"))?.[1] ?? "";

describe("short layout rule", () => {
  it("applies to phones whose panel is too short for the full console, and not to the sizes that stay as they were", () => {
    expect(isShort(320, 568)).toBe(true);
    expect(isShort(390, 664)).toBe(true);
    expect(isShort(390, 844)).toBe(false);
    expect(isShort(1440, 900)).toBe(false);
    expect(isShort(390, 0)).toBe(false);
  });

  it("shrinks levels 1 to 3 to 44, 52, 44 and 48 and drops the foot", () => {
    expect(short("\\.foot")).toContain("display: none");
    expect(short("\\.lv1")).toContain("height: var(--af-control-h-lg)");
    expect(short("\\.lv2")).toContain("calc(var(--af-space-12) + var(--af-space-1))");
    /* the head holds a row of 44 px swatches, so it is never lower than they are */
    expect(short("\\.lv3")).toContain("grid-template-rows: var(--af-control-h-lg) var(--af-space-12)");
  });

  it("starts the head with the value on a tiny phone, the tool row above names the tool", () => {
    /* only the name and its help step back: Perspektive keeps its axis choice in that place */
    expect(css).toMatch(/\[data-tiny\] \.lv3 > \.c-hl > \.k, #app\[data-size="narrow"\]\[data-short\]\[data-tiny\] \.lv3 > \.c-hl > af-help \{ display: none; \}/);
    expect(css).toMatch(/\[data-tiny\] \.lv3:has\(> \.c-hl > \.k\) > \.c-vl \{ grid-column: 1 \/ 3; \}/);
    expect(css).not.toMatch(/\[data-tiny\] \.lv3 > \.c-hl \{ display: none/);
  });

  it("fits the tool tiles into the 52 px tool row", () => {
    expect(short("\\.lv2")).toContain("padding-top: 0");
    expect(short("\\.c-items")).toContain("--af-tool-h: calc(var(--af-space-12) + var(--af-space-1))");
    expect(readFileSync("src/components/af-tool-item.ts", "utf8")).toContain("height: var(--af-tool-h, var(--af-row-h))");
  });

  it("flattens the picture tiles so preview and name fit the 48 px control row", () => {
    expect(short("\\.tiles")).toContain("--c-tile-ratio: 3");
    expect(short("\\.tiles \\.tile")).toContain("flex-basis: calc(var(--af-space-16) + var(--af-space-2))");
  });
});

/** The editor mounted for real in happy-dom; the panel is sized by stubbing the layout getters, the resize observer is driven by hand. */
const observers: (() => void)[] = [];
let size = { w: 390, h: 844 };
function mount(w: number, h: number): { root: ShadowRoot; resize: (w: number, h: number) => void } {
  size = { w, h };
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => size.w });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => size.h });
  const host = document.createElement("div");
  document.body.append(host);
  const root = host.attachShadow({ mode: "open" });
  const tpl = document.createElement("template");
  tpl.innerHTML = studioMarkup();
  root.append(tpl.content);
  const { targets, active } = studioTargets([], []);
  mountStudio({
    root,
    id: "i",
    title: "Titel",
    src: "",
    origW: 400,
    origH: 300,
    targets,
    target: active,
    recipe: defaultRecipe(),
    draft: null,
    rev: 0,
    save: async () => 1,
    latest: async () => ({ recipe: defaultRecipe(), rev: 1, by: null }),
    send: async () => undefined,
    close() {},
    discarded() {},
    openFrame() {},
  });
  return {
    root,
    resize: (nw, nh) => {
      size = { w: nw, h: nh };
      observers.at(-1)!();
    },
  };
}

describe("side layout", () => {
  it("widens the chevron door of the split send to the touch target on every touch screen", () => {
    const fit = readFlatCss(join(__dirname, "../../src/editor"), "studio-fit.css");
    expect(fit).toMatch(/@media \(pointer: coarse\) \{\s*#app \.c-send \{ --af-send-door-w: var\(--af-target-min\); \}/);
    expect(readFileSync("src/components/af-send-button.ts", "utf8")).toContain("width: var(--af-send-door-w, var(--af-control-h))");
  });
});

describe("title line", () => {
  it("gives the title a line above the actions on a short upright phone and a tablet, not on a phone held sideways", () => {
    const fit = readFlatCss(join(__dirname, "../../src/editor"), "studio-fit.css");
    const upright = '#app:is([data-size="medium"], [data-size="narrow"][data-short]:not([data-side], [data-tiny]))';
    expect(fit).toContain(`${upright} .tb-m { grid-area: 1 / 1 / 2 / -1; }`);
    expect(fit).toContain(`${upright} :is(.tb-l, .tb-r) { grid-row: 2; }`);
  });
});

describe("short layout wiring", () => {
  beforeEach(() => {
    setLanguage("de");
    observers.length = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        cb: () => void;
        constructor(cb: () => void) {
          this.cb = cb;
        }
        observe(el: Element): void {
          if (el.id === "app") observers.push(this.cb);
        }
        disconnect(): void {}
      },
    );
  });
  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });
  const state = (root: ShadowRoot) => ({
    short: root.querySelector("#app")!.hasAttribute("data-short"),
    foot: root.querySelector("#foot")!.children.length,
    actionsIn: root.querySelector("#actions")!.parentElement!.className,
    compact: root.querySelector<AfSendButton>("#btnSend")!.compact,
  });

  it.each([
    [320, 568],
    [390, 664],
  ])("at %i x %i the foot merges into the top bar and Senden reads Senden", (w, h) => {
    expect(state(mount(w, h).root)).toEqual({ short: true, foot: 0, actionsIn: "tb-r", compact: true });
  });

  it("keeps 390 x 844 on the narrow foot with the full send label", () => {
    expect(state(mount(390, 844).root)).toEqual({ short: false, foot: 1, actionsIn: "foot", compact: false });
  });

  it("follows the panel height when it changes (the Safari bars come and go)", () => {
    const { root, resize } = mount(390, 844);
    resize(390, 664);
    expect(state(root)).toEqual({ short: true, foot: 0, actionsIn: "tb-r", compact: true });
    resize(390, 844);
    expect(state(root)).toEqual({ short: false, foot: 1, actionsIn: "foot", compact: false });
  });
});

describe("af-send-button compact", () => {
  it("shows the bare word and keeps the target in the accessible name, resting and busy", async () => {
    const el = document.createElement("af-send-button") as AfSendButton;
    el.targets = [{ id: "bl", name: "Büro links", orientation: "portrait" }];
    el.compact = true;
    document.body.append(el);
    await el.updateComplete;
    const cell = el.shadowRoot!.querySelectorAll(".cell > span");
    expect([...cell].map((s) => s.textContent!.trim())).toEqual(["Senden", "Sendet"]);
    expect(el.shadowRoot!.querySelector(".split")!.getAttribute("aria-label")).toBe("An Büro links senden");
    el.remove();
  });
});
