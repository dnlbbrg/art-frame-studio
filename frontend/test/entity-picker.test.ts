// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { AfEntityPicker, type EntityCandidate } from "../src/components/af-entity-picker";
import "../src/components/af-entity-picker";
import type { AfPanel } from "../src/components/af-choice-panel";
import type { AfSheet } from "../src/components/af-sheet";
import { topLayers } from "../src/components/top-layer";
import { setLanguage } from "../src/i18n";
import { cssRule, flatCss } from "./support/css-text";
import { made, panel } from "./sheet-rig";

// no animation engine: the dialog opens and closes at once
(HTMLElement.prototype as { animate?: unknown }).animate = undefined;

beforeAll(() => setLanguage("de", "24"));
afterEach(() => {
  for (const el of made.splice(0)) el.remove();
  topLayers.clear();
});

const css = flatCss(
  [AfEntityPicker.styles]
    .flat(4)
    .map((s) => ("cssText" in s ? s.cssText : ""))
    .join("\n"),
);

const cand = (id: string, name: string, area: string | null, state = "off", extra: Partial<EntityCandidate> = {}): EntityCandidate => ({
  entity_id: id,
  name,
  area,
  state,
  on_label: "an",
  off_label: "aus",
  ...extra,
});
const FEW = [
  cand("input_boolean.guest", "Gästemodus", "Wohnzimmer"),
  cand("binary_sensor.window", "Fenster Küche", "Küche", "on", { on_label: "offen", off_label: "zu" }),
  cand("switch.lamp", "Stehlampe", null),
  cand("schedule.work", "Arbeitszeit", "Büro", "on"),
  cand("input_boolean.party", "Partymodus", "Wohnzimmer"),
];
const MANY = Array.from({ length: 9 }, (_, i) => cand(`switch.s${i}`, `Schalter ${i}`, i < 5 ? "Küche" : "Flur"));

async function settle(el: { updateComplete: Promise<unknown> }): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    await el.updateComplete;
    await new Promise((ok) => setTimeout(ok, 0));
  }
}

async function mount(props: Partial<AfEntityPicker> = {}, size: "wide" | "narrow" = "wide"): Promise<AfEntityPicker> {
  const { root } = panel(size);
  const el = document.createElement("af-entity-picker") as AfEntityPicker;
  Object.assign(el, { label: "Schalter oder Helfer", candidates: FEW, ...props });
  root.append(el);
  await settle(el);
  return el;
}

const root = (el: AfEntityPicker): ShadowRoot => el.shadowRoot!;
const trigger = (el: AfEntityPicker): HTMLElement => root(el).querySelector<HTMLElement>(".trigger af-list-item")!;
const choices = (el: AfEntityPicker): AfPanel => root(el).querySelector<AfPanel>("af-choice-panel")!;
const rows = (el: AfEntityPicker): HTMLElement[] => [...root(el).querySelectorAll<HTMLElement>("af-list-item[data-id]")];
const text = (n: Element | null | undefined): string => (n?.textContent ?? "").replace(/\s+/g, " ").trim();

async function open(el: AfEntityPicker): Promise<void> {
  trigger(el).shadowRoot!.querySelector<HTMLElement>("button")!.click();
  await settle(el);
}
/** A pointer tap: a click with a detail of 1, as the browser makes it (`click()` of a script has none). */
const tap = (row: HTMLElement): void => void row.dispatchEvent(new MouseEvent("click", { detail: 1, bubbles: true, composed: true }));
const key = (target: Element, k: string): void => void target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, composed: true, cancelable: true }));
const changes = (el: AfEntityPicker): string[] => {
  const got: string[] = [];
  el.addEventListener("af-change", (e) => got.push((e as CustomEvent<string>).detail));
  return got;
};
const search = (el: AfEntityPicker): HTMLElement | null => root(el).querySelector<HTMLElement>("af-field[variant=search]");
const typeQuery = async (el: AfEntityPicker, q: string): Promise<void> => {
  search(el)!.dispatchEvent(new CustomEvent("af-input", { detail: q, bubbles: true, composed: true }));
  await settle(el);
};

