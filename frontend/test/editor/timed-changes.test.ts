// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../src/editor/strings";
import { cropOf as crop, mountZoomable as open, pointer, stageKey, stubStudioEnvironment } from "../support/editor-rig";

beforeEach(stubStudioEnvironment);
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("undo right after a timed change", () => {
  it("undoes only the key press and keeps it for redo", async () => {
    const r = await open();
    r.area.focus();
    r.d.zoomTo(2);
    stageKey(r, "ArrowRight", { shiftKey: true });
    r.d.undo();
    expect(crop(r).z).toBeCloseTo(2, 2);
    expect(r.d.S.hist).toHaveLength(3);
    expect(r.d.S.hi).toBe(1);
  });

  it("keeps a wheel zoom as a step that undo can take back", async () => {
    const r = await open();
    r.area.dispatchEvent(new WheelEvent("wheel", { deltaY: -300, clientX: 500, clientY: 350, bubbles: true, cancelable: true }));
    expect(crop(r).z).toBeGreaterThan(1.3);
    r.d.undo();
    expect(r.d.S.hist).toHaveLength(2);
    expect(r.d.S.hi).toBe(0);
    expect(crop(r).z).toBeCloseTo(1, 2);
  });

  it("commits a flick that is still gliding when the next touch stops it", async () => {
    const r = await open();
    r.d.zoomTo(2);
    // the state a flick leaves: the crop has moved and the glide runs on
    r.d.S.g.glide = { v: [0.5, 0], t: performance.now(), t0: performance.now() };
    r.d.S.rec.crops["4:3"].cx += 0.05;
    pointer(r.area, "pointerdown", 1, 400, 350, "mouse");
    expect(r.d.S.g.glide).toBeFalsy();
    expect(r.d.S.hist).toHaveLength(3);
    expect(r.d.S.hist[2].ctl).toBe("pos");
  });

  it("keeps two different keys within the wait as two steps", async () => {
    const r = await open();
    r.area.focus();
    // zoomed, so an arrow key has room to move
    r.d.zoomTo(2);
    const steps = (): (string | undefined)[] => r.d.S.hist.slice(1).map((h: { ctl?: string }) => h.ctl);
    stageKey(r, "ArrowRight", { shiftKey: true });
    stageKey(r, "+");
    expect(steps().slice(1)).toEqual(["pos"]);
    vi.advanceTimersByTime(900);
    expect(steps().slice(1)).toEqual(["pos", "zoom"]);
  });

  it("leaves no step behind once the editor is gone", async () => {
    const r = await open();
    r.area.focus();
    stageKey(r, "ArrowRight", { shiftKey: true });
    r.api.destroy();
    vi.advanceTimersByTime(900);
    expect(r.d.S.hist).toHaveLength(1);
  });

  it("measures nothing any more when it closes before the next frame", async () => {
    const r = await open();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
    r.d.setItem(r.d.S.nItem[r.d.S.tool]);
    expect(frames.length).toBeGreaterThan(0);
    r.api.destroy();
    r.root.replaceChildren();
    for (const f of frames) expect(() => f(0)).not.toThrow();
  });
});
