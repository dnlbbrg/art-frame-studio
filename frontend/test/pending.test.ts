// @vitest-environment happy-dom
import type { ReactiveControllerHost } from "lit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PendingController } from "../src/components/pending";
import { DUR } from "../src/styles/motion";

/** A host as Lit drives it: every request renders at once and hands the wait over. */
function rig() {
  const host = { active: false, renders: 0, requestUpdate: () => render(), addController: () => undefined, removeController: () => undefined, updateComplete: Promise.resolve(true) };
  const pending = new PendingController(host as unknown as ReactiveControllerHost);
  function render(): void {
    host.renders += 1;
    pending.sync(host.active);
  }
  const set = (active: boolean): void => {
    host.active = active;
    render();
  };
  return { pending, set, host };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("PendingController", () => {
  it("never shows for a wait that ends before 300 ms", () => {
    const { pending, set } = rig();
    set(true);
    vi.advanceTimersByTime(DUR.wait - 1);
    expect(pending.shown).toBe(false);
    set(false);
    vi.advanceTimersByTime(5000);
    expect(pending.shown).toBe(false);
  });

  it("shows after 300 ms and stays 400 ms, also when the wait ends right after", () => {
    const { pending, set } = rig();
    set(true);
    vi.advanceTimersByTime(DUR.wait);
    expect(pending.shown).toBe(true);
    vi.advanceTimersByTime(10);
    set(false);
    expect(pending.shown).toBe(true);
    vi.advanceTimersByTime(DUR.waitMin - 11);
    expect(pending.shown).toBe(true);
    vi.advanceTimersByTime(1);
    expect(pending.shown).toBe(false);
  });

  it("goes at once when it stood longer than its minimum", () => {
    const { pending, set } = rig();
    set(true);
    vi.advanceTimersByTime(DUR.wait + DUR.waitMin);
    set(false);
    expect(pending.shown).toBe(false);
  });

  it("does not blink when a new wait starts while the old sign is still held", () => {
    const { pending, set } = rig();
    set(true);
    vi.advanceTimersByTime(DUR.wait);
    set(false);
    vi.advanceTimersByTime(DUR.waitMin / 2);
    set(true);
    vi.advanceTimersByTime(DUR.waitMin * 3);
    expect(pending.shown).toBe(true);
  });

  it("leaves no timer behind when its host is taken off", () => {
    const { pending, set, host } = rig();
    set(true);
    const renders = host.renders;
    pending.hostDisconnected();
    vi.advanceTimersByTime(5000);
    expect(pending.shown).toBe(false);
    expect(host.renders).toBe(renders);
  });
});
