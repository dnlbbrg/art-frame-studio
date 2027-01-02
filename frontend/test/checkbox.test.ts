// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { AfCheckbox } from "../src/components/af-checkbox";
import { setLanguage } from "../src/i18n";

async function mount(set: Partial<AfCheckbox> = {}, inner = ""): Promise<AfCheckbox> {
  const el = document.createElement("af-checkbox") as AfCheckbox;
  Object.assign(el, set);
  el.innerHTML = inner;
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const root = (el: AfCheckbox): ShadowRoot => el.shadowRoot!;
const input = (el: AfCheckbox): HTMLInputElement => root(el).querySelector("input")!;

beforeAll(() => setLanguage("de"));

afterEach(() => {
  document.body.replaceChildren();
});

describe("af-checkbox behaviour", () => {
  it("toggles from a click on the label, the box or the description and fires af-change and a composed change", async () => {
    const el = await mount({ label: "Nur vorübergehend", description: "Danach kehrt der Rahmen zurück." });
    const seen: boolean[] = [];
    const composed: boolean[] = [];
    el.addEventListener("af-change", (e) => seen.push((e as CustomEvent<boolean>).detail));
    document.body.addEventListener("change", (e) => composed.push(e.composed && e.bubbles));
    for (const sel of [".name", ".box", ".desc"]) {
      root(el).querySelector<HTMLElement>(sel)!.click();
      await el.updateComplete;
    }
    expect(seen).toEqual([true, false, true]);
    expect(composed).toEqual([true, true, true]);
    expect(el.checked).toBe(true);
  });

  it("is a native checkbox inside a label: input type checkbox, checked mirrors the property", async () => {
    // happy-dom does not turn Space into a click; the lab journey proves the Space key in a browser
    const el = await mount();
    const inputs = root(el).querySelectorAll('input[type="checkbox"]');
    expect(inputs).toHaveLength(1);
    expect(inputs[0]!.closest("label")!.classList.contains("row")).toBe(true);
    expect(input(el).checked).toBe(false);
    el.checked = true;
    await el.updateComplete;
    expect(input(el).checked).toBe(true);
    input(el).click();
    expect(el.checked).toBe(false);
    await el.updateComplete;
    expect(input(el).checked).toBe(false);
  });

  it("does nothing while disabled and disables the native input", async () => {
    const el = await mount({ disabled: true, label: "Gesperrt" });
    let n = 0;
    el.addEventListener("af-change", () => n++);
    el.addEventListener("change", () => n++);
    expect(input(el).disabled).toBe(true);
    root(el).querySelector<HTMLElement>(".name")!.click();
    input(el).click();
    expect(el.checked).toBe(false);
    expect(n).toBe(0);
  });

  it("links the description through aria-describedby", async () => {
    const el = await mount({ label: "A", description: "Mehr dazu" });
    expect(input(el).getAttribute("aria-describedby")).toBe("d");
    expect(root(el).getElementById("d")!.textContent).toBe("Mehr dazu");
    const plain = await mount({ label: "B" });
    expect(input(plain).hasAttribute("aria-describedby")).toBe(false);
    expect(root(plain).querySelector(".desc")).toBeNull();
  });

  it("names itself from the label and from slotted text", async () => {
    const el = await mount({ label: "Eins" }, "<span>Zwei</span>");
    expect(root(el).querySelector(".name")!.textContent).toContain("Eins");
    expect(root(el).querySelector(".name slot")).not.toBeNull();
  });

  it("draws the check icon only when checked", async () => {
    const el = await mount();
    expect(root(el).querySelector(".box af-icon")).toBeNull();
    el.checked = true;
    await el.updateComplete;
    expect(root(el).querySelector(".box af-icon")!.getAttribute("name")).toBe("check");
  });
});

describe("af-checkbox look", () => {
  const css = AfCheckbox.styles
    .flat()
    .map((s) => ("cssText" in s ? s.cssText : ""))
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1]!.trim(), m[2]!.trim()] as const);
  const rule = (sel: string): string =>
    rules
      .filter(([s]) => s === sel)
      .map(([, b]) => b)
      .join(" ");

  it("draws a 22 px square box in ink when checked, never red and never round", () => {
    const box = rule(".box");
    expect(box).toContain("width: var(--af-check-size)");
    expect(box).toContain("height: var(--af-check-size)");
    expect(box).toContain("border-radius: var(--af-radius-xs)");
    expect(box).toContain("var(--af-check-edge)");
    expect(box).toContain("forced-color-adjust: none");
    expect(rule("input:checked + .box")).toContain("background-color: var(--af-check-on)");
    expect(css).not.toContain("--af-accent");
    expect(css).not.toContain("--af-radius-round");
  });

  it("has one hover cue: the box edge or fill, inside a hover media query", () => {
    const hovers = rules.filter(([s]) => s.includes(":hover"));
    expect(hovers).toHaveLength(2);
    expect(hovers[0]![1]).toBe("border-color: var(--af-check-edge-hover);");
    expect(hovers[1]![1]).toBe("background-color: var(--af-check-on-hover);");
    const media = css.slice(css.indexOf("@media (hover: hover)"));
    for (const [s] of hovers) expect(media.slice(0, media.indexOf("} } ") + 3)).toContain(s);
    // the off edge rule must not reach a ticked box, or a hover would change two things there
    expect(hovers[0]![0]).toContain(":not(:checked");
  });

  it("rings the box on keyboard focus and dims a disabled box and its label, never the reason", () => {
    const ring = rule("input:focus-visible + .box");
    expect(ring).toContain("outline: var(--af-rule-w) solid var(--af-check-focus)");
    expect(ring).toContain("outline-offset: var(--af-focus-offset)");
    expect(rule(":host([disabled]) .box, :host([disabled]) .name")).toContain("opacity: var(--af-disabled-opacity)");
    expect(rule(":host([disabled]) .row")).not.toContain("opacity");
  });

  it("gives the row 44 px under a coarse pointer", () => {
    expect(css).toMatch(/@media \(pointer: coarse\) \{ \.row \{ min-height: var\(--af-target-min\);/);
    expect(rule(".row")).toContain("min-height: var(--af-control-h)");
  });
});
