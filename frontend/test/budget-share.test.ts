// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ContextProvider } from "@lit/context";
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { sizeContext } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { ApiError, type Transport } from "../src/data/transport";
import { setLanguage } from "../src/i18n";
import { parseRoute } from "../src/nav";
import "../src/views/schedules/settings-view";

const NOW = Date.UTC(2026, 11, 10, 12);

beforeAll(() => {
  setLanguage("de", "24");
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});

afterEach(() => {
  setLanguage("de", "24");
  document.body.innerHTML = "";
});

const settle = async (el: { updateComplete: Promise<unknown> }, rounds = 6): Promise<void> => {
  for (let i = 0; i < rounds; i += 1) {
    await el.updateComplete;
    await new Promise((r) => setTimeout(r, 0));
  }
};

/** The settings view on a mock backend, with every command it sent. */
async function mount(fixture: "default" | "nonadmin", fail?: ApiError) {
  const sent: { type: string; payload: unknown }[] = [];
  const mock = createMockTransport({ delayScale: 0, fixture, now: () => NOW });
  const transport: Transport = {
    ...mock,
    call: (async (type: string, payload: unknown) => {
      sent.push({ type, payload });
      if (fail && type === "artframe_studio/usage/set_share") throw fail;
      return mock.call(type as never, payload as never);
    }) as Transport["call"],
    subscribe: mock.subscribe,
  };
  const store = new Store({ now: () => NOW });
  await store.start(transport);
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const view = document.createElement("af-view-settings") as LitElement & { route?: unknown };
  view.route = parseRoute("/settings");
  host.append(view);
  document.body.append(host);
  await settle(view);
  const share = view.shadowRoot!.querySelector("af-budget-share") as LitElement;
  await settle(share);
  const shares = () => sent.filter((s) => s.type === "artframe_studio/usage/set_share").map((s) => s.payload);
  return { view, store, share, shares };
}

const q = (el: Element, sel: string): HTMLElement | null => el.shadowRoot!.querySelector<HTMLElement>(sel);
const sentence = (share: Element): string => q(share, "p")!.textContent!;
const line = (share: Element): string => q(share, ".line")!.textContent!;
const type = (field: HTMLElement, text: string): void => {
  field.dispatchEvent(new CustomEvent("af-input", { detail: text, bubbles: true, composed: true }));
};
const enter = (field: HTMLElement): void => {
  field.dispatchEvent(new CustomEvent("af-commit", { detail: "", bubbles: true, composed: true }));
};
/** Digits joined, so the panel's grouping and Home Assistant's narrow space compare equal. */
const ungrouped = (s: string): string => s.replace(/(\d)[  ,](\d)/g, "$1$2");
const haError = (lang: "de" | "en"): string =>
  JSON.parse(readFileSync(resolve(import.meta.dirname, `../../custom_components/artframe_studio/translations/${lang}.json`), "utf8")).options.error.share_out_of_range;

