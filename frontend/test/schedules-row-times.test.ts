// @vitest-environment happy-dom
// The Diashows list rows with repeating times and conditions: the two lines, the right column and the notes under a row.
import { html, nothing, render } from "lit";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrameSleep, Rotation, RotationCondition, RotationStatus } from "../src/api/contract";
import type { Store } from "../src/data/store";
import { dictionaries, setLanguage } from "../src/i18n";
import { rowWhen } from "../src/views/schedules/row-when";
import { renderRotationRow, type RowContext } from "../src/views/schedules/schedules-row";
import { mount, q, qa, settle } from "./support/schedules-editor-mount";

const NOW = Date.UTC(2026, 11, 10, 12);
const ENABLE = "artframe_studio/rotation/enable";
const zone = process.env.TZ;

beforeAll(() => {
  process.env.TZ = "Europe/Berlin";
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterAll(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});
beforeEach(() => {
  setLanguage("de", "24");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

const text = (el: Element | null | undefined): string => el?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const rowOf = (view: Element, id: string): HTMLElement => q(view, `.row[data-id="${id}"]`)!;
/** What the sleep state says about one frame; every field a row does not read stays empty. */
const asleepFrame = (device_id: string, over: Partial<FrameSleep>): FrameSleep => ({
  device_id,
  asleep: false,
  reasons: [],
  plan_ids: [],
  until: null,
  skipped_7d: 0,
  planned_7d: 0,
  planned_7d_without_sleep: 0,
  dead_rotation_ids: [],
  battery: null,
  ...over,
});

/** What a row asks of the page, for a store whose state is `state` on top of the mounted one. */
function ctxFor(store: Store, state: Partial<Store["state"]> = {}, over: Partial<RowContext> = {}): RowContext {
  const patched = Object.create(store, { state: { value: { ...store.state, ...state } } }) as Store;
  return {
    store: patched,
    now: new Date(NOW),
    names: { persons: {}, entities: {} },
    selected: "",
    busy: () => false,
    changing: () => false,
    failed: () => false,
    cover: () => html``,
    notices: () => [],
    notice: (tone, body, action) => html`<af-notice tone=${tone} text=${body}>${action ? action(false) : nothing}</af-notice>`,
    go: () => undefined,
    select: () => undefined,
    toggle: () => undefined,
    menu: () => undefined,
    ...over,
  };
}

const named = (store: Store, name: string): Rotation => store.state.rotations.find((r) => r.name === name)!;
const status = (r: Rotation, conditions: RotationStatus["conditions"]): Partial<Store["state"]> => ({ rotationStatus: { [r.id]: { holds: false, conditions } } });
const cond = (c: Partial<RotationCondition>): RotationCondition => ({ kind: "entity", entity_id: "input_boolean.gaestemodus", persons: [], state: "on", ...c });
const notHolding = (index: number, broken = false): RotationStatus["conditions"][number] => ({ index, holds: false, broken, detail: null });

describe("slideshow row lines", () => {
  it("row line one is the short sentence with rules and is not cut", async () => {
    const { view } = await mount("slideshowTimes");
    const row = rowOf(view, "rot-kinderzimmer");
    expect(text(row.querySelector(".sum"))).toBe("Wechselt stündlich, jede 2. Woche von Sonntag 16:00 bis Dienstag 18:00 und jeden Donnerstag von 14:00 bis 18:00");
    expect(text(row.querySelector(".targets"))).toBe("Büro links, zufällig aus „Kinderzimmer“");
    // both lines sit in the meta slot, which wraps; nothing there truncates
    expect(row.querySelector('af-list-item > span[slot="meta"].lines > .sum')).not.toBeNull();
    expect(row.querySelector('af-list-item > span[slot="meta"].lines > .targets')).not.toBeNull();
    expect(text(row.querySelector(".sum"))).not.toContain("Kinderzimmer");
  });

  it("a condition ends line one with its own words", async () => {
    const { view } = await mount("slideshowTimes");
    expect(text(rowOf(view, "rot-flur").querySelector(".sum"))).toBe("Wechselt stündlich, werktags von 7:00 bis 9:00, solange Flur an ist");
  });
});

describe("slideshow row, right column", () => {
  it("right column says next change with weekday or date", async () => {
    const { view, store } = await mount("slideshowTimes");
    expect(text(rowOf(view, "rot-kinderzimmer").querySelector(".run"))).toBe("Nächster Wechsel um 14:00");
    expect(text(rowOf(view, "rot-flur").querySelector(".run"))).toBe("Nächster Wechsel morgen um 7:00");
    for (const run of qa(view, ".row > .run")) expect(text(run)).not.toMatch(/^\d{1,2}:\d{2}$/);
    // a rule that starts on a Sunday three days ahead, and one that starts ten days ahead
    const sunday = new Date(2026, 11, 13, 16);
    const base = { ...named(store, "Kinderzimmer"), spans_from: "2026-12-10" };
    const soon = { ...base, spans: [{ start: sunday.toISOString(), end: new Date(2026, 11, 15, 18).toISOString(), rule_id: "kim", album_id: "" }], next_start: sunday.toISOString() };
    const reports = (at: string, r: Rotation): Partial<Store["state"]> => ({
      rotations: [r],
      frames: store.state.frames.map((f) => ({ ...f, next_change: { at, title: r.name ?? null, rotation_id: r.id } })),
    });
    expect(rowWhen(ctxFor(store, reports(soon.next_start, soon)), soon).text).toBe("Nächster Wechsel am Sonntag um 16:00");
    const far = { ...base, spans: [], next_start: new Date(2026, 11, 20, 8).toISOString() };
    expect(rowWhen(ctxFor(store, reports(far.next_start, far)), far).text).toBe("Nächster Wechsel am 20. Dezember um 8:00");
    // the frame says the backend plans nothing (an empty album, one picture on the frame): no made up time, and not "Pausiert"
    const idle = { ...reports(far.next_start, far), frames: store.state.frames.map((f) => ({ ...f, next_change: null })) };
    for (const r of [far, { ...far, source: "frame" as const }]) {
      expect(rowWhen(ctxFor(store, idle), r).text).toBe("Kein Wechsel geplant");
      expect(rowWhen(ctxFor(store, idle), { ...r, enabled: false }).text).toBe("Pausiert");
    }
    setLanguage("en", "24");
    expect(rowWhen(ctxFor(store, idle), far).text).toBe("No change planned");
  });

  it("right column says why it waits per condition", async () => {
    const { store } = await mount("slideshowTimes");
    const base = named(store, "Kinderzimmer");
    const waits = (conditions: RotationCondition[], states: RotationStatus["conditions"], names: RowContext["names"] = { persons: {}, entities: {} }): string =>
      rowWhen(ctxFor(store, status(base, states), { names }), { ...base, conditions }).text;
    expect(waits([cond({ kind: "presence", entity_id: null, state: "home" })], [notHolding(0)])).toBe("Wartet, bis jemand heimkommt");
    expect(waits([cond({ kind: "presence", entity_id: null, state: "away" })], [notHolding(0)])).toBe("Wartet, bis niemand zu Hause ist");
    const names = { persons: {}, entities: { "input_boolean.gaestemodus": { name: "Gästemodus", on_label: "an", off_label: "aus" } } };
    expect(waits([cond({})], [notHolding(0)], names)).toBe("Wartet, bis Gästemodus an ist");
    expect(waits([cond({ state: "off" })], [notHolding(0)], names)).toBe("Wartet, bis Gästemodus aus ist");
    // the first condition that does not hold is the one named
    const home = cond({ kind: "presence", entity_id: null, state: "home" });
    expect(waits([home, cond({})], [{ index: 0, holds: true, broken: false, detail: null }, notHolding(1)], names)).toBe("Wartet, bis Gästemodus an ist");
    // names not known yet: the entity id and the plain state
    expect(waits([cond({})], [notHolding(0)])).toBe("Wartet, bis input_boolean.gaestemodus an ist");
    setLanguage("en", "24");
    expect(waits([cond({})], [notHolding(0)], { persons: {}, entities: { "input_boolean.gaestemodus": { name: "Gästemodus", on_label: null, off_label: null } } })).toBe(
      "Waits until Gästemodus is on",
    );
  });

  it("right column puts a lost condition and nobody home in front of a waiting condition", async () => {
    const { store } = await mount("slideshowTimes");
    const base = named(store, "Kinderzimmer");
    const conditions = [cond({})];
    expect(rowWhen(ctxFor(store, status(base, [notHolding(0, true)])), { ...base, conditions }).text).toBe("Bedingung fehlt");
    const frames = [asleepFrame(base.target_id, { asleep: true, reasons: ["nobody_home"] })];
    const asleep = { sleep: { ...store.state.sleep, frames }, ...status(base, [notHolding(0, true)]) };
    expect(rowWhen(ctxFor(store, asleep), { ...base, conditions }).text).toBe("bis jemand heimkommt");
    expect(rowWhen(ctxFor(store, asleep), { ...base, conditions, enabled: false }).text).toBe("Pausiert");
  });
});

describe("slideshow row notes", () => {
  it("ended row says abgelaufen with the note and edit action", async () => {
    const { view, navigated } = await mount("slideshowTimes");
    const row = rowOf(view, "rot-sommer");
    expect(text(row.querySelector(".run"))).toBe("Abgelaufen");
    const note = [...row.querySelectorAll(".notes af-notice")].find((n) => n.getAttribute("text") === "Alle Zeitpläne sind vorbei.")!;
    expect(note.getAttribute("tone")).toBe("neutral");
    const edit = note.querySelector("af-button")!;
    expect(edit.textContent).toContain("Bearbeiten");
    edit.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(navigated).toEqual(["/schedules/rot-sommer"]);
  });

  it("broken row shows the note and edit action", async () => {
    const { view, navigated } = await mount("slideshowTimes");
    const row = rowOf(view, "rot-gaestezimmer");
    expect(text(row.querySelector(".run"))).toBe("Bedingung fehlt");
    const note = [...row.querySelectorAll(".notes af-notice")].find((n) => n.getAttribute("text")?.includes("fehlt in Home Assistant"))!;
    expect(note.getAttribute("text")).toBe("input_boolean.alt fehlt in Home Assistant. Die Diashow wartet, bis du etwas anderes wählst oder die Bedingung entfernst.");
    expect(note.getAttribute("tone")).toBe("warning");
    note.querySelector("af-button")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(navigated).toEqual(["/schedules/rot-gaestezimmer"]);
    // a condition on another domain that is there looks normal
    expect(text(rowOf(view, "rot-flur").querySelector(".run"))).not.toContain("fehlt");
    expect([...rowOf(view, "rot-flur").querySelectorAll(".notes af-notice")].some((n) => n.getAttribute("text")?.includes("fehlt"))).toBe(false);
  });

  it("a disabled slideshow keeps its quiet right column and shows no condition note", async () => {
    const { store } = await mount("slideshowTimes");
    const base = named(store, "Gästezimmer");
    const row = { ...base, enabled: false };
    const box = document.createElement("div");
    render(renderRotationRow(ctxFor(store, status(base, [notHolding(0, true)])), row), box);
    expect(text(box.querySelector(".run"))).toBe("Pausiert");
    expect(box.querySelector(".notes af-notice[tone='warning']")).toBeNull();
  });

  it("never runs texts name the times", async () => {
    const { store } = await mount("slideshowTimes");
    const base = named(store, "Kinderzimmer");
    const sleep = { ...store.state.sleep, frames: [asleepFrame(base.target_id, { dead_rotation_ids: [base.id] })] };
    const box = document.createElement("div");
    render(renderRotationRow(ctxFor(store, { sleep }), base), box);
    // under the row, never inside its button: a help button inside a button is nested interactive content
    expect(box.querySelector(".notes af-notice")?.getAttribute("text")).toContain("Wechselt nie: Die Ruhezeiten von Büro links decken jede Zeit dieser Diashow ab.");
    expect(box.querySelector("af-list-item.main")?.textContent).not.toContain("Wechselt nie");
    expect(box.querySelector("af-list-item.main af-help, af-list-item.main af-button")).toBeNull();
    expect(text(box.querySelector(".run"))).toBe("Nie");
    expect(dictionaries.en["sched.sleep.rotNever"]).toBe("Never changes: the sleep times of {frames} cover every time of this slideshow.");
    expect(dictionaries.de["sched.sleep.edNeverHelp"]).toBe("Speichern geht trotzdem. Kürze die Ruhezeit oder ändere unter „Wann?“ die Zeiten der Diashow.");
    expect(dictionaries.en["sched.sleep.edNeverHelp"]).toBe("You can still save. Shorten the sleep time or change the slideshow's times under “When?”.");
    for (const key of ["sched.sleep.rotNever", "sched.sleep.edNeverHelp"]) for (const lang of ["de", "en"] as const) expect(dictionaries[lang][key]).not.toMatch(/Zeitfenster|windows?\b/i);
  });
});

describe("slideshow row switch", () => {
  type Switch = HTMLElement & { busy: boolean; error: boolean; checked: boolean };
  const flip = async (view: Element, checked: boolean): Promise<Switch> => {
    const sw = rowOf(view, "rot-kinderzimmer").querySelector<Switch>("af-switch")!;
    sw.checked = checked;
    sw.dispatchEvent(new CustomEvent("af-change", { detail: checked }));
    await settle(view as never);
    return sw;
  };

  it("row switch keeps busy and error states", async () => {
    let release = (): void => undefined;
    const until = new Promise<void>((resolve) => (release = resolve));
    const held = await mount("slideshowTimes", { hold: { type: ENABLE, until } });
    const sw = await flip(held.view, false);
    expect(sw.busy).toBe(true);
    release();
    await settle(held.view as never);
    expect(sw.busy).toBe(false);
    document.body.innerHTML = "";
    const failed = await mount("slideshowTimes", { fail: [ENABLE] });
    const back = await flip(failed.view, false);
    expect([back.checked, back.error, back.busy]).toEqual([true, true, false]);
  });
});
