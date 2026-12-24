// @vitest-environment happy-dom
// Polish of the shared components: their style and behaviour contracts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ContextProvider } from "@lit/context";
import { afterEach, describe, expect, it } from "vitest";
import { AfEmpty, AfInlineError } from "../src/components/af-empty";
import { AfNotice } from "../src/components/af-notice";
import { AfSwitch } from "../src/components/af-switch";
import { AfDock } from "../src/components/af-dock";
import { AfBottomNav } from "../src/components/af-bottom-nav";
import { AfToolItem } from "../src/components/af-tool-item";
import { AfButton } from "../src/components/af-button";
import { AfSendButton } from "../src/components/af-send-button";
import { AfIconButton } from "../src/components/af-icon-button";
import { AfBanner } from "../src/components/af-banner";
import { AfSheet } from "../src/components/af-sheet";
import { AfRouterOutlet } from "../src/components/af-router-outlet";
import { sizeContext, type PanelSize } from "../src/data/layout";

const read = (p: string): string => readFileSync(join(__dirname, "..", p), "utf8");
const tokens = read("src/styles/tokens.css");
const cssOf = (c: { styles?: unknown }): string =>
  [c.styles]
    .flat(Infinity)
    .map((s) => (s as { cssText?: string }).cssText ?? "")
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");
/** The declarations of every rule whose whole selector list is `selector`, joined. */
const rule = (css: string, selector: string): string => {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const all = [...css.matchAll(new RegExp(`(?:^|[{};]) ?${esc} \\{([^}]*)\\}`, "g"))];
  expect(all.length, selector).toBeGreaterThan(0);
  return all.map((m) => m[1]).join(" ");
};
/** The body of the reduced-motion block(s) of a stylesheet. */
const reduced = (css: string): string =>
  css
    .split("@media (prefers-reduced-motion: reduce)")
    .slice(1)
    .map((part) => part.slice(0, part.indexOf("} }") + 3))
    .join(" ");
const narrowBlock = tokens.slice(tokens.indexOf(':host([size="narrow"])'), tokens.indexOf(':host([size="medium"])'));

afterEach(() => {
  document.body.innerHTML = "";
});

async function mount<T extends HTMLElement & { updateComplete: Promise<boolean> }>(tag: string, size: PanelSize, props: Record<string, unknown> = {}): Promise<T> {
  const host = document.createElement("div");
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  const e = document.createElement(tag) as T;
  Object.assign(e, props);
  host.append(e);
  document.body.append(host);
  await e.updateComplete;
  return e;
}

describe("af-empty page tier", () => {
  const css = cssOf(AfEmpty);
  it("sets the headline in the feature role, below the page title", () => {
    expect(rule(css, "h2")).toContain("font: var(--af-type-feature)");
    expect(rule(css, "h2")).not.toContain("--af-type-page");
  });
  it("brings its own gutter only on the screen edge; a padded parent or --af-empty-inline turns it off", () => {
    expect(rule(css, ":host")).toContain("padding: var(--af-space-8) var(--af-empty-inline, 0px)");
    expect(rule(css, ":host([edge])")).toContain("padding-inline: var(--af-empty-inline, var(--af-gutter))");
    expect(rule(css, ':host([tier="section"])')).toContain("padding: var(--af-space-4) 0");
    const outlet = cssOf(AfRouterOutlet);
    expect(rule(outlet, ".column")).toContain("--af-empty-inline: 0px");
    expect(rule(outlet, ".column.bleed")).toContain("--af-empty-inline: initial");
    expect(rule(cssOf(AfSheet), ".body")).toContain("--af-empty-inline: 0px");
  });
  it("marks itself `edge` when its parent has no inline padding, and not inside a padded parent or as a section", async () => {
    const bare = document.createElement("div");
    const padded = document.createElement("div");
    padded.style.padding = "0 16px";
    const a = document.createElement("af-empty") as AfEmpty;
    const b = document.createElement("af-empty") as AfEmpty;
    const c = document.createElement("af-empty") as AfEmpty;
    c.tier = "section";
    bare.append(a, c);
    padded.append(b);
    document.body.append(bare, padded);
    await Promise.all([a.updateComplete, b.updateComplete, c.updateComplete]);
    expect(a.hasAttribute("edge")).toBe(true);
    expect(b.hasAttribute("edge")).toBe(false);
    expect(c.hasAttribute("edge")).toBe(false);
  });
  it("gives the statement a fixed width, so every page state starts on the same x", () => {
    expect(rule(css, ":host")).toContain("grid-template-columns: minmax(0, max-content)");
    const statement = rule(css, ".statement");
    expect(statement).toContain("width: var(--af-statement-max)");
    expect(statement).toContain("flex: 0 1 auto");
  });
});

