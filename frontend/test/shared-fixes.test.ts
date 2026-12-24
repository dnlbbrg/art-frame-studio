// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buttonStyles } from "../src/components/af-button-styles";
import { emptyStyles } from "../src/components/af-empty-styles";
import { fieldStyles } from "../src/components/af-field-styles";
import { AfDisclosure } from "../src/components/af-disclosure";
import { AfFilterRegister } from "../src/components/af-filter-register";
import { AfIconButton } from "../src/components/af-icon-button";
import { AfListItem } from "../src/components/af-list-item";
import { AfSegmentedNav } from "../src/components/af-segmented-nav";
import { AfSendButton } from "../src/components/af-send-button";
import { AfToolGroup } from "../src/components/af-tool-group";
import "../src/components/af-weekdays";
import { AfMenu } from "../src/components/af-menu";
import "../src/components/af-fields";
import type { AfField } from "../src/components/af-fields";
import "../src/views/mobile/m-actions";
import type { AfMActions } from "../src/views/mobile/m-actions";
import { setLanguage } from "../src/i18n";
import { wallStageStyles } from "../src/views/wall/wall-stage-styles";
import { delivery, mount as mountDock } from "./dock-support";

beforeEach(() => setLanguage("de"));
afterEach(() => document.body.replaceChildren());

const cssOf = (styles: unknown): string =>
  ([styles] as unknown[])
    .flat(Infinity)
    .map((s) => (s as { cssText?: string }).cssText ?? "")
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");

/** The rules inside every `(pointer: coarse)` block. */
const coarse = (styles: unknown): string => [...cssOf(styles).matchAll(/@media \(pointer: coarse\) \{((?:[^{}]*\{[^{}]*\})*) ?\}/g)].map((m) => m[1]).join(" ");

describe("touch targets", () => {
  const TALL = /height: (max\(100%, var\(--af-target-min\)\)|var\(--af-target-min\))/;

  it("every af-button, not only a link, reaches the target height", () => {
    expect(coarse(buttonStyles)).toMatch(/(^|\}) *\.btn::after \{[^}]*height: max\(100%, var\(--af-target-min\)\)/);
  });

  it("both doors of the send button, the inline disclosure and the unit menu of a field reach it", () => {
    expect(coarse(AfSendButton.styles)).toMatch(TALL);
    expect(coarse(AfDisclosure.styles)).toMatch(/\[variant="inline"\]\) button::after \{[^}]*height: max/);
    expect(coarse(fieldStyles)).toMatch(/\.clear::after \{[^}]*height: var\(--af-target-min\)/);
  });

  it("a day of the week is 44 px tall and the seven share the row, so neighbours never overlap", async () => {
    const el = document.createElement("af-weekdays");
    const Days = el.constructor as unknown as { styles: unknown };
    expect(coarse(Days.styles)).toMatch(/\.days \{ gap: 0; \} button \{[^}]*flex: 1 1 0; max-width: var\(--af-target-min\)/);
    expect(coarse(Days.styles)).toMatch(/button::after \{[^}]*inset: 50% 0 auto; height: var\(--af-target-min\)/);
  });

  it("the chevrons of a scrolling tab row and a frame's chips are 44 px themselves: their containers clip", () => {
    expect(coarse(AfSegmentedNav.styles)).toMatch(/\.chev \{[^}]*--af-icon-button-w: var\(--af-target-min\); --af-icon-button-h: var\(--af-target-min\)/);
    expect(coarse(AfSegmentedNav.styles)).toMatch(/--_cover-start: var\(--af-target-min\)/);
    expect(coarse(wallStageStyles)).toMatch(/\.chips af-icon-button \{[^}]*--af-icon-button-w: var\(--af-target-min\); --af-icon-button-h: var\(--af-target-min\)/);
  });

  it("a chip of a selected frame takes no press from its neighbour: its hit area stays its own box", () => {
    expect(cssOf(AfIconButton.styles)).toMatch(/button::after \{[^}]*width: max\(100%, var\(--af-icon-button-hit, var\(--af-target-min\)\)\)/);
    expect(cssOf(wallStageStyles)).toMatch(/\.chips \{[^}]*--af-icon-button-hit: 0px/);
  });

  it("an album tab gets an invisible target inside the clipping strip", () => {
    expect(coarse(AfFilterRegister.styles)).toMatch(/\.inline button::before \{[^}]*inset: calc\(-1 \* var\(--af-space-4\)\)/);
    expect(coarse(AfFilterRegister.styles)).toMatch(/\.inline \{[^}]*padding-top: var\(--af-space-4\)/);
  });

  it("a tool group never clips its buttons' hit area and widens them instead of overlapping", () => {
    expect(cssOf(AfToolGroup.styles)).not.toMatch(/\.clip \{[^}]*overflow/);
    expect(coarse(AfToolGroup.styles)).toMatch(/--af-icon-button-w: var\(--af-target-min\)/);
    expect(cssOf(AfIconButton.styles)).toMatch(/width: var\(--af-icon-button-w, var\(--af-control-h-sm\)\)/);
  });
});

