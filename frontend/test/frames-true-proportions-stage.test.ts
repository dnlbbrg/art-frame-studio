// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { AfFrame } from "../src/components/af-frame";
import { FRAME_SPECS, frameLook, geometryOf, homeLongest } from "../src/data/frame-specs";
import type { FixtureName } from "../src/data/fixtures";
import { sizeContext, type PanelSize } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { bezelVars, hasBoard, studioTargets } from "../src/editor/targets";
import { setLanguage } from "../src/i18n";
import type { AfFrameDetail } from "../src/views/frames/frame-detail";
import "../src/components/af-frame";
import "../src/views/frames/frame-detail";
import "../src/views/kit-view";
import { cssRules, flatCss } from "./support/css-text";

// Echte Rahmen: no bar at the foot of a frame where nothing is in flight to show, a swapped frame's
// outline that reads on a wall photo and sits on the editor's screen, Gen 1 minis with their mat, a kit row in German.

// Resolve a length or font token to its value in the first :root definition of tokens.css (one var() hop at a time).
function token(name: string): string {
  const css = readFileSync(join(__dirname, "../src/styles/tokens.css"), "utf8");
  const m = css.match(new RegExp(`${name}:\\s*([^;]+?);`));
  if (!m) throw new Error(`token ${name} is not defined`);
  return m[1]!.replace(/var\((--[\w-]+)\)/g, (_, n: string) => token(n));
}
// Every declaration block of the rules whose selector is `selector` in studio.css, joined, the scale tokens resolved.
function rule(css: string, selector: string): string {
  const body = cssRules(flatCss(css), selector);
  expect(body.length).toBeGreaterThan(0);
  return body.replace(/var\((--af-(?:rule-w|line-w|space-\d+))\)/g, (_, n: string) => token(n));
}

beforeAll(() => setLanguage("de"));
afterEach(() => {
  document.body.innerHTML = "";
});

