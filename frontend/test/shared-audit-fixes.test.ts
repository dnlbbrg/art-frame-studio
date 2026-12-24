// @vitest-environment happy-dom
/** Shared components: a cancelled drag, a sheet removed while open, rows and lines that keep their words, touch targets. */
import { ContextProvider } from "@lit/context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AfFilterSelect } from "../src/components/af-filter-select";
import { AfFrameLabel } from "../src/components/af-frame-label";
import { AfMenu } from "../src/components/af-menu";
import { menuStyles } from "../src/components/af-menu-styles";
import { AfSheet } from "../src/components/af-sheet";
import "../src/components/af-fields";
import type { AfField } from "../src/components/af-fields";
import type { AfToastHost } from "../src/components/af-toast";
import "../src/components/af-toast";
import { layersMoved, topLayers } from "../src/components/top-layer";
import { DOCK_EVENT, MODAL_EVENT, sizeContext, type PanelSize } from "../src/data/layout";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";

// no animation engine: sheets open and close at once, as under the motion helpers' fallback
(HTMLElement.prototype as { animate?: unknown }).animate = undefined;

beforeEach(() => setLanguage("de"));
afterEach(() => {
  vi.restoreAllMocks();
  topLayers.clear();
  document.body.replaceChildren();
});

const later = (): Promise<void> => new Promise((r) => setTimeout(r, 30));

const cssOf = (styles: unknown): string =>
  ([styles] as unknown[])
    .flat(Infinity)
    .map((s) => (s as { cssText?: string }).cssText ?? "")
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");
const coarse = (styles: unknown): string => [...cssOf(styles).matchAll(/@media \(pointer: coarse\) \{((?:[^{}]*\{[^{}]*\})*) ?\}/g)].map((m) => m[1]).join(" ");

async function openSheet(size: PanelSize, root: ParentNode & Node = document.body): Promise<AfSheet> {
  const host = document.createElement("div");
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  const sheet = new AfSheet();
  host.append(sheet);
  root.append(host);
  sheet.open = true;
  await sheet.updateComplete;
  await later();
  await later();
  return sheet;
}

describe("a bottom sheet drag the system takes away", () => {
  it.each([
    ["pointerup", 1],
    ["pointercancel", 0],
  ])("ending in %s closes it %i times", async (end, closes) => {
    const sheet = await openSheet("narrow");
    const panel = sheet.shadowRoot!.querySelector<HTMLElement>(".panel")!;
    Object.defineProperty(panel, "offsetHeight", { value: 400 });
    const grip = sheet.shadowRoot!.querySelector<HTMLElement>(".grip")!;
    grip.setPointerCapture = () => undefined;
    const close = vi.fn();
    sheet.addEventListener("af-close", close);
    const send = (type: string, clientY: number) => grip.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientY }));
    send("pointerdown", 100);
    send("pointermove", 400);
    send(end, 400);
    await later();
    expect(close).toHaveBeenCalledTimes(closes);
    if (!closes) expect(panel.style.transform).toBe("");
  });
});

describe("a sheet removed while it is open", () => {
  it.each([
    ["narrow", MODAL_EVENT, [1, -1]],
    ["wide", DOCK_EVENT, [444, 0]],
  ] as const)("still takes its %s room back from the shell", async (size, name, told) => {
    const shell = document.createElement("div");
    const root = shell.attachShadow({ mode: "open" });
    const page = document.createElement("div");
    root.append(page);
    document.body.append(shell);
    const heard: number[] = [];
    shell.addEventListener(name, (e) => heard.push((e as CustomEvent<number>).detail));
    await openSheet(size, page);
    page.replaceChildren();
    expect(heard).toEqual(told);
  });
});

