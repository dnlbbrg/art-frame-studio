// @vitest-environment happy-dom
/**
 * Frame detail on a low screen (a phone on its side): from 700 px width the page is two columns, the picture and its
 * control bar on the left, the way back, the switcher and the facts on the right. A tall screen keeps the one column
 * below 900 px.
 */
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createMockTransport } from "../src/data/mock";
import { sizeContext } from "../src/data/layout";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import type { AfFrameDetail } from "../src/views/frames/frame-detail";
import "../src/views/frames/frame-detail";

beforeAll(() => setLanguage("de"));

const opened: { store: Store; host: HTMLElement }[] = [];
afterEach(async () => {
  for (const { store, host } of opened.splice(0)) {
    store.stop();
    host.remove();
  }
  await new Promise((r) => setTimeout(r, 0));
});

async function open(width: number, short: boolean): Promise<ShadowRoot> {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0, fixture: "default" }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "medium" });
  document.body.append(host);
  opened.push({ store, host });
  const el = document.createElement("af-frame-detail") as AfFrameDetail;
  el.deviceId = store.state.frames[0]!.info.device_id;
  host.append(el);
  await el.updateComplete;
  Object.assign(el as unknown as { width: number; short: boolean }, { width, short });
  await el.updateComplete;
  return el.shadowRoot!;
}

describe("frame detail on a low screen", () => {
  it("is two columns from 700 px on a low screen and stays one column on a tall one", async () => {
    expect((await open(844, true)).querySelector(".detail.wide.low")).not.toBeNull();
    const tall = await open(844, false);
    expect(tall.querySelector(".detail.one")).not.toBeNull();
    expect(tall.querySelector(".low")).toBeNull();
  });

  it("keeps the one column of a low screen under 700 px", async () => {
    const root = await open(667, true);
    expect(root.querySelector(".detail.one")).not.toBeNull();
    expect(root.querySelector(".low")).toBeNull();
  });

  it("moves the way back and the switcher into the facts column and keeps the control bar under the picture", async () => {
    const root = await open(844, true);
    const stage = root.querySelector(".stage-col")!;
    const side = root.querySelector(".side")!;
    expect(stage.querySelector(".back")).toBeNull();
    expect(stage.querySelector(".nav-row")).toBeNull();
    expect(side.querySelector(".nav-row .back")).not.toBeNull();
    expect(side.querySelector(".nav-row .switcher")).not.toBeNull();
    expect(side.querySelector(".dev .facts")).not.toBeNull();
    expect(stage.querySelector(".stage af-frame")).not.toBeNull();
    expect(stage.querySelector('.control[role="toolbar"]')).not.toBeNull();
  });

  it("puts the way back in the stage column of a tall wide page", async () => {
    const root = await open(1280, false);
    expect(root.querySelector(".stage-col .back")).not.toBeNull();
    expect(root.querySelector(".side .back")).toBeNull();
    expect(root.querySelector(".low")).toBeNull();
  });

  it("uses the short words and no help mark in the control bar of the narrow stage column", async () => {
    const bar = (await open(844, true)).querySelector(".control")!;
    expect(bar.textContent).toMatch(/\d+ \/ \d+/);
    expect(bar.querySelector("af-help")).toBeNull();
    expect(bar.querySelector("af-button.edit")).toBeNull();
    expect(bar.querySelector("af-icon-button.edit")).not.toBeNull();
    expect((await open(1280, true)).querySelector(".control")!.textContent).toMatch(/\d+ \/ \d+/);
    const wide = (await open(1280, false)).querySelector(".control")!;
    expect(wide.textContent).toMatch(/Bild \d+ von \d+/);
    expect(wide.querySelector("af-help")).not.toBeNull();
  });

  it("keeps the control bar and the flip action inside the narrow stage column of a low screen", async () => {
    const { cssOf } = await import("./frames-css");
    const { AfFrameDetail } = await import("../src/views/frames/frame-detail");
    const css = cssOf(AfFrameDetail);
    // the position takes the width of its words, so the six controls fit 384 px
    expect(css).toMatch(/\.low \.pos\s*\{[^}]*min-width:\s*0/);
    // the bar starts on the picture's left edge instead of floating in the middle
    expect(css).toMatch(/\.low \.control-dock\s*\{[^}]*justify-content:\s*flex-start/);
    // the question stands over its action, which hangs by the button's blank
    expect(css).toMatch(/\.low \.flip\s*\{[^}]*flex-direction:\s*column/);
  });

  it("gives the stage column no minimum height on a low screen", async () => {
    const { cssOf } = await import("./frames-css");
    const { AfFrameDetail } = await import("../src/views/frames/frame-detail");
    expect(cssOf(AfFrameDetail)).toMatch(/\.low \.stage-col\s*\{[^}]*min-height:\s*0/);
  });

  it("fills the strip under the pinned bar of a tablet with page ground: the delivery card floats there, no page runs on", async () => {
    const { cssOf } = await import("./frames-css");
    const { AfFrameDetail } = await import("../src/views/frames/frame-detail");
    const strip = cssOf(AfFrameDetail).match(/\.one \.control-dock::after\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(strip).toMatch(/inset:\s*100% 0 auto;\s*height:\s*var\(--af-dock-h, 0px\);\s*background:\s*inherit/);
  });

  it("keeps what follows the bar above that ground, so a tablet shows the next heading once the bar is scrolled past", async () => {
    const { cssOf } = await import("./frames-css");
    const { AfFrameDetail } = await import("../src/views/frames/frame-detail");
    const css = cssOf(AfFrameDetail);
    const layer = (rule: string) => css.match(new RegExp(`${rule}\\s*\\{[^}]*z-index:\\s*([^;]+)`))?.[1];
    expect(layer("\\.one \\.control-dock ~ \\*")).toBe(layer("\\.one \\.control-dock"));
    expect(css).toMatch(/\.one \.control-dock ~ \*\s*\{[^}]*position:\s*relative/);
  });
});
