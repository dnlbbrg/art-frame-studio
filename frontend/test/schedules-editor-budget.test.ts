import { describe, expect, it } from "vitest";
import type { Rotation, RotationPreview } from "../src/api/contract";
import "../src/views/schedules/strings";
import { editorBudget, type EditorBudgetInput, fittingIntervalFor, intervalWording } from "../src/views/schedules/logic";
import { at, rot } from "./support/schedules-logic-fixtures";
import { times, window } from "./support/rules";

describe("editor budget: one day total", () => {
  const frame = (patch: Partial<Rotation> = {}): Rotation => rot({ target_id: "F1", interval_minutes: 180, ...patch });
  const input = (used: number, projected: number | null, patch: Partial<EditorBudgetInput> = {}): EditorBudgetInput => ({
    usage: { used_today: used, share: 5000, projected },
    rotations: [],
    places: [],
    draft: frame(),
    editing: null,
    ...patch,
  });
  // Noon: a new 3 h schedule from 0:00 still changes at 15:00, 18:00 and 21:00, 11 requests each.
  const noon = at(12);

  it("0 %: no pace yet, the plan is the day total", () => {
    const b = editorBudget(input(0, 0), noon);
    expect(b.forecast).toBe(90);
    expect(b.fills).toEqual({ used: 0, others: 0, mine: 88 });
    expect(b.level).toBe("ok");
    expect(b.blocked).toBe(false);
    expect(b.runOut).toBeNull();
  });

  it("the slideshow that saving replaces costs nothing any more, with and without a pace", () => {
    const own = { ...frame(), id: "own", replaces_place: true };
    const elsewhere = { ...frame({ target_id: "F2" }), id: "other", replaces_place: true };
    const plan = editorBudget(input(0, 0, { rotations: [own, elsewhere] }), noon);
    expect(plan.fills).toEqual({ used: 0, others: 88, mine: 88 });
    const pace = editorBudget(input(1400, 2900, { rotations: [own, elsewhere] }), noon);
    expect(pace.fills).toEqual({ used: 1400, others: 1500, mine: 0 });
    // tight, but not one request more than before
    expect(editorBudget(input(4300, 5600, { rotations: [own] }), noon).blocked).toBe(false);
    expect(editorBudget(input(4300, 5600), noon).blocked).toBe(true);
  });

  it("a refusal of the backend counts only when saving asks for more than the slideshow it replaces", () => {
    const own = { ...frame(), id: "own", replaces_place: true };
    const row = { minutes: 180, changes_per_day: { F1: 8 }, requests_per_day: 88, projected: 6000, fits: false, dwell_minutes: { F1: 15 } };
    const preview = { projected: 6000, limit: 4900, per_interval: [row] };
    expect(editorBudget(input(1400, 2900, { rotations: [own], preview }), noon).blocked).toBe(false);
    expect(editorBudget(input(1400, 2900, { rotations: [{ ...own, interval_minutes: 360 }], preview }), noon).blocked).toBe(true);
    expect(editorBudget(input(1400, 2900, { preview }), noon).blocked).toBe(true);
  });

  it("28 %: today's pace plus what this schedule adds today, fills summing to the forecast", () => {
    const b = editorBudget(input(1400, 2900), noon);
    expect(b.forecast).toBe(2930);
    expect(b.fills).toEqual({ used: 1400, others: 1500, mine: 33 });
    expect(b.fills.used + b.fills.others + b.fills.mine).toBe(2933);
    expect(b.mine).toBe(88);
    expect(b.level).toBe("ok");
    expect(b.blocked).toBe(false);
  });

  it("an unchanged saved schedule reads the same total as Settings", async () => {
    const { projection } = await import("../src/views/schedules/logic");
    const saved = frame({ id: "r9" });
    const b = editorBudget(input(1400, 2908, { rotations: [saved], draft: saved, editing: saved }), noon);
    expect(b.forecast).toBe(projection(1400, 5000, 2908, noon)!.value);
    expect(b.fills.mine).toBe(0);
  });

  it("86 %: tight below the share, over past it with the run out time", () => {
    const tight = editorBudget(input(4300, 4400), noon);
    expect(tight.level).toBe("tight");
    expect(tight.forecast).toBe(4430);
    const over = editorBudget(input(4300, 5600), noon);
    expect(over.level).toBe("over");
    expect(over.forecast).toBe(5630);
    expect(over.runOut).not.toBeNull();
    expect(over.blocked, "this draft adds requests to a day past the share").toBe(true);
  });

  it("100 %: spent, the plan is over the share and saving waits", () => {
    const b = editorBudget(input(5000, 5000), noon);
    expect(b.level).toBe("over");
    expect(b.runOut).toBeNull();
    expect(b.blocked).toBe(true);
  });

  it("over the share without this draft's help does not block saving", () => {
    // A morning window: nothing of it is left at noon.
    const draft = frame(times(window([0, 1, 2, 3, 4, 5, 6], "07:00", "10:00")));
    const b = editorBudget(input(4300, 5600, { draft }), noon);
    expect(b.level).toBe("over");
    expect(b.fills.mine).toBe(0);
    expect(b.blocked).toBe(false);
  });

  it("a paused draft adds nothing", () => {
    const b = editorBudget(input(1400, 2900, { draft: frame({ enabled: false }) }), noon);
    expect(b.fills.mine).toBe(0);
    expect(b.forecast).toBe(2900);
  });

  it("takes the backend preview when it plans more than the local estimate", () => {
    expect(editorBudget(input(0, null, { preview: { projected: 800 } }), noon).forecast).toBe(800);
  });

  it("finds the interval that fits, or none", () => {
    const busy = input(4900, 4900, { draft: frame({ interval_minutes: 15 }) });
    expect(editorBudget(busy, noon).blocked).toBe(true);
    const fit = fittingIntervalFor(busy, noon, 15);
    expect(fit).not.toBeNull();
    expect(editorBudget({ ...busy, draft: { ...busy.draft, interval_minutes: fit! } }, noon).blocked).toBe(false);
    expect(editorBudget({ ...busy, draft: { ...busy.draft, interval_minutes: fit! - 5 } }, noon).blocked).toBe(true);
    expect(fittingIntervalFor(input(5000, 5000), noon)).toBeNull();
  });
});

