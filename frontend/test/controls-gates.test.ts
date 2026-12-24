import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { colourOf, ratios, themes } from "../lab/gate-dom.mjs";
// @ts-expect-error plain ESM script without types
import * as activeStates from "../lab/gates/active-states.mjs";
// @ts-expect-error plain ESM script without types
import * as buttons from "../lab/gates/buttons.mjs";

const src = join(__dirname, "../src");
let copy = "";
afterEach(() => copy && rmSync(copy, { recursive: true, force: true }));

/** A copy of the components folder with one file edited, so a gate can be shown to fail. */
function broken(file: string, edit: (s: string) => string): { srcDir: string } {
  copy = mkdtempSync(join(tmpdir(), "gate-src-"));
  cpSync(join(src, "components"), join(copy, "components"), { recursive: true });
  const path = join(copy, "components", `${file}.ts`);
  writeFileSync(path, edit(readFileSync(path, "utf8")));
  return { srcDir: copy };
}

describe("gate helpers", () => {
  it("resolves a token through var() chains in both themes", () => {
    const { light, dark } = themes();
    expect(colourOf("--af-primary", light)).toEqual([0, 0, 0]);
    expect(colourOf("--af-primary", dark)).toEqual([214, 214, 214]);
    expect(colourOf("--af-no-such-token", light)).toBeNull();
  });

  it("measures the rest step and the marks", () => {
    const [light, dark] = ratios("--af-text", "--af-rest");
    expect(light!.ratio).toBeGreaterThanOrEqual(2);
    expect(dark!.ratio).toBeGreaterThanOrEqual(2);
    for (const { ratio } of ratios("--af-place-mark", "--af-surface-raised")) expect(ratio).toBeGreaterThanOrEqual(3);
  });
});

describe("active-states gate", () => {
  it("passes on the shipped components", () => {
    expect(activeStates.checkSource({ srcDir: src })).toEqual([]);
  });

  it("fails when a chosen menu item gets a fill; hover and press take the row layer", () => {
    const ctx = broken("af-menu-styles", (s) => s.replace('.item[aria-checked="true"] {', '.item[aria-checked="true"] { background-color: var(--af-layer-hover);'));
    const fails = activeStates.checkSource(ctx);
    expect(fails).toHaveLength(1);
    expect(fails[0]).toMatch(/af-menu.*aria-checked.*paints a fill in a state/);
  });

  it("fails when the bottom navigation washes the current item again", () => {
    const ctx = broken("af-bottom-nav", (s) => s.replace('a[aria-current="page"] {', 'a[aria-current="page"] { background-color: var(--af-selected-wash);'));
    expect(activeStates.checkSource(ctx).join("\n")).toMatch(/af-bottom-nav/);
  });
});

describe("buttons gate", () => {
  it("passes on the shipped components", () => {
    expect(buttons.checkSource({ srcDir: src })).toEqual([]);
  });

  it("fails when a button underlines on hover again", () => {
    const ctx = broken("af-button-styles", (s) => s.replace(/:hover([^{]*)\{/, ":hover$1{ text-decoration: underline;"));
    expect(buttons.checkSource(ctx).join("\n")).toMatch(/af-button-styles: hover underlines/);
  });

  it("fails when the confirm button goes back to an alias rank", () => {
    const ctx = broken("af-confirm", (s) => s.replace('variant="destructive"', 'variant="danger"'));
    expect(buttons.checkSource(ctx).join("\n")).toMatch(/af-confirm/);
  });
});
