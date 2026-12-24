// @vitest-environment happy-dom
// The sleep sheets and the rest of the house: a plan changed or deleted elsewhere while its sheet is open, and the away
// date as a day of Home Assistant's time zone, whatever zone the browser is in.
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { SleepPlan } from "../src/api/contract";
import { setLanguage, setTimeZone } from "../src/i18n";
import { rowWhen } from "../src/views/schedules/row-when";
import "../src/views/schedules/sleep-away";
import "../src/views/wall/wall-panels";
import { dayOfIso, homeInstant } from "../src/i18n/zone";
import { rebased, draftOf } from "../src/views/schedules/sleep-draft";
import { APPLIED, NOW, field, footer, isOpen, lastPlan, mount, openRow, q, settle, text, type, wait } from "./support/schedules-sleep-mount";

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterEach(() => {
  vi.useRealTimers();
  setLanguage("de", "24");
  document.body.innerHTML = "";
});

const valueOf = (ed: LitElement, label: string): string => (field(ed, label) as unknown as { value: string }).value;
const night = (m: Awaited<ReturnType<typeof mount>>): SleepPlan => m.store.state.sleep.plans.find((p) => p.id === "night")!;

describe("sleep plan sheet, the plan deleted elsewhere", () => {
  it("closes, says so and never stores it as a new plan", async () => {
    const m = await mount("sleepnacht");
    const ed = await openRow(m, 0);
    await m.store.actions.deleteSleepPlan("night");
    await settle(m.section);
    expect(isOpen(ed)).toBe(false);
    expect(m.store.state.toasts.map((x) => x.text)).toContain("Diese Ruhezeit wurde inzwischen gelöscht.");
    footer(ed, "Fertig").click();
    await wait(APPLIED);
    expect(m.writes("plan_upsert")).toHaveLength(0);
    expect(m.store.state.sleep.plans).toHaveLength(0);
  });

  it("drops the edit still waiting instead of storing the plan again", async () => {
    const m = await mount("sleepnacht");
    const ed = await openRow(m, 0);
    await type(ed, field(ed, "Name"), "Nacht neu");
    await m.store.actions.deleteSleepPlan("night");
    await settle(m.section);
    await wait(APPLIED);
    expect(m.writes("plan_upsert")).toHaveLength(0);
    expect(m.store.state.sleep.plans).toHaveLength(0);
  });
});

describe("sleep plan sheet, a time still being typed and the plan deleted elsewhere", () => {
  it("does not store the plan again when the focus leaves the closing sheet", async () => {
    const m = await mount("sleepnacht");
    const ed = await openRow(m, 0);
    const input = q<HTMLInputElement>(field(ed, "Bis"), "input")!;
    input.value = "6:30";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await settle(ed);
    await m.store.actions.deleteSleepPlan("night");
    await settle(m.section);
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }));
    await wait(APPLIED);
    expect(m.writes("plan_upsert")).toHaveLength(0);
    expect(m.store.state.sleep.plans).toHaveLength(0);
  });
});

describe("sleep plan sheet, the plan changed elsewhere", () => {
  it("leaves a plan switched off elsewhere off when the name is typed", async () => {
    const m = await mount("sleepnacht");
    const ed = await openRow(m, 0);
    await m.store.actions.setSleepPlanEnabled("night", false);
    await settle(m.section);
    await type(ed, field(ed, "Name"), "Nacht neu");
    await wait(APPLIED);
    expect(lastPlan(m)).toMatchObject({ name: "Nacht neu", enabled: false });
  });

  it("shows and keeps a time changed elsewhere, also after its own earlier write", async () => {
    const m = await mount("sleepnacht");
    const ed = await openRow(m, 0);
    await type(ed, field(ed, "Name"), "Meine Nacht");
    await wait(APPLIED);
    const stored = night(m);
    await m.store.actions.upsertSleepPlan({ ...stored, name: "Abend", windows: [{ ...stored.windows[0]!, start: "20:00" }] });
    await settle(m.section);
    await settle(ed);
    expect(valueOf(ed, "Von")).toBe("20:00");
    expect(valueOf(ed, "Name")).toBe("Abend");
    await type(ed, field(ed, "Bis"), "6:30");
    await wait(APPLIED);
    expect(lastPlan(m)).toMatchObject({ name: "Abend", windows: [{ start: "20:00", end: "06:30" }] });
  });

  it("takes over a change that arrived while its own write was on its way", async () => {
    let release = (): void => undefined;
    const until = new Promise<void>((resolve) => (release = resolve));
    const m = await mount("sleepnacht");
    // the write reaches Home Assistant at once, its answer is slow
    const actions = m.store.actions;
    const upsert = actions.upsertSleepPlan;
    actions.upsertSleepPlan = async (plan) => {
      const saved = await upsert(plan);
      await until;
      return saved;
    };
    const ed = await openRow(m, 0);
    await type(ed, field(ed, "Bis"), "6:30");
    await wait(APPLIED);
    await m.store.actions.setSleepPlanEnabled("night", false);
    await settle(m.section);
    await type(ed, field(ed, "Name"), "Nacht neu");
    release();
    await wait(APPLIED);
    await settle(m.section);
    expect(lastPlan(m)).toMatchObject({ name: "Nacht neu", enabled: false, windows: [{ end: "06:30" }] });
  });

  it("merges field by field and keeps a changed list of windows as a whole", () => {
    const window = { days: [0, 1], start: "22:00", end: "07:00" };
    const of = (windows: SleepPlan["windows"], name = "a") => draftOf({ name, windows, target_type: "home", target_id: null, enabled: true });
    const known = of([window]);
    expect(rebased(known, of([{ ...window, days: [1, 0] }]), of([{ ...window, days: [5] }])).windows[0]!.days).toEqual([5]);
    expect(rebased(known, of([{ ...window, start: "00:00", end: "00:00" }]), of([{ ...window, end: "08:00" }])).windows[0]).toMatchObject({ start: "00:00", end: "00:00", whole: true });
    expect(rebased(known, of([window, window]), of([{ ...window, start: "20:00" }], "b"))).toMatchObject({ name: "b", windows: [{ start: "22:00" }, { start: "22:00" }] });
    expect(rebased(known, of([window]), of([window, window])).windows).toHaveLength(2);
  });
});

