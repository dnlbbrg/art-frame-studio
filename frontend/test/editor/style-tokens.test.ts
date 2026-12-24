import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MAT_RGB, matCss } from "../../src/editor/mat-boards";
import { MAT_COLORS } from "../../src/editor/recipe";
// @ts-expect-error plain ESM script without types
import { checkPictureRings, sourceFiles } from "../../lab/look-gate.mjs";
import { cssRule, readFlatCss } from "../support/css-text";

// No colour literal and no ms literal in editor styles and code; every token resolves.
const dir = join(__dirname, "../../src/editor");
const tokens = readFileSync(join(__dirname, "../../src/styles/tokens.css"), "utf8") + readFileSync(join(__dirname, "../../src/styles/tokens-features.css"), "utf8");
// mat-boards.ts holds picture data (the mat colours the server renders), checked against the server below
const files = readdirSync(dir).filter((f) => /\.(css|ts)$/.test(f) && f !== "strings.ts" && f !== "mat-boards.ts");
const COLOUR = /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(/gi;
const MS = /\b\d+(\.\d+)?ms\b/g;

describe("editor stage next to the picture", () => {
  it("keeps the accent away from the stage focus ring (look gate 2) and rings it in the neutral focus ink", () => {
    const fails = (checkPictureRings(sourceFiles()) as string[]).filter((f) => f.includes("src/editor/"));
    expect(fails).toEqual([]);
    const css = readFlatCss(dir, "studio.css");
    expect(css).toMatch(/^\.bezel-area:focus-visible \{ box-shadow: inset 0 0 0 var\(--af-rule-w\) var\(--af-picture-focus\);/m);
  });
});

describe("editor styles use tokens", () => {
  for (const f of files) {
    it(`${f} has no colour or ms literal`, () => {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src.match(COLOUR) ?? []).toEqual([]);
      expect(src.match(MS) ?? []).toEqual([]);
    });
  }

  it("every --af token the editor reads is defined in the panel kit", () => {
    const used = new Set<string>();
    for (const f of files) for (const m of readFileSync(join(dir, f), "utf8").matchAll(/var\((--af-[a-z0-9-]+)/g)) used.add(m[1]!);
    const missing = [...used].filter((t) => !new RegExp(`${t}\\s*:`).test(tokens));
    expect(missing).toEqual([]);
  });

  it("mat board colours match the server render for every mat colour", () => {
    const py = readFileSync(join(__dirname, "../../../custom_components/artframe_studio/imaging_recipe.py"), "utf8");
    const server = Object.fromEntries([...py.matchAll(/"(\w+)": \((\d+), (\d+), (\d+)\)/g)].map((m) => [m[1], [m[2], m[3], m[4]].map(Number)]));
    for (const c of MAT_COLORS) expect([c, [...MAT_RGB[c]]]).toEqual([c, server[c]]);
    expect(matCss("red")).toBe("rgb(143 42 42)");
  });

  it("the white mat is the panel's neutral white, the same as --af-mat", () => {
    expect(matCss("white")).toBe("rgb(255 255 255)");
    expect(tokens).toMatch(/--af-mat: var\(--_ink-white\)/);
    expect(tokens).toMatch(/--_ink-white: #ffffff;/);
  });
});

describe("every frame the editor draws wears the target frame's colour", () => {
  it("studio.css reads a frame colour only as the fallback of --_bezel", () => {
    const css = readFileSync(join(dir, "studio.css"), "utf8");
    const bare = [...css.matchAll(/(.{0,10})var\(--af-frame-(black|walnut|other)\)/g)].filter((m) => !m[1]!.endsWith("--_bezel, "));
    expect(bare.map((m) => m[0])).toEqual([]);
  });

  it("the target's colour is set on #app, so the stage frame and the loading skeleton inherit it", () => {
    const engine = readFileSync(join(dir, "engine.ts"), "utf8");
    expect(engine).toMatch(/of Object\.entries\(bezelVars\(tg\.bezel, hasBoard\(tg\)\)\)\) \$\("#app"\)\.style\.setProperty\(k, v\)/);
    // the skeleton sits inside #app
    const markup = readFileSync(join(dir, "markup.ts"), "utf8");
    expect(markup.indexOf('id="stageLoad"')).toBeGreaterThan(markup.indexOf('<section id="app"'));
  });
});

describe("editor geometry stays true after tokenising", () => {
  const css = readFlatCss(dir, "studio.css");
  const rule = (sel: string): string => cssRule(css, sel);

  it("the compare divider is 28 wide, its line sits at 13 and its grip is centred, in every size", () => {
    const d = rule(".divider");
    expect(d).toContain("--_grip: calc(var(--af-space-6) + var(--af-space-1))");
    expect(d).toContain("margin-left: calc(var(--_grip) / -2)");
    expect(rule(".divider::before")).toContain("left: calc(var(--_grip) / 2 - var(--af-line-w))");
    expect(rule(".divider .grip")).toMatch(/top: calc\(50% - var\(--_grip\) \/ 2\).*width: var\(--_grip\); height: var\(--_grip\)/);
  });

  it("draws no switch of its own: the track is the af-switch component's", () => {
    expect(css).not.toMatch(/^\.switch\b/m);
  });

  it("the sheet grabber is 36 wide and centred on its own width", () => {
    const g = rule(".tpick.sheet::before");
    expect(g).toContain("--_w: calc(var(--af-space-8) + var(--af-space-1))");
    expect(g).toContain("left: calc(50% - var(--_w) / 2); width: var(--_w)");
  });

  it("ruler marks keep the strength that reads at 4.5:1 on the stage and the mat edge keeps its mix of the present surface", () => {
    expect(rule(".rulers span")).toContain("opacity: var(--af-ruler-opacity)");
    expect(tokens).toMatch(/--af-ruler-opacity: 0\.85;/);
    expect(rule(".matte::after")).toContain("var(--af-mat-edge)");
    expect(tokens).toMatch(/--af-mat-edge: color-mix\(in srgb, var\(--af-surface-present\) 14%, transparent\)/);
  });
});
