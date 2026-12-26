// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../src/editor/strings";
import { setLanguage, t } from "../../src/i18n";
import { writeDraft, readDraft } from "../../src/editor/drafts";
import { deepActiveElement } from "../../src/styles/focus";
import { FRAME_PX } from "../../src/editor/geometry";
import { defaultRecipe, fromV2, type Recipe } from "../../src/editor/recipe";
import { cropOf, fakeGl, mountRig, pressDialog, settle, stubStudioEnvironment, type Rig } from "../support/editor-rig";

beforeEach(stubStudioEnvironment);
afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const exposed = (v: number): Recipe => {
  const rec = defaultRecipe();
  rec.tone.exposure = v;
  return rec;
};
const storeDraft = (): void => {
  const step = (rec: Recipe, label: string) => ({ rec, label, tool: "light", target: "landscape" });
  writeDraft("i", { rec: exposed(30), baseRev: 0, at: Date.now(), hist: [step(defaultRecipe(), "Start"), step(exposed(30), "Belichtung")], hi: 1 });
};
const setShadows = (r: Rig, v: number): void => {
  r.d.setTool("light");
  r.d.setItem("shadows");
  const dial = r.$("#cDial");
  for (let i = 0; i < v; i += 1) dial.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
};

describe("draft banner", () => {
  it("restores on top of an edit made under the banner, so undo brings that edit back", async () => {
    storeDraft();
    const rig = await mountRig();
    setShadows(rig, 3);
    rig.$("#btnDraftRestore").click();
    expect(rig.d.S.rec.tone.exposure).toBe(30);
    rig.d.undo();
    expect(rig.d.S.rec.tone.shadows).toBe(3);
    expect(rig.d.S.rec.tone.exposure).toBe(0);
  });
  it("keeps a draft of the unsaved edit when the old one is discarded", async () => {
    storeDraft();
    const rig = await mountRig();
    setShadows(rig, 3);
    rig.$("#btnDraftDiscard").click();
    expect(readDraft("i")?.rec.tone.shadows).toBe(3);
    expect(readDraft("i")?.rec.tone.exposure).toBe(0);
  });
});

// the stage draws the screen in centimetres (20.3 x 27.0), the file is 1200 x 1600: a tolerance of a few pixels
describe("saving a crop inside a mat", () => {
  it.each([
    ["landscape", 10],
    ["landscape", 45],
    ["portrait", 10],
  ] as const)("reopens a %s crop straightened by %i degrees as the stage showed it", async (target, angle) => {
    const recipe = defaultRecipe();
    recipe.mat = { pct: 20, color: "white" };
    recipe.angle = angle;
    const key = target === "portrait" ? "3:4" : "4:3";
    recipe.crops[key] = { cx: 0.5, cy: 0.4, z: 1 };
    const natural: [number, number] = [800, 1200];
    const rig = await mountRig({ natural, recipe });
    rig.d.setTarget(target);
    const shown = cropOf(rig);
    setShadows(rig, 1);
    rig.$("#btnSaveMain").click();
    await settle();
    const wire = rig.saves[0]!;
    // the server reads the stored size as a zoom over the fill of the plain frame box
    const [fw, fh] = FRAME_PX[key];
    const frameFill = Math.min(natural[0], natural[1] * (fw / fh));
    expect(frameFill / (wire.crops[key]!.size * natural[0])).toBeCloseTo(shown.z, 2);
    document.body.replaceChildren();
    const again = await mountRig({ natural, recipe: fromV2(wire, ...natural) });
    again.d.setTarget(target);
    expect(cropOf(again).z).toBeCloseTo(shown.z, 2);
    expect(Math.abs(cropOf(again).c[0] - shown.c[0])).toBeLessThan(3);
    expect(Math.abs(cropOf(again).c[1] - shown.c[1])).toBeLessThan(3);
  });
});

describe("leave question", () => {
  const body = (r: Rig): string => r.root.querySelector("af-dialog p")!.textContent!;
  it("says the last saved version stays when there is one", async () => {
    const rig = await mountRig({ recipe: exposed(20) });
    setShadows(rig, 1);
    rig.d.cancel();
    await settle();
    expect(body(rig)).toContain("zuletzt gespeicherte Fassung");
    pressDialog(rig.root, "Verwerfen");
  });
  it("says only the original stays for a picture without a saved edit", async () => {
    const rig = await mountRig();
    setShadows(rig, 1);
    rig.d.cancel();
    await settle();
    expect(body(rig)).toContain("nur das Original");
  });
});

