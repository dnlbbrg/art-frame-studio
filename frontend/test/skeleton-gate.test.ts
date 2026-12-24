// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AfSkeletonGate } from "../src/components/af-skeleton";
import { DUR } from "../src/styles/motion";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

async function mount(content = true) {
  const el = new AfSkeletonGate();
  el.loading = true;
  el.innerHTML = `<i slot="skeleton"></i>${content ? "<b>Bild</b>" : ""}`;
  document.body.append(el);
  await el.updateComplete;
  const q = (s: string) => el.shadowRoot!.querySelector(s);
  const wait = async (ms: number) => {
    vi.advanceTimersByTime(ms);
    await el.updateComplete;
  };
  const done = async () => {
    el.loading = false;
    await el.updateComplete;
  };
  return { el, q, wait, done };
}

describe("af-skeleton-gate", () => {
  it("shows neither skeleton nor content before 300 ms, and content at once when it comes in time", async () => {
    const { el, q, wait, done } = await mount();
    await wait(DUR.wait - 1);
    expect(q(".skeleton")).toBeNull();
    expect(q(".content")).toBeNull();
    await done();
    expect(q(".content")).not.toBeNull();
    expect(el.hasAttribute("handover")).toBe(false);
  });

  it("keeps the skeleton 400 ms, then crosses both layers for 360 ms", async () => {
    const { el, q, wait, done } = await mount();
    await wait(DUR.wait);
    expect(q(".skeleton")).not.toBeNull();
    await done();
    expect(q(".content")).toBeNull();
    await wait(DUR.waitMin);
    expect(el.hasAttribute("handover")).toBe(true);
    expect(q(".skeleton")).not.toBeNull();
    expect(q(".content")).not.toBeNull();
    await wait(DUR.handover);
    expect(el.hasAttribute("handover")).toBe(false);
    expect(q(".skeleton")).toBeNull();
    expect(q(".content")).not.toBeNull();
    // and it stays over: a later render starts no second handover
    el.requestUpdate();
    await el.updateComplete;
    expect(el.hasAttribute("handover")).toBe(false);
  });

  it("loading again in the middle of the handover goes back to waiting", async () => {
    const { el, q, wait, done } = await mount();
    await wait(DUR.wait + DUR.waitMin);
    await done();
    expect(el.hasAttribute("handover")).toBe(true);
    el.loading = true;
    await el.updateComplete;
    expect(el.hasAttribute("handover")).toBe(false);
    expect(q("[aria-busy=true]")).not.toBeNull();
  });

  it("hands over to a bare line of text as well", async () => {
    const { el, q, wait, done } = await mount(false);
    await wait(DUR.wait + DUR.waitMin);
    el.append("Akku reicht 4 Monate");
    await done();
    expect(el.hasAttribute("handover")).toBe(true);
    await wait(DUR.handover);
    expect(q(".skeleton")).toBeNull();
    expect(q(".content")).not.toBeNull();
  });

  it("goes after its minimum when nothing comes to take its place", async () => {
    const { el, q, wait, done } = await mount(false);
    await wait(DUR.wait);
    let free = false;
    void el.released().then(() => (free = true));
    await done();
    expect(free).toBe(false);
    expect(q(".skeleton")).not.toBeNull();
    await wait(DUR.waitMin);
    await Promise.resolve();
    expect(free).toBe(true);
    expect(el.hasAttribute("handover")).toBe(false);
    expect(q(".skeleton")).toBeNull();
  });

  it("stays for an owner that fades it itself", async () => {
    const { el, q, wait, done } = await mount(false);
    el.keep = true;
    await wait(DUR.wait + DUR.waitMin);
    await done();
    await wait(5000);
    expect(q(".skeleton")).not.toBeNull();
    expect(el.hasAttribute("handover")).toBe(false);
  });

  it("is not stuck when it is moved in the page while its minimum runs", async () => {
    const { el, q, wait, done } = await mount();
    await wait(DUR.wait);
    await done();
    document.body.append(document.createElement("section"));
    document.querySelector("section")!.append(el);
    await el.updateComplete;
    await wait(DUR.handover);
    expect(q(".content")).not.toBeNull();
    expect(q(".skeleton")).toBeNull();
  });
});