describe("a toast beside a sheet that moves", () => {
  it("measures the footer again once the sheet is at rest or gone", async () => {
    const proto = HTMLElement.prototype as unknown as { showPopover?: () => void; hidePopover?: () => void };
    const had = [proto.showPopover, proto.hidePopover];
    proto.showPopover = proto.hidePopover = () => undefined;
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
      return selector === ":popover-open" ? false : matches.call(this, selector);
    });
    // the footer is still below the screen while the sheet slides in
    let footTop = 900;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.localName === "af-toast-host") return new DOMRect(0, 700, 1280, 60);
      if (this.localName === "footer") return new DOMRect(360, footTop, 560, 70);
      if (this.classList.contains("toast")) return new DOMRect(440, 700, 400, 60);
      return new DOMRect(0, 0, 1280, 800);
    });
    try {
      const sheet = document.createElement("div");
      sheet.toggleAttribute("open", true);
      const layer = document.createElement("div");
      layer.append(document.createElement("footer"));
      sheet.attachShadow({ mode: "open" }).append(layer);
      document.body.append(sheet);
      topLayers.add(layer);
      const store = new Store();
      const host = document.createElement("div");
      new ContextProvider(host, { context: storeContext, initialValue: store });
      document.body.append(host);
      const toasts = document.createElement("af-toast-host") as AfToastHost;
      host.append(toasts);
      store.toast("Nicht gesendet", { tone: "red" });
      await toasts.updateComplete;
      await later();
      const foot = () => toasts.style.getPropertyValue("--_foot");
      expect(foot()).toBe("");
      footTop = 680;
      layersMoved();
      await later();
      expect(foot()).toBe("88px");
      footTop = 690;
      window.dispatchEvent(new Event("resize"));
      await later();
      expect(foot()).toBe("78px");
      topLayers.delete(layer);
      layersMoved();
      await later();
      expect(foot()).toBe("");
    } finally {
      [proto.showPopover, proto.hidePopover] = had;
    }
  });

  it("is told when the sheet changes its form: the size class arrives after the resize", async () => {
    const host = document.createElement("div");
    const size = new ContextProvider(host, { context: sizeContext, initialValue: "narrow" });
    const sheet = new AfSheet();
    host.append(sheet);
    document.body.append(host);
    sheet.open = true;
    await sheet.updateComplete;
    await later();
    await later();
    const moved = vi.fn();
    window.addEventListener("af-top-layer-moved", moved);
    try {
      size.setValue("medium");
      await sheet.updateComplete;
      expect(moved).toHaveBeenCalled();
    } finally {
      window.removeEventListener("af-top-layer-moved", moved);
    }
  });

  it("is told by the sheet: at rest after its entrance and when it is removed", async () => {
    const moved = vi.fn();
    window.addEventListener("af-top-layer-moved", moved);
    try {
      const sheet = await openSheet("narrow");
      expect(moved).toHaveBeenCalled();
      moved.mockClear();
      sheet.remove();
      expect(moved).toHaveBeenCalled();
    } finally {
      window.removeEventListener("af-top-layer-moved", moved);
    }
  });
});

describe("a number stepper left empty", () => {
  async function mount(): Promise<{ field: AfField; input: HTMLInputElement; told: string[]; type: (v: string) => void }> {
    const field = document.createElement("af-field");
    Object.assign(field, { type: "number", stepper: true, variant: "value", value: "5000", min: 1000, max: 9500, step: 500 });
    document.body.append(field);
    await field.updateComplete;
    const input = field.shadowRoot!.querySelector("input")!;
    const told: string[] = [];
    field.addEventListener("af-input", (e) => told.push((e as CustomEvent<string>).detail));
    const type = (v: string): void => {
      input.value = v;
      input.dispatchEvent(new Event("input"));
    };
    // typed, then deleted figure by figure, as a keyboard does it
    for (const v of ["8000", "800", "80", "8", ""]) {
      type(v);
      await field.updateComplete;
    }
    return { field, input, told, type };
  }

  it("shows the last figure inside its bounds again and tells no one, so no host saves it", async () => {
    const { field, input, told } = await mount();
    input.dispatchEvent(new Event("change"));
    expect([field.value, input.value, told.at(-1)]).toEqual(["8000", "8000", ""]);
  });

  it("steps from that figure, not from a half deleted one", async () => {
    const { field, told } = await mount();
    field.shadowRoot!.querySelector<HTMLElement>('af-icon-button[icon="plus"]')!.click();
    expect(told.at(-1)).toBe("8500");
  });

  it("stays empty under an error that says why", async () => {
    const { field, input } = await mount();
    field.error = true;
    await field.updateComplete;
    input.dispatchEvent(new Event("change"));
    expect(field.value).toBe("");
  });
});

describe("a held menu row", () => {
  it("keeps room for both of its second lines, so a tap never moves it", async () => {
    const el = new AfMenu();
    el.items = [{ id: "delete", label: "Wand löschen", destructive: true, hold: "short", hint: "Die Rahmen bleiben." }];
    document.body.append(el);
    el.openAt(10, 10);
    await el.updateComplete;
    await el.updateComplete;
    const row = () => el.shadowRoot!.querySelector<HTMLButtonElement>(".item.hold")!;
    const lines = () => [...row().querySelectorAll(".says > .hint")].map((l) => l.textContent);
    expect(lines()).toEqual(["Die Rahmen bleiben.", "Gedrückt halten"]);
    for (const type of ["pointerdown", "pointerup"]) row().dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, button: 0, isPrimary: true }));
    await el.updateComplete;
    expect(lines()).toEqual(["Gedrückt halten", "Die Rahmen bleiben."]);
    expect(row().querySelector(".room")!.getAttribute("aria-hidden")).toBe("true");
    expect(cssOf(menuStyles)).toMatch(/\.says \{ display: grid; \} \.says > \* \{ grid-area: 1 \/ 1; \} \.room \{ visibility: hidden; \}/);
  });
});

describe("the state line of a frame label", () => {
  it("wraps, so the time in it is never cut", () => {
    const rule = /\.state span\.text \{[^}]*\}/.exec(cssOf(AfFrameLabel.styles))![0];
    expect(rule).not.toMatch(/nowrap|ellipsis/);
  });
});

describe("touch targets on a tablet", () => {
  it("menu rows, with or without a second line, are 44 px", () => {
    expect(coarse(menuStyles)).toMatch(/\.item \{ height: var\(--af-target-min\); \} \.item\.hinted \{ min-height: var\(--af-target-min\); \}/);
  });

  it("a filter select reaches 44 px without growing", () => {
    expect(coarse(AfFilterSelect.styles)).toMatch(/\.box::after \{[^}]*height: var\(--af-target-min\)/);
  });
});
