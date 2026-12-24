// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { AfFrame } from "../src/components/af-frame";
import { frameLook } from "../src/data/frame-specs";
import { buildFixture, FIXTURE_NAMES, type FixtureName } from "../src/data/fixtures";
import { sizeContext, type PanelSize } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { bezelVars, stageFrame, stageLook, studioTargets } from "../src/editor/targets";
import { setLanguage, t } from "../src/i18n";
import type { AfFrameDetail } from "../src/views/frames/frame-detail";
import "../src/components/af-frame";
import "../src/views/frames/frame-detail";
import "../src/views/kit-view";
import { readFlatCss } from "./support/css-text";

// Every place that draws or names the physical frame agrees with the others.

beforeAll(() => setLanguage("de"));
afterEach(() => {
  document.body.innerHTML = "";
});

async function rig(fixture: FixtureName = "default", size: PanelSize = "wide"): Promise<{ store: Store; host: HTMLElement }> {
  const store = new Store();
  await store.start(createMockTransport({ fixture, delayScale: 0 }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  document.body.append(host);
  return { store, host };
}

async function detail(fixture: FixtureName, size: PanelSize = "wide", deviceId?: string, mat?: number): Promise<ShadowRoot> {
  const { store, host } = await rig(fixture, size);
  // no fixture frame carries a digital border: a test that needs one sets it
  if (mat !== undefined) store.state.frames.find((f) => f.info.device_id === deviceId)!.info.mat_percent = mat;
  const el = document.createElement("af-frame-detail") as AfFrameDetail;
  Object.assign(el, { deviceId: deviceId ?? store.state.frames[0]!.info.device_id, basePath: "/af" });
  host.append(el);
  await vi.waitFor(() => expect((el as unknown as { settled: boolean }).settled).toBe(true));
  await el.updateComplete;
  return el.shadowRoot!;
}

/** The section of the detail page whose heading is `heading`. */
const sectionOf = (root: ShadowRoot, heading: string): Element | undefined => [...root.querySelectorAll("section.sec")].find((s) => s.querySelector(".sec-head h2")?.textContent?.trim() === heading);

describe("size, frame colour and mat have their own section on the frame's page", () => {
  for (const size of ["wide", "narrow"] as const) {
    it(`${size}: under "Größe und Rahmen", not under "Ausrichtung"`, async () => {
      const root = await detail("default", size);
      const own = sectionOf(root, t("frames.physical.title"));
      expect(own?.querySelector("af-frame-physical")).toBeTruthy();
      expect(sectionOf(root, t("frames.orientation"))?.querySelector("af-frame-physical")).toBeFalsy();
    });
  }

  it("a non-admin sees the facts read-only", async () => {
    const root = await detail("nonadmin");
    const physical = sectionOf(root, t("frames.physical.title"))?.querySelector("af-frame-physical");
    expect(physical?.hasAttribute("readonly")).toBe(true);
    await (physical as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    const shadow = physical!.shadowRoot!;
    expect(shadow.querySelector("af-segmented")).toBeNull();
    const facts = [...shadow.querySelectorAll(".value")].map((v) => v.textContent?.trim());
    expect(facts).toHaveLength(3);
    expect(facts[0]).toMatch(/Zoll/);
  });

  it("the note about an assumed size names that section, never the settings sheet that has no size", () => {
    for (const n of [1, 3]) {
      const copy = t("frames.assumed", { n });
      expect(copy).toContain(t("frames.physical.title"));
      expect(copy).not.toContain(t("frames.settings.title"));
      expect(t("frames.assumedViewer", { n })).not.toMatch(/festlegen|Festlegen/);
      expect(copy).not.toMatch(/gezeichnet/);
      expect(copy).toMatch(/^Bei .* fehlt die Größe\. (Sie erscheinen|Er erscheint) mit/);
    }
  });
});

describe("the frame colour choice stays readable on a phone", () => {
  // af-segmented cuts a label that does not fit. At 390 px a segment of two holds about 15 characters,
  // so "Walnuss (Werkszustand)" read "Walnuss (Werkszus..."; the factory state goes into a helper line.
  for (const [gen, id] of [
    ["Gen 1", "AA0000000001"],
    ["Gen 2", "AA0000000003"],
  ] as const) {
    it(`${gen}: segments carry the plain colour names, the factory state is a full helper line`, async () => {
      const root = await detail("default", "narrow", id);
      const physical = sectionOf(root, t("frames.physical.title"))?.querySelector("af-frame-physical");
      await (physical as unknown as { updateComplete: Promise<unknown> }).updateComplete;
      const segmented = physical!.shadowRoot!.querySelectorAll("af-segmented")[1] as unknown as { options: { label: string }[] };
      const labels = segmented.options.map((o) => o.label);
      for (const label of labels) {
        expect(label).not.toContain(t("frames.color.factory", { color: "" }).trim());
        expect(label.length).toBeLessThanOrEqual(t("frames.color.other").length);
      }
      const helpers = [...physical!.shadowRoot!.querySelectorAll(".helper")].map((h) => h.textContent?.trim());
      expect(helpers.some((h) => h?.includes(labels[0]!) && /Werkszustand/.test(h))).toBe(true);
    });
  }
});

describe("the editor draws a frame of unknown colour as an outline only", () => {
  it("a target in another frame gets no face, only the edge line, in the minis", async () => {
    const { store } = await rig("mixed");
    const other = store.state.frames.find((f) => frameLook(f.info).color === "other")!;
    const { targets } = studioTargets(store.state.frames, []);
    const target = targets.find((x) => x.id === other.info.device_id)!;
    expect(bezelVars(target.bezel)).toEqual({ "--_bezel": "transparent", "--_bezel-line": "var(--af-frame-other-line)", "--_bezel-mat": "transparent" });
    const walnut = targets.find((x) => x.bezel === "--af-frame-walnut")!;
    expect(bezelVars(walnut.bezel)).toEqual({ "--_bezel": "var(--af-frame-walnut)", "--_bezel-line": "transparent", "--_bezel-mat": "var(--af-frame-walnut)" });
  });

  it("every frame drawing in studio.css draws the edge line, and the engine sets them all", () => {
    const dir = join(__dirname, "../src/editor");
    const css = readFileSync(join(dir, "studio.css"), "utf8");
    const rules = [...css.matchAll(/([^{}]+)\{([^}]*var\(--_bezel,[^}]*)\}/g)];
    expect(rules.length).toBe(2);
    for (const [, sel, body] of rules) expect([sel!.trim(), body!.includes("var(--_bezel-line")]).toEqual([sel!.trim(), true]);
    const engine = readFileSync(join(dir, "engine.ts"), "utf8");
    expect(engine).not.toMatch(/--_bezel:var\(\$\{/);
    expect(engine).toMatch(/bezelVars\(tg\.bezel, hasBoard\(tg\)\)/);
  });
});

describe("the editor stage draws each target's frame in true proportions", () => {
  it("Gen 1 a thin face and a wide mat, Gen 2 a wide walnut face and no mat, around the same screen", async () => {
    const { store } = await rig("default");
    const { targets } = studioTargets(store.state.frames, []);
    const gen1 = targets.find((x) => x.look?.gen === 1 && x.orient === "portrait")!;
    const gen2 = targets.find((x) => x.look?.gen === 2 && x.orient === "portrait")!;
    // the 3 : 4 screen of the editor, 20.3 x 27 cm
    const a = stageFrame(stageLook(gen1), 203, 270);
    const b = stageFrame(stageLook(gen2), 203, 270);
    // Gen 1 13.3 portrait: 310 x 410 outer around a 198 x 266 mat opening
    expect(a.w / a.holeW).toBeCloseTo(310 / 198, 5);
    expect(a.h / a.holeH).toBeCloseTo(410 / 266, 5);
    // Gen 2 13.3 portrait: 267 x 335 outer around a 201 x 269 display area
    expect(b.w / b.holeW).toBeCloseTo(267 / 201, 5);
    expect(a.w).toBeGreaterThan(b.w);
    // the window covers the screen up to the sliver the panel does not show
    for (const f of [a, b]) {
      expect(f.holeW).toBeLessThanOrEqual(203 + 1e-9);
      expect(f.holeH).toBeLessThanOrEqual(270 + 1e-9);
      expect(Math.max(f.holeW / 203, f.holeH / 270)).toBeCloseTo(1, 9);
    }
    expect(stageLook(gen1)).toMatchObject({ gen: 1, color: "black" });
    expect(stageLook(gen2)).toMatchObject({ gen: 2, color: "walnut" });
  });

  it("an other frame and a generic target are an outline exactly on the screen, even on a window of another aspect", async () => {
    const { store } = await rig("mixed");
    const { targets } = studioTargets(store.state.frames, []);
    const other = targets.find((x) => x.look?.color === "other")!;
    for (const x of [other, targets.find((t) => !t.frame)!]) {
      const f = stageFrame(stageLook(x), 270, 203);
      expect(stageLook(x).color).toBe("other");
      // the window (266 x 198 for a Gen 1) is not 4 : 3, an outline around it stood off the picture
      expect([f.w, f.h, f.holeW, f.holeH]).toEqual([270, 203, 270, 203]);
    }
  });

  it("the stage frame is af-frame with its window masked open, never a fixed bezel", () => {
    const dir = join(__dirname, "../src/editor");
    const engine = readFileSync(join(dir, "engine.ts"), "utf8");
    expect(readFileSync(join(dir, "markup.ts"), "utf8")).toMatch(/<af-frame class="bezel" id="bezel"/);
    expect(engine).not.toMatch(/BEZEL_CM/);
    const css = readFlatCss(dir, "studio.css");
    expect(css).toMatch(/\.bezel \{[^}]*mask: [^;]*var\(--_hole-w, 0\) var\(--_hole-h, 0\)[^;]*exclude/);
  });

  it("the photo beyond the crop is hidden at rest, dimmed only while the crop moves", () => {
    const engine = readFileSync(join(__dirname, "../src/editor/engine.ts"), "utf8");
    expect(engine).toMatch(/const outA = S\.overview \? [\d.]+ : S\.interacting \|\| S\.g\.pan \|\| S\.g\.resize \? [\d.]+ : 0;/);
  });
});

describe("the kit's frame alone is drawn from its frame", () => {
  it("passes generation, size, colour and orientation", async () => {
    const { store, host } = await rig("mixed");
    const kit = document.createElement("af-kit-view") as HTMLElement & { updateComplete: Promise<unknown> };
    host.append(kit);
    await kit.updateComplete;
    const frame = kit.shadowRoot!.querySelector<AfFrame>("#states .framed af-frame")!;
    const look = frameLook(store.state.frames.find((f) => f.current_url)!.info);
    expect([frame.gen, frame.size, frame.color, frame.orientation]).toEqual([look.gen, look.size, look.color, look.orientation]);
  });
});

describe("the Gen 2 walnut moulding: layers, seams, grain and tokens", () => {
  const css = (customElements.get("af-frame") as unknown as { styles: { cssText: string }[] }).styles.map((x) => x.cssText).join("\n");
  const tokens = readFileSync(join(__dirname, "../src/styles/tokens.css"), "utf8");
  const rule = (sel: string): string => css.match(new RegExp(`${sel.replace(/[.:()[\]]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

  it("each bar carries the stepped profile: arris, lip, lip edge, cove, bevel, inner arris, rabbet", () => {
    const bar = rule(".frame.stepped .bar");
    for (const part of ["--_e0", "--_lip", "--_cove0", "--_bev0", "--_bev1", "--_inner", "--af-frame-rabbet"]) expect(bar, part).toContain(part);
    // the only repeating gradient is the faint line grain of the small sizes
    expect(css.replace(/@container \(width < 160px\)[\s\S]*?\n {2}\}\n/, "")).not.toMatch(/repeating-/);
  });

  it("the cove falls into the bevel as one ramp, no hard step", () => {
    const bar = rule(".frame.stepped .bar");
    expect(bar).toMatch(/var\(--_cove0\) 14\.2%,\s*var\(--_catch\) 18\.5%,\s*var\(--_bev0\) 27%/);
    // the curved highlight across the cove: lit side catches the light on top and left, turns away on bottom and right
    expect(css).toMatch(/\.bar\.t,\s*\.frame\.stepped \.bar\.l\s*\{[^}]*--_catch: var\(--af-frame-walnut-inner-shade\)/);
    expect(css).toMatch(/\.bar\.b,\s*\.frame\.stepped \.bar\.r\s*\{[^}]*--_catch: var\(--af-frame-walnut-sight-lit\)/);
  });

  it("the grain is a shared raster tile behind a URL token, horizontal on top and bottom, vertical on the sides, over a solid wood colour", () => {
    const grain = rule(".frame.stepped .bar::before");
    expect(grain).toContain("background: var(--_gi) var(--_gp) / var(--_gz) repeat");
    // the tile carries its own strength in its alpha: no opacity knob
    expect(grain).not.toContain("opacity");
    expect(grain).not.toContain("mask");
    expect(rule(".frame.stepped .bar.t,\n  .frame.stepped .bar.b")).toContain("--_gi: var(--af-frame-walnut-grain-h)");
    expect(rule(".frame.stepped .bar.l,\n  .frame.stepped .bar.r")).toContain("--_gi: var(--af-frame-walnut-grain-v)");
    // the solid colour fallback is the bar's own profile gradient: a tile that fails to load leaves plain wood
    expect(rule(".frame.stepped .bar")).toContain("var(--_profile)");
    expect(rule(".frame.stepped .bar")).toContain("var(--_lip) 3.4% 10.5%");
    // the URLs live in tokens, the same two files for every frame, served from the materials folder
    expect(tokens).toMatch(/--af-frame-walnut-grain-h: url\("\/artframe_studio_static\/materials\/walnut-grain-h\.webp"\)/);
    expect(tokens).toMatch(/--af-frame-walnut-grain-v: url\("\/artframe_studio_static\/materials\/walnut-grain-v\.webp"\)/);
    for (const bar of ["t", "b", "l", "r"]) expect(css).toMatch(new RegExp(`\\.bar\\.${bar}\\s*\\{[^}]*--_across:`));
  });

  it("no runtime noise is left: no feTurbulence, no SVG data URI, no per-frame filter in the frame", () => {
    expect(css).not.toContain("feTurbulence");
    expect(css).not.toContain("data:image");
    expect(css).not.toMatch(/filter:\s*url\(/);
  });

  it("each board has its own tone, and the top bar a satin sheen", () => {
    for (const bar of ["t", "l", "r", "b"]) expect(css, bar).toMatch(new RegExp(`\\.frame\\.stepped \\.bar\\.${bar}\\s*\\{\\s*--_tone:`));
    expect(css).toMatch(/\.frame\.stepped \.bar\.t\s*\{[^}]*var\(--af-frame-walnut-sheen\)/);
    expect(rule(".frame.stepped .bar")).toContain("background: linear-gradient(var(--_tone), var(--_tone)), var(--_sheen), var(--_profile)");
  });

  it("the mitre seam is soft: a token that fades into the wood, not a hard black line", () => {
    expect(rule(".frame.stepped .bar::after")).toContain("var(--af-frame-walnut-seam) 50%, transparent calc(");
    expect(tokens).toMatch(/--af-frame-walnut-seam: color-mix\(in srgb, var\(--af-frame-walnut-groove\) 30%, transparent\)/);
  });

  it("every mitre has a joint line on both bars that meet there", () => {
    for (const bar of ["t", "b", "l", "r"]) {
      const joints = rule(`.frame.stepped .bar.${bar}::after`).match(/linear-gradient\(to [a-z ]+, var\(--_j\)\)/g) ?? [];
      expect(joints, bar).toHaveLength(2);
    }
  });

  it("below 160 px the grain texture is dropped and a slim moulding stays: light lip, darker inner bevel, thin inner edge", () => {
    const small = css.match(/@container \(width < 160px\)\s*\{([\s\S]*?)\n\s{2}\}\n/)?.[1] ?? "";
    expect(small).toMatch(/\.bar::before\s*\{\s*display: none/);
    expect(small).toContain("var(--af-frame-walnut-small-lip) 0 18%");
    expect(small).toContain("var(--af-frame-walnut-small-bevel-end) calc(100% - var(--af-line-w))");
    expect(small).toContain("var(--_inner) calc(100% - var(--af-line-w))");
    // wood, not a smooth bevel: faint dark lines along the bar instead of the grain image
    expect(small).toContain("repeating-linear-gradient(var(--_across)");
    expect(small).not.toContain("var(--_cove0)");
  });

  it("the profile has soft steps and a sight edge: no hard dark pinstripe on the shaded bars, a cove that falls to the picture", () => {
    const profile = rule(".frame.stepped .bar");
    // no stop pair at the same position that would draw a hard line: every colour change is a ramp
    expect(profile).toContain("var(--_e1) 12.5%,\n      var(--_cove0) 14.2%,\n      var(--_catch) 18.5%,\n      var(--_bev0) 27%");
    expect(profile).toContain("var(--_sight) 96.2%");
    expect(css).toMatch(/\.bar\.b,\s*\.frame\.stepped \.bar\.r\s*\{[^}]*--_e0: var\(--af-frame-walnut-edge-soft\)[^}]*--_e1: var\(--af-frame-walnut-step-soft\)/);
    expect(tokens).toMatch(/--af-frame-walnut-edge-soft: color-mix\(in srgb, var\(--af-frame-walnut-groove\) 38%/);
    // the shaded bars never use the near black groove as a line colour
    expect(css).not.toMatch(/--_e[01]: var\(--af-frame-walnut-groove\)/);
  });

  it("the picture is set in: a recess shadow above it and no uniform outline around it", () => {
    expect(rule(".frame.stepped .screen")).toBe("");
    expect(rule(".frame.stepped .screen::after")).toContain("var(--af-frame-recess)");
  });

  it("the profile reads only tokens: no hex or rgb literal", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
    for (const name of ["arris", "cove-lit", "cove-shade", "groove", "grain-h", "grain-v", "tone-light", "tone-dark", "sheen", "ring"]) expect(tokens, name).toContain(`--af-frame-walnut-${name}:`);
    for (const name of ["rabbet", "recess", "cast-contact", "cast-drop"]) expect(tokens, name).toContain(`--af-frame-${name}:`);
    expect(tokens).not.toContain("--af-grain-fade");
  });

  it("the walnut is the vendor's warm red-brown (red over green over blue, clearly warm), not a grey taupe", () => {
    for (const name of ["af-frame-walnut", "af-frame-walnut-hi", "af-frame-walnut-lo"]) {
      const hex = tokens.match(new RegExp(`--${name}:\\s*#([0-9a-f]{6});`))?.[1] ?? "000000";
      const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
      expect(r > g && g > b, name).toBe(true);
      expect(r - b, name).toBeGreaterThanOrEqual(30);
      expect(r - b, name).toBeLessThan(90);
      // the vendor wood is a cool red-violet brown (hue about 10 degrees), not an orange tan (hue 25 and up)
      expect((60 * (g - b)) / (r - b), name).toBeLessThan(16);
    }
  });

  it("the cast shadow is drawn for a Gen 1 and a Gen 2 on a wall, not for another frame", async () => {
    for (const [gen, color, cast] of [
      [2, "walnut", true],
      [1, "black", true],
      [2, "other", false],
    ] as const) {
      const el = document.createElement("af-frame") as AfFrame;
      Object.assign(el, { gen, color, shadow: true });
      document.body.append(el);
      await el.updateComplete;
      expect(!!el.shadowRoot!.querySelector(".frame > .cast"), `${gen} ${color}`).toBe(cast);
      el.remove();
    }
  });
});

describe("the digital white border is never told or drawn as a mat", () => {
  it("Gen 2 with a white border: the mat line says none and a helper names the digital border", async () => {
    const root = await detail("default", "wide", "AA0000000003", 8);
    const physical = sectionOf(root, t("frames.physical.title"))?.querySelector("af-frame-physical");
    await (physical as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    const text = physical!.shadowRoot!.textContent ?? "";
    expect(text).toContain(t("frames.mat.gen2"));
    expect(text).toContain(t("frames.settings.mat"));
    expect(text).toMatch(/kein Passepartout/);
  });

  it("without a white border there is no such helper", async () => {
    const root = await detail("default", "wide", "AA0000000004");
    const physical = sectionOf(root, t("frames.physical.title"))?.querySelector("af-frame-physical");
    await (physical as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(physical!.shadowRoot!.textContent ?? "").not.toMatch(/kein Passepartout/);
  });

  it("the border inside the window has no cut edge where it meets the picture", () => {
    const css = (customElements.get("af-frame") as unknown as { styles: { cssText: string }[] }).styles.map((x) => x.cssText).join("\n");
    expect(css).not.toMatch(/\.mat\.has-mat::after/);
  });
});

describe("no fixture picture carries a digital white border", () => {
  it("so no Gen 2 ever seems to wear a mat and no Gen 1 a second one", () => {
    const bordered = FIXTURE_NAMES.flatMap((name) =>
      buildFixture(name, Date.now())
        .bootstrap.frames.filter((f) => f.info.mat_percent > 0)
        .map((f) => `${name}: ${f.info.name}`),
    );
    expect(bordered).toEqual([]);
  });
});

describe("a swapped Gen 1 frame claims no mat it does not draw", () => {
  it("the mat line says unknown, the drawing has no board", async () => {
    const root = await detail("mixed", "wide", "AA0000000002");
    const physical = sectionOf(root, t("frames.physical.title"))?.querySelector("af-frame-physical");
    await (physical as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    const text = physical!.shadowRoot!.textContent ?? "";
    expect(text).not.toContain(t("frames.mat.gen1", { w: "26,6", h: "19,8" }));
    expect(text).toMatch(/Unbekannt, es gehört zum anderen Rahmen/);
    const drawn = root.querySelector<AfFrame>("af-frame[color=other]");
    expect(drawn).toBeTruthy();
    await drawn!.updateComplete;
    expect(drawn!.shadowRoot?.querySelector(".board")).toBeNull();
  });
});