describe("away, the return date in Home Assistant's time zone", () => {
  afterEach(() => setTimeZone(undefined));

  const away = async (now: string, timeZone: string) => {
    const sent: string[] = [];
    setTimeZone(timeZone);
    const el = document.createElement("af-sleep-away");
    Object.assign(el, { now: new Date(now), names: { frame: () => "", place: () => "", rotation: () => "" }, save: async (until: string) => void sent.push(until) });
    document.body.append(el);
    el.open = true;
    await settle(el);
    const pick = async (day: string): Promise<boolean> => {
      await type(el, q(el, "af-field")!, day);
      return !footer(el, "Abwesenheit einschalten").hasAttribute("disabled");
    };
    return { el, sent, pick };
  };

  it.each([
    ["Europe/Berlin", "2027-01-19T23:00:00.000Z"],
    ["Pacific/Auckland", "2027-01-19T11:00:00.000Z"],
    ["America/Los_Angeles", "2027-01-20T08:00:00.000Z"],
  ])("wakes at midnight of the chosen day in %s", async (timeZone, instant) => {
    setLanguage("de", "24");
    const { el, sent, pick } = await away("2026-12-24T12:00:00Z", timeZone);
    expect(await pick("2027-01-20")).toBe(true);
    expect(text(el)).toContain("20. Januar");
    footer(el, "Abwesenheit einschalten").click();
    await settle(el);
    expect(sent).toEqual([instant]);
  });

  it("counts tomorrow and a year ahead from Home Assistant's today", async () => {
    setLanguage("de", "24");
    // already the 25th in Auckland
    const { el, pick } = await away("2026-12-24T12:00:00Z", "Pacific/Auckland");
    expect((q(el, "af-field") as unknown as { value: string }).value).toBe("2027-01-01");
    expect(await pick("2026-12-25")).toBe(false);
    expect(await pick("2026-12-26")).toBe(true);
    expect(await pick("2027-12-25")).toBe(true);
    expect(await pick("2027-12-26")).toBe(false);
  });

  it("offers the last day before a missing 29 February", async () => {
    setLanguage("de", "24");
    const { pick } = await away("2028-02-29T12:00:00Z", "Europe/Berlin");
    expect(await pick("2029-02-28")).toBe(true);
    expect(await pick("2029-03-01")).toBe(false);
  });

  it("starts a day whose midnight the clocks skip with its first moment", () => {
    // Chile jumps from 24:00 to 1:00
    setTimeZone("America/Santiago");
    expect(homeInstant(dayOfIso("2026-09-06")).toISOString()).toBe("2026-09-06T04:00:00.000Z");
  });

  it("banner, slideshow row and wall panel name the day of Home Assistant's zone", async () => {
    // the panel reads the wall clock, the store the fixed one: keep them together
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    const m = await mount("sleepnacht");
    setTimeZone("Pacific/Auckland");
    await m.store.actions.setAway(homeInstant(dayOfIso("2027-01-20")).toISOString());
    await settle(m.section);
    expect(text(m.section)).toContain("Abwesend bis Mittwoch, 20. Januar");

    const rotation = m.store.state.rotations.find((r) => r.enabled && r.mode === "rotate")!;
    expect(rowWhen({ store: m.store, now: new Date(NOW), names: { entity: (id: string) => id } as never }, rotation).text).toBe("ab 20. Januar");

    const panel = document.createElement("af-wall-frame-detail") as LitElement & { deviceId?: string };
    panel.deviceId = m.store.state.sleep.frames[0]!.device_id;
    m.view.parentElement!.append(panel);
    await settle(panel);
    expect(text(panel)).toContain("Abwesend bis Mittwoch, 20. Januar");
  });
});
