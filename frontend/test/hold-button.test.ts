// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../src/components/af-hold-button";
import type { AfHoldButton } from "../src/components/af-hold-button";
import { setLanguage } from "../src/i18n";
import { DUR } from "../src/styles/motion";

beforeEach(() => {
  setLanguage("de");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

async function mount(props: Partial<AfHoldButton> = {}) {
  const el = document.createElement("af-hold-button") as AfHoldButton;
  Object.assign(el, props);
  el.append("Löschen");
  document.body.append(el);
  await el.updateComplete;
  const held = vi.fn();
  const clicked = vi.fn();
  el.addEventListener("af-hold", held);
  el.addEventListener("click", clicked);
  const button = el.shadowRoot!.querySelector("button")!;
  const send = (type: string, init: PointerEventInit = {}) => button.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, cancelable: true, button: 0, isPrimary: true, ...init }));
  const key = (type: string, k: string, repeat = false) => {
    const e = new KeyboardEvent(type, { key: k, repeat, bubbles: true, composed: true, cancelable: true });
    button.dispatchEvent(e);
    return e;
  };
  const click = (detail: number) => button.dispatchEvent(new MouseEvent("click", { detail, bubbles: true, composed: true, cancelable: true }));
  const told = () => el.shadowRoot!.querySelector(".told-text")?.textContent ?? "";
  return { el, held, clicked, button, send, key, click, told };
}