/** A figure typed into a value field and committed, the way the browser reports it. */
async function type(rig: Rig, id: string, text: string): Promise<string> {
  const field = rig.$(id) as HTMLElement & { updateComplete: Promise<unknown> };
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.blur();
  await settle();
  return input.value;
}

describe("typed figures", () => {
  it.each([
    ["999", "+45,0"],
    ["", "0,0"],
  ])("writes the angle in effect over %o", async (typed, shown) => {
    const rig = await mountRig();
    rig.d.setItem("straighten");
    expect(await type(rig, "#cVal", typed)).toBe(shown);
  });
  it("writes the value in effect even when it did not change", async () => {
    const rig = await mountRig();
    rig.d.setTool("light");
    rig.d.setItem("exposure");
    await type(rig, "#cVal", "100");
    expect(await type(rig, "#cVal", "999")).toBe("+100");
  });
  it("writes the position in effect over an entry beyond the edge or an empty one", async () => {
    const rig = await mountRig({ natural: [800, 600] });
    rig.d.setItem("pos");
    expect(Number((await type(rig, "#posX", "999")).replace(",", "."))).toBeLessThanOrEqual(100);
    expect(await type(rig, "#posY", "")).not.toBe("");
  });
  it("writes the free size in effect over an impossible one", async () => {
    const rig = await mountRig({ natural: [800, 600] });
    rig.d.setFit("contain");
    rig.d.setTool("finish");
    rig.d.setItem("aspect");
    rig.d.setShape("free");
    rig.d.setItem("aspect");
    expect(Number(await type(rig, "#arW", "99999"))).toBeLessThanOrEqual(800);
  });
});

describe("zoom dial", () => {
  it("covers every zoom the stage reaches, so a step up never zooms out", async () => {
    // a large original: full resolution lies far beyond 400 %
    const rig = await mountRig({ natural: [400, 300], orig: [4000, 3000] });
    rig.d.setItem("zoom");
    rig.d.zoomTo(100);
    const reached = Math.round(cropOf(rig).z * 100);
    expect(reached).toBeGreaterThan(400);
    const dial = rig.$("#cDial");
    expect(Number(dial.getAttribute("aria-valuemax"))).toBeGreaterThanOrEqual(reached);
    dial.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(Math.round(cropOf(rig).z * 100)).toBe(reached);
  });
});

describe("focus after Escape", () => {
  const escape = (r: Rig): void => {
    r.root.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true, cancelable: true }));
  };
  it("returns to the button that opened the more menu", async () => {
    const rig = await mountRig();
    rig.$("#btnMore").focus();
    rig.d.moreMenu();
    await settle();
    expect(rig.root.activeElement?.localName).toBe("af-list-item");
    escape(rig);
    expect(rig.root.activeElement?.id).toBe("btnMore");
  });
  it("returns to the button that opened the resolution popup", async () => {
    const rig = await mountRig();
    rig.d.resPopover();
    await settle();
    escape(rig);
    await settle();
    expect(rig.root.activeElement?.id).toBe("resFig");
  });
});

// the send button holds two controls and the first one sends, so focus must never land there by itself
describe("focus around the split send button", () => {
  const openDoor = async (focusDoor: boolean): Promise<{ rig: Rig; send: HTMLElement; door: HTMLElement }> => {
    const rig = await mountRig({ forIds: ["P"] });
    const send = rig.$("#btnSend") as HTMLElement & { updateComplete: Promise<unknown> };
    await send.updateComplete;
    const door = send.shadowRoot!.querySelector<HTMLElement>(".door")!;
    // Safari does not focus a button on a mouse press
    if (focusDoor) door.focus();
    door.click();
    await settle();
    expect(rig.root.querySelector(".tpick")).not.toBeNull();
    const row = rig.root.querySelector<HTMLElement>(".tp-row")!;
    row.shadowRoot!.querySelector("button")!.focus();
    return { rig, send, door };
  };
  it.each([true, false])("returns from the frame list to the chevron on Escape (chevron focused: %s)", async (focusDoor) => {
    const { rig, send, door } = await openDoor(focusDoor);
    deepActiveElement()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true, cancelable: true }));
    expect(rig.root.querySelector(".tpick")).toBeNull();
    expect(send.shadowRoot!.activeElement).toBe(door);
  });
  it("returns to the chevron when a second press on it closes the list", async () => {
    const { rig, send, door } = await openDoor(false);
    door.click();
    expect(rig.root.querySelector(".tpick")).toBeNull();
    expect(send.shadowRoot!.activeElement).toBe(door);
  });
  it("stays on the chevron when the screen changes size", async () => {
    const observers: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: () => void) {
          observers.push(cb);
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    const rig = await mountRig({ forIds: ["P"] });
    const send = rig.$("#btnSend") as HTMLElement & { updateComplete: Promise<unknown> };
    await send.updateComplete;
    const door = send.shadowRoot!.querySelector<HTMLElement>(".door")!;
    door.focus();
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 390 });
    for (const resized of observers) resized();
    await settle();
    expect(send.closest("#foot")).not.toBeNull();
    expect(send.shadowRoot!.activeElement).toBe(door);
  });
});

