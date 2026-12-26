// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import type { LitElement } from "lit";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Rotation, SleepPlan, SleepState } from "../src/api/contract";
import { buildFixture } from "../src/data/fixtures";
import { sizeContext, type PanelSize } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import { parseRoute } from "../src/nav";
import { times, window } from "./support/rules";
import "../src/views/schedules/day-line";
import { nextChanges } from "../src/views/schedules/sleep-next";
import "../src/views/schedules/schedules-view";

const NOW = Date.UTC(2026, 11, 10, 12);
beforeAll(() => setLanguage("de", "24"));

const settle = async (el: LitElement): Promise<void> => {
  await el.updateComplete;
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
};
const q = <T extends Element>(el: Element, sel: string): T | null => el.shadowRoot!.querySelector<T>(sel);
const qa = <T extends Element>(el: Element, sel: string): T[] => [...el.shadowRoot!.querySelectorAll<T>(sel)];
const flat = (el: Element): string => (el.shadowRoot!.textContent ?? "").replace(/\s+/g, " ");

async function page(fixture: string, size: PanelSize = "wide") {
  const store = new Store({ now: () => NOW });
  await store.start(createMockTransport({ delayScale: 0, fixture, now: () => NOW }));
  const host = document.createElement("div") as unknown as LitElement;
  const view = document.createElement("af-view-schedules") as LitElement & { route: unknown };
  view.route = parseRoute("/schedules");
  document.body.append(host as unknown as Node);
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  (host as unknown as HTMLElement).append(view);
  await settle(view);
  const section = q<LitElement>(view, "af-sleep-section")!;
  await settle(section);
  return { view, section, store, host: host as unknown as HTMLElement };
}

