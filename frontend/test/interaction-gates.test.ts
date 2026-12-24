// @vitest-environment node
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import * as hover from "../lab/gates/hover.mjs";
// @ts-expect-error plain ESM script without types
import * as fields from "../lab/gates/fields.mjs";
// @ts-expect-error plain ESM script without types
import * as tips from "../lab/gates/tooltips.mjs";

const src = join(__dirname, "../src");
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A copy of the source with one file changed, for the "fails on each bad case" half of a gate test. */
function broken(file: string, change: (s: string) => string): { srcDir: string } {
  const dir = mkdtempSync(join(tmpdir(), "af-gate-"));
  dirs.push(dir);
  cpSync(src, dir, { recursive: true });
  const path = join(dir, file);
  const before = readFileSync(path, "utf8");
  const after = change(before);
  expect(after, `the bad case changes ${file}`).not.toBe(before);
  writeFileSync(path, after);
  return { srcDir: dir };
}

/* one record per node: [fill, layer, colour, underline, outline, border, shadow] */
const rest = [["rgba(0, 0, 0, 0) none", "/", "rgb(20, 20, 20)", "none", "none", "- - - -", "none"]];
const tint = [["rgba(0, 0, 0, 0.06) none", "/", "rgb(20, 20, 20)", "none", "none", "- - - -", "none"]];
const tintAndInk = [["rgba(0, 0, 0, 0.06) none", "/", "rgb(200, 30, 30)", "none", "none", "- - - -", "none"]];
const red = [["rgba(0, 0, 0, 0) none", "/", "rgb(200, 30, 30)", "none", "none", "- - - -", "none"]];
const target = (state: string) => ({ where: "af-menu button.item", label: "Umbenennen", state });

describe("hover gate", () => {
  it("passes one cue and fails none, two, an accent ink or a cue on a disabled element", () => {
    expect([...hover.cueDiff(rest, tint)]).toEqual(["fill"]);
    expect(hover.judge(target("rest"), hover.cueDiff(rest, tint), rest, tint)).toBeNull();
    expect(hover.judge(target("rest"), hover.cueDiff(rest, rest), rest, rest)).toMatch(/no hover cue/);
    expect(hover.judge(target("rest"), hover.cueDiff(rest, tintAndInk), rest, tintAndInk)).toMatch(/2 hover cues \(fill and colour\)/);
    expect(hover.judge(target("rest"), hover.cueDiff(rest, red), rest, red, ["rgb(200, 30, 30)"])).toMatch(/accent ink/);
    expect(hover.judge(target("disabled"), hover.cueDiff(rest, tint), rest, tint)).toMatch(/disabled/);
  });

  it("passes the shipped source", () => {
    expect(hover.checkSource({ srcDir: src })).toEqual([]);
  });

  it("fails a hover rule with two cues, a menu without the layer and a link without its underline", () => {
    expect(
      hover
        .checkSource(
          broken("components/af-button-styles.ts", (s) => s.replace("text-decoration-color: currentColor;", "text-decoration-color: currentColor; background-color: var(--af-layer-hover);")),
        )
        .join("\n"),
    ).toMatch(/af-button-styles\.ts: .*variant="link".* sets underline and fill on hover/);
    expect(hover.checkSource(broken("components/af-menu-styles.ts", (s) => s.replace("background-color: var(--af-layer-hover);", "color: var(--af-text);")))).toContain(
      "af-menu: an item does not take the hover layer",
    );
  });

  it("fails an icon button that turns to ink on hover besides its layer, or loses the layer", () => {
    const fail = "af-icon-button: an icon button does not take the hover layer alone";
    expect(
      hover.checkSource(broken("components/af-icon-button.ts", (s) => s.replace("background-color: var(--af-layer-hover);", "background-color: var(--af-layer-hover); color: var(--af-text);"))),
    ).toContain(fail);
    expect(hover.checkSource(broken("components/af-icon-button.ts", (s) => s.replace("background-color: var(--af-layer-hover);", "color: var(--af-text);")))).toContain(fail);
  });

  it("fails a brand that underlines on hover instead of taking the layer", () => {
    const brandFail = "af-toolbar: the brand does not take the hover layer, or underlines on hover";
    expect(hover.checkSource(broken("components/af-toolbar.ts", (s) => s.replace("background-color: var(--af-layer-hover);", "text-decoration-color: currentColor;")))).toContain(brandFail);
  });
});

