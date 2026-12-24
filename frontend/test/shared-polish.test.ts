// @vitest-environment happy-dom
/**
 * Small faults of the shared components: a cut action label, a doubled ellipsis, a stepper counting from nothing,
 * marks beside the middle of a paragraph, a toast over a dialog's buttons and focus lost around the dock.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/components/af-dock";
import "../src/components/af-fields";
import type { AfField } from "../src/components/af-fields";
import "../src/components/af-send-button";
import type { AfSendButton } from "../src/components/af-send-button";
import { AfHoldButton } from "../src/components/af-hold-button";
import { menuStyles } from "../src/components/af-menu-styles";
import { AfToast, type AfToastHost } from "../src/components/af-toast";
import { topLayers } from "../src/components/top-layer";
import { Store, storeContext } from "../src/data/store";
import "../src/views/mobile/m-actions";
import type { AfMActions } from "../src/views/mobile/m-actions";
import { setLanguage } from "../src/i18n";
import { render } from "lit";
import { scaleControl } from "../src/views/wall/wall-scale";
import { ContextProvider } from "@lit/context";
import { delivery, mount as mountDock } from "./dock-support";

afterEach(() => {
  document.body.replaceChildren();
  topLayers.clear();
  vi.restoreAllMocks();
  setLanguage("de");
});

const later = (): Promise<void> => new Promise((ok) => setTimeout(ok, 0));
const css = (styles: unknown): string =>
  [styles]
    .flat(3)
    .map((s) => (s as { cssText?: string }).cssText ?? "")
    .join("\n")
    .replace(/\s+/g, " ");

describe("action sheet rows", () => {
  it("wrap a long label instead of cutting it", async () => {
    const el = document.createElement("af-m-actions") as AfMActions;
    el.items = [{ id: "a", label: "Eine sehr lange Bezeichnung, die auf 320 px nicht in eine Zeile passt" }];
    document.body.append(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("af-list-item")!.hasAttribute("wrap")).toBe(true);
  });

  it("wrap the label of a held action too", async () => {
    const el = document.createElement("af-m-actions") as AfMActions;
    el.items = [{ id: "d", label: "Diese Wand mit allen Plätzen und Fotos löschen", destructive: true, hold: "long" }];
    document.body.append(el);
    await el.updateComplete;
    const button = el.shadowRoot!.querySelector("af-hold-button")!;
    await button.updateComplete;
    expect(button.hasAttribute("wrap")).toBe(true);
    expect(css(AfHoldButton.styles)).toMatch(/:host\(\[wrap\]\) \.btn \{[^}]*white-space: normal;/);
  });
});

describe("the busy send button", () => {
  it.each(["de", "en"] as const)("cuts the name and its closing mark as one piece (%s)", async (lang) => {
    setLanguage(lang);
    const el = document.createElement("af-send-button") as AfSendButton;
    el.targets = [{ id: "w", name: "Wohnzimmer", orientation: "portrait" }];
    el.busy = true;
    document.body.append(el);
    await el.updateComplete;
    const busy = [...el.shadowRoot!.querySelectorAll(".cell > span")][1]!;
    expect(busy.querySelector(".name")!.textContent).toBe("Wohnzimmer …");
    expect(busy.textContent!.match(/…/g)).toHaveLength(1);
  });
});

describe("an emptied number stepper", () => {
  async function stepper(set: Partial<AfField> = {}): Promise<{ el: AfField; input: HTMLInputElement; told: string[] }> {
    const el = document.createElement("af-field") as AfField;
    Object.assign(el, { type: "decimal", stepper: true, min: 0.5, max: 20, step: 0.1, value: "4.1", ...set });
    const told: string[] = [];
    el.addEventListener("af-input", (e) => told.push((e as CustomEvent<string>).detail));
    document.body.append(el);
    await el.updateComplete;
    return { el, input: el.shadowRoot!.querySelector("input")!, told };
  }
  const type = (input: HTMLInputElement, text: string): void => {
    input.value = text;
    input.dispatchEvent(new Event("change"));
  };
  const plus = (el: AfField): void => (el.shadowRoot!.querySelectorAll("af-icon-button")[1] as HTMLElement).click();

  it.each(["", "abc"])("shows its figure again after %j without reporting it as entered", async (text) => {
    const { el, input, told } = await stepper();
    type(input, text);
    await later();
    expect(el.value).toBe("4.1");
    expect(input.value).toBe("4,1");
    expect(told).toEqual([""]);
  });

  it.each(["", "abc"])("leaves a wall of 3870 mm as it is when its rounded width field gets %j", async (text) => {
    const set: number[] = [];
    const host = document.createElement("div");
    document.body.append(host);
    render(
      scaleControl(
        3870,
        false,
        () => undefined,
        (metres) => set.push(metres),
        false,
      ),
      host,
    );
    const el = host.querySelector<AfField>("af-field")!;
    await el.updateComplete;
    const input = el.shadowRoot!.querySelector("input")!;
    type(input, text);
    await later();
    expect(input.value).toBe("3,9");
    // the wall ignores 0 (no entry); any other figure would rescale and save it
    expect(set.filter((metres) => metres > 0)).toEqual([]);
  });

  it("stays empty while the host shows an error, and still steps from the last figure", async () => {
    const { el, input } = await stepper();
    el.addEventListener("af-input", () => (el.error = true), { once: true });
    type(input, "");
    await later();
    expect(el.value).toBe("");
    await el.updateComplete;
    const minus = el.shadowRoot!.querySelector("af-icon-button")!;
    expect(minus.hasAttribute("disabled")).toBe(false);
    plus(el);
    expect(el.value).toBe("4.2");
  });
});

describe("marks beside a paragraph", () => {
  it("stand on its first line in a menu item with a hint", () => {
    expect(css(menuStyles)).toMatch(/\.item\.hinted af-icon \{ align-self: flex-start;/);
  });

  it("stand on its first line in a toast", () => {
    expect(css(AfToast.styles)).toMatch(/\.swatch \{[^}]*align-self: flex-start;[^}]*margin-top: calc\(\(1lh - var\(--af-mark\)\) \/ 2\);/);
  });
});

describe("a toast over an open dialog", () => {
  const box = (left: number, top: number, width: number, height: number): DOMRect => new DOMRect(left, top, width, height);

  it("rises above the footer it would cover and comes down when the dialog closes", async () => {
    const proto = HTMLElement.prototype as unknown as { showPopover?: () => void; hidePopover?: () => void };
    const had = [proto.showPopover, proto.hidePopover];
    proto.showPopover = proto.hidePopover = () => undefined;
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
      return selector === ":popover-open" ? false : matches.call(this, selector);
    });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.localName === "af-toast-host") return box(0, 700, 1280, 60);
      if (this.localName === "footer") return box(360, 680, 560, 70);
      if (this.classList.contains("toast")) return box(440, 700, 400, 60);
      return box(0, 0, 1280, 800);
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
      // from its place (bottom 760) to 8 above the footer (top 680)
      expect(toasts.style.getPropertyValue("--_foot")).toBe("88px");
      sheet.removeAttribute("open");
      await later();
      expect(toasts.style.getPropertyValue("--_foot")).toBe("");
    } finally {
      [proto.showPopover, proto.hidePopover] = had;
    }
  });
});

describe("the dock and the keyboard", () => {
  it("has the tickets after their button, so Tab goes into them", async () => {
    const { dock } = await mountDock([delivery("a", "uploading")]);
    const summary = dock.shadowRoot!.querySelector(".summary")!;
    const pop = dock.shadowRoot!.querySelector(".pop")!;
    expect(summary.compareDocumentPosition(pop) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the focus on its bar when Details closes the popover", async () => {
    const { dock } = await mountDock([delivery("a", "uploading")]);
    const summary = dock.shadowRoot!.querySelector<HTMLButtonElement>(".summary")!;
    summary.click();
    await dock.updateComplete;
    const ticket = dock.shadowRoot!.querySelector<HTMLElement>(".pop af-ticket")!;
    ticket.tabIndex = 0;
    ticket.focus();
    ticket.dispatchEvent(new CustomEvent("af-delivery-details", { detail: { id: "a" }, bubbles: true, composed: true }));
    expect(dock.shadowRoot!.activeElement).toBe(summary);
  });
});
