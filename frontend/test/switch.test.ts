// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AfSwitch } from "../src/components/af-switch";
import { setLanguage } from "../src/i18n";
import { DUR } from "../src/styles/motion";

const read = (p: string): string => readFileSync(join(__dirname, "..", p), "utf8");

async function mount(set: Partial<AfSwitch> = {}, inner = ""): Promise<AfSwitch> {
  const el = document.createElement("af-switch") as AfSwitch;
  Object.assign(el, set);
  el.innerHTML = inner;
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const button = (el: AfSwitch): HTMLButtonElement => el.shadowRoot!.querySelector("button")!;

beforeAll(() => setLanguage("de"));

afterEach(() => {
  document.body.replaceChildren();
});

describe("af-switch description", () => {
  it("shows a second line under the label", async () => {
    const el = await mount({ label: "Aktiv", description: "Mehr dazu" });
    expect(el.shadowRoot!.querySelector(".desc")!.textContent).toBe("Mehr dazu");
    // the description is its own grid row, so the track centres on the label's first line
    expect(el.shadowRoot!.querySelector(".text .desc")).toBeNull();
  });
});

describe("af-switch behaviour", () => {
  it("toggles on click and fires af-change with the new state and a composed change", async () => {
    const el = await mount({ label: "Aktiv" });
    const seen: boolean[] = [];
    const composed: boolean[] = [];
    el.addEventListener("af-change", (e) => seen.push((e as CustomEvent<boolean>).detail));
    document.body.addEventListener("change", (e) => composed.push(e.composed && e.bubbles));
    button(el).click();
    expect(el.checked).toBe(true);
    button(el).click();
    expect(seen).toEqual([true, false]);
    expect(composed).toEqual([true, true]);
  });

  it("is a native button of type button, so Space and Enter toggle it through click", async () => {
    // the browser turns Space and Enter into one click on a button; happy-dom does not, so this asserts the element
    const el = await mount();
    const b = button(el);
    expect(b.tagName).toBe("BUTTON");
    expect(b.getAttribute("type")).toBe("button");
    let n = 0;
    el.addEventListener("af-change", () => n++);
    b.click();
    expect(n).toBe(1);
  });

  it("keeps role switch and mirrors checked in aria-checked", async () => {
    const el = await mount();
    expect(button(el).getAttribute("role")).toBe("switch");
    expect(button(el).getAttribute("aria-checked")).toBe("false");
    el.checked = true;
    await el.updateComplete;
    expect(button(el).getAttribute("aria-checked")).toBe("true");
  });

  it("ignores clicks while disabled and says aria-disabled true, staying focusable", async () => {
    const el = await mount({ disabled: true });
    let n = 0;
    el.addEventListener("af-change", () => n++);
    el.addEventListener("change", () => n++);
    button(el).click();
    expect(el.checked).toBe(false);
    expect(n).toBe(0);
    expect(button(el).getAttribute("aria-disabled")).toBe("true");
    expect(button(el).disabled).toBe(false);
  });

  it("ignores clicks while busy, sets aria-busy and shows the spinner in place of the knob only when saving takes longer", async () => {
    vi.useFakeTimers();
    const el = await mount({ busy: true, checked: true });
    let n = 0;
    el.addEventListener("af-change", () => n++);
    el.addEventListener("change", () => n++);
    button(el).click();
    expect(el.checked).toBe(true);
    expect(n).toBe(0);
    expect(button(el).getAttribute("aria-busy")).toBe("true");
    expect(el.shadowRoot!.querySelector(".knob")).not.toBeNull();
    vi.advanceTimersByTime(DUR.wait);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".track af-spinner")).not.toBeNull();
    expect(el.shadowRoot!.querySelector(".knob")).toBeNull();
    el.busy = false;
    await el.updateComplete;
    // what shows stays long enough to be seen
    expect(el.shadowRoot!.querySelector("af-spinner")).not.toBeNull();
    vi.advanceTimersByTime(DUR.waitMin);
    await el.updateComplete;
    vi.useRealTimers();
    expect(el.shadowRoot!.querySelector(".knob")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("af-spinner")).toBeNull();
  });

  it("omits aria-busy when not busy", async () => {
    const el = await mount();
    expect(button(el).hasAttribute("aria-busy")).toBe(false);
  });

  it("on error links a hidden 'Nicht gespeichert' through aria-describedby and clears error on the next click", async () => {
    const el = await mount({ label: "Aktiv", error: true });
    const b = button(el);
    const id = b.getAttribute("aria-describedby")!;
    expect(id).toBeTruthy();
    const desc = el.shadowRoot!.getElementById(id)!;
    expect(desc.querySelector(".sr-only")!.textContent).toBe("Nicht gespeichert");
    b.click();
    await el.updateComplete;
    expect(el.error).toBe(false);
    expect(el.checked).toBe(true);
    expect(button(el).hasAttribute("aria-describedby")).toBe(false);
    expect(el.shadowRoot!.querySelector(".desc")).toBeNull();
  });

  it("describes itself only when it has a description or an error", async () => {
    const plain = await mount();
    expect(button(plain).hasAttribute("aria-describedby")).toBe(false);
    const described = await mount({ description: "Mehr dazu" });
    expect(button(described).getAttribute("aria-describedby")).toBe(described.shadowRoot!.querySelector(".desc")!.id);
  });

  it("names itself from slotted sr-only text when it has no label", async () => {
    const el = await mount({}, '<span class="sr-only">Diashow Esszimmer aktiv</span>');
    expect(el.shadowRoot!.querySelector("slot")).not.toBeNull();
    expect(el.textContent).toBe("Diashow Esszimmer aktiv");
    expect(el.shadowRoot!.querySelector(".text")!.textContent!.trim()).toBe("");
  });
});