const place = (x: number, y: number, box = [10, 20, 200, 36], font = "500 18px Roboto") => ({ x, y, w: 180, h: 24, font, box, outline: false });

describe("fields gate", () => {
  it("passes text that stays and fails a moved text, a resized box, a new font or a browser outline", () => {
    expect(fields.shiftOf("Titel", place(14, 25), place(14, 25), "focus")).toEqual([]);
    expect(fields.shiftOf("Titel", place(14, 25), place(14.3, 25), "hover")).toEqual([]);
    expect(fields.shiftOf("Titel", place(14, 25), place(18, 25), "focus")[0]).toMatch(/moves by 4 px across/);
    expect(fields.shiftOf("Titel", place(14, 25), place(14, 25, [8, 18, 204, 40]), "hover")[0]).toMatch(/box changes on hover/);
    expect(fields.shiftOf("Titel", place(14, 25), place(14, 25, undefined, "400 16px Roboto"), "focus")[0]).toMatch(/font changes/);
    expect(fields.shiftOf("Titel", place(14, 25), { ...place(14, 25), outline: true }, "focus")[0]).toMatch(/browser outline/);
  });

  it("passes the shipped source", () => {
    expect(fields.checkSource({ srcDir: src })).toEqual([]);
  });

  it("fails a raw input, a padded hover, an in-place field that does not hang and a value field without a fixed width", () => {
    expect(fields.checkSource(broken("views/library/lib-viewer.ts", (s) => s.replace('<div class="meta">', '<input class="t" /><div class="meta">')))).toContain(
      "views/library/lib-viewer.ts: a raw <input type=text>, use af-field",
    );
    expect(
      fields.checkSource(broken("components/af-field-styles.ts", (s) => s.replace("border-color: var(--af-text-2);", "border-color: var(--af-text-2); padding: 0 var(--af-space-4);"))).join("\n"),
    ).toMatch(/changes the box geometry/);
    expect(fields.checkSource(broken("components/af-field-styles.ts", (s) => s.replace(/margin: calc\(-1 \* \(var\(--af-field-pad-block\)[^;]*;/, "margin: 0;")))).toContain(
      "af-field: the in-place field does not hang by its padding and border, its text leaves the column",
    );
    expect(fields.checkSource(broken("components/af-field-styles.ts", (s) => s.replace("width: calc(var(--_chars) * var(--af-figure-w));", "width: auto;")))).toContain(
      "af-field: a value field's figure has no fixed width, the box would jump with the value",
    );
  });
});

describe("tooltips gate", () => {
  const trigger = [100, 100, 180, 136];
  const ruler = { what: "aria-controls #cDial", box: [60, 150, 760, 200] };
  it("passes a tip beside its trigger and fails one over the trigger or the ruler it explains", () => {
    expect(tips.overlaps("Zoom", { tip: [188, 104, 280, 132], trigger, labels: [ruler] })).toEqual([]);
    expect(tips.overlaps("Zoom", { tip: [120, 144, 220, 172], trigger, labels: [ruler] })).toEqual(['tooltip of "Zoom" covers aria-controls #cDial']);
    expect(tips.overlaps("Zoom", { tip: [150, 110, 260, 130], trigger, labels: [] })).toEqual(['tooltip of "Zoom" covers its trigger']);
  });

  it("passes the shipped source and fails an editor tip that opens below or ignores its neighbours", () => {
    expect(tips.checkSource({ srcDir: src })).toEqual([]);
    expect(tips.checkSource(broken("editor/controls.ts", (s) => s.replace("[cx, r.top - h - 8],\n      [cx, r.bottom + 8],", "[cx, r.bottom + 8],\n      [cx, r.top - h - 8],")))).toContain(
      "editor tooltip: the tip does not open above its trigger",
    );
    expect(tips.checkSource(broken("editor/controls.ts", (s) => s.replace("open.find((p) => cover(p) === 0) ?? ", "")))).toContain(
      "editor tooltip: the tip does not keep off the controls beside its trigger",
    );
  });
});
