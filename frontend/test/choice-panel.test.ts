// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AfPanel } from "../src/components/af-choice-panel";
import { DUR, growFrames } from "../src/styles/motion";

const field = { left: 100, top: 100, right: 300, bottom: 140 };

describe("growFrames", () => {
  it("starts as a strip as wide as the field on the edge that touches it, below the field", () => {
    const [from, to] = growFrames({ left: 100, top: 144, right: 420, bottom: 444 }, field, "8px");
    expect(from.clipPath).toBe("inset(0px 120px 300px 0px round 8px)");
    expect(from.translate).toBe("0 -4px");
    expect(to.clipPath).toBe("inset(-48px round 8px)");
    expect(to.translate).toBe("0 0");
  });

  it("grows upwards when the panel flipped above the field", () => {
    const [from] = growFrames({ left: 0, top: 0, right: 300, bottom: 96 }, field, "8px");
    expect(from.clipPath).toBe("inset(96px 0px 0px 100px round 8px)");
    expect(from.translate).toBe("0 4px");
  });

  it("starts in the corner of a point (a context menu)", () => {
    const [from] = growFrames({ left: 50, top: 60, right: 250, bottom: 260 }, { left: 50, top: 60, right: 50, bottom: 60 }, "8px");
    expect(from.clipPath).toBe("inset(0px 200px 200px 0px round 8px)");
  });
});

interface Run {
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
  end: () => void;
  cancelled: boolean;
}

describe("af-choice-panel", () => {
  let runs: Run[] = [];
  const original = (HTMLElement.prototype as { animate?: unknown }).animate;
  beforeEach(() => {
    runs = [];
    (HTMLElement.prototype as { animate?: unknown }).animate = function (frames: Keyframe[], options: KeyframeAnimationOptions) {
      let end: () => void = () => undefined;
      const run = { frames, options, cancelled: false, end: () => end() };
      runs.push(run);
      const finished = new Promise<void>((ok, no) => {
        end = ok;
        Object.assign(run, { no });
      });
      return {
        finished,
        playState: "running",
        cancel: () => {
          run.cancelled = true;
          (run as unknown as { no: (e: Error) => void }).no(new Error("cancelled"));
          finished.catch(() => undefined);
        },
      };
    };
  });
  afterEach(() => {
    (HTMLElement.prototype as { animate?: unknown }).animate = original;
    document.body.replaceChildren();
  });

  async function mount() {
    const anchor = document.createElement("button");
    const el = new AfPanel();
    el.heading = "Wer";
    el.anchor = anchor;
    el.innerHTML = "<button id=first>Eins</button>";
    const close = vi.fn(() => (el.open = false));
    el.addEventListener("af-close", close);
    document.body.append(anchor, el);
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        await el.updateComplete;
        await new Promise((ok) => setTimeout(ok, 0));
      }
    };
    el.open = true;
    await settle();
    const pop = () => el.shadowRoot!.querySelector<HTMLDialogElement>("dialog.pop");
    return { el, anchor, close, settle, pop };
  }

  it("is a named dialog that takes the focus and grows in 280 ms", async () => {
    const { pop } = await mount();
    expect(pop()!.getAttribute("aria-label")).toBe("Wer");
    expect(document.activeElement!.id).toBe("first");
    expect(runs[0]!.options.duration).toBe(DUR.grow);
  });

  it("closes on Escape in 200 ms: inert at once, gone after the motion, the focus back on the field", async () => {
    const { el, anchor, close, pop, settle } = await mount();
    pop()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true, cancelable: true }));
    await settle();
    expect(close).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(anchor);
    expect(pop()!.hasAttribute("inert")).toBe(true);
    expect(runs.at(-1)!.options.duration).toBe(DUR.growExit);
    runs.at(-1)!.end();
    await settle();
    expect(pop()).toBeNull();
    expect(el.open).toBe(false);
  });

  it("turns around when it is opened again on its way out", async () => {
    const { el, pop, settle } = await mount();
    const panel = pop();
    el.open = false;
    await settle();
    const leaving = runs.at(-1)!;
    el.open = true;
    await settle();
    expect(leaving.cancelled).toBe(true);
    expect(pop()).toBe(panel);
    expect(pop()!.hasAttribute("inert")).toBe(false);
    expect(runs.at(-1)!.options.duration).toBe(DUR.grow);
  });

  it("closes on a press outside, not on a press inside or on its field", async () => {
    const { el, anchor, close } = await mount();
    const press = (on: Element) => on.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }));
    press(el.querySelector("#first")!);
    press(anchor);
    expect(close).not.toHaveBeenCalled();
    press(document.body);
    expect(close).toHaveBeenCalledTimes(1);
  });
});
