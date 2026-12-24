// @vitest-environment happy-dom
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import gate, { checkSource, collect, failures, inPage } from "../lab/gates/alignment.mjs";

type Found = { buttons: string[]; lists: string[]; headings: string[]; measured: Record<string, number> };

/**
 * happy-dom has no layout: every element states its box as data-box="x y w h", and a text run sits where its element
 * starts. That is enough for the gate, which only reads boxes and the first text of a row.
 */
const box = (el: Element | null): DOMRect => {
  const [x = 0, y = 0, w = 0, h = 0] = (el?.getAttribute("data-box") ?? "").split(" ").map(Number);
  return { left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y, toJSON: () => ({}) } as DOMRect;
};
let restore: (() => void)[] = [];
beforeEach(() => {
  const el = Element.prototype.getBoundingClientRect;
  const rects = Range.prototype.getClientRects;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    return box(this);
  };
  Range.prototype.getClientRects = function (this: Range) {
    const n = this.startContainer;
    return [box(n.nodeType === 3 ? n.parentElement : (n as Element))] as unknown as DOMRectList;
  };
  restore = [() => (Element.prototype.getBoundingClientRect = el), () => (Range.prototype.getClientRects = rects)];
});
afterEach(() => {
  restore.forEach((r) => r());
  document.body.innerHTML = "";
});

/** The library import view in its fixed form: one grid, header buttons of one height. */
const fixed = {
  importH: 36,
  syncH: 36,
  headingX: 32,
  subX: 64,
};
function render(o: typeof fixed): void {
  document.body.innerHTML = `
    <div class="actions" data-box="1000 100 400 36">
      <af-button variant="secondary" data-box="1000 ${100 + (36 - o.syncH) / 2} 160 ${o.syncH}">App-Konto verbinden</af-button>
      <af-button variant="secondary" icon="media" data-box="1170 100 200 ${o.importH}">Aus Medien importieren</af-button>
    </div>
    <nav data-box="16 180 248 600">
      <h2 data-box="${o.headingX} 180 200 18">Alben</h2>
      <af-list-item data-box="16 202 248 36"><af-icon data-box="32 210 20 20"></af-icon><span data-box="64 210 120 20">Alle Bilder</span></af-list-item>
      <af-list-item data-box="16 238 248 36"><af-icon data-box="32 246 20 20"></af-icon><span data-box="64 246 120 20">Urlaub</span></af-list-item>
      <h2 data-box="32 290 200 18">Quellen</h2>
      <af-list-item data-box="16 312 248 36"><af-icon data-box="32 320 20 20"></af-icon><span data-box="64 320 120 20">Von Rahmen</span><span slot="trailing" data-box="230 320 10 20">4</span></af-list-item>
      <af-list-item data-box="16 348 248 36"><span data-box="${o.subX} 356 120 20">Büro links</span> <span slot="trailing" data-box="230 356 10 20">1</span></af-list-item>
    </nav>`;
}

describe("alignment gate", () => {
  it("passes the fixed library view and measured every kind", () => {
    render(fixed);
    const found = collect(document) as Found;
    expect(failures(found)).toEqual([]);
    expect(found.measured).toEqual({ buttons: 2, lists: 4, headings: 2 });
  });

  it("fails a shorter button beside a taller one", () => {
    render({ ...fixed, syncH: 28 });
    const found = collect(document) as Found;
    expect(found.buttons).toHaveLength(1);
    expect(found.buttons[0]).toMatch(/"App-Konto verbinden" is 28 px high, "Aus Medien importieren" beside it 36 px/);
  });

  it("fails a group heading indented past the icons of its rows", () => {
    render({ ...fixed, headingX: 36 });
    const found = collect(document) as Found;
    expect(found.headings).toEqual(['nav: "Alben" starts at x 36, the icon of "Alle Bilder" below it at 32']);
  });

  it("leaves the title of a menu sheet out: it sits in the list that opened it, not above the rows", () => {
    render(fixed);
    document.querySelector("nav")!.insertAdjacentHTML("afterbegin", `<af-sheet open data-box="0 700 390 200"><h2 data-box="16 710 60 20">Mehr</h2></af-sheet>`);
    expect((collect(document) as Found).headings).toEqual([]);
  });

  it("fails a sub row whose text starts between the icons and the labels", () => {
    render({ ...fixed, subX: 48 });
    expect((collect(document) as Found).lists).toEqual(['nav: text starts at x 64, but "Büro links 1" at 48']);
  });

  it("runs from the source the lab passes to the browser", async () => {
    render({ ...fixed, syncH: 28 });
    const run = new Function(`return ${inPage}`)() as () => Found;
    expect(failures(run())).toHaveLength(1);
    const ctx = { srcDir: join(__dirname, "../src") };
    expect(await gate.run({ evaluate: async (src: string) => new Function(`return ${src}`)() }, ctx)).toHaveLength(1);
    expect(await gate.run(null, ctx)).toEqual([]);
  });
});