describe("sleep section", () => {
  it("empty state says its heading once and offers the night", async () => {
    const { section, host } = await page("sleepleer");
    const empty = q(section, "af-empty")!;
    expect(empty.getAttribute("headline")).toBe("Noch keine Ruhezeiten.");
    expect(flat(section).split("Noch keine Ruhezeiten.").length - 1).toBe(0);
    expect(qa(section, "af-button").map((b) => b.textContent!.trim())).toContain("Nachtruhe anlegen");
    host.remove();
  });

  it("lists a stored plan as a row with its sentence", async () => {
    const { section, store, host } = await page("sleepnacht");
    const plans = store.state.sleep.plans;
    expect(qa(section, "af-sleep-plan-row")).toHaveLength(plans.length);
    expect(qa<HTMLElement>(section, "af-sleep-plan-row")[0]!.getAttribute("sentence")).toMatch(/ruhen/);
    host.remove();
  });

  it("a new plan sheet offers Abbrechen, no delete and adds no row before Fertig", async () => {
    const { section, host } = await page("sleepnacht");
    const rows = qa(section, "af-sleep-plan-row").length;
    const add = qa<HTMLElement>(section, "af-button").find((b) => b.textContent!.includes("Ruhezeit"))!;
    add.click();
    await settle(section);
    const editor = q<LitElement>(section, "af-sleep-editor")!;
    await settle(editor);
    const labels = qa(editor, "af-button").map((b) => b.textContent!.trim());
    expect(labels).toContain("Abbrechen");
    expect(qa(editor, "af-hold-button")).toHaveLength(0);
    expect(qa(section, "af-sleep-plan-row")).toHaveLength(rows);
    host.remove();
  });

  it("an existing plan sheet offers delete and no Abbrechen", async () => {
    const { section, host } = await page("sleepnacht");
    q<HTMLElement>(section, "af-sleep-plan-row")!.dispatchEvent(new CustomEvent("af-edit"));
    await settle(section);
    const editor = q<LitElement>(section, "af-sleep-editor")!;
    await settle(editor);
    const labels = qa(editor, "af-button").map((b) => b.textContent!.trim());
    expect(qa(editor, "af-hold-button").map((b) => b.textContent!.trim())).toEqual(["Ruhezeit löschen"]);
    expect(labels).not.toContain("Abbrechen");
    host.remove();
  });

  it("the whole day reads with the day word order", async () => {
    const { store, host } = await page("sleepnacht");
    const plan: SleepPlan = { ...store.state.sleep.plans[0]!, windows: [{ days: [5, 6], start: "00:00", end: "00:00" }] };
    const { planSentence } = await import("../src/views/schedules/sleep-logic");
    expect(planSentence(plan, { frame: (i) => i, place: (i) => i, rotation: (i) => i })).toBe("Am Wochenende ruhen alle Rahmen den ganzen Tag.");
    host.remove();
  });

  it("the page is one column: no tabs, no timeline", async () => {
    const { view, host } = await page("sleepnacht");
    expect(q(view, "af-tab-panels")).toBeNull();
    expect(q(view, "af-schedule-timeline")).toBeNull();
    expect(q(view, "af-sleep-section")).not.toBeNull();
    host.remove();
  });

  it("three plans: nightly, whole day weekend and a switched off one", async () => {
    const { section, host } = await page("sleepmehrere");
    const rows = qa<HTMLElement>(section, "af-sleep-plan-row");
    expect(rows).toHaveLength(3);
    expect(rows[1]!.getAttribute("sentence")).toBe("Am Wochenende ruhen alle Rahmen den ganzen Tag.");
    expect(rows.map((r) => (r as HTMLElement & { enabled: boolean }).enabled)).toEqual([true, true, false]);
    host.remove();
  });

  it("draws a switched off plan with its switch off, the dimmed row and the status Aus together", async () => {
    const { section, host } = await page("sleepmehrere");
    await settle(section);
    const rows = qa<HTMLElement>(section, "af-sleep-plan-row");
    const switchOf = (row: HTMLElement): HTMLElement => q<HTMLElement>(row, "af-switch")!;
    expect(rows.map((r) => (switchOf(r) as HTMLElement & { checked: boolean }).checked)).toEqual([true, true, false]);
    expect(rows.map((r) => q(r, ".row")!.classList.contains("off"))).toEqual([false, false, true]);
    expect(q(rows[2]!, ".status")!.textContent!.trim()).toBe("Aus");
    host.remove();
  });

  it("the shorten action of the warning sits in the sheet body, never in the footer under which it hid at 390", async () => {
    const { section, host } = await page("sleepnie");
    qa<HTMLElement>(section, "af-sleep-plan-row")[1]!.dispatchEvent(new CustomEvent("af-edit"));
    await settle(section);
    const editor = q<LitElement>(section, "af-sleep-editor")!;
    await settle(editor);
    // the warning needs the preview, which the editor debounces
    await new Promise((r) => setTimeout(r, 450));
    await settle(editor);
    const shorten = qa<HTMLElement>(editor, "af-button").find((b) => /kürzen/.test(b.textContent!));
    expect(shorten).toBeDefined();
    expect(shorten!.closest("[slot=footer]")).toBeNull();
    expect(qa(editor, "[slot=footer] af-button").map((b) => b.textContent!.trim())).toEqual(["Fertig"]);
    host.remove();
  });

  it("the away sheet lists every frame with the changes it skips, so the side sheet is not left empty", async () => {
    const { section, store, host } = await page("sleepnacht");
    (section as unknown as { sheet: unknown }).sheet = { kind: "away" };
    await settle(section);
    const away = q<LitElement>(section, "af-sleep-away")!;
    await settle(away);
    const rows = qa<HTMLElement>(away, ".skips li");
    expect(rows).toHaveLength(store.state.frames.length);
    expect(rows[0]!.textContent).toMatch(/\d+ Wechsel entfallen/);
    host.remove();
  });

  it("a rest name whose stretch crosses now stands over the part after the Jetzt line", async () => {
    const line = document.createElement("af-sleep-day-line");
    const rest = (start: number, end: number) => ({ start, end, label: "Abwesend" });
    line.now = new Date(2026, 11, 10, 18, 0);
    line.mode = "away";
    line.rows = [{ deviceId: "d", name: "Bett", rests: [rest(600, 1440)], names: [rest(600, 1440), rest(0, 420)], runs: [], ticks: [], figure: { kind: "away", n: 1 } }];
    document.body.append(line);
    await line.updateComplete;
    const [crossing, before] = qa<HTMLElement>(line, ".rest-name");
    expect(crossing!.style.left).toBe("75%");
    expect(crossing!.style.width).toBe("25%");
    expect(crossing!.classList.contains("after-now")).toBe(true);
    expect(before!.style.left).toBe("0%");
    expect(before!.classList.contains("after-now")).toBe(false);
    line.remove();
  });

  it("the legend lists only marks that appear and now is one full-height text-ink line, not a tick", async () => {
    const line = document.createElement("af-sleep-day-line");
    line.now = new Date(2026, 11, 10, 12, 0);
    line.rows = [{ deviceId: "d", name: "Bett", rests: [], names: [], runs: [{ start: 600, end: 900 }], ticks: [700], figure: { kind: "none" } }];
    document.body.append(line);
    await line.updateComplete;
    const legend = qa(line, ".legend li").map((li) => li.textContent!.trim());
    expect(legend).toEqual(["Diashow läuft", "Wechsel"]);
    expect(qa(line, ".nowline")).toHaveLength(1);
    expect(legend).not.toContain("Ruht");
    line.style.setProperty("--af-text", "rgb(1, 2, 3)");
    line.style.setProperty("--af-accent-text", "rgb(250, 0, 0)");
    line.style.setProperty("--af-tl-tick", "12px");
    const now = getComputedStyle(q(line, ".nowline")!);
    const tick = getComputedStyle(q(line, ".tick")!);
    expect(now.backgroundColor).toBe("rgb(1, 2, 3)");
    expect(getComputedStyle(q(line, ".axis .now")!).color).toBe("rgb(1, 2, 3)");
    // the now line is pinned top and bottom of the track, a change tick is a short mark on the run rule
    expect([now.top, now.bottom]).toEqual(["0px", "0px"]);
    expect(tick.height).toBe("12px");
    line.remove();
  });

  it("a day with no rest, run or change is one sentence and no empty rows", async () => {
    const line = document.createElement("af-sleep-day-line");
    line.rows = [{ deviceId: "d", name: "Bett", rests: [], names: [], runs: [], ticks: [], figure: { kind: "none" } }];
    document.body.append(line);
    await line.updateComplete;
    expect(qa(line, ".track")).toHaveLength(0);
    expect(qa(line, ".legend")).toHaveLength(0);
    expect(q(line, ".empty")!.textContent).toContain("nichts geplant");
    line.remove();
  });
});