describe("af-entity-picker", () => {
  it("offers only candidates grouped by area", async () => {
    const el = await mount();
    await open(el);
    expect(choices(el).open).toBe(true);
    expect(choices(el).anchor).toBe(root(el).querySelector(".trigger"));
    expect(rows(el).map((r) => r.dataset.id)).toEqual(["schedule.work", "binary_sensor.window", "input_boolean.guest", "input_boolean.party", "switch.lamp"]);
    expect([...root(el).querySelectorAll(".area")].map((a) => text(a))).toEqual(["Büro", "Küche", "Wohnzimmer", "Ohne Bereich"]);
    // a row names the entity and its state in the domain's words, with the glyph of its kind
    const window = rows(el)[1]!;
    expect(text(window)).toContain("Fenster Küche");
    expect(text(window.querySelector("[slot=meta]"))).toBe("offen");
    expect(window.querySelector("af-icon")!.getAttribute("name")).toBe("toggle");
    expect(rows(el)[0]!.querySelector("af-icon")!.getAttribute("name")).toBe("clock");
    expect(root(el).querySelector("[role=radiogroup]")).not.toBeNull();
    expect(rows(el).every((r) => r.hasAttribute("radio"))).toBe(true);
  });

  it("shows the chosen entity on the row with its area and state", async () => {
    const el = await mount({ value: "binary_sensor.window" });
    expect(text(trigger(el))).toBe("Fenster Küche Küche, offen");
    expect(trigger(el).querySelector("af-icon[slot=leading]")!.getAttribute("name")).toBe("toggle");
    expect((await mount({ value: "person.alex", candidates: [cand("person.alex", "Alex", null, "home")] })).shadowRoot!.querySelector("af-icon[slot=leading]")!.getAttribute("name")).toBe("person");
    expect(text(await mount({ value: "", placeholder: "Wähle einen Schalter" }).then(trigger))).toBe("Wähle einen Schalter");
  });

  it("search shows only above eight candidates and filters by name area and id", async () => {
    const eight = await mount({ candidates: MANY.slice(0, 8) });
    await open(eight);
    expect(search(eight)).toBeNull();
    const el = await mount({ candidates: MANY });
    await open(el);
    expect(search(el)).not.toBeNull();
    expect(rows(el)).toHaveLength(9);
    await typeQuery(el, "SCHALTER 3");
    expect(rows(el).map((r) => r.dataset.id)).toEqual(["switch.s3"]);
    await typeQuery(el, "flur");
    expect(rows(el).map((r) => r.dataset.id)).toEqual(["switch.s5", "switch.s6", "switch.s7", "switch.s8"]);
    await typeQuery(el, "switch.s0");
    expect(rows(el).map((r) => r.dataset.id)).toEqual(["switch.s0"]);
    await typeQuery(el, "");
    expect(rows(el)).toHaveLength(9);
  });

  it("shows a broken value only when broken is set", async () => {
    const el = await mount({ value: "input_boolean.gone", broken: true });
    expect(trigger(el).getAttribute("aria-invalid")).toBe("true");
    const meta = root(el).querySelector<HTMLElement>(".trigger [slot=meta]")!;
    expect(text(meta)).toBe("Fehlt in Home Assistant");
    expect(meta.className).toBe("missing");
    expect(cssRule(css, ".missing")).toContain("color: var(--af-danger-text)");
    el.broken = false;
    await settle(el);
    expect(trigger(el).hasAttribute("aria-invalid")).toBe(false);
    expect(root(el).querySelector(".missing")).toBeNull();
    expect(text(root(el).querySelector(".trigger [slot=meta]"))).toBe("");
  });

  it("a value outside the candidates without broken looks normal", async () => {
    const el = await mount({ value: "light.reading" });
    expect(text(trigger(el))).toBe("light.reading");
    expect(trigger(el).hasAttribute("aria-invalid")).toBe(false);
    expect(root(el).querySelector(".missing, .placeholder")).toBeNull();
    // it is still a value the host can save: nothing here emits or blocks
    expect(el.value).toBe("light.reading");
  });

  it("a tap chooses at once and closes the panel", async () => {
    const el = await mount();
    const got = changes(el);
    await open(el);
    tap(rows(el)[3]!);
    await settle(el);
    expect(got).toEqual(["input_boolean.party"]);
    expect(choices(el).open).toBe(false);
  });

  it("keyboard picks with arrows and enter", async () => {
    const el = await mount({ value: "schedule.work" });
    const got = changes(el);
    await open(el);
    expect(rows(el).find((r) => r.hasAttribute("selected"))!.dataset.id).toBe("schedule.work");
    // the arrow keys move the mark and choose nothing yet
    const second = rows(el)[1]!;
    key(second, "ArrowDown");
    await settle(el);
    expect(
      rows(el)
        .filter((r) => r.hasAttribute("selected"))
        .map((r) => r.dataset.id),
    ).toEqual(["input_boolean.guest"]);
    expect(got).toEqual([]);
    expect(choices(el).open).toBe(true);
    // Enter on the marked row chooses it and closes
    key(rows(el)[2]!, "Enter");
    await settle(el);
    expect(got).toEqual(["input_boolean.guest"]);
    expect(choices(el).open).toBe(false);
  });

  it("escape closes only the panel", async () => {
    const outer = panel("wide");
    const holder = document.createElement("af-sheet") as AfSheet;
    holder.heading = "Bedingung";
    const el = document.createElement("af-entity-picker") as AfEntityPicker;
    Object.assign(el, { label: "Schalter oder Helfer", candidates: FEW });
    holder.append(el);
    outer.root.append(holder);
    holder.open = true;
    await settle(holder);
    const got = changes(el);
    await open(el);
    expect(choices(el).open).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await settle(el);
    expect(choices(el).open).toBe(false);
    expect(holder.open).toBe(true);
    expect(got).toEqual([]);
  });

  it("empty search uses the section empty state", async () => {
    const el = await mount({ candidates: MANY });
    await open(el);
    await typeQuery(el, "gibt es nicht");
    const empty = root(el).querySelector<HTMLElement>("af-empty")!;
    expect(empty.getAttribute("tier")).toBe("section");
    expect(empty.getAttribute("headline")).toBe("Nichts gefunden");
    expect(rows(el)).toHaveLength(0);
    // the search stays, so the person can change the words
    expect(search(el)).not.toBeNull();
  });

  it("no candidate at all says why under the row and in the dialog", async () => {
    const el = await mount({ candidates: [], emptyText: "Kein passender Schalter gefunden. Ein Helfer „Schalter“ in Home Assistant geht immer." });
    expect(text(root(el).querySelector(".empty"))).toContain("Kein passender Schalter gefunden.");
    await open(el);
    expect(root(el).querySelector("af-empty")!.getAttribute("headline")).toContain("Kein passender Schalter gefunden.");
    expect(search(el)).toBeNull();
  });

  it("the dialog's search, area names and rows stand on the sheet's inset, where its title starts", async () => {
    // the row inset (16 px) left them 8 px left of the title (24 px); they read the sheet's own inset instead
    expect(cssRule(css, ".search, .list")).toContain("--af-row-inset: var(--af-sheet-inset)");
    const el = await mount({ candidates: MANY });
    await open(el);
    expect(root(el).querySelector(".search")).not.toBeNull();
    expect(root(el).querySelector('.list[role="radiogroup"]')).not.toBeNull();
    // the area names pad with the row inset the list sets
    expect(cssRule(css, ".area")).toContain("var(--af-row-inset)");
  });

  it("a focused row draws its ring inside, where the dialog's scroll area cannot cut it", () => {
    expect(cssRule(css, ".list")).toContain("--af-focus-offset: calc(-1 * var(--af-rule-w))");
    expect(cssRule(css, ".list")).toContain("--af-focus-ring: none");
  });
});