describe("interval wording for a budget fix", () => {
  const cases: [number, string, number][] = [
    [15, "minutes", 15],
    [55, "minutes", 55],
    [60, "hours", 1],
    [290, "minutes", 290],
    [480, "hours", 8],
    [720, "hours", 12],
    [1380, "hours", 23],
    [1435, "minutes", 1435],
    [1440, "day", 1],
  ];
  for (const [min, unit, value] of cases) {
    it(`${min} min reads as ${value} ${unit}`, () => expect(intervalWording(min)).toEqual({ unit, value }));
  }
});

describe("editor budget: what the backend would refuse", () => {
  // 2 frames on a wall every 15 min, share 2000 with a reserve of 200: 96 changes x 2 frames x 11 requests a day
  const row = (minutes: number): RotationPreview["per_interval"][number] => {
    const requests_per_day = (1440 / minutes) * 2 * 11;
    return { minutes, changes_per_day: {}, requests_per_day, projected: 192 + requests_per_day, fits: 192 + requests_per_day <= 1800, dwell_minutes: {} };
  };
  const per_interval = [15, 30, 60, 180, 360].map(row);
  const input = (patch: Partial<EditorBudgetInput> = {}): EditorBudgetInput => ({
    usage: { used_today: 30, share: 2000, projected: 100 },
    rotations: [],
    places: [],
    draft: rot({ target_id: "F1", interval_minutes: 15 }),
    editing: null,
    preview: { projected: 2304, limit: 1800, per_interval },
    ...patch,
  });
  const late = at(23, 30);

  it("blocks although little is left of today, and offers an interval the backend priced as fitting", () => {
    const b = editorBudget(input(), late);
    expect(b).toMatchObject({ mine: 2112, level: "over", blocked: true, free: 1608 });
    expect(fittingIntervalFor(input(), late, 15)).toBe(30);
    expect(editorBudget(input({ draft: rot({ target_id: "F1", interval_minutes: 30 }) }), late).blocked).toBe(false);
  });

  it("lets a saved slideshow be changed that asks for no more than before", () => {
    const saved = rot({ target_id: "F1", interval_minutes: 15 });
    expect(editorBudget(input({ editing: saved, rotations: [saved], draft: { ...saved, order: "sequential" } }), late).blocked).toBe(false);
    const slower = rot({ target_id: "F1", interval_minutes: 30 });
    expect(editorBudget(input({ editing: slower, rotations: [slower], draft: { ...slower, interval_minutes: 15 } }), late).blocked).toBe(true);
  });

  it("does not block a draft that is switched off", () => {
    expect(editorBudget(input({ draft: rot({ target_id: "F1", interval_minutes: 15, enabled: false }) }), late).blocked).toBe(false);
  });
});
