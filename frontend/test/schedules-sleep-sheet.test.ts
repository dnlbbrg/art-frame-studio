// @vitest-environment happy-dom
// The sleep plan sheet and readers without admin rights:
// every field of the sheet is driven the way a person does it, through its inputs.
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "../src/i18n";
import { APPLIED, button, dayLabels, field, footer, holdDelete, isOpen, lastPlan, mount, openNew, openRow, q, qa, settle, text, type, wait } from "./support/schedules-sleep-mount";

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterEach(() => {
  setLanguage("de", "24");
  document.body.innerHTML = "";
});

describe("sleep plan sheet, a new plan field by field", () => {
  it("starts as every day 22:00 to 7:00 for all frames, Fertig stores it and Abbrechen stores nothing", async () => {
    const m = await mount("sleepnacht");
    let ed = await openNew(m);
    expect(q(ed, "af-sheet")!.getAttribute("heading")).toBe("Neue Ruhezeit");
    expect(dayLabels(ed)).toEqual(["Mo, Montag", "Di, Dienstag", "Mi, Mittwoch", "Do, Donnerstag", "Fr, Freitag", "Sa, Samstag", "So, Sonntag"]);
    expect([(field(ed, "Von") as unknown as { value: string }).value, (field(ed, "Bis") as unknown as { value: string }).value]).toEqual(["22:00", "07:00"]);
    expect(text(ed)).toContain("Alle Rahmen");
    footer(ed, "Abbrechen").click();
    await settle(m.section);
    expect(isOpen(ed)).toBe(false);
    expect(m.writes("plan_upsert")).toHaveLength(0);
    expect(m.store.state.sleep.plans).toHaveLength(1);

    ed = await openNew(m);
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(m.writes("plan_upsert")).toHaveLength(1);
    expect(lastPlan(m)).toMatchObject({ name: null, target_type: "home", target_id: null, windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: "22:00", end: "07:00" }], enabled: true });
    expect(lastPlan(m).id).toBeUndefined();
    expect(m.store.state.sleep.plans).toHaveLength(2);
    expect(qa(m.section, "af-sleep-plan-row")).toHaveLength(2);
    // the store drops the plan before the sheet closes: no false "konnte nicht gelöscht werden"
    expect(q(ed, ".error")).toBeNull();
    expect(isOpen(ed)).toBe(false);
  });

  it("the footer holds Abbrechen as the plain button before the primary one", async () => {
    const m = await mount("sleepnacht");
    const ed = await openNew(m);
    const buttons = qa(ed, "[slot=footer] af-button");
    expect(buttons.map((b) => [b.localName, b.textContent?.trim(), b.getAttribute("variant")])).toEqual([
      ["af-button", "Abbrechen", "secondary"],
      ["af-button", "Fertig", "primary"],
    ]);
  });

  it("Name: a typed name is stored trimmed, the placeholder names the plan when the field stays empty", async () => {
    const m = await mount("sleepnacht");
    const ed = await openNew(m);
    expect(field(ed, "Name").getAttribute("placeholder")).toBeTruthy();
    await type(ed, field(ed, "Name"), "  Mittagsruhe ");
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(lastPlan(m).name).toBe("Mittagsruhe");
    expect(m.store.state.sleep.plans.map((p) => p.name)).toContain("Mittagsruhe");
  });

  it("Tage: a click toggles one day, Jeden Tag, Werktags and Wochenende set the register, no day blocks Fertig", async () => {
    const m = await mount("sleepnacht");
    const ed = await openNew(m);
    const day = (label: string) => [...qa(ed, "af-weekdays")[0]!.shadowRoot!.querySelectorAll<HTMLElement>(".day")].find((d) => d.getAttribute("aria-label") === label)!;
    day("So, Sonntag").click();
    await settle(ed);
    expect(dayLabels(ed)).not.toContain("So, Sonntag");
    expect(dayLabels(ed)).toHaveLength(6);
    day("So, Sonntag").click();
    await settle(ed);
    expect(dayLabels(ed)).toContain("So, Sonntag");

    button(ed, "Werktags")!.click();
    await settle(ed);
    expect(dayLabels(ed)).toEqual(["Mo, Montag", "Di, Dienstag", "Mi, Mittwoch", "Do, Donnerstag", "Fr, Freitag"]);
    button(ed, "Wochenende")!.click();
    await settle(ed);
    expect(dayLabels(ed)).toEqual(["Sa, Samstag", "So, Sonntag"]);
    // every selected day off: nothing to store, Fertig waits
    day("Sa, Samstag").click();
    await settle(ed);
    day("So, Sonntag").click();
    await settle(ed);
    expect(dayLabels(ed)).toEqual([]);
    expect(footer(ed, "Fertig").hasAttribute("disabled")).toBe(true);
    button(ed, "Jeden Tag")!.click();
    await settle(ed);
    expect(dayLabels(ed)).toHaveLength(7);
    button(ed, "Werktags")!.click();
    await settle(ed);
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(lastPlan(m).windows[0]!.days).toEqual([0, 1, 2, 3, 4]);
  });

  it("Von and Bis: 2230 and 6 read as 22:30 and 06:00, a wrong time marks its field, says so and blocks Fertig", async () => {
    const m = await mount("sleepnacht");
    const ed = await openNew(m);
    await type(ed, field(ed, "Von"), "2230");
    await type(ed, field(ed, "Bis"), "6");
    expect((field(ed, "Von") as unknown as { value: string }).value).toBe("22:30");
    expect((field(ed, "Bis") as unknown as { value: string }).value).toBe("06:00");
    expect(q(ed, ".help")!.textContent?.trim()).toBe("Eine Ruhezeit über Mitternacht gehört zum Tag, an dem sie beginnt.");

    await type(ed, field(ed, "Von"), "25:00");
    expect(field(ed, "Von").hasAttribute("error")).toBe(true);
    expect(field(ed, "Bis").hasAttribute("error")).toBe(false);
    expect(q(ed, ".help.err")!.textContent?.trim()).toBe("Gib eine Uhrzeit wie 22:30 ein.");
    expect(footer(ed, "Fertig").hasAttribute("disabled")).toBe(true);
    // the result block needs a valid draft
    expect(q(ed, ".result")).toBeNull();

    await type(ed, field(ed, "Von"), "13.15");
    await type(ed, field(ed, "Bis"), "abc");
    expect(field(ed, "Von").hasAttribute("error")).toBe(false);
    expect(field(ed, "Bis").hasAttribute("error")).toBe(true);
    expect(footer(ed, "Fertig").hasAttribute("disabled")).toBe(true);

    await type(ed, field(ed, "Bis"), "14:45");
    expect(q(ed, ".help")!.textContent?.trim()).toBe("Zum Beispiel 22:30 oder 2230.");
    expect(footer(ed, "Fertig").hasAttribute("disabled")).toBe(false);
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(lastPlan(m).windows[0]).toMatchObject({ start: "13:15", end: "14:45" });
  });

  it("Ganzer Tag: locks Von and Bis at 0:00 and stores a whole day, switched off it comes back as 22:00 to 7:00", async () => {
    const m = await mount("sleepnacht");
    const ed = await openNew(m);
    button(ed, "Wochenende")!.click();
    await settle(ed);
    const sw = q(ed, ".win af-checkbox")!;
    q(sw, "input")!.click();
    await settle(ed);
    expect(field(ed, "Von").hasAttribute("disabled")).toBe(true);
    expect(field(ed, "Bis").hasAttribute("disabled")).toBe(true);
    expect((sw as unknown as { checked: boolean }).checked).toBe(true);
    expect(q(ed, ".sentence")!.textContent).toBe("Am Wochenende ruhen alle Rahmen den ganzen Tag.");

    q(sw, "input")!.click();
    await settle(ed);
    expect(field(ed, "Von").hasAttribute("disabled")).toBe(false);
    expect((field(ed, "Von") as unknown as { value: string }).value).toBe("22:00");
    expect((field(ed, "Bis") as unknown as { value: string }).value).toBe("07:00");

    q(sw, "input")!.click();
    await settle(ed);
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(lastPlan(m).windows).toEqual([{ days: [5, 6], start: "00:00", end: "00:00" }]);
  });

  it("offers 'Ganzer Tag' as a checkbox that disables both time fields", async () => {
    const m = await mount("sleepnacht");
    const ed = await openNew(m);
    expect(q(ed, ".win af-switch")).toBeNull();
    const box = q(ed, ".win af-checkbox")!;
    expect(box.textContent?.trim()).toBe("Ganzer Tag");
    expect(q(box, 'input[type="checkbox"]')).not.toBeNull();
    q(box, "input")!.click();
    await settle(ed);
    expect(field(ed, "Von").hasAttribute("disabled")).toBe(true);
    expect(field(ed, "Bis").hasAttribute("disabled")).toBe(true);
  });

  it("Weitere Zeit adds a second window with its own days and times, Diese Zeit entfernen removes it again", async () => {
    const m = await mount("sleepnacht");
    const ed = await openNew(m);
    expect(button(ed, "Diese Zeit entfernen")).toBeUndefined();
    button(ed, "Weitere Zeit")!.click();
    await settle(ed);
    expect(qa(ed, ".win")).toHaveLength(2);
    expect(qa(ed, ".win-head").map((h) => h.textContent!.replace(/\s+/g, " ").trim())).toEqual(["Zeit 1 Diese Zeit entfernen", "Zeit 2 Diese Zeit entfernen"]);
    expect([(field(ed, "Von", 1) as unknown as { value: string }).value, (field(ed, "Bis", 1) as unknown as { value: string }).value]).toEqual(["12:00", "14:00"]);
    qa(ed, ".win")[1]!.querySelectorAll<HTMLElement>("af-button")[2]!.click(); // Werktags of window 2
    await settle(ed);
    expect(dayLabels(ed, 1)).toHaveLength(5);
    expect(dayLabels(ed, 0)).toHaveLength(7);

    // remove the first: the second one stays and is the only one, so its head goes
    qa(ed, ".win")[0]!.querySelector<HTMLElement>(".win-head af-button")!.click();
    await settle(ed);
    expect(qa(ed, ".win")).toHaveLength(1);
    expect(q(ed, ".win-head")).toBeNull();
    expect((field(ed, "Von") as unknown as { value: string }).value).toBe("12:00");

    button(ed, "Weitere Zeit")!.click();
    await settle(ed);
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(lastPlan(m).windows).toEqual([
      { days: [0, 1, 2, 3, 4], start: "12:00", end: "14:00" },
      { days: [0, 1, 2, 3, 4, 5, 6], start: "12:00", end: "14:00" },
    ]);
  });

  it("Gilt für: the menu lists all frames, every room and every frame, and the pick is what Fertig stores", async () => {
    const m = await mount("sleepnacht");
    const ed = await openNew(m);
    const menu = q(ed, "af-menu")!;
    menu.querySelector<HTMLElement>("[slot=trigger]")!.click();
    await settle(ed);
    const items = qa(menu, "[role=menuitemradio]");
    const labels = items.map((i) => i.textContent!.trim());
    expect(labels[0]).toBe("Alle Rahmen");
    expect(items[0]!.getAttribute("aria-checked")).toBe("true");
    const { places, frames } = m.store.state;
    expect(labels).toHaveLength(1 + places.length + frames.length);
    for (const f of frames) expect(labels).toContain(f.info.name);

    const frame = frames[1]!;
    items.find((i) => i.textContent!.trim() === frame.info.name)!.click();
    await settle(ed);
    expect(menu.querySelector("[slot=trigger]")!.textContent).toContain(frame.info.name);
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(lastPlan(m)).toMatchObject({ target_type: "frame", target_id: frame.info.device_id });

    const ed2 = await openNew(m);
    const menu2 = q(ed2, "af-menu")!;
    menu2.querySelector<HTMLElement>("[slot=trigger]")!.click();
    await settle(ed2);
    qa(menu2, "[role=menuitemradio]")[1]!.click();
    await settle(ed2);
    footer(ed2, "Fertig").click();
    await settle(m.section);
    expect(lastPlan(m)).toMatchObject({ target_type: "place", target_id: places[0]!.id });
  });

  it("a short awake gap before a window offers Ab 7:00 beginnen, which moves Von to the gap's start", async () => {
    const m = await mount("sleepnacht");
    const ed = await openNew(m);
    button(ed, "Werktags")!.click();
    await settle(ed);
    await type(ed, field(ed, "Von"), "8:30");
    await type(ed, field(ed, "Bis"), "12:00");
    expect(text(ed)).toMatch(/Zwischen 7:00 und 8:30 wachen .+ kurz auf und wechseln dabei einmal\./);
    const fill = button(ed, "Ab 7:00 beginnen")!;
    expect(fill).toBeDefined();
    fill.click();
    await settle(ed);
    expect((field(ed, "Von") as unknown as { value: string }).value).toBe("07:00");
    expect(button(ed, /beginnen$/)).toBeUndefined();
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(lastPlan(m).windows[0]).toMatchObject({ start: "07:00", end: "12:00" });
  });

  it("Von and Bis share the sheet width and may shrink, so Bis never runs past the sheet at 390", async () => {
    const m = await mount("sleepnacht");
    const ed = await openNew(m);
    const css = ((ed.constructor as typeof LitElement).elementStyles ?? []).map((x) => (x as { cssText: string }).cssText).join("\n");
    expect(css).toMatch(/\.times \{[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\)/);
    expect(q(ed, ".times")!.querySelectorAll("af-field")).toHaveLength(2);
  });

  it("a failed save keeps the sheet open with the reason and stores nothing", async () => {
    const m = await mount("sleepnacht", { fail: ["artframe_studio/sleep/plan_upsert"] });
    const ed = await openNew(m);
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(isOpen(ed)).toBe(true);
    expect(q(ed, ".error")!.textContent).toBe("Die Ruhezeit konnte nicht gespeichert werden.");
    expect(m.store.state.sleep.plans).toHaveLength(1);
  });
});

