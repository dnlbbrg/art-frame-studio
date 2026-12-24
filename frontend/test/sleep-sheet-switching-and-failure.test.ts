// @vitest-environment happy-dom
// The sleep plan sheet when another row or a new plan is chosen while it is open, and when a save fails or is slow.
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { SleepPlan } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import { APPLIED, field, footer, holdDelete, isOpen, mount, openNew, openRow, q, settle, type, wait } from "./support/schedules-sleep-mount";

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterEach(() => {
  setLanguage("de", "24");
  document.body.innerHTML = "";
});

describe("sleep plan sheet, another row or a new plan chosen while it is open", () => {
  const nameOf = (ed: LitElement): string => (field(ed, "Name") as unknown as { value: string }).value;
  const upserts = (m: Awaited<ReturnType<typeof mount>>) => m.writes("plan_upsert").map((w) => w.payload.plan as SleepPlan);

  it("shows the chosen plan and writes edits to it, not to the plan opened first", async () => {
    const m = await mount("sleepmehrere");
    await openRow(m, 0);
    const ed = await openRow(m, 1);
    expect(nameOf(ed)).toBe("Wochenende");
    await type(ed, field(ed, "Name"), "Wochenende lang");
    await wait(APPLIED);
    expect(upserts(m)).toMatchObject([{ id: "weekend", name: "Wochenende lang", windows: [{ days: [5, 6], start: "00:00", end: "00:00" }] }]);
  });

  it("writes the edit still waiting for the first plan to the first plan before it shows the next", async () => {
    const m = await mount("sleepmehrere");
    let ed = await openRow(m, 0);
    await type(ed, field(ed, "Name"), "Nacht");
    ed = await openRow(m, 1);
    await wait(APPLIED);
    expect(upserts(m)).toMatchObject([{ id: "night", name: "Nacht" }]);
    expect(nameOf(ed)).toBe("Wochenende");
    expect(m.store.state.sleep.plans[1]).toMatchObject({ id: "weekend", name: "Wochenende" });
  });

  it("starts a blank plan for Ruhezeit anlegen instead of a copy of the open one, and stores it only with Fertig", async () => {
    const m = await mount("sleepmehrere");
    await openRow(m, 1);
    const ed = await openNew(m);
    expect(q(ed, "af-sheet")!.getAttribute("heading")).toBe("Neue Ruhezeit");
    expect(nameOf(ed)).toBe("");
    expect((field(ed, "Von") as unknown as { value: string }).value).toBe("22:00");
    await type(ed, field(ed, "Name"), "Mittag");
    await wait(APPLIED);
    expect(upserts(m)).toHaveLength(0);
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(upserts(m)).toHaveLength(1);
    expect(upserts(m)[0]!.id).toBeUndefined();
  });

  it("keeps what is typed while the same plan changes in the store", async () => {
    const m = await mount("sleepmehrere");
    const ed = await openRow(m, 0);
    await type(ed, field(ed, "Name"), "Nacht");
    await m.store.actions.setSleepPlanEnabled("night", false);
    await settle(ed);
    expect(nameOf(ed)).toBe("Nacht");
  });

  it("the sheet stays the plan's while the delete is on its way, though the store has dropped it", async () => {
    let release = (): void => undefined;
    const until = new Promise<void>((resolve) => (release = resolve));
    const m = await mount("sleepmehrere", { hold: { type: "artframe_studio/sleep/plan_delete", until } });
    const ed = await openRow(m, 1);
    holdDelete(ed);
    await settle(m.section);
    // the store hands the sheet no plan once it has dropped it
    (ed as unknown as { plan: SleepPlan | null }).plan = null;
    await settle(ed);
    expect(q(ed, "af-sheet")!.getAttribute("heading")).toBe("Ruhezeit bearbeiten");
    expect(nameOf(ed)).toBe("Wochenende");
    release();
    await settle(m.section);
    expect(isOpen(ed)).toBe(false);
  });

  it("Ruhezeit löschen drops the edit still waiting, so the deleted plan is not stored again", async () => {
    const m = await mount("sleepmehrere");
    const ed = await openRow(m, 1);
    await type(ed, field(ed, "Name"), "Weg damit");
    holdDelete(ed);
    await settle(m.section);
    await wait(APPLIED);
    expect(m.writes("plan_delete")).toHaveLength(1);
    expect(upserts(m)).toHaveLength(0);
    expect(m.store.state.sleep.plans.map((p) => p.id)).not.toContain("weekend");
    expect(isOpen(ed)).toBe(false);
  });
});

