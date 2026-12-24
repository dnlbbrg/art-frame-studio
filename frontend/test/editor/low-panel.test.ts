// @vitest-environment happy-dom
/**
 * The editor in little height: a rebuild never takes the field being typed in, lists that scroll say so,
 * and the side column leaves the stage its view plate.
 */
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../src/editor/strings";
import { deepActiveElement } from "../../src/styles/focus";
import { mountRig, settle, stubStudioEnvironment, type Rig } from "../support/editor-rig";
import { readFlatCss } from "../support/css-text";

const css = readFlatCss(join(__dirname, "../../src/editor"), "studio-fit.css");

let size = { w: 1024, h: 700 };
const observers: (() => void)[] = [];

beforeEach(() => {
  stubStudioEnvironment();
  observers.length = 0;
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const resize = (w: number, h: number): void => {
  size = { w, h };
  observers.at(-1)!();
};
const side = (rig: Rig): boolean => rig.$("#app").hasAttribute("data-side");

describe("an on-screen keyboard shrinks a landscape tablet", () => {
  const typeIntoValue = async (): Promise<{ rig: Rig; field: HTMLElement; input: HTMLInputElement }> => {
    size = { w: 1024, h: 700 };
    const rig = await mountRig();
    await settle();
    const field = rig.$("#cVal");
    const input = field.shadowRoot!.querySelector("input")!;
    input.focus();
    expect(deepActiveElement()).toBe(input);
    return { rig, field, input };
  };

  it("keeps the panel as it is while the value field is typed in", async () => {
    const { rig, field, input } = await typeIntoValue();
    resize(1024, 420);
    expect(side(rig)).toBe(false);
    expect(rig.$("#cVal")).toBe(field);
    expect(deepActiveElement()).toBe(input);
  });

  it("arranges the low panel once the field is left and the keyboard had time to leave", async () => {
    const { rig, input } = await typeIntoValue();
    resize(1024, 420);
    vi.useFakeTimers();
    input.blur();
    vi.advanceTimersByTime(100);
    expect(side(rig)).toBe(false);
    vi.advanceTimersByTime(400);
    expect(side(rig)).toBe(true);
  });

  it("changes nothing when the panel is tall again by then", async () => {
    const { rig, input } = await typeIntoValue();
    resize(1024, 420);
    vi.useFakeTimers();
    input.blur();
    resize(1024, 700);
    vi.advanceTimersByTime(500);
    expect(side(rig)).toBe(false);
    expect(rig.$("#app").dataset.size).toBe("wide");
  });
});

describe("a list that scrolls says so", () => {
  const overflow = (content: number, room: number): void => {
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(content);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(room);
  };

  it.each([
    ["the frame list", ".tp-all", (rig: Rig) => rig.d.targetPicker()],
    ["a menu", ".menu", (rig: Rig) => rig.d.moreMenu()],
  ])("%s carries the cue while rows wait below and drops it at its end", async (_name, list, open) => {
    size = { w: 844, h: 390 };
    const rig = await mountRig();
    overflow(234, 157);
    open(rig);
    const el = rig.$(list);
    expect(el.querySelector(":scope > .more-cue")).not.toBeNull();
    expect(el.classList.contains("more")).toBe(true);
    el.scrollTop = 77;
    el.dispatchEvent(new Event("scroll"));
    expect(el.classList.contains("more")).toBe(false);
  });

  it("says nothing on a list that fits", async () => {
    const rig = await mountRig();
    overflow(157, 157);
    rig.d.targetPicker();
    expect(rig.$(".tp-all").classList.contains("more")).toBe(false);
  });

  it("draws the cue over the lower edge and keeps a menu inside a low panel", () => {
    expect(css).toMatch(/\.more > \.more-cue \{[^}]*position: sticky; bottom: 0;/);
    expect(css).toMatch(/\.menu \{ max-height: calc\(100% - 2 \* var\(--af-space-2\)\); overflow-y: auto;/);
  });
});

describe("a low panel's layout", () => {
  it("never squeezes the stage below the view plate, the column gives up the room", () => {
    expect(css).toContain("grid-template-columns: minmax(calc(4 * var(--af-space-16) + var(--af-space-2)), 1fr) minmax(0, calc(var(--af-popover-max) + var(--af-space-16)));");
    expect(css).toMatch(/@container side \(width < 640px\) \{/);
  });

  it("keeps a short phone's ruler inside its row, off the value's menu button above it", () => {
    expect(css).toMatch(/\[data-short\] \.lv3 \{ --c-ctl-h: var\(--af-space-12\); \}/);
    expect(css).toMatch(/\[data-short\] \.c-ctl \.dial \{ height: var\(--af-space-12\); \}/);
  });
});