describe("alignment gate: the contract in the source", () => {
  const src = join(__dirname, "../src");
  let copy = "";
  afterEach(() => copy && rmSync(copy, { recursive: true, force: true }));
  /** A copy of the source with one file edited, so the gate can be shown to fail. */
  const broken = (file: string, from: string, to: string): { srcDir: string } => {
    copy = mkdtempSync(join(tmpdir(), "align-src-"));
    cpSync(src, copy, { recursive: true });
    const path = join(copy, file);
    const text = readFileSync(path, "utf8");
    expect(text).toContain(from);
    writeFileSync(path, text.replace(from, to));
    return { srcDir: copy };
  };

  it("passes the shipped source", () => {
    expect(checkSource({ srcDir: src })).toEqual([]);
  });

  it.each([
    ["a button with an icon pads less again", "components/af-button-styles.ts", ".label {", ".btn.has-icon { padding: 0 var(--af-space-2); } .label {", /af-button: \.btn\.has-icon pads/],
    ["the send button pads on its own", "components/af-send-button.ts", "padding: 0 var(--af-button-pad-x);", "padding: 0 var(--af-space-4) 0 var(--af-space-3);", /af-send-button/],
    ["a list row pads with a raw step", "components/af-list-item.ts", "padding: var(--af-row-pad-y) var(--af-row-inset);", "padding: var(--af-row-pad-y) var(--af-space-4);", /af-list-item/],
    [
      "the frame rows start between icon and label",
      "views/library/lib-rail.ts",
      "padding-inline-start: calc(var(--af-lead-w) + var(--af-lead-gap));",
      "padding-inline-start: var(--af-space-4);",
      /Von Rahmen/,
    ],
    [
      "the group heading leaves the row inset",
      "views/library/lib-rail.ts",
      "margin: var(--af-group-gap) var(--af-row-inset) var(--af-group-head-gap);",
      "margin: var(--af-space-4) var(--af-space-5) var(--af-space-1);",
      /group heading/,
    ],
    ["the rail stops hanging", "views/library/library-view-styles.ts", "margin-inline-start: calc(-1 * var(--af-row-inset));", "", /hang/],
    [
      "a quiet button hangs out of the edge again",
      "views/frames/frame-unit.ts",
      ":host([target]) .actions {",
      ".actions af-button { margin-left: calc(-1 * (var(--af-button-pad-x) + var(--af-line-w))); }\n      :host([target]) .actions {",
      /frame-unit.*hangs out/,
    ],
    ["the wall tray hangs out of the edge again", "views/wall/wall-picker.ts", ".tools {", ".tools { margin-left: calc(var(--af-space-3) * -1); }\n.tools {", /wall-picker.*hangs out/],
    [
      "the phone album menu hangs into the gutter",
      "views/library/library-view-styles.ts",
      "padding: 0 var(--af-space-1) 0 var(--af-gutter);",
      "padding: 0 var(--af-space-1) 0 calc(var(--af-gutter) - var(--af-button-pad-x) - var(--af-line-w));",
      /phone/,
    ],
    ["the bottom sheet title keeps its own inset", "components/af-sheet-styles.ts", "padding-inline-start: var(--af-sheet-inset);", "padding-inline-start: var(--af-space-5);", /af-sheet/],
    ["the menu items in a sheet stop hanging", "components/af-menu-styles.ts", "margin-inline: calc(-1 * var(--af-space-3));", "margin-inline: 0;", /af-menu/],
    ["the onboarding frames lose their column", "views/onboarding/onboarding-view-styles-part2.ts", "inline-size: var(--af-thumb-xs);", "", /onboarding/],
  ])("fails when %s", (_name, file, from, to, message) => {
    expect(checkSource(broken(file, from, to)).join("\n")).toMatch(message);
  });
});
