// @vitest-environment happy-dom
// The switch of a slideshow row: busy while the enable call runs, back and marked when it fails.
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ApiError } from "../src/data/transport";
import { formatNumber, setLanguage } from "../src/i18n";
import { mount, qa, settle, toastTexts } from "./support/schedules-editor-mount";

const ENABLE = "artframe_studio/rotation/enable";
type Switch = HTMLElement & { busy: boolean; error: boolean; checked: boolean };

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterEach(() => {
  setLanguage("de", "24");
  document.body.innerHTML = "";
});

/** Flip the first row's switch the way a click does: the component toggles itself, then fires af-change. */
async function flip(view: LitElement, checked: boolean): Promise<Switch> {
  const sw = qa<Switch>(view, ".row af-switch")[0]!;
  sw.checked = checked;
  sw.dispatchEvent(new CustomEvent("af-change", { detail: checked }));
  await settle(view);
  return sw;
}

describe("slideshow switch saving", () => {
  it("shows busy while the enable call runs and clears it after", async () => {
    let release = (): void => undefined;
    const until = new Promise<void>((resolve) => (release = resolve));
    const { view } = await mount("default", { hold: { type: ENABLE, until } });
    const sw = await flip(view, false);
    expect(sw.busy).toBe(true);
    release();
    await settle(view);
    expect(sw.busy).toBe(false);
    expect(sw.error).toBe(false);
  });

  it("puts the switch back, marks it not saved and toasts when the call fails", async () => {
    const { view, store } = await mount("default", { fail: [ENABLE] });
    const sw = await flip(view, false);
    expect(sw.checked).toBe(true);
    expect(sw.error).toBe(true);
    expect(sw.busy).toBe(false);
    expect(toastTexts(store)).toContain("Die Diashow konnte nicht umgeschaltet werden. Die Antwort hat zu lange gedauert. Versuch es noch einmal.");
  });

  it("clears the not saved mark on the next flip", async () => {
    let calls = 0;
    const hold = { type: ENABLE, until: Promise.resolve() };
    const { view } = await mount("default", { hold, failWhen: (type) => type === ENABLE && calls++ === 0 });
    const sw = await flip(view, false);
    expect(sw.error).toBe(true);
    let release = (): void => undefined;
    hold.until = new Promise<void>((resolve) => (release = resolve));
    await flip(view, false);
    expect([sw.error, sw.busy]).toEqual([false, true]);
    release();
    await settle(view);
    expect(sw.error).toBe(false);
  });
});

/** The daily budget refusal, as the websocket hands it over. */
const overBudget = (): ApiError => new ApiError("With this rotation the frames would need", "home_assistant_error", {}, { key: "budget_exceeded", placeholders: { projected: "5600", limit: "4000" } });
const why = (): string =>
  `Mit diesem Wechsel bräuchten die Rahmen etwa ${formatNumber(5600)} Abrufe am Tag. Der Tagesanteil lässt nach der Reserve nur ${formatNumber(4000)} übrig. Wähle einen längeren Abstand oder weniger Rahmen.`;

/** Choose an entry of the first row's menu. */
async function choose(view: LitElement, id: "duplicate" | "delete"): Promise<void> {
  qa(view, ".row af-menu")[0]!.dispatchEvent(new CustomEvent("af-select", { detail: { id } }));
  await settle(view);
}

describe("a refused slideshow action says why (G7-2)", () => {
  it("names the budget when switching on is refused", async () => {
    const { view, store } = await mount("default", { fail: [ENABLE], refusal: overBudget });
    await flip(view, true);
    expect(toastTexts(store)).toContain(`Die Diashow konnte nicht umgeschaltet werden. ${why()}`);
  });

  it("leaves the long budget refusal up long enough to read", async () => {
    const { view, store } = await mount("default", { fail: [ENABLE], refusal: overBudget });
    await flip(view, true);
    // about 30 words: an ordinary reader needs some 11 seconds, and the way out comes last
    expect(store.state.toasts.at(-1)!.duration).toBeGreaterThanOrEqual(11_000);
    store.toast("Gespeichert.");
    expect(store.state.toasts.at(-1)!.duration).toBe(5000);
  });

  it("names it when a copy is refused", async () => {
    const { view, store } = await mount("default", { fail: ["artframe_studio/rotation/upsert"], refusal: overBudget });
    await choose(view, "duplicate");
    expect(toastTexts(store)).toContain(`Die Diashow konnte nicht gespeichert werden. ${why()}`);
  });

  it("names it when deleting is refused", async () => {
    const { view, store } = await mount("default", { fail: ["artframe_studio/rotation/delete"], refusal: overBudget });
    await choose(view, "delete");
    expect(toastTexts(store)).toContain(`Die Diashow konnte nicht gelöscht werden. ${why()}`);
  });

  it("names it when the undo of a delete is refused", async () => {
    const { view, store } = await mount("default", { fail: ["artframe_studio/rotation/upsert"], refusal: overBudget });
    await choose(view, "delete");
    store.state.toasts.find((x) => x.action)!.action!.run();
    await settle(view);
    expect(toastTexts(store)).toContain(`Die Diashow konnte nicht gespeichert werden. ${why()}`);
  });
});
