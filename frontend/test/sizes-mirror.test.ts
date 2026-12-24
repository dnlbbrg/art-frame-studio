import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SIZE } from "../src/styles/sizes";
import { DUR, OPACITY, SCALE, SHIFT, STAGGER, translatePx } from "../src/styles/motion";

/**
 * The numbers TypeScript keeps for lengths, shifts, scales and opacities (`SIZE`, `SHIFT`, `SCALE`, `OPACITY`,
 * `DUR`) mirror tokens of tokens.css. A value changed on one side only would make a grid compute one tile width
 * while CSS draws another, so each entry is read against its token here.
 */

const tokens = readFileSync(join(__dirname, "../src/styles/tokens-features.css"), "utf8") + readFileSync(join(__dirname, "../src/styles/tokens.css"), "utf8");
// the light theme block: from `:host {` to the dark block
const light = tokens.slice(tokens.indexOf(":host {"), tokens.indexOf(":host([dark])"));

/** Value of a custom property in the light block, `var()` references followed. */
export function resolve(css: string, name: string): string {
  const m = css.match(new RegExp(`(?:^|\\s)${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`${name} is not declared`);
  const value = (m[1] as string).replace(/\/\*[\s\S]*?\*\//g, "").trim();
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  return ref ? resolve(css, ref[1] as string) : value;
}

/** A token as a number: `160px` and `0.42` are 160 and 0.42, `140ms` is 140. */
export function numberOf(css: string, name: string): number {
  const value = resolve(css, name);
  expect(value, name).toMatch(/^-?[\d.]+(px|ms)?$/);
  return parseFloat(value);
}

const SIZE_TOKEN: Record<keyof typeof SIZE, string> = {
  tileCaption: "--af-tile-caption",
  gap: "--af-space-3",
  gapNarrow: "--af-space-0",
  selbarH: "--af-toolbar-h",
  stripGap: "--af-space-2",
  thumbLg: "--af-thumb-lg",
  rowTarget: "--af-row-target",
  rowTargetMedium: "--af-row-target-medium",
  rowTargetNarrow: "--af-row-target-narrow",
  rowTargetPinch: "--af-row-target-pinch",
  frameMini: "--af-frame-mini",
  tileMin: "--af-tile-min",
  dragGhost: "--af-drag-ghost",
  dragGhostNarrow: "--af-drag-ghost-narrow",
  dragFinger: "--af-drag-finger",
  dragHoverOut: "--af-drag-hover-out",
  dragSeatOut: "--af-drag-seat-out",
};

describe("sizes mirror", () => {
  it("resolves a token through var() references", () => {
    expect(numberOf(":host { --a: var(--b); --b: 12px; }", "--a")).toBe(12);
  });

  it("every SIZE entry equals its token", () => {
    for (const [key, token] of Object.entries(SIZE_TOKEN)) {
      expect(SIZE[key as keyof typeof SIZE], `SIZE.${key} against ${token}`).toBe(numberOf(light, token));
    }
  });

  it("maps every SIZE entry, so a new entry cannot go unchecked", () => {
    expect(Object.keys(SIZE_TOKEN).sort()).toEqual(Object.keys(SIZE).sort());
  });

  it("SHIFT, SCALE, OPACITY and DUR equal their tokens", () => {
    const shift = { sibling: "--af-shift-sibling", push: "--af-shift-push", under: "--af-shift-under", tab: "--af-shift-tab", menu: "--af-shift-menu", toast: "--af-shift-toast" } as const;
    for (const [k, token] of Object.entries(shift)) expect(SHIFT[k as keyof typeof SHIFT], token).toBe(numberOf(light, token));
    const scale = {
      press: "--af-press-scale",
      select: "--af-select-scale",
      ghost: "--af-ghost-scale",
      lift: "--af-lift-scale",
      pop: "--af-pop-scale",
      drop: "--af-drop-scale",
      handle: "--af-handle-scale",
      dialog: "--af-dialog-scale",
      knobLong: "--af-knob-long",
      knobFlat: "--af-knob-flat",
    } as const;
    for (const [k, token] of Object.entries(scale)) expect(SCALE[k as keyof typeof SCALE], token).toBe(numberOf(light, token));
    expect(Object.keys(scale).sort()).toEqual(Object.keys(SCALE).sort());
    expect(OPACITY.ghost).toBe(numberOf(light, "--af-ghost-opacity"));
    expect(OPACITY.dimStale).toBe(numberOf(light, "--af-dim-stale"));
    expect(DUR.press).toBe(numberOf(light, "--af-dur-press"));
    expect(DUR.fast).toBe(numberOf(light, "--af-dur-fast"));
    expect(DUR.base).toBe(numberOf(light, "--af-dur-base"));
    expect(DUR.exit).toBe(numberOf(light, "--af-dur-exit"));
    expect(DUR.knobPress).toBe(numberOf(light, "--af-dur-knob-press"));
    expect(DUR.knobTravel).toBe(numberOf(light, "--af-dur-knob-travel"));
    expect(DUR.handover).toBe(numberOf(light, "--af-dur-handover"));
    expect(STAGGER.list).toBe(numberOf(light, "--af-stagger"));
    expect(STAGGER.chart).toBe(numberOf(light, "--af-stagger-chart"));
  });

  it("translatePx writes a translate() in whole CSS px for a runtime coordinate", () => {
    expect(translatePx(12, -3.5)).toBe("translate(12px, -3.5px)");
  });
});