describe("sleep plan sheet, a save that fails or is slow", () => {
  const closeSheet = async (ed: LitElement, m: Awaited<ReturnType<typeof mount>>): Promise<void> => {
    q(ed, "af-sheet")!.dispatchEvent(new CustomEvent("af-close"));
    await settle(m.section);
  };

  it("Fertig keeps the sheet open over a failed write, says so and tries again on the next press", async () => {
    const fail = ["artframe_studio/sleep/plan_upsert"];
    const m = await mount("sleepnacht", { fail });
    const ed = await openRow(m, 0);
    await type(ed, field(ed, "Bis"), "6:30");
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(isOpen(ed)).toBe(true);
    expect(q(ed, ".error")!.textContent).toBe("Die Ruhezeit konnte nicht gespeichert werden.");
    const tries = m.writes("plan_upsert").length;
    fail.length = 0;
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(m.writes("plan_upsert")).toHaveLength(tries + 1);
    expect(m.store.state.sleep.plans[0]!.windows[0]!.end).toBe("06:30");
    expect(isOpen(ed)).toBe(false);
  });

  it("Fertig tries again after a failed autosave instead of closing over the error", async () => {
    const fail = ["artframe_studio/sleep/plan_upsert"];
    const m = await mount("sleepnacht", { fail });
    const ed = await openRow(m, 0);
    await type(ed, field(ed, "Bis"), "6:30");
    await wait(APPLIED);
    expect(q(ed, ".error")).not.toBeNull();
    const tries = m.writes("plan_upsert").length;
    fail.length = 0;
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(m.writes("plan_upsert")).toHaveLength(tries + 1);
    expect(m.store.state.sleep.plans[0]!.windows[0]!.end).toBe("06:30");
    expect(isOpen(ed)).toBe(false);
  });

  it("the cross keeps the sheet open over a failed write once, the next cross closes without another try", async () => {
    const m = await mount("sleepnacht", { fail: ["artframe_studio/sleep/plan_upsert"] });
    const ed = await openRow(m, 0);
    await type(ed, field(ed, "Bis"), "6:30");
    await closeSheet(ed, m);
    expect(isOpen(ed)).toBe(true);
    expect(q(ed, ".error")).not.toBeNull();
    const tries = m.writes("plan_upsert").length;
    await closeSheet(ed, m);
    expect(isOpen(ed)).toBe(false);
    expect(m.writes("plan_upsert")).toHaveLength(tries);
  });

  it("Fertig closes an unedited plan opened after a failed autosave and two presses of the cross", async () => {
    const m = await mount("sleepnacht", { fail: ["artframe_studio/sleep/plan_upsert"] });
    let ed = await openRow(m, 0);
    await type(ed, field(ed, "Bis"), "6:30");
    await wait(APPLIED);
    await closeSheet(ed, m);
    await closeSheet(ed, m);
    expect(isOpen(ed)).toBe(false);
    ed = await openRow(m, 0);
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(isOpen(ed)).toBe(false);
  });

  it("Fertig closes an unedited plan after the failed write of an earlier plan that was switched away from", async () => {
    const m = await mount("sleepmehrere", { fail: ["artframe_studio/sleep/plan_upsert"] });
    let ed = await openRow(m, 0);
    await type(ed, field(ed, "Name"), "Nacht");
    await wait(APPLIED);
    ed = await openRow(m, 1);
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(isOpen(ed)).toBe(false);
  });

  it("the cross still closes over a time that does not parse", async () => {
    const m = await mount("sleepnacht");
    const ed = await openRow(m, 0);
    await type(ed, field(ed, "Bis"), "7:7");
    await closeSheet(ed, m);
    expect(isOpen(ed)).toBe(false);
    expect(m.writes("plan_upsert")).toHaveLength(0);
  });

  it("the cross waits for the write that follows a slow one, and stays open when that one fails", async () => {
    const m = await mount("sleepnacht");
    const ed = await openRow(m, 0);
    const answers: { ok: () => void; fail: () => void }[] = [];
    const host = ed as unknown as { deps: { save: (plan: unknown) => Promise<unknown> } };
    host.deps = { ...host.deps, save: () => new Promise((resolve, reject) => answers.push({ ok: () => resolve({}), fail: () => reject(new Error("offline")) })) };
    await type(ed, field(ed, "Bis"), "6:30");
    await wait(APPLIED);
    await type(ed, field(ed, "Bis"), "6:45");
    await wait(APPLIED);
    await closeSheet(ed, m);
    expect(answers).toHaveLength(1);
    answers[0]!.ok();
    await settle(m.section);
    expect(answers).toHaveLength(2);
    expect(isOpen(ed)).toBe(true);
    answers[1]!.fail();
    await settle(m.section);
    // the close tried the failed write once more
    answers[2]?.fail();
    await settle(m.section);
    expect(isOpen(ed)).toBe(true);
    expect(q(ed, ".error")).not.toBeNull();
  });

  it("a double press on Fertig stores a new plan once and shows that it is busy", async () => {
    let release = (): void => undefined;
    const until = new Promise<void>((resolve) => (release = resolve));
    const m = await mount("sleepnacht", { hold: { type: "artframe_studio/sleep/plan_upsert", until } });
    const ed = await openNew(m);
    footer(ed, "Fertig").click();
    await settle(ed);
    expect(footer(ed, "Fertig").hasAttribute("loading")).toBe(true);
    footer(ed, "Fertig").click();
    release();
    await settle(m.section);
    expect(m.writes("plan_upsert")).toHaveLength(1);
    expect(m.store.state.sleep.plans).toHaveLength(2);
  });
});