describe("sleep plan sheet, a stored plan", () => {
  it("applies each edit as you type, leaves a broken time unsaved and Fertig only closes", async () => {
    const m = await mount("sleepnacht");
    const ed = await openRow(m, 0);
    expect(q(ed, "af-sheet")!.getAttribute("heading")).toBe("Ruhezeit bearbeiten");
    expect((field(ed, "Name") as unknown as { value: string }).value).toBe("Nachtruhe");
    await type(ed, field(ed, "Name"), "Nacht");
    await wait(APPLIED);
    expect(m.writes("plan_upsert")).toHaveLength(1);
    expect(lastPlan(m)).toMatchObject({ id: "night", name: "Nacht" });
    expect(m.store.state.sleep.plans[0]!.name).toBe("Nacht");

    await type(ed, field(ed, "Bis"), "7:7");
    await wait(APPLIED);
    expect(m.writes("plan_upsert")).toHaveLength(1);
    await type(ed, field(ed, "Bis"), "6:30");
    await wait(APPLIED);
    expect(m.writes("plan_upsert")).toHaveLength(2);
    expect(lastPlan(m).windows[0]).toMatchObject({ start: "22:00", end: "06:30" });

    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(m.writes("plan_upsert")).toHaveLength(2);
    expect(isOpen(ed)).toBe(false);
  });

  it("Fertig right after an edit writes it before the sheet closes", async () => {
    const m = await mount("sleepnacht");
    const ed = await openRow(m, 0);
    button(ed, "Wochenende")!.click();
    await settle(ed);
    footer(ed, "Fertig").click();
    await settle(m.section);
    expect(m.writes("plan_upsert")).toHaveLength(1);
    expect(lastPlan(m).windows[0]!.days).toEqual([5, 6]);
    expect(isOpen(ed)).toBe(false);
  });

  it("Ruhezeit löschen removes the plan and its row, a failed delete keeps both and says so", async () => {
    const failing = await mount("sleepmehrere", { fail: ["artframe_studio/sleep/plan_delete"] });
    let ed = await openRow(failing, 1);
    holdDelete(ed);
    await settle(failing.section);
    expect(q(ed, ".error")!.textContent).toBe("Die Ruhezeit konnte nicht gelöscht werden.");
    expect(failing.store.state.sleep.plans).toHaveLength(3);
    expect(isOpen(ed)).toBe(true);
    document.body.innerHTML = "";

    const m = await mount("sleepmehrere");
    const id = m.store.state.sleep.plans[1]!.id;
    ed = await openRow(m, 1);
    // a single click only arms the hold: nothing is deleted
    q(ed, "af-hold-button")!.shadowRoot!.querySelector("button")!.click();
    await settle(m.section);
    expect(m.writes("plan_delete")).toHaveLength(0);
    holdDelete(ed);
    await settle(m.section);
    expect(m.writes("plan_delete").map((w) => w.payload)).toEqual([{ plan_id: id }]);
    expect(m.store.state.sleep.plans.map((p) => p.id)).not.toContain(id);
    expect(qa(m.section, "af-sleep-plan-row")).toHaveLength(2);
    // the store drops the plan before the sheet closes: no false "konnte nicht gelöscht werden"
    expect(q(ed, ".error")).toBeNull();
    expect(isOpen(ed)).toBe(false);
  });

  it("the never warning's Bis kürzen shortens the window and writes it", async () => {
    const m = await mount("sleepnie");
    const ed = await openRow(m, 1);
    await wait(APPLIED);
    await settle(ed);
    expect(q(ed, ".warn")!.textContent).toMatch(/nie ein Bild/);
    const before = m.store.state.sleep.plans[1]!.windows[0]!.end;
    button(ed, /kürzen$/)!.click();
    await settle(ed);
    await wait(APPLIED);
    const after = (field(ed, "Bis") as unknown as { value: string }).value;
    expect(after).not.toBe(before);
    expect(lastPlan(m)).toMatchObject({ id: "wohnzimmer-tag", windows: [{ end: after }] });
  });
});