describe("af-notice and af-inline-error on a phone", () => {
  it("af-notice puts its action on its own row at narrow and beside the sentence otherwise", async () => {
    expect(rule(cssOf(AfNotice), ':host([size="narrow"]) .action')).toContain("flex-basis: 100%");
    expect((await mount<AfNotice>("af-notice", "narrow", { text: "Rahmen offline" })).getAttribute("size")).toBe("narrow");
    expect((await mount<AfNotice>("af-notice", "wide", { text: "Rahmen offline" })).getAttribute("size")).toBe("wide");
  });
  it("af-inline-error shares the notice layout: text and retry in a wrapping body, the retry on its own row at narrow", async () => {
    const css = cssOf(AfInlineError);
    expect(rule(css, ".body")).toContain("flex-wrap: wrap");
    expect(rule(css, ".text")).toContain("flex: 1 1 var(--af-wrap-basis)");
    expect(rule(css, ':host([size="narrow"]) .action')).toContain("flex-basis: 100%");
    const e = await mount<AfInlineError>("af-inline-error", "narrow", { message: "Nicht erreichbar" });
    expect(e.getAttribute("size")).toBe("narrow");
    const action = e.shadowRoot!.querySelector(".body > .action");
    expect(action?.querySelector("af-button")).not.toBeNull();
    expect(e.shadowRoot!.querySelector(".body > .text [class=message]")?.textContent).toBe("Nicht erreichbar");
  });
  it("af-inline-error leaves the action row out when there is no retry", async () => {
    const e = await mount<AfInlineError>("af-inline-error", "narrow", { retryLabel: "" });
    expect(e.shadowRoot!.querySelector(".action")).toBeNull();
  });
});

describe("surfaces and controls", () => {
  it("the switch track and knob are square-cornered, never a pill", () => {
    const css = cssOf(AfSwitch);
    expect(rule(css, ".track")).toContain("border-radius: var(--af-radius-xs)");
    expect(rule(css, ".track")).not.toMatch(/calc\(var\(--af-switch-h\) \/ 2\)/);
    expect(rule(css, ".knob")).toContain("border-radius: var(--af-radius-xs)");
  });
  it("the narrow dock bar has the summary's states: transition, hover layer, pressed layer", () => {
    const css = cssOf(AfDock);
    expect(rule(css, ".bar")).toContain("transition: var(--af-state-transition)");
    expect(css).toMatch(/@media \(hover: hover\) \{ \.bar:hover \{ background-color: var\(--af-hover\); \} \}/);
    expect(rule(css, ".bar:active")).toContain("background-color: var(--af-pressed)");
  });
});

describe("phone type floor", () => {
  it("raises meta, meta-strong and caption to 14 px on a phone and keeps 12 px for ticks and keycaps only", () => {
    expect(narrowBlock).toContain("--af-type-meta: 400 0.875rem/1.25rem var(--af-font-ui);");
    expect(narrowBlock).toContain("--af-type-meta-strong: 600 0.875rem/1.25rem var(--af-font-ui);");
    expect(narrowBlock).toContain("--af-type-caption: 500 0.875rem/1.25rem var(--af-font-ui);");
    expect(narrowBlock).not.toContain("--af-type-tick");
    expect(tokens).toMatch(/--af-type-tick: 500 0\.75rem\/1rem var\(--af-font-ui\);/);
    expect(read("src/components/keycaps.ts")).toContain("font: var(--af-type-tick);");
  });
});