describe("af-hold-button", () => {
  it("confirms after 900 ms of holding and not a moment earlier", async () => {
    const { held, send } = await mount();
    send("pointerdown");
    vi.advanceTimersByTime(DUR.holdFill - 1);
    expect(held).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(held).toHaveBeenCalledTimes(1);
  });

  it("wants 1400 ms for what nothing brings back", async () => {
    const { held, send } = await mount({ irreversible: true });
    send("pointerdown");
    vi.advanceTimersByTime(DUR.holdFill + 100);
    expect(held).not.toHaveBeenCalled();
    vi.advanceTimersByTime(DUR.holdLong - DUR.holdFill - 100);
    expect(held).toHaveBeenCalledTimes(1);
  });

  it.each(["pointerup", "pointerleave", "pointercancel", "blur"])("does nothing when %s ends the hold early", async (end) => {
    const { held, send } = await mount();
    send("pointerdown");
    vi.advanceTimersByTime(DUR.holdFill - 50);
    send(end);
    vi.advanceTimersByTime(5000);
    expect(held).not.toHaveBeenCalled();
  });

  it("empties twice as fast as it fills: a new press goes on from what is left", async () => {
    const { held, send } = await mount();
    send("pointerdown");
    vi.advanceTimersByTime(600);
    send("pointerup");
    vi.advanceTimersByTime(100); // 600 filled, 200 emptied: 400 of 900 stand
    send("pointerdown");
    vi.advanceTimersByTime(499);
    expect(held).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(held).toHaveBeenCalledTimes(1);
  });

  it("answers a short tap with 'Gedrückt halten', a long try without words", async () => {
    const { el, send, told } = await mount();
    send("pointerdown");
    vi.advanceTimersByTime(DUR.holdTap - 1);
    send("pointerup");
    await el.updateComplete;
    expect(told()).toBe("Gedrückt halten");
    vi.advanceTimersByTime(DUR.told);
    await el.updateComplete;
    expect(told()).toBe("");
    send("pointerdown");
    vi.advanceTimersByTime(DUR.holdTap);
    send("pointerup");
    await el.updateComplete;
    expect(told()).toBe("");
  });

  it.each(["Enter", " "])("is held with the key %j, whose repeats change nothing", async (k) => {
    const { held, key } = await mount();
    expect(key("keydown", k).defaultPrevented).toBe(true);
    for (let i = 0; i < 8; i++) {
      vi.advanceTimersByTime(100);
      key("keydown", k, true);
    }
    expect(held).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(held).toHaveBeenCalledTimes(1);
  });

  it("keeps the still pressed key from pressing what gets the focus next", async () => {
    const { key } = await mount();
    const next = document.createElement("button");
    document.body.append(next);
    const repeat = () => {
      const e = new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true });
      next.dispatchEvent(e);
      return e.defaultPrevented;
    };
    key("keydown", "Enter");
    vi.advanceTimersByTime(DUR.holdFill);
    expect(repeat()).toBe(true);
    next.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true, cancelable: true }));
    expect(repeat()).toBe(false);
  });

  it("never lets a pointer's click through, neither to the host nor as a confirmation", async () => {
    const { held, clicked, click } = await mount();
    click(1);
    click(2);
    expect(held).not.toHaveBeenCalled();
    expect(clicked).not.toHaveBeenCalled();
  });

  it("gives a screen reader's click a second step", async () => {
    const { el, held, click, told } = await mount();
    click(0);
    await el.updateComplete;
    expect(held).not.toHaveBeenCalled();
    expect(told()).toBe("Nochmal drücken");
    expect(el.shadowRoot!.querySelector("#how")!.textContent).toBe("Nochmal drücken");
    click(0);
    expect(held).toHaveBeenCalledTimes(1);
  });

  it("disarms after a while, so a click much later asks again", async () => {
    const { held, click } = await mount();
    click(0);
    vi.advanceTimersByTime(DUR.holdArmed);
    click(0);
    expect(held).not.toHaveBeenCalled();
  });

  it("says 'Erledigt' only once the action really succeeded", async () => {
    let finish: (ok: boolean) => void = () => undefined;
    const action = vi.fn(() => new Promise<boolean>((ok) => (finish = ok)));
    const { el, send, told } = await mount({ action });
    send("pointerdown");
    vi.advanceTimersByTime(DUR.holdFill);
    send("pointerup");
    await el.updateComplete;
    expect(action).toHaveBeenCalledTimes(1);
    expect(told()).toBe("");
    finish(true);
    await Promise.resolve();
    await Promise.resolve();
    await el.updateComplete;
    expect(told()).toBe("Erledigt");
  });

  it("does nothing while off or at work", async () => {
    for (const props of [{ disabled: true }, { loading: true }]) {
      const { el, held, send, click } = await mount(props);
      send("pointerdown");
      vi.advanceTimersByTime(5000);
      click(0);
      click(0);
      expect(held).not.toHaveBeenCalled();
      el.remove();
    }
  });

  it("lets go when a person does something else meanwhile: Escape, a press elsewhere, another window", async () => {
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    const acts = [
      () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
      () => elsewhere.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true })),
      () => window.dispatchEvent(new Event("blur")),
    ];
    for (const act of acts) {
      const { held, send } = await mount();
      send("pointerdown");
      vi.advanceTimersByTime(500);
      act();
      vi.advanceTimersByTime(5000);
      expect(held).not.toHaveBeenCalled();
    }
  });

  it("never acts once its surface has closed around it", async () => {
    const { button, held, send, click } = await mount();
    send("pointerdown");
    button.checkVisibility = () => false;
    vi.advanceTimersByTime(5000);
    expect(held).not.toHaveBeenCalled();
    click(0);
    click(0);
    expect(held).not.toHaveBeenCalled();
  });

  it("never acts on something else than it began for", async () => {
    const { el, held, send, click, told } = await mount({ about: "wall-a" });
    send("pointerdown");
    vi.advanceTimersByTime(500);
    el.about = "wall-b";
    await el.updateComplete;
    vi.advanceTimersByTime(5000);
    expect(held).not.toHaveBeenCalled();
    click(0);
    await el.updateComplete;
    expect(told()).toBe("Nochmal drücken");
    el.about = "wall-c";
    await el.updateComplete;
    await el.updateComplete;
    expect(told()).toBe("");
    click(0);
    expect(held).not.toHaveBeenCalled();
  });

  it("starts empty for another thing: nothing held for the first one counts", async () => {
    const { el, held, send } = await mount({ about: "wall-a" });
    send("pointerdown");
    vi.advanceTimersByTime(800);
    send("pointerup");
    vi.advanceTimersByTime(50);
    send("pointerdown"); // goes on from 700 of 900
    vi.advanceTimersByTime(100);
    el.about = "wall-b";
    await el.updateComplete;
    send("pointerdown");
    vi.advanceTimersByTime(DUR.holdFill - 1);
    expect(held).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(held).toHaveBeenCalledTimes(1);
  });

  it("does not act in a sheet that is on its way out", async () => {
    const { el, held, send } = await mount();
    const sheet = document.createElement("af-sheet");
    sheet.setAttribute("open", "");
    document.body.append(sheet);
    sheet.append(el);
    await el.updateComplete;
    send("pointerdown");
    vi.advanceTimersByTime(DUR.holdFill);
    expect(held).toHaveBeenCalledTimes(1);
    send("pointerup");
    vi.advanceTimersByTime(5000);
    send("pointerdown");
    vi.advanceTimersByTime(500);
    sheet.removeAttribute("open");
    vi.advanceTimersByTime(5000);
    expect(held).toHaveBeenCalledTimes(1);
  });

  it("ends when the button goes off under the finger", async () => {
    const { el, held, send } = await mount();
    send("pointerdown");
    vi.advanceTimersByTime(500);
    el.disabled = true;
    await el.updateComplete;
    vi.advanceTimersByTime(5000);
    expect(held).not.toHaveBeenCalled();
  });

  it("asks a screen reader again after a click elsewhere, so a second question starts from the beginning", async () => {
    const { held, click } = await mount();
    const cancel = document.createElement("button");
    document.body.append(cancel);
    click(0);
    cancel.click();
    click(0);
    expect(held).not.toHaveBeenCalled();
    click(0);
    expect(held).toHaveBeenCalledTimes(1);
  });

  it("gives a touch back to the page, so sliding off counts as letting go", async () => {
    const { button, send } = await mount();
    const calls: string[] = [];
    button.setPointerCapture = () => void calls.push("take");
    button.releasePointerCapture = () => void calls.push("release");
    send("pointerdown", { pointerId: 7, pointerType: "touch" });
    expect(calls).toEqual(["take", "release"]);
  });
});
