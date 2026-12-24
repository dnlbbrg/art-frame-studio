// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "../src/i18n";
import { buildFixture } from "../src/data/fixtures";
import { previewUsage } from "../src/data/mock-usage";
import { atHour, editor, NOW } from "./support/editor-direct";
import { chooseOften, oftenOf } from "./support/schedules-editor-mount";
import { lineOf, q, qa, settle } from "./support/schedules-components";
import { times, window } from "./support/rules";
import type { Rotation } from "../src/api/contract";

beforeAll(() => setLanguage("de", "24"));
afterEach(() => {
  document.body.innerHTML = "";
});

const line = (el: HTMLElement): string => lineOf(el, ".budget .line");
const patch = (el: HTMLElement, change: object): void => (el as unknown as { patch(c: object): void }).patch(change);
/** The trailing figure of the one row the footer is on a phone. */
const row = (el: HTMLElement): string => lineOf(el, ".bhead [slot='trailing']");
/** What the mock transport answers to the editor's preview: the same figures and the same refusals as the backend. */
const mockUsage = (): NonNullable<Parameters<typeof editor>[0]>["deps"] => {
  const { bootstrap: b } = buildFixture("default", NOW);
  return {
    preview: async (draft) =>
      previewUsage(draft as never, { usage: b.usage, rotations: b.rotations, places: b.places, sleep: b.sleep ?? { plans: [], holds: [], frames: [] }, frames: b.frames, battery: {}, nowMs: NOW }),
  };
};