describe("reduced motion", () => {
  it("drops transform from the shared state transition and keeps colour and opacity", () => {
    const block = tokens.slice(tokens.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    const value = block.slice(block.indexOf("--af-state-transition:"), block.indexOf(";", block.indexOf("--af-state-transition:")));
    expect(value).toContain("color");
    expect(value).toContain("opacity");
    expect(value).not.toContain("transform");
  });
  it.each([
    ["af-bottom-nav", AfBottomNav, [":host", ".ring", ".label", "af-icon"]],
    ["af-button", AfButton, [".trail"]],
    ["af-send-button", AfSendButton, [".door af-icon"]],
    ["af-icon-button", AfIconButton, ["af-icon"]],
    ["af-banner", AfBanner, [":host"]],
    ["af-dock", AfDock, [".chevron"]],
  ] as const)("%s turns off its own transform transitions", (_name, cls, selectors) => {
    const block = reduced(cssOf(cls));
    expect(block).toContain("transition: none");
    for (const s of selectors) expect(block).toContain(s);
  });
  it("af-tool-item moves nothing: the open tool shows by weight and colour, no underline sliding in", () => {
    expect(cssOf(AfToolItem)).not.toMatch(/transform|transition:[^;]*(width|left|scale)/);
  });
});

describe("consumers of the changed tokens", () => {
  it("the narrow dock bar keeps its colour ease under reduced motion (no transition: none on .bar)", () => {
    const block = reduced(cssOf(AfDock));
    expect(block).not.toMatch(/\.bar\b/);
    expect(block).not.toMatch(/\.summary\b/);
  });
  it.each([
    ["src/views/frames/battery-chart.ts", 1],
    ["src/views/frames/battery-overview.ts", 1],
    ["src/views/schedules/usage-chart-styles.ts", 3],
    ["src/views/schedules/budget-meter-styles.ts", 3],
  ] as const)("%s sets its chart labels in --af-type-tick, so they stay 12 px on a phone", (file, n) => {
    const src = read(file);
    expect(src.match(/font: var\(--af-type-tick\)/g)?.length).toBe(n);
  });
  it("the battery overview legend stays caption (14 px on a phone), only its axis is a tick", () => {
    expect(read("src/views/frames/battery-overview.ts").match(/font: var\(--af-type-caption\)/g)?.length).toBe(1);
  });
  it("the editor's toast action is af-toast's quiet inverse button in the lifted red", () => {
    const css = read("src/editor/studio.css");
    expect(css).toMatch(/\.toast \.act \{[^}]*--af-inverse-quiet: var\(--af-accent-on-inverse\)/);
    expect(css).not.toMatch(/\.toast \.act \{[^}]*--af-link-color/);
    expect(read("src/editor/controls.ts")).toContain('<af-button variant="quiet" inverse class="act">');
  });
  it("editor icons follow --af-icon-stroke instead of a fixed 1.75", () => {
    const css = read("src/editor/studio.css");
    expect(css).toMatch(/svg\.i \{[^}]*stroke-width: var\(--af-icon-stroke\)/);
    expect(css).not.toMatch(/stroke-width: 1\.75/);
  });
});

describe("save wording: Speichern for a user's change, Sichern only for the backup", () => {
  it("every view's saved line comes from term.saved and reads Gespeichert", async () => {
    const { dictionaries } = await import("../src/i18n");
    await import("../src/editor/strings");
    await import("../src/views/wall/strings");
    await import("../src/views/frames/strings");
    await import("../src/views/schedules/strings");
    await import("../src/views/onboarding/strings");
    expect(dictionaries.de["term.saved"]).toBe("Gespeichert");
    expect(dictionaries.en["term.saved"]).toBe("Saved");
    for (const k of ["studio.saved", "wall.saved", "frames.settings.saved", "set.budget.shareSaved", "ob.saved"]) expect(dictionaries.de[k], k).toBe("Gespeichert");
    for (const k of ["studio.saving", "wall.saving", "ob.saving"]) expect(dictionaries.de[k], k).toBe("Speichert …");
    expect(dictionaries.de["studio.save"]).toBe("Speichern");
    expect(dictionaries.de["studio.saveFailed"]).toBe("Speichern ging nicht: {reason}.");
    expect(dictionaries.de["studio.discardTitle"]).toBe("Änderungen speichern?");
    // the backup keeps Sichern
    expect(dictionaries.de["phase.backing_up.label"]).toBe("Sichern");
  });
  it("check-copy rejects the old save synonyms", () => {
    const list = read("scripts/check-copy.mjs");
    for (const w of ["Nicht gesichert", "Sichern ging nicht", "Änderungen sichern", "Sichert …"]) expect(list).toContain(`"${w}",`);
  });
});

describe("af-notice action row", () => {
  it("takes no room without an action, so a phone notice gains no empty wrapped row", async () => {
    const bare = await mount<AfNotice>("af-notice", "narrow", { text: "Läuft nicht in der Diashow mit" });
    await new Promise((r) => setTimeout(r));
    await bare.updateComplete;
    expect(bare.shadowRoot!.querySelector<HTMLElement>(".action")!.hidden).toBe(true);
    const host = document.createElement("div");
    new ContextProvider(host, { context: sizeContext, initialValue: "narrow" });
    const withAction = document.createElement("af-notice") as AfNotice;
    withAction.innerHTML = "<button>Verbinden</button>";
    host.append(withAction);
    document.body.append(host);
    await withAction.updateComplete;
    withAction.shadowRoot!.querySelector(".action slot")!.dispatchEvent(new Event("slotchange"));
    await withAction.updateComplete;
    expect(withAction.shadowRoot!.querySelector<HTMLElement>(".action")!.hidden).toBe(false);
  });
});