describe("day line with and without schedules", () => {
  it("a home with no schedule and no sleep plan shows one sentence, one with a night plan shows the rows", async () => {
    // no frame answers, so the page keeps its plain empty statement and the day line says its sentence
    const none = await page("schedNoneOffline");
    const line = q<LitElement>(none.section, "af-sleep-day-line")!;
    expect(qa(line, ".track")).toHaveLength(0);
    expect(q(line, ".empty")).not.toBeNull();
    none.host.remove();
    const plans = await page("sleepnacht");
    const rows = qa(q<LitElement>(plans.section, "af-sleep-day-line")!, ".track");
    expect(rows.length).toBe(plans.store.state.frames.length);
    plans.host.remove();
  });
});

describe("schedules page copy, rhythm and empty actions", () => {
  const cssOf = (el: Element): string => ((el.constructor as typeof LitElement).elementStyles ?? []).map((x) => (x as { cssText: string }).cssText).join("\n");

  it("descriptive paragraphs use the body role, not the UI role", async () => {
    const { view, section, host } = await page("schedNoneOffline");
    // the empty schedules paragraph is the af-empty text now; its role is the body role
    const empty = q(view, ".none af-empty")!;
    expect(empty).toBeTruthy();
    expect(cssOf(empty)).toMatch(/\bp \{[^}]*font: var\(--af-type-body\)/);
    expect(cssOf(q(section, "af-sleep-day-line")!)).toMatch(/\.empty \{[^}]*font: var\(--af-type-body\)/);
    host.remove();
  });

  it("the empty sleep section keeps its heading and draws no second rule under the schedules list", async () => {
    const { section, host } = await page("sleepleer");
    expect(cssOf(section)).not.toMatch(/af-empty \{[^}]*border-top/);
    expect(qa(section, "section h2").map((h) => h.textContent!.trim())).toEqual(["Ruhezeiten"]);
    host.remove();
  });

  it("the empty schedules section offers Diashow anlegen, which opens the new editor", async () => {
    const { view, host } = await page("schedNoneOffline");
    const none = q(view, ".none")!;
    const button = none.querySelector("af-button")!;
    expect(button.textContent!.trim()).toBe("Diashow anlegen");
    let path = "";
    view.addEventListener("af-navigate", (e) => (path = (e as CustomEvent<string>).detail));
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    expect(path).toBe("/schedules/new");
    host.remove();
  });

  it("offers one create action: the head button only once a schedule exists", async () => {
    const empty = await page("sleepohne");
    expect(qa(empty.view, ".sub-head af-button")).toHaveLength(0);
    empty.host.remove();
    const some = await page("default");
    expect(qa(some.view, ".sub-head af-button").map((b) => b.textContent!.trim())).toEqual(["Neue Diashow"]);
    some.host.remove();
  });

  it("the main sleep action is a full width block at narrow size and a plain button when wide; the others are quiet actions of the same group", async () => {
    const narrow = await page("sleepleer", "narrow");
    const all = qa(narrow.section, "af-empty af-button");
    expect(all.map((b) => b.getAttribute("variant"))).toEqual(["secondary", "quiet", "quiet"]);
    for (const b of all) expect(b.hasAttribute("block")).toBe(true);
    narrow.host.remove();
    const wide = await page("sleepleer", "wide");
    expect(qa(wide.section, "af-empty af-button")[0]!.hasAttribute("block")).toBe(false);
    wide.host.remove();
  });
});