describe("af-switch look", () => {
  const css = AfSwitch.styles
    .flat()
    .map((s) => ("cssText" in s ? s.cssText : ""))
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");
  /** Every rule as [selector, body]; at-rule headers are skipped, so a rule inside @media is found like any other. */
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1]!.trim(), m[2]!.trim()] as const);
  const rule = (sel: string): string =>
    rules
      .filter(([s]) => s === sel)
      .map(([, b]) => b)
      .join(" ");
  const hoverMedia = css.slice(css.indexOf("@media (hover: hover)"));
  const hoverBlock = hoverMedia.slice(0, hoverMedia.indexOf("} } ") + 3);

  it("draws a 36 x 20 outlined track with 2 px corners, never a pill and never red", () => {
    const track = rule(".track");
    expect(track).toContain("width: var(--af-switch-w)");
    expect(track).toContain("height: var(--af-switch-h)");
    expect(track).toContain("border-radius: var(--af-radius-xs)");
    expect(track).toContain("border: var(--af-line-w) solid var(--af-switch-edge)");
    expect(track).toContain("justify-self: end");
    expect(track).not.toContain("box-shadow");
    expect(css).not.toContain("--af-accent");
    expect(css).not.toContain("--af-radius-round");
  });

  it("fills the track with ink when on and moves the square knob by transform only", () => {
    const on = rule('button[aria-checked="true"] .track');
    expect(on).toContain("background-color: var(--af-switch-on)");
    // the fill runs under a transparent edge, so the one hover fill recolours the whole track
    expect(on).toContain("border-color: transparent");
    const knob = rule(".knob");
    expect(knob).toContain("border-radius: var(--af-radius-xs)");
    expect(knob).not.toContain("box-shadow");
    expect(knob).not.toMatch(/(^|[ ;])(left|width): var\(--af-switch-travel/);
    expect(rule('button[aria-checked="true"] .knob')).toContain("transform: translateX(var(--af-switch-travel))");
  });

  it("has exactly one hover cue per state, inside a hover media query", () => {
    const hovers = rules.filter(([s]) => s.includes(":hover") && !s.includes(":active"));
    expect(hovers).toHaveLength(2);
    const [off, on] = hovers;
    expect(off![1]).toBe("border-color: var(--af-switch-edge-hover);");
    expect(on![1]).toBe("background-color: var(--af-switch-on-hover);");
    for (const [s] of hovers) expect(hoverBlock).toContain(s);
  });

  it("changes one property under the pointer in each state: no hover rule reaches the other state", () => {
    const hovers = rules.filter(([s]) => s.includes(":hover") && !s.includes(":active"));
    /** The properties the hover rules that can match a switch in this state set; a rule without a checked state matches both. */
    const changed = (state: "true" | "false"): string[] =>
      hovers.filter(([s]) => s.includes(`[aria-checked="${state}"]`) || !/\[aria-checked="(true|false)"\]/.test(s)).flatMap(([, b]) => [...b.matchAll(/([a-z-]+):/g)].map((m) => m[1]!));
    expect(changed("false")).toEqual(["border-color"]);
    expect(changed("true")).toEqual(["background-color"]);
  });

  it("keeps the error edge under the pointer: every hover rule excludes the error state", () => {
    const hovers = rules.filter(([s]) => s.includes(":hover"));
    expect(hovers.length).toBeGreaterThan(0);
    for (const [s] of hovers) expect(s.startsWith(":host(:not([error]))"), s).toBe(true);
    const error = rule(":host([error]) .track");
    expect(error).toContain("border:");
    expect(error).toContain("var(--af-switch-error)");
    expect(error).toContain("var(--af-rule-w)");
  });

  it("rings the track, not the row, on focus-visible", () => {
    expect(rule("button:focus-visible")).toContain("outline: none");
    const ring = rule("button:focus-visible .track");
    expect(ring).toContain("outline: var(--af-rule-w) solid var(--af-switch-focus)");
    expect(ring).toContain("outline-offset: var(--af-focus-offset)");
  });

  it("gives the row a 44 px target under a coarse pointer", () => {
    expect(css).toMatch(/@media \(pointer: coarse\) \{ button \{ min-height: var\(--af-target-min\); \}/);
  });

  it("lets the knob jump under reduced motion while the colours still ease", () => {
    const block = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(block).toContain(".knob { transition: var(--af-state-transition); }");
    expect(block).not.toMatch(/transition: [^;]*transform/);
    expect(block).not.toContain("scale");
  });

  it("lets forced colours reach the track", () => {
    expect(rule(".track")).toContain("forced-color-adjust: none");
  });
});

