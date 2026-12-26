// @vitest-environment happy-dom
// The sleep half of the schedules page: typed times, clock changes, the 12 hour clock, lost conditions and the small words.
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import type { Rotation, RotationStatus, SleepState } from "../src/api/contract";
import { dictionaries, setLanguage, t } from "../src/i18n";
import { blankRotation } from "../src/views/schedules/logic";
import { dayLineRows, parseTime, plannedBetween, summaryLine } from "../src/views/schedules/sleep-logic";
import { nextChanges, nextLine } from "../src/views/schedules/sleep-next";
import { timeHelp } from "../src/views/schedules/sleep-time";
import { APPLIED, button, field, footer, mount, openRow, q, qa, settle, text, wait, type Mounted } from "./support/schedules-sleep-mount";

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterEach(() => {
  setLanguage("de", "24");
  document.body.innerHTML = "";
});

const hourly: Rotation = { ...blankRotation("a", { type: "frame", id: "f1" }), id: "r", interval_minutes: 60 };

const values = (ed: LitElement): string[] => ["From", "To"].map((l) => (field(ed, l) as unknown as { value: string }).value);
/** A keystroke result in a field, without leaving it. */
const key = async (ed: LitElement, el: Element, value: string): Promise<void> => {
  const input = q<HTMLInputElement>(el, "input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await settle(ed);
};
const starts = (m: Mounted): string[] => m.writes("plan_upsert").map((w) => w.payload.plan.windows[0]!.start);

describe("typed times", () => {
  it("stores no half deleted time: a field emptied key by key and closed keeps 22:00", async () => {
    const m = await mount("sleepnacht");
    const ed = await openRow(m, 0);
    for (const value of ["22:0", "22:", "22", "2"]) {
      await key(ed, field(ed, "Von"), value);
      await wait(APPLIED);
    }
    await key(ed, field(ed, "Von"), "");
    q(ed, "af-sheet")!.dispatchEvent(new CustomEvent("af-close"));
    await settle(m.section);
    expect(starts(m)).toEqual([]);
    expect(m.store.state.sleep.plans[0]!.windows[0]!.start).toBe("22:00");
  });

  it("stores a finished time on Enter and when the sheet closes", async () => {
    const m = await mount("sleepnacht");
    const ed = await openRow(m, 0);
    await key(ed, field(ed, "Von"), "2130");
    q<HTMLInputElement>(field(ed, "Von"), "input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    await wait(APPLIED);
    expect(starts(m)).toEqual(["21:30"]);
    await key(ed, field(ed, "Von"), "23");
    q(ed, "af-sheet")!.dispatchEvent(new CustomEvent("af-close"));
    await settle(m.section);
    expect(starts(m)).toEqual(["21:30", "23:00"]);
  });

  it.each([
    ["10:00 PM", "22:00"],
    ["10pm", "22:00"],
    ["12:15 a.m.", "00:15"],
    ["12 PM", "12:00"],
    ["6:00\u00a0am", "06:00"],
  ])("reads %s as %s", (raw, out) => expect(parseTime(raw)).toBe(out));
  it.each(["13 PM", "0 am", "10 xm"])("rejects %s", (raw) => expect(parseTime(raw)).toBeNull());

  it("a 12 hour clock shows, hints and accepts AM and PM", async () => {
    const m = await mount("sleepnacht");
    setLanguage("en", "12");
    m.store.toast("");
    const ed = await openRow(m, 0);
    expect(values(ed)).toEqual(["10:00\u00a0PM", "7:00\u00a0AM"]);
    expect(timeHelp(false, false)).toBe("For example 10:30\u00a0PM or 1030\u00a0PM.");
    await key(ed, field(ed, "From"), "9:00 pm");
    footer(ed, "Done").click();
    await settle(m.section);
    expect(starts(m)).toEqual(["21:00"]);
  });
});

describe("words and figures", () => {
  it("counts wall clock days across the autumn clock change", () => {
    const zone = process.env.TZ;
    process.env.TZ = "Europe/Berlin";
    try {
      // 9 changes left on 28 October, then five whole days
      expect(plannedBetween("f1", [hourly], [], new Date(2027, 9, 28, 14), new Date(2027, 10, 3))).toBe(9 + 5 * 24);
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it("a slideshow with a lost condition draws nothing and announces no change", () => {
    const rotation: Rotation = { ...hourly, conditions: [{ kind: "entity", entity_id: "input_boolean.guest", state: "on", persons: [] }] };
    const status = { r: { rules: [], conditions: [{ index: 0, holds: false, broken: true }] } } as unknown as Record<string, RotationStatus>;
    const sleep: SleepState = { plans: [], holds: [], frames: [] };
    const now = new Date(2026, 11, 10, 12, 30);
    const frames = [{ info: { device_id: "f1" } }] as never;
    const names = { frame: () => "", place: () => "", rotation: () => "" };
    const rows = (s?: Record<string, RotationStatus>) => dayLineRows({ frames, rotations: [rotation], places: [], sleep, names, now, status: s });
    expect(rows()[0]!.ticks.length).toBeGreaterThan(0);
    expect([rows(status)[0]!.ticks, rows(status)[0]!.runs]).toEqual([[], []]);
    expect(nextChanges({ frames: [], rotations: [rotation], places: [], sleep, rotationStatus: status }, now)).toBeNull();
  });

  it("says no total when no change is planned", () => {
    expect(summaryLine("plans", [], { plans: [], holds: [], frames: [] }, new Date())).toBe("");
  });

  it("writes tomorrow inside a sentence in lower case", async () => {
    setLanguage("de", "24");
    expect(nextLine(new Date(2026, 11, 11, 7), new Date(2026, 11, 10, 22), "Sofa")).toBe("Als Nächstes morgen, 7:00: Sofa");
    // A Thursday: the weekday plan starts again tomorrow, on a Friday it would name Monday.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 10, 12) });
    onTestFinished(() => void vi.useRealTimers());
    const m = await mount("sleepnie");
    const status = qa(m.section, "af-sleep-plan-row").map((r) => r.getAttribute("status") ?? (r as unknown as { status: string }).status);
    expect(status.join(" ")).toContain("ab morgen, ");
    expect(status.join(" ")).not.toContain("Morgen");
  });

  it("names the frames in the hold banner and keeps clock times out of fixed texts", () => {
    expect(t("sched.sleep.holdMeta", { time: "7:00" })).toContain("bis du die Rahmen aufweckst");
    for (const key of ["sched.sleep.emptySuggest", "sched.sleep.awayHelp", "sched.sug.budget", "sched.sleep.edTimeHelp", "sched.sleep.invalidTime"])
      for (const lang of ["de", "en"] as const) expect(dictionaries[lang][key], `${lang} ${key}`).not.toMatch(/\d:\d\d|midnight/);
  });

  it("names midnight instead of 0:00 in every schedules string, whatever the clock", () => {
    for (const lang of ["de", "en"] as const) for (const [key, words] of Object.entries(dictionaries[lang])) if (/^(sched|set)\./.test(key)) expect(words, `${lang} ${key}`).not.toMatch(/\d:\d\d/);
    setLanguage("en", "12");
    expect(t("sched.row.spent")).toBe("Paused until midnight");
    expect(t("set.takt.now.exhausted")).toContain("until midnight");
    expect(t("sched.exhausted.text", { left: "2 hours" })).toContain("until midnight");
  });
});

describe("sheets and rows", () => {
  it("says under the days that one has to be chosen", async () => {
    const m = await mount("sleepnacht");
    const ed = await openRow(m, 0);
    const days = () => qa<HTMLElement & { error: string }>(ed, "af-weekdays")[0]!;
    expect(days().error).toBe("");
    days().dispatchEvent(new CustomEvent("af-change", { detail: [] }));
    await settle(ed);
    expect(days().error).toBe("Wähle mindestens einen Tag.");
  });

  it("says why a return date outside the range cannot be used", async () => {
    const m = await mount("sleepnacht");
    button(m.section, "Einschalten")!.click();
    await settle(m.section);
    const away = q<LitElement>(m.section, "af-sleep-away")!;
    await settle(away);
    q(away, "af-field")!.dispatchEvent(new CustomEvent("af-input", { detail: "2026-01-01" }));
    await settle(away);
    expect(q(away, "af-field")!.getAttribute("helper") ?? (q(away, "af-field") as unknown as { helper: string }).helper).toBe("Wähle einen Tag ab morgen und höchstens ein Jahr voraus.");
  });

  it("names an unnamed plan in the automation sheet by whom it reaches, and lets long ids wrap", async () => {
    const m = await mount("sleepnacht");
    const plan = m.store.state.sleep.plans[0]!;
    await m.store.actions.upsertSleepPlan({ ...plan, name: null });
    await settle(m.section);
    qa(m.section, ".row.plain af-list-item")[0]!.shadowRoot!.querySelector<HTMLElement>("button.row")!.click();
    await settle(m.section);
    const sheet = q<LitElement>(m.section, "af-sleep-automation")!;
    await settle(sheet);
    expect(text(sheet)).toContain("Nur die Ruhezeit Alle Rahmen.");
    expect(text(sheet)).not.toContain(`Ruhezeit ${plan.id}`);
    const code = qa(sheet, "code")[0]!;
    expect(code.querySelectorAll("wbr").length).toBeGreaterThan(1);
    const css = [(sheet.constructor as unknown as { styles: { cssText: string }[] }).styles]
      .flat()
      .map((s) => s.cssText)
      .join("");
    expect(css).toMatch(/overflow-wrap: anywhere;\s*}\s*\.id/);
  });

  it("lets the add button of the sleep times wrap under its heading", async () => {
    const m = await mount("sleepnacht");
    const css = (m.section.constructor as unknown as { styles: { cssText: string }[] }).styles.map((s) => s.cssText).join("");
    expect(css).toMatch(/\.head \{[^}]*flex-wrap: wrap/);
  });

  it("moves the focus to the heading when the banner leaves", async () => {
    const m = await mount("sleepautomation");
    button(m.section, "Aufwecken")!.focus();
    button(m.section, "Aufwecken")!.click();
    await settle(m.section);
    expect((m.section.shadowRoot!.activeElement as HTMLElement | null)?.tagName).toBe("H2");
  });

  it("an ended slideshow offers no resume, though its frame is paused", async () => {
    const m = await mount("slideshowTimes");
    const ended = m.store.state.rotations.find((r) => r.ended)!;
    const row = () => q(m.view, `.row[data-id="${ended.id}"]`)!;
    expect(row()).not.toBeNull();
    expect(row().textContent).not.toContain("Jetzt fortsetzen");
  });

  it("counts what adopting the suggestion created", async () => {
    const m = await mount("sleepohne");
    button(m.view, "Vorschlag übernehmen")!.click();
    await wait(50);
    await settle(m.view);
    const n = m.store.state.rotations.length;
    expect(n).toBeGreaterThan(1);
    expect(m.store.state.toasts.at(-1)!.text).toBe(`${n} Diashows und eine Ruhezeit angelegt`);
  });
});