describe("schedule editor, cost footer", () => {
  it("cost line about busiest day and at most", async () => {
    await atHour(async () => {
      const { el } = await editor();
      expect(line(el)).toMatch(/^Diese Diashow braucht etwa [\d\u00a0]+ Abrufe am Tag\./);
      (el as unknown as { patch(c: object): void }).patch(times(window([0, 1, 2, 3, 4, 5, 6], "07:00", "10:00")));
      await settle(el);
      expect(line(el)).toMatch(/^Diese Diashow braucht an ihrem vollsten Tag bis zu [\d\u00a0]+ Abrufe\./);
      (el as unknown as { patch(c: object): void }).patch({ conditions: [{ kind: "presence", entity_id: null, state: "home", persons: [] }] });
      await settle(el);
      expect(line(el)).toMatch(/^Diese Diashow braucht höchstens [\d\u00a0]+ Abrufe am Tag\./);
    });
  });

  it("a picture every few days names the day it changes, never an average day", async () => {
    await atHour(async () => {
      const { el } = await editor();
      patch(el, { interval_minutes: 3 * 1440 });
      await settle(el);
      expect(line(el)).toMatch(/^Diese Diashow braucht an ihrem vollsten Tag bis zu [\d\u00a0]+ Abrufe\./);
      patch(el, { interval_minutes: 1440 });
      await settle(el);
      expect(line(el)).toMatch(/^Diese Diashow braucht etwa [\d\u00a0]+ Abrufe am Tag\./);
    });
  });

  it("tight appends the remark", async () => {
    await atHour(async () => {
      const { el } = await editor({ used: 4300 });
      expect(q(el, ".budget.tight")).not.toBeNull();
      expect(line(el)).toMatch(/ Mit deinen anderen Diashows wird es knapp\.$/);
    });
  });

  it("over budget says too often and keeps the fix at how often", async () => {
    await atHour(async () => {
      const { el, saved } = await editor({ used: 4990 });
      expect(line(el)).toContain("Zu oft für dein Abrufbudget.");
      const fix = q<HTMLElement>(el, ".fix af-button");
      expect(fix?.textContent).toMatch(/^Auf \d+ (Min|Std)\. setzen$/);
      const save = qa<HTMLElement>(el, "af-button[variant='primary']")[0]!;
      expect(save.getAttribute("disabled-reason")).toContain("Abrufbudget");
      save.click();
      await settle(el);
      expect(saved).toHaveLength(0);
    });
  });

  it("meter has the spoken label", async () => {
    const { el } = await editor({ used: 1000 });
    const label = q(el, ".budget .meter")!.getAttribute("aria-label")!;
    expect(label).toMatch(/^Heute verbraucht [\d\u00a0]+, andere Diashows [\d\u00a0]+, diese Diashow [\d\u00a0]+ von 5\u00a0000 Abrufen$/);
    expect(q(el, ".budget af-help")!.getAttribute("topic")).toBe("help.budget");
  });

  it("on a phone the footer is one row that opens, and over budget it opens by itself", async () => {
    await atHour(async () => {
      const calm = await editor({ size: "narrow" });
      expect(q<HTMLElement & { expanded: boolean }>(calm.el, ".bhead")!.expanded).toBe(false);
      expect(q(calm.el, ".budget .line")).toBeNull();
      calm.el.parentElement!.remove();
      const over = await editor({ used: 4990, size: "narrow" });
      expect(q<HTMLElement & { expanded: boolean }>(over.el, ".bhead")!.expanded).toBe(true);
      expect(line(over.el)).toContain("Zu oft für dein Abrufbudget.");
    });
  });

  it("a fix of whole hours reads in hours and one day reads as one change a day", async () => {
    await atHour(async () => {
      const hours = await editor({ used: 4978 });
      expect(lineOf(hours.el, ".fix af-button")).toBe("Auf 8 Std. setzen");
      hours.el.remove();
      const day = await editor({ used: 4985 });
      const fix = q<HTMLElement>(day.el, ".fix af-button")!;
      expect(fix.textContent?.trim()).toBe("Einmal am Tag wechseln");
      fix.click();
      await settle(day.el);
      qa<HTMLElement>(day.el, "af-button[variant='primary']")[0]!.click();
      await settle(day.el);
      expect((day.saved[0] as Rotation).interval_minutes).toBe(1440);
    }, 9);
  });

  it("the phone row names the same kind of figure as the line", async () => {
    await atHour(async () => {
      const { el } = await editor({ size: "narrow" });
      expect(row(el)).toMatch(/^etwa [\d\u00a0]+ Abrufe am Tag$/);
      patch(el, times(window([0, 1, 2, 3, 4, 5, 6], "07:00", "10:00")));
      await settle(el);
      expect(row(el)).toMatch(/^bis zu [\d\u00a0]+ Abrufe am Tag$/);
      patch(el, { conditions: [{ kind: "presence", entity_id: null, state: "home", persons: [] }] });
      await settle(el);
      expect(row(el)).toMatch(/^höchstens [\d\u00a0]+ Abrufe am Tag$/);
    });
  });

  it("no request reads keine Abrufe and one reads Abruf", async () => {
    await atHour(async () => {
      const none = await editor({ size: "narrow" });
      patch(none.el, { mode: "static" });
      await settle(none.el);
      expect(row(none.el)).toBe("keine Abrufe");
      const open = q<HTMLElement>(none.el, ".bhead")!;
      open.dispatchEvent(new CustomEvent("af-expand", { detail: { expanded: true } }));
      await settle(none.el);
      expect(line(none.el)).toBe("Diese Diashow braucht keine Abrufe.");
      none.el.remove();
      const one = await editor({
        deps: {
          preview: async () => ({ projected: 0, share: 5000, per_interval: [{ minutes: 180, changes_per_day: { a: 1 }, requests_per_day: 1, projected: 0, fits: true, dwell_minutes: { a: 15 } }] }),
        },
      });
      patch(one.el, times(window([0, 1, 2, 3, 4, 5, 6], "07:00", "10:00")));
      await settle(one.el);
      expect(line(one.el)).toBe("Diese Diashow braucht an ihrem vollsten Tag bis zu 1 Abruf.");
    });
  });

  it("times without a figure from the backend name none instead of a guess of zero", async () => {
    await atHour(async () => {
      const { el } = await editor({ deps: { preview: async () => Promise.reject(new Error("offline")) } });
      expect(line(el)).toMatch(/^Diese Diashow braucht etwa/);
      patch(el, times(window([0, 1, 2, 3, 4, 5, 6], "07:00", "10:00")));
      await settle(el);
      expect(q(el, ".budget .line")).toBeNull();
      expect(q(el, ".budget af-budget-meter")).not.toBeNull();
    });
  });

  it("a draft the backend refuses shows the reason of the form and no cost", async () => {
    await atHour(async () => {
      const { el } = await editor({ deps: mockUsage() });
      await chooseOften(el, { value: "10", unit: "min" });
      await new Promise((r) => setTimeout(r, 350));
      await settle(el);
      // the form says the interval problem under its field: the footer shows no cost and does not repeat the sentence
      expect(q(el, ".budget .line")).toBeNull();
      expect(q(oftenOf(el), ".helper.err")!.textContent).toBe("Mindestens 15 Minuten.");
      await chooseOften(el, 60);
      await new Promise((r) => setTimeout(r, 350));
      await settle(el);
      expect(line(el)).toMatch(/^Diese Diashow braucht etwa/);
    });
  });
});