describe("switch tokens", () => {
  const files = read("src/styles/tokens.css") + "\n" + read("src/styles/tokens-features.css");
  const text = files.replace(/\/\*[\s\S]*?\*\//g, "");
  const names = ["edge", "edge-hover", "knob", "on", "on-hover", "knob-on", "error", "focus"].map((n) => `--af-switch-${n}`);
  const checks = ["edge", "edge-hover", "on", "on-hover", "mark", "focus"].map((n) => `--af-check-${n}`);
  const sizes = ["w", "h", "inset", "knob-size", "travel"].map((n) => `--af-switch-${n}`);
  const declared = (token: string): boolean => new RegExp(`^\\s*${token}:`, "m").test(text);

  it("defines the switch and check tokens in light and none of the removed ones", () => {
    expect([...names, ...checks, ...sizes]).toHaveLength(19);
    for (const token of [...names, ...checks, ...sizes]) expect(declared(token), token).toBe(true);
    for (const token of ["--af-switch-off", "--af-switch-off-hover", "--af-switch-thumb", "--af-shadow-switch-thumb"]) expect(declared(token), token).toBe(false);
  });

  const forced = files.slice(files.indexOf("@media (forced-colors: active)"));
  it("maps every switch and check colour token to a system colour under forced colours", () => {
    expect(forced).toContain("@media (forced-colors: active)");
    for (const token of [...names, ...checks].filter((t) => !t.includes("--af-switch-knob-size"))) {
      expect(forced, token).toMatch(new RegExp(`${token}: (CanvasText|Highlight|HighlightText);`));
    }
  });

  /** The value of a token in `:host` or, when dark, in `:host([dark])` first, resolved down to a hex colour. */
  const block = (head: string): string => [...files.matchAll(new RegExp(`^${head.replace(/[()[\]]/g, "\\$&")} \\{([\\s\\S]*?)^\\}`, "gm"))].map((m) => m[1]).join("\n");
  const light = block(":host");
  const dark = block(":host([dark])");
  const lookup = (token: string, isDark: boolean): string => {
    const find = (src: string): string | undefined =>
      src
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .match(new RegExp(`^\\s*${token}:\\s*([^;]+);`, "m"))?.[1]
        ?.trim();
    const value = (isDark ? find(dark) : undefined) ?? find(light);
    if (value === undefined) throw new Error(`${token} is not declared`);
    const ref = value.match(/^var\((--[\w-]+)\)$/);
    return ref ? lookup(ref[1]!, isDark) : value;
  };
  const luminance = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const contrast = (a: string, b: string): number => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
  };

  it.each([false, true])("keeps every switch colour pair at 3:1 or more (dark: %s)", (isDark) => {
    const c = (t: string): string => lookup(t, isDark);
    const raised = c("--af-surface-raised");
    expect(contrast(c("--af-switch-edge"), raised)).toBeGreaterThanOrEqual(3);
    expect(contrast(c("--af-switch-knob"), raised)).toBeGreaterThanOrEqual(3);
    expect(contrast(c("--af-switch-on"), raised)).toBeGreaterThanOrEqual(3);
    expect(contrast(c("--af-switch-knob-on"), c("--af-switch-on"))).toBeGreaterThanOrEqual(3);
    expect(contrast(c("--af-check-edge"), raised)).toBeGreaterThanOrEqual(3);
  });

  it("measures the pairs the design names", () => {
    expect(contrast(lookup("--af-switch-on", true), lookup("--af-surface-raised", true))).toBeCloseTo(15.2, 0);
    expect(contrast(lookup("--af-switch-edge", false), lookup("--af-surface-raised", false))).toBeCloseTo(3.9, 0);
    expect(contrast(lookup("--af-switch-knob", true), lookup("--af-surface-raised", true))).toBeCloseTo(9.1, 0);
  });
});