describe("the Als Nächstes line of the page header", () => {
  // the line is empty after the last change of the day: the view reads the clock, so the test sets it
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
  afterEach(() => void vi.useRealTimers());
  const factOf = (view: Element): string => q(view, "af-page-header")!.getAttribute("fact")!;
  const wallShow = (store: Store, change: Partial<Rotation>) => store.actions.upsertRotation({ ...store.state.rotations[0]!, ...change });

  it("names the frames of the wall and the album it changes", async () => {
    const { view, host } = await page("default");
    expect(factOf(view)).toMatch(/^Als Nächstes \d{1,2}:\d{2}: Sofa und Flur aus Natur$/);
    host.remove();
  });

  it("leaves out a frame with its own setting, though that setting is switched off", async () => {
    const { view, store, host } = await page("default");
    await store.actions.upsertRotation({ ...store.state.rotations[1]!, target_id: "AA0000000002", replaces_place: true, enabled: false });
    await settle(view);
    expect(factOf(view)).toMatch(/^Als Nächstes \d{1,2}:\d{2}: Sofa aus Natur$/);
    host.remove();
  });

  it("names the whole library for a library slideshow, never ends in aus", async () => {
    const { view, store, host } = await page("default");
    await wallShow(store, { source: "library", album_id: "", album_ids: [] });
    await settle(view);
    expect(factOf(view)).toMatch(/^Als Nächstes \d{1,2}:\d{2}: Sofa und Flur aus der ganzen Bibliothek$/);
    host.remove();
  });

  it("goes by the source when a window of a library slideshow still holds an album", async () => {
    const { view, store, host } = await page("default");
    await wallShow(store, { source: "library", album_id: "album-urlaub", album_ids: [], ...times(window([0, 1, 2, 3, 4], "07:00", "22:00", "album-urlaub")) });
    await settle(view);
    expect(factOf(view)).toMatch(/^Als Nächstes \d{1,2}:\d{2}: Sofa und Flur aus der ganzen Bibliothek$/);
    host.remove();
  });

  it("names only the frames for a frame album or an album that is gone", async () => {
    const { view, store, host } = await page("default");
    await wallShow(store, { source: "frame", album_id: "", album_ids: [] });
    await settle(view);
    expect(factOf(view)).toMatch(/^Als Nächstes \d{1,2}:\d{2}: Sofa und Flur$/);
    await store.actions.restoreRotations([{ ...store.state.rotations[0]!, source: "albums", album_id: "album-gone", album_ids: ["album-gone"], ...times() }]);
    await settle(view);
    expect(factOf(view)).toMatch(/^Als Nächstes \d{1,2}:\d{2}: Sofa und Flur$/);
    host.remove();
  });

  it("names a frame once when two slideshows of the same album change it in the same minute", () => {
    setLanguage("de", "24");
    const rotation = (id: string, target_id: string): Rotation => ({
      id,
      target_type: "frame",
      target_id,
      source: "albums",
      album_id: "natur",
      album_ids: ["natur"],
      mode: "rotate",
      replaces_place: false,
      interval_minutes: 60,
      ...times(),
      order: "shuffle",
      enabled: true,
    });
    const sleep = { plans: [], holds: [], frames: [] } as unknown as SleepState;
    const next = nextChanges({ frames: [], rotations: [rotation("a", "f1"), rotation("b", "f2"), rotation("c", "f2")], places: [], sleep, rotationStatus: {} }, new Date(2026, 11, 10, 12, 30));
    expect(next!.groups.map((g) => g.deviceIds)).toEqual([["f1", "f2"]]);
  });

  it("keeps a library slideshow and a frame album apart for the same frames and minute", () => {
    setLanguage("de", "24");
    const base: Omit<Rotation, "source"> = {
      id: "r",
      target_type: "frame",
      target_id: "f1",
      album_id: "",
      album_ids: [],
      mode: "rotate",
      replaces_place: false,
      interval_minutes: 60,
      ...times(),
      order: "shuffle",
      enabled: true,
    };
    const sleep = { plans: [], holds: [], frames: [] } as unknown as SleepState;
    const now = new Date(2026, 11, 10, 12, 30);
    const rotations: Rotation[] = [
      { ...base, id: "a", source: "library" },
      { ...base, id: "b", target_id: "f2", source: "frame" },
    ];
    const next = nextChanges({ frames: [], rotations, places: [], sleep, rotationStatus: {} }, now);
    expect(next!.groups.map((g) => [g.source, g.deviceIds])).toEqual([
      ["library", ["f1"]],
      ["frame", ["f2"]],
    ]);
  });
});