describe("split view chips", () => {
  it.each([
    [2000, true],
    [100, false],
  ])("keeps them apart with chips %i px wide", async (width, stacked) => {
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => width });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 20 });
    const { gl } = fakeGl();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement, kind: string) {
      return this.id === "gl" && kind === "webgl2" ? (gl as never) : null;
    } as never);
    const rig = await mountRig();
    rig.d.setView("split");
    await new Promise((ok) => setTimeout(ok, 500));
    const top = (id: string): number => parseFloat(rig.$(id).style.top);
    expect(top("#chipFoto") > top("#chipProof")).toBe(stacked);
    delete (HTMLElement.prototype as { offsetWidth?: unknown }).offsetWidth;
    delete (HTMLElement.prototype as { offsetHeight?: unknown }).offsetHeight;
  });
});

// happy-dom lays nothing out: what the browser proved is pinned on the rules themselves
describe("names that stay whole", () => {
  const css = readFileSync(join(__dirname, "../../src/editor/studio-fit.css"), "utf8");
  it("ships the rules with the studio", () => {
    expect(readFileSync(join(__dirname, "../../src/editor/af-studio.ts"), "utf8")).toContain("unsafeCSS(fitCss)");
  });
  it("shows the title in a tablet's top bar", () => {
    const studio = readFileSync(join(__dirname, "../../src/editor/studio.css"), "utf8");
    expect(css + studio).not.toMatch(/\[data-size="medium"\] \.c-title \.(title|fmt)[^{]*\{\s*display: none/);
  });
  it("never makes a picture tile narrower than its name", () => {
    expect(css).toMatch(/\.tiles \.tile \{[^}]*min-width: max-content/);
  });
  it.each(["de", "en"] as const)("explains the empty amount tool briefly enough for two lines (%s)", (lang) => {
    setLanguage(lang);
    expect(t("studio.amountEmpty").length).toBeLessThanOrEqual(30);
  });
  it("gives a tiny phone's title a line across the whole bar", () => {
    expect(css).toMatch(/\[data-tiny\] :is\(\.tb-m, \.c-title\) \{\s*display: contents/);
    expect(css).toMatch(/\[data-tiny\] \.c-title \.title \{\s*grid-area: 1 \/ 1 \/ 2 \/ -1/);
    expect(css).toMatch(/\[data-tiny\] :is\(\.tb-l, \.tb-r\) \{\s*grid-row: 2/);
  });
  it("leaves the help link room for its 44 px target in the top bar", () => {
    expect(css).toMatch(/#app \.tb-m \{\s*align-self: stretch/);
    expect(css).toMatch(/#app \.c-title af-help \{\s*margin-inline-end: var\(--af-space-1\)/);
    expect(css).toMatch(/#app:not\(\[data-short\]\) \.c-title af-help \{\s*margin-inline-start: var\(--af-space-1\)/);
    expect(css).toMatch(/\[data-size="narrow"\]:not\(\[data-short\]\) \.c-title af-help \{\s*grid-area: 1 \/ 2 \/ 3 \/ 3/);
    expect(css).toMatch(/\[data-size="narrow"\]:not\(\[data-short\]\) \.c-title \.fmt \{\s*grid-area: 2 \/ 1;/);
  });
  it.each([320, 390])("moves a short %i px phone's help link into the more menu, where it has a full row", async (width) => {
    expect(css).toMatch(/#app:is\(\[data-size="medium"\], \[data-size="narrow"\]\[data-short\]\) \.c-title af-help \{\s*display: none/);
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => width });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 568 });
    const rig = await mountRig();
    rig.d.moreMenu();
    await settle();
    const rows = [...rig.root.querySelectorAll(".menu af-list-item")].map((x) => x.textContent!.trim());
    expect(rows.some((r) => r.startsWith("Anleitung"))).toBe(true);
  });
});