async function rig(fixture: FixtureName, size: PanelSize): Promise<{ store: Store; host: HTMLElement }> {
  const store = new Store();
  await store.start(createMockTransport({ fixture, delayScale: 0 }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  document.body.append(host);
  return { store, host };
}

async function detail(fixture: FixtureName, size: PanelSize, deviceId: string): Promise<{ el: AfFrameDetail; store: Store }> {
  const { store, host } = await rig(fixture, size);
  const el = document.createElement("af-frame-detail") as AfFrameDetail;
  Object.assign(el, { deviceId, basePath: "/af" });
  host.append(el);
  await vi.waitFor(() => expect((el as unknown as { settled: boolean }).settled).toBe(true));
  await el.updateComplete;
  return { el, store };
}

const src = (path: string): string => readFileSync(join(__dirname, "../src", path), "utf8");

describe("the detail stage hangs no bar under the frame", () => {
  for (const size of ["wide", "narrow"] as const) {
    it(`${size}: a frame with a delivery in flight shows it in the ticket, the frame ends at its own edge`, async () => {
      const { el, store } = await detail("default", size, "AA0000000001");
      expect(store.activeDelivery("AA0000000001")).toBeTruthy();
      const frame = el.shadowRoot!.querySelector<AfFrame>(".stage af-frame")!;
      await frame.updateComplete;
      expect(frame.hairline).toBe("");
      expect(frame.shadowRoot!.querySelector(".hairline")).toBeNull();
    });
  }
});

describe("a small frame on the detail stage keeps the readable minimum next to a 31.5 in", () => {
  it("the phone's stage draws the 13.3 in swapped frame at 60 % of the fit box, not at a few dozen pixels", async () => {
    const { el, store } = await detail("mixed", "narrow", "AA0000000002");
    const stage = el.shadowRoot!.querySelector<HTMLElement>(".stage")!;
    Object.defineProperty(stage, "clientWidth", { configurable: true, value: 340 });
    Object.defineProperty(stage, "clientHeight", { configurable: true, value: 320 });
    Object.defineProperty(stage.querySelector(".caption")!, "offsetHeight", { configurable: true, value: 180 });
    (el as unknown as { fitFrame(): void }).fitFrame();
    const drawn = (el as unknown as { frameWidth: number }).frameWidth;
    const look = frameLook(store.frame("AA0000000002")!.info);
    const fit = Math.min(340 * 0.86, (320 - 180) * 0.94);
    const g = geometryOf(look);
    const trueScale = (fit / homeLongest(store.state.frames)) * g.w;
    expect(trueScale).toBeLessThan(45);
    expect(drawn).toBeGreaterThanOrEqual(Math.floor((fit * 0.6 * g.w) / Math.max(g.w, g.h)));
  });
});

describe("a swapped frame's outline reads on a wall photo", () => {
  it("the wall photo sets the outline to the dark of a frame, in both themes", () => {
    const stage = src("views/wall/wall-stage.ts");
    const styles = src("views/wall/wall-stage-styles.ts");
    expect(styles).toMatch(/\.photo\.on-photo af-frame \{\s*--af-frame-other-line: var\(--af-frame-black\);/);
    // the progress bar under a frame: dark on the photo, the strong neutral on the page (white ink in dark)
    expect(styles).toMatch(/\.photo\.on-photo af-frame \{[^}]*--af-in-flight: var\(--af-frame-black\);/);
    expect(stage).toMatch(/class="photo \$\{this\.background \? "on-photo" : ""\}"/);
    const tokens = src("styles/tokens.css");
    expect(tokens).toMatch(/--af-frame-other-line: var\(--af-line-strong\);/);
    expect(tokens).toMatch(/--af-in-flight: var\(--af-strong\);/);
  });
});

describe("the editor stage draws an outline exactly on the screen", () => {
  it("an other target hides the af-frame and places #outline on the screen box", () => {
    const engine = src("editor/engine.ts");
    expect(src("editor/markup.ts")).toMatch(/<div class="outline" id="outline"><\/div>/);
    expect(engine).toMatch(/bz\.style\.visibility = outlineOnly \? "hidden" : "";/);
    expect(engine).toMatch(/Object\.assign\(ol\.style, \{ left: `\$\{scr\.x\}px`, top: `\$\{scr\.y\}px`, width: `\$\{scr\.w\}px`, height: `\$\{scr\.h\}px`/);
    // the outline is 2 px right around the picture, whatever token spells it
    expect(rule(src("editor/studio.css"), ".outline")).toMatch(/box-shadow: 0 0 0 2px var\(--af-frame-other-line\)/);
  });
});

describe("Gen 1 minis in the editor keep their white mat", () => {
  it("a Gen 1 in its own frame draws the thin black face around the mat, a Gen 2 and a swapped frame do not", async () => {
    const { store } = await rig("mixed", "wide");
    const { targets } = studioTargets(store.state.frames, []);
    const gen1 = targets.find((x) => x.look?.gen === 1 && x.look.color === "black")!;
    expect(hasBoard(gen1)).toBe(true);
    expect(bezelVars(gen1.bezel, hasBoard(gen1))).toEqual({ "--_bezel": "var(--af-frame-black)", "--_bezel-line": "var(--af-frame-black)", "--_bezel-mat": "var(--af-frame-mat)" });
    for (const x of targets.filter((t) => !t.look || t.look.gen === 2 || t.look.color === "other")) expect(hasBoard(x)).toBe(false);
    // a generic target has no frame: its mini is the outline the stage draws, not a black face
    for (const x of targets.filter((t) => !t.frame)) expect(x.bezel).toBe("--af-frame-other");
    const css = src("editor/studio.css");
    // the mat is the background (the mat colour first), the mat board is 4 px (--af-space-1) and the face a 1 px inset line
    expect(token("--af-frame-mat")).toBe("#f0f0f0");
    for (const sel of [".tpick .tp-row .mini canvas"]) {
      const r = rule(css, sel);
      expect(r).toMatch(/background: var\(--_bezel-mat, var\(--_bezel, var\(--af-frame-black\)\)\); padding: 4px;/);
      expect(r).toMatch(/inset 0 0 0 1px var\(--_bezel-line, transparent\)/);
    }
  });

  it("small editor labels are at least 12 px (the rulers)", () => {
    const css = src("editor/studio.css");
    // both use the caption role, 500 0.75rem/1rem: 12 px is the floor
    expect(token("--af-type-caption")).toMatch(/^500 0\.75rem\/1rem /);
    expect(rule(css, ".rulers")).toContain("font: var(--af-type-caption)");
  });
});

describe("the kit's scale row is German and shows pictures", () => {
  it("captions name size and colour in German, every frame shows a picture at a readable size", async () => {
    const { store, host } = await rig("default", "wide");
    const kit = document.createElement("af-kit-view") as HTMLElement & { updateComplete: Promise<unknown> };
    host.append(kit);
    await kit.updateComplete;
    const figures = [...kit.shadowRoot!.querySelectorAll(".real figure")];
    const caps = figures.map((f) => f.querySelector("figcaption")!.textContent!.trim());
    expect(caps).toContain("Gen 1, 7,3 Zoll, Schwarz");
    expect(caps).toContain("Gen 2, 7,1 Zoll, Walnuss");
    expect(caps).toContain("Gen 2, 31,5 Zoll, Anderer Rahmen");
    expect(caps.join(" ")).not.toMatch(/black|walnut|other|\d\.\d/);
    const url = store.state.frames.find((f) => f.current_url)!.current_url!;
    const frames = figures.map((f) => f.querySelector<AfFrame>("af-frame")!);
    for (const f of frames) expect(f.src).toBe(url);
    // one scale: the largest frame is 300 px wide, the 7.1 in still well over the 25 px of before
    const widest = Math.max(...frames.map((f) => f.geometry.w));
    expect(widest * frames[0]!.scale).toBeCloseTo(300, 6);
    const small = FRAME_SPECS[2]["7.1"]!.outer[0];
    expect(small * frames[0]!.scale).toBeGreaterThan(60);
  });
});
