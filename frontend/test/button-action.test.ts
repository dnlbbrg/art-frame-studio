// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AfButton } from "../src/components/af-button";
import { setLanguage } from "../src/i18n";
import { DUR } from "../src/styles/motion";

beforeEach(() => {
  setLanguage("de");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

async function mount(props: Partial<AfButton> = {}) {
  const el = new AfButton();
  Object.assign(el, props);
  el.append("Speichern");
  document.body.append(el);
  await el.updateComplete;
  const button = () => el.shadowRoot!.querySelector("button")!;
  const q = (s: string) => el.shadowRoot!.querySelector<HTMLElement>(s);
  const settle = async () => {
    for (let i = 0; i < 4; i++) await Promise.resolve();
    await el.updateComplete;
  };
  const wait = async (ms: number) => {
    vi.advanceTimersByTime(ms);
    await settle();
  };
  return { el, button, q, wait, settle };
}

/** Work that ends when the test says so. */
function work() {
  let ok: (v: unknown) => void = () => undefined;
  let no: (e: unknown) => void = () => undefined;
  const action = vi.fn(() => new Promise((res, rej) => ([ok, no] = [res, rej])));
  return { action, finish: (v: unknown) => ok(v), fail: (e: unknown) => no(e) };
}

describe("af-button at work", () => {
  it("shows nothing for quick work, a travelling segment after 300 ms", async () => {
    const { el, button, q, wait } = await mount({ loading: true });
    expect(button().getAttribute("aria-busy")).toBe("true");
    expect(q(".run")).toBeNull();
    await wait(DUR.wait);
    expect(q(".run")).not.toBeNull();
    expect(q(".run.known")).toBeNull();
    el.loading = false;
    await el.updateComplete;
    expect(q(".run")).not.toBeNull();
    await wait(DUR.waitMin);
    expect(q(".run")).toBeNull();
  });

  it("draws a real bar once the progress is known", async () => {
    const { el, q, wait } = await mount({ loading: true, progress: 0.4 });
    await wait(DUR.wait);
    expect(q(".run.known")!.style.getPropertyValue("--_done")).toBe("0.4");
    el.progress = 7;
    await el.updateComplete;
    expect(q(".run.known")!.style.getPropertyValue("--_done")).toBe("1");
  });

  it("is never disabled while it works, so the focus stays", async () => {
    const { button, wait } = await mount({ loading: true });
    await wait(DUR.wait);
    expect(button().disabled).toBe(false);
    expect(button().getAttribute("aria-disabled")).toBe("true");
  });

  it("runs its action once, however often it is pressed", async () => {
    const { action, finish } = work();
    const { el, button, settle } = await mount({ action });
    const outer = vi.fn();
    el.addEventListener("click", outer);
    button().click();
    button().click();
    button().click();
    expect(action).toHaveBeenCalledTimes(1);
    expect(outer).toHaveBeenCalledTimes(1);
    finish(undefined);
    await settle();
    button().click();
    expect(action).toHaveBeenCalledTimes(2);
  });

  it("tells 'Fertig' for 1.6 s over the label it keeps", async () => {
    const { action, finish } = work();
    const { button, q, wait, settle } = await mount({ action });
    button().click();
    finish(true);
    await settle();
    expect(q(".told")!.textContent).toBe("Fertig");
    expect(q("[role=status]")!.textContent).toBe("Fertig");
    expect(q(".face slot")).not.toBeNull();
    await wait(DUR.told - 1);
    expect(q(".told")).not.toBeNull();
    await wait(1);
    expect(q(".told")).toBeNull();
  });

  it("tells a failure, also a thrown one, and can be tried again at once", async () => {
    vi.stubGlobal("reportError", vi.fn());
    const { action, fail } = work();
    const { button, q, settle } = await mount({ action });
    button().click();
    fail(new Error("offline"));
    await settle();
    expect(q(".told")!.textContent).toBe("Nicht geklappt");
    expect(globalThis.reportError).toHaveBeenCalledTimes(1);
    button().click();
    expect(action).toHaveBeenCalledTimes(2);
  });

  it("says nothing when the action has no answer", async () => {
    const { action, finish } = work();
    const { button, q, settle } = await mount({ action });
    button().click();
    finish(undefined);
    await settle();
    expect(q(".told")).toBeNull();
  });

  it("takes the second half of a double click after quick work for what it is", async () => {
    const action = vi.fn(async () => true);
    const { button, settle } = await mount({ action });
    button().dispatchEvent(new MouseEvent("click", { detail: 1, bubbles: true, composed: true }));
    await settle();
    button().dispatchEvent(new MouseEvent("click", { detail: 2, bubbles: true, composed: true }));
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("lets go when the host ends its `loading`, and the late answer of that work is not told over new work", async () => {
    const old = work();
    const next = work();
    const { el, button, q, settle } = await mount({ action: old.action });
    button().click();
    el.loading = true;
    await settle();
    el.action = next.action;
    el.loading = false;
    await settle();
    expect(button().getAttribute("aria-busy")).toBe("false");
    button().click();
    await settle();
    expect(next.action).toHaveBeenCalledTimes(1);
    old.finish(false);
    await settle();
    expect(button().getAttribute("aria-busy")).toBe("true");
    expect(q("[role=status]")!.textContent).toBe("");
    next.finish(true);
    await settle();
    expect(q("[role=status]")!.textContent).toBe("Fertig");
  });
});