describe("af-budget-share", () => {
  it("an admin gets the sentence and the value field with the hint where else it changes", async () => {
    const { share } = await mount("default");
    expect(sentence(share)).toBe(
      "Die SwitchBot-Cloud erlaubt 10 000 Abrufe am Tag für das ganze Konto. Diese Integration nutzt davon höchstens 5 000, der Rest bleibt für andere Integrationen und die App.",
    );
    const field = q(share, "af-field") as HTMLElement & { value: string; min: number; max: number; step: number; unit: string; label: string; variant: string; stepper: boolean };
    expect(field.variant).toBe("value");
    expect(field.stepper).toBe(true);
    expect([field.value, field.min, field.max, field.step]).toEqual(["5000", 1000, 9500, 500]);
    // a mistyped five-digit figure ("12000") stays whole in the box, so the error reads against what was typed
    expect((field as unknown as { chars: number }).chars).toBe(5);
    expect([field.label, field.unit]).toEqual(["Anteil dieser Integration", "Abrufe am Tag"]);
    expect(line(share)).toBe("Du kannst ihn auch in Home Assistant ändern: Geräte & Dienste, Art Frame Studio, Konfigurieren.");
    setLanguage("en", "24");
    share.requestUpdate();
    await settle(share);
    expect(sentence(share)).toBe(
      "The SwitchBot cloud allows 10,000 requests a day for the whole account. This integration uses at most 5,000 of them, the rest stays for other integrations and the app.",
    );
    expect(line(share)).toBe("You can also change it in Home Assistant: Devices & services, Art Frame Studio, Configure.");
  });

  it("a non-admin sees the sentence only", async () => {
    const { share } = await mount("nonadmin");
    expect(sentence(share)).toMatch(/höchstens 5 000, der Rest/);
    expect(q(share, "af-field")).toBeNull();
    expect(q(share, ".line")).toBeNull();
  });

  it("Enter saves the share, the sentence follows and the line says Gespeichert", async () => {
    const { share, store, shares } = await mount("default");
    const field = q(share, "af-field")!;
    type(field, "2000");
    enter(field);
    await settle(share);
    expect(shares()).toEqual([{ share: 2000 }]);
    expect(store.state.usage.share).toBe(2000);
    expect(sentence(share)).toMatch(/höchstens 2 000, der Rest/);
    expect(line(share)).toBe("Gespeichert");
    expect(q(share, ".line")!.className).toContain("saved");
    // leaving the field after Enter saves nothing twice
    field.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }));
    await settle(share);
    expect(shares()).toHaveLength(1);
  });

  it("a step saves on its own shortly after", async () => {
    const { share, store, shares } = await mount("default");
    type(q(share, "af-field")!, "5500");
    await new Promise((r) => setTimeout(r, 600));
    await settle(share);
    expect(shares()).toEqual([{ share: 5500 }]);
    expect(store.state.usage.share).toBe(5500);
  });

  it("a share outside 1 000 to 9 500 or off the hundreds is explained inline with the options flow's words and not sent", async () => {
    const { share, shares } = await mount("default");
    const field = q(share, "af-field")!;
    for (const text of ["12000", "999", "2500.5", "2550"]) {
      type(field, text);
      enter(field);
      await settle(share);
      expect(field.hasAttribute("error")).toBe(true);
      expect(ungrouped(line(share))).toBe(ungrouped(haError("de")));
    }
    expect(shares()).toEqual([]);
    setLanguage("en", "24");
    share.requestUpdate();
    await settle(share);
    type(field, "12000");
    enter(field);
    await settle(share);
    expect(ungrouped(line(share))).toBe(ungrouped(haError("en")));
    // a valid figure clears the error
    type(field, "3000");
    await settle(share);
    expect(field.hasAttribute("error")).toBe(false);
  });

  /** The entry as a keyboard makes it in the real box: one input event a figure, then the field is left. */
  async function keys(share: LitElement, values: string[]): Promise<void> {
    const input = q(q(share, "af-field")!, "input") as HTMLInputElement;
    for (const value of values) {
      input.value = value;
      input.dispatchEvent(new Event("input"));
      await settle(share, 1);
    }
  }
  async function leave(share: LitElement): Promise<void> {
    const input = q(q(share, "af-field")!, "input") as HTMLInputElement;
    input.dispatchEvent(new Event("change"));
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }));
    await settle(share);
  }
  const shown = (share: Element): string[] => {
    const field = q(share, "af-field") as HTMLElement & { value: string };
    return [field.value, (q(field, "input") as HTMLInputElement).value];
  };

  it("an entry emptied in the box puts the saved share back instead of complaining", async () => {
    const { share, shares } = await mount("default");
    await keys(share, ["500", "50", "5", ""]);
    await leave(share);
    expect(shown(share)).toEqual(["5000", "5000"]);
    expect(q(share, "af-field")!.hasAttribute("error")).toBe(false);
    expect(shares()).toEqual([]);
  });

  it("emptying the box after a save keeps what was saved, not the figure from before it", async () => {
    const { share, store, shares } = await mount("default");
    q(q(share, "af-field")!, "input")!.dispatchEvent(new FocusEvent("focus"));
    await keys(share, ["8", "80", "800", "8000"]);
    await new Promise((r) => setTimeout(r, 600));
    await settle(share);
    expect(shares()).toEqual([{ share: 8000 }]);
    await keys(share, ["800", "80", "8", ""]);
    await leave(share);
    expect(shown(share)).toEqual(["8000", "8000"]);
    expect(store.state.usage.share).toBe(8000);
    expect(shares()).toHaveLength(1);
  });

  it("emptying the box under a range error clears the error with the entry", async () => {
    const { share, shares } = await mount("default");
    type(q(share, "af-field")!, "12000");
    enter(q(share, "af-field")!);
    await settle(share);
    await keys(share, [""]);
    await leave(share);
    expect(shown(share)).toEqual(["5000", "5000"]);
    expect(q(share, "af-field")!.hasAttribute("error")).toBe(false);
    expect(shares()).toEqual([]);
  });

  it("the backend's range refusal shows the same words", async () => {
    const { share, shares } = await mount("default", new ApiError("out of range", "invalid_format"));
    const field = q(share, "af-field")!;
    type(field, "2000");
    enter(field);
    await settle(share);
    expect(shares()).toEqual([{ share: 2000 }]);
    expect(field.hasAttribute("error")).toBe(true);
    expect(ungrouped(line(share))).toBe(ungrouped(haError("de")));
  });
});
