import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setLanguage, setTimeZone } from "../src/i18n";
import type { FrameEntry, Place, SleepHold, SleepPlan } from "../src/api/contract";
import { addableFrames, movedIds, nameTaken, resolvePlaceId, restsUntil, sortedPlaces } from "../src/views/wall/model";

const place = (id: string, order: number, frames: string[] = []): Place => ({
  id,
  name: id.toUpperCase(),
  background_id: "b",
  order,
  placements: frames.map((device_id) => ({ device_id, x: 0, y: 0, width: 0.1, rotation: 0 })),
});
const frame = (id: string): FrameEntry => ({ info: { device_id: id } }) as FrameEntry;

describe("wall model", () => {
  const places = [place("c", 2), place("a", 0, ["F1"]), place("b", 1, ["F2", "F3"])];

  it("sorts places and falls back to the first when the route names an unknown one", () => {
    expect(sortedPlaces(places).map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(resolvePlaceId(places, "b")).toBe("b");
    expect(resolvePlaceId(places, "gone")).toBe("a");
    expect(resolvePlaceId(places, undefined)).toBe("a");
    expect(resolvePlaceId([], "x")).toBe("");
  });

  it("lists every wall in the order after one step up or down and nothing at the ends", () => {
    expect(movedIds(places, "b", -1)).toEqual(["b", "a", "c"]);
    expect(movedIds(places, "a", 1)).toEqual(["b", "a", "c"]);
    expect(movedIds(places, "a", -1)).toEqual([]);
    expect(movedIds(places, "c", 1)).toEqual([]);
    expect(movedIds(places, "gone", 1)).toEqual([]);
    // gaps in the stored order do not matter
    expect(movedIds([place("x", 0), place("y", 5), place("z", 9)], "z", -1)).toEqual(["x", "z", "y"]);
  });

  it("lists frames not on the place, never placed ones first", () => {
    const frames = ["F1", "F2", "F3", "F4"].map(frame);
    const r = addableFrames(frames, places, "b");
    expect(r.unplaced.map((f) => f.info.device_id)).toEqual(["F4"]);
    expect(r.others.map((f) => f.info.device_id)).toEqual(["F1"]);
  });

  it("detects a taken name regardless of case and spaces", () => {
    expect(nameTaken(" a ", places)).toBe(true);
    expect(nameTaken("a", places, "a")).toBe(false);
    expect(nameTaken("Küche", places)).toBe(false);
  });
});

import { naturalRatio, visibleRuns } from "../src/views/wall/model";

const same = (n: number, w: number): number[] => Array.from({ length: n }, () => w);

describe("strip windowing", () => {
  it("draws the tiles in view plus a buffer and the width of the rest", () => {
    // tiles 60 wide with a 4 gap: step 64
    const w = visibleRuns(640, 320, same(100, 60), 4, 1);
    expect(w.start).toBe(9);
    expect(w.end).toBe(16);
    expect(w.before).toBe(9 * 64);
    expect(w.after).toBe((100 - 16) * 64);
  });

  it("starts at zero, ends at the count and copes with few or no tiles", () => {
    expect(visibleRuns(0, 300, same(100, 60), 4, 2)).toMatchObject({ start: 0, before: 0 });
    expect(visibleRuns(99999, 300, same(10, 60), 4, 2)).toMatchObject({ end: 10, after: 0 });
    expect(visibleRuns(0, 300, [], 4)).toEqual({ start: 0, end: 0, before: 0, after: 0 });
  });

  it("windows tiles of different widths: a landscape tile counts its own width", () => {
    // 54 wide portrait and 96 wide landscape tiles, 8 gap: lefts 0, 62, 166, 228, 332, 394; the view 170 to 270
    // holds tiles 2 and 3 only (tile 1 ends at 158)
    const w = visibleRuns(170, 100, [54, 96, 54, 96, 54, 96], 8, 0);
    expect(w).toEqual({ start: 2, end: 4, before: 54 + 8 + 96 + 8, after: 54 + 8 + 96 + 8 });
  });

  it("gives a picture without a chosen frame its own shape, clamped to 2 : 3 and 16 : 9", () => {
    expect(naturalRatio({ width: 4000, height: 3000 })).toBeCloseTo(4 / 3);
    expect(naturalRatio({ width: 3000, height: 4000 })).toBeCloseTo(3 / 4);
    expect(naturalRatio({ width: 9000, height: 1000 })).toBeCloseTo(16 / 9);
    expect(naturalRatio({ width: 1000, height: 3000 })).toBeCloseTo(2 / 3);
    expect(naturalRatio({ width: null, height: null })).toBeCloseTo(3 / 4);
  });
});

describe("restsUntil", () => {
  beforeAll(() => setLanguage("de", "24"));
  const placed = [place("a", 0, ["F1"]), place("b", 1, ["F2"])];
  const ALL = [0, 1, 2, 3, 4, 5, 6];
  const plan = (over: Partial<SleepPlan>): SleepPlan => ({
    id: "p",
    name: null,
    origin_rotation_id: null,
    target_type: "place",
    target_id: "a",
    windows: [{ days: ALL, start: "22:00", end: "07:00" }],
    enabled: true,
    ...over,
  });
  const at = (h: number, m = 0): number => new Date(2026, 0, 5, h, m).getTime();

  it("names the end of a sleep window that crosses midnight, for the place the frame hangs in", () => {
    expect(restsUntil("F1", placed, [plan({})], at(23))).toEqual({ until: "7:00" });
    expect(restsUntil("F1", placed, [plan({})], at(3))).toEqual({ until: "7:00" });
    expect(restsUntil("F1", placed, [plan({})], at(7))).toBeNull();
    expect(restsUntil("F1", placed, [plan({})], at(14))).toBeNull();
    expect(restsUntil("F2", placed, [plan({})], at(23))).toBeNull();
  });

  it("follows a plan aimed at the frame itself or the whole home and ignores disabled ones", () => {
    expect(restsUntil("F2", placed, [plan({ target_type: "frame", target_id: "F2", windows: [{ days: ALL, start: "13:00", end: "15:30" }] })], at(14))).toEqual({ until: "15:30" });
    expect(restsUntil("F2", placed, [plan({ target_type: "home", target_id: null })], at(23))).toEqual({ until: "7:00" });
    expect(restsUntil("F1", placed, [plan({ enabled: false })], at(23))).toBeNull();
    expect(restsUntil("F1", placed, [plan({ windows: [] })], at(23))).toBeNull();
  });

  it("reports the latest end when several plans overlap, and all day for equal times", () => {
    const two = [plan({ windows: [{ days: ALL, start: "22:00", end: "06:00" }] }), plan({ id: "p2", windows: [{ days: ALL, start: "23:00", end: "08:30" }] })];
    expect(restsUntil("F1", placed, two, at(23, 30))).toEqual({ until: "8:30" });
    expect(restsUntil("F1", placed, two.reverse(), at(23, 30))).toEqual({ until: "8:30" });
    expect(restsUntil("F1", placed, [plan({ windows: [{ days: ALL, start: "00:00", end: "00:00" }] })], at(12))).toEqual({ until: null });
  });

  describe("holds", () => {
    const hold = (over: Partial<SleepHold>): SleepHold => ({
      id: "h",
      target_type: "home",
      target_id: null,
      until: null,
      source: "switch",
      created_at: new Date(2026, 0, 5, 8).toISOString(),
      ...over,
    });
    const rest = (holds: SleepHold[], h = 14, plans: SleepPlan[] = []) => restsUntil("F1", placed, plans, at(h), holds);

    it("an open hold rests until woken", () => {
      expect(rest([hold({})])).toEqual({ until: null, hold: "open" });
    });

    it("a hold that ends later today names the time", () => {
      expect(rest([hold({ until: new Date(2026, 0, 5, 18, 30).toISOString() })])).toEqual({ until: "18:30", hold: "time" });
    });

    it("a hold that ends on a later day and the away hold name the date", () => {
      const on = new Date(2026, 0, 8);
      expect(rest([hold({ until: on.toISOString() })])).toEqual({ until: null, hold: "date", on });
      expect(rest([hold({ source: "away", until: on.toISOString() })])).toEqual({ until: null, hold: "date", on, away: true });
    });

    it("an open away hold has no return date, so it reads as the open hold", () => {
      expect(rest([hold({ source: "away" })])).toEqual({ until: null, hold: "open" });
    });

    it("ignores ended holds and holds aimed at other frames", () => {
      expect(rest([hold({ until: new Date(2026, 0, 5, 9).toISOString() })])).toBeNull();
      expect(rest([hold({ target_type: "place", target_id: "b" })])).toBeNull();
      expect(rest([hold({ target_type: "frame", target_id: "F1" })])).toEqual({ until: null, hold: "open" });
    });

    it("a hold wins over a plan, and away wins over the open hold", () => {
      expect(rest([hold({})], 23, [plan({})])).toEqual({ until: null, hold: "open" });
      const on = new Date(2026, 0, 8);
      expect(rest([hold({}), hold({ id: "a", source: "away", until: on.toISOString() })])).toEqual({ until: null, hold: "date", on, away: true });
    });
  });
});

describe("restsUntil by Home Assistant's clock", () => {
  beforeAll(() => setTimeZone("Pacific/Auckland"));
  afterAll(() => setTimeZone(undefined));

  it("reads the plan window and a hold's day there, not in the browser's zone", () => {
    const placed = [place("a", 0, ["F1"])];
    const night: SleepPlan = { id: "p", name: null, origin_rotation_id: null, target_type: "place", target_id: "a", windows: [{ days: [0], start: "22:00", end: "23:00" }], enabled: true };
    // Monday 5 January 2026, 22:30 in Auckland (09:30 UTC)
    const now = Date.UTC(2026, 0, 5, 9, 30);
    expect(restsUntil("F1", placed, [night], now)).toEqual({ until: "23:00" });
    const hold: SleepHold = { id: "h", source: "service", target_type: "frame", target_id: "F1", until: new Date(Date.UTC(2026, 0, 5, 10, 45)).toISOString(), created_at: new Date(now).toISOString() };
    expect(restsUntil("F1", placed, [], now, [hold])).toEqual({ until: "23:45", hold: "time" });
  });
});