describe("the unit chevron of a stepper field", () => {
  it("lies above the plus button's hit area, so a press on it never counts up", () => {
    expect(cssOf(fieldStyles)).toMatch(/:host\(\[stepper\]\) \.menu \{ position: relative; z-index: var\(--af-z-local-1\)/);
  });
});

describe("words that find no room", () => {
  it("the send label takes two lines at most, the name beside one of the fixed words", async () => {
    const lines = async (): Promise<string[][]> => {
      const el = new AfSendButton();
      el.targets = [{ id: "a", name: "Wohnzimmer links", orientation: "portrait" }];
      document.body.append(el);
      await el.updateComplete;
      const layers = [...el.shadowRoot!.querySelectorAll(".cell > span")];
      const parts = layers.map((l) => [...l.children].map((c) => c.textContent!));
      // the one place to break is a plain space between the two lines: inside the nowrap words it would be none
      for (const l of layers) {
        const gaps = [...l.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent !== "");
        expect(gaps.map((n) => n.textContent)).toEqual([" "]);
      }
      el.remove();
      return parts;
    };
    // a closing word takes the second line; without one the opening words stand on the first
    setLanguage("de");
    expect(await lines()).toEqual([
      ["An Wohnzimmer links", "senden"],
      ["Sendet an", "Wohnzimmer links …"],
    ]);
    setLanguage("en");
    expect(await lines()).toEqual([
      ["Send to", "Wohnzimmer links"],
      ["Sending to", "Wohnzimmer links …"],
    ]);
    setLanguage("de");
    expect(cssOf(AfSendButton.styles)).toMatch(/\.head \{[^}]*max-width: 100%[^}]*white-space: nowrap/);
    expect(cssOf(AfSendButton.styles)).toMatch(/\.cell > span > \.words \{[^}]*max-width: 100%; overflow: hidden/);
  });

  it("the end of a list row stays whole while it fits and gives way before the title does", () => {
    const css = cssOf(AfListItem.styles);
    // the title's claim is the automatic minimum of the body: a block (a minmax(0, …) grid track claims nothing)
    expect(css).toMatch(/\.body \{[^}]*flex: 1 1 0%; width: 65%; min-width: auto; \}/);
    // a cap on the tail folds a short figure beside a meter, which has no title to protect
    expect(css).not.toMatch(/\.tail \{[^}]*max-width/);
  });

  it("the statement of an empty state is never wider than its column", () => {
    expect(cssOf(emptyStyles)).toMatch(/\.statement \{[^}]*max-width: min\(100%, var\(--af-statement-max\)\)/);
  });

  it("a long search word breaks in the empty state", () => {
    expect(cssOf(emptyStyles)).toMatch(/\.statement \{[^}]*overflow-wrap: anywhere/);
  });
});

describe("af-menu hold hint", () => {
  it("never shows on a plain item, also one with an empty id", async () => {
    const el = new AfMenu();
    el.items = [
      { id: "", label: "Ganze Bibliothek" },
      { id: "x", label: "Reisen", hint: "3 Bilder" },
    ];
    document.body.append(el);
    el.openAt(10, 10);
    await el.updateComplete;
    await el.updateComplete;
    expect([...el.shadowRoot!.querySelectorAll(".hint")].map((h) => h.textContent)).toEqual(["3 Bilder"]);
  });
});

describe("Escape in a search field", () => {
  async function search(value: string): Promise<{ input: HTMLInputElement; got: string[]; press: () => KeyboardEvent }> {
    const el = document.createElement("af-field") as AfField;
    Object.assign(el, { variant: "search", value });
    document.body.append(el);
    await el.updateComplete;
    const input = el.shadowRoot!.querySelector("input")!;
    const got: string[] = [];
    el.addEventListener("af-input", (e) => got.push((e as CustomEvent<string>).detail));
    const press = (): KeyboardEvent => {
      const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true, cancelable: true });
      input.dispatchEvent(e);
      return e;
    };
    return { input, got, press };
  }

  it("clears the word first and keeps the key from the sheet around it; the next one passes", async () => {
    const { input, got, press } = await search("Ha");
    expect(press().defaultPrevented).toBe(true);
    expect(input.value).toBe("");
    expect(got).toEqual([""]);
    expect(press().defaultPrevented).toBe(false);
  });
});

describe("delivery dock beside a view that tells the send itself", () => {
  const panel = () => delivery("mine", "queued", { source: "panel", created_at: new Date().toISOString() });
  const open = (root: ShadowRoot) => root.querySelector(".summary")?.getAttribute("aria-expanded");

  it("folds away again once the send it opened for is hosted, also with others in flight", async () => {
    const { dock, store } = await mountDock([delivery("other", "uploading")]);
    store.applyDelivery(panel());
    await vi.waitFor(() => expect(open(dock.shadowRoot!)).toBe("true"));
    store.hostDelivery("mine");
    await dock.updateComplete;
    await dock.updateComplete;
    expect(open(dock.shadowRoot!)).toBe("false");
  });
});

describe("af-m-actions held rows", () => {
  it("passes what a held action is about on to its button", async () => {
    const el = document.createElement("af-m-actions") as AfMActions;
    el.items = [{ id: "d", label: "Löschen", destructive: true, hold: "short", about: "wall-2" }];
    document.body.append(el);
    await el.updateComplete;
    expect((el.shadowRoot!.querySelector("af-hold-button") as unknown as { about: string }).about).toBe("wall-2");
  });
});
