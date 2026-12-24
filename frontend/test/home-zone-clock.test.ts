/** Every clock time, day and count reads Home Assistant's clock, wherever the browser is. */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FrameEntry, SleepState } from "../src/api/contract";
import { countdownText, dayOfIso, formatClock, homeDay, homeInstant, homeMinutes, isoOfDay, setLanguage, setTimeZone, weekdayOfDay } from "../src/i18n";
import { wireRotation } from "../src/data/mock-rules-serve";
import { addedLine } from "../src/views/frames/tray-logic";
import { whenText } from "../src/views/frames/logic";
import { runOutTime } from "../src/views/schedules/forecast";
import { activeSpansOn, minutesOf, nextRun, weekdayOf } from "../src/views/schedules/logic";
import { dayLineRows, planSpansOn } from "../src/views/schedules/sleep-logic";
import { planStatus } from "../src/views/schedules/sleep-next";
import { rot } from "./support/schedules-logic-fixtures";
import { times, window } from "./support/rules";

const zone = process.env.TZ;
const night = {
  id: "p1",
  name: "Nacht",
  enabled: true,
  target_type: "home",
  target_id: null,
  windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: "22:00", end: "07:00" }],
} as unknown as SleepState["plans"][number];
const sleep: SleepState = { plans: [night], holds: [], frames: [] };
const plain = (s: string): string => s.replace(/[\u00a0\u202f]/g, " ");

beforeAll(() => setLanguage("de", "24"));
afterEach(() => setLanguage("de", "24"));
afterAll(() => {
  setTimeZone(undefined);
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

describe.each(["America/Los_Angeles", "Pacific/Auckland", "Europe/Berlin"])("Home Assistant in Berlin, the browser in %s", (browser) => {
  beforeAll(() => {
    process.env.TZ = browser;
    setTimeZone("Europe/Berlin");
  });
  // Tuesday 12 January 2027, 23:30 in Berlin
  const now = new Date("2027-01-12T22:30:00Z");

  it("reads the wall clock of an instant", () => {
    expect([formatClock(now), minutesOf(now), weekdayOf(now), isoOfDay(homeDay(now))]).toEqual(["23:30", 23 * 60 + 30, 1, "2027-01-12"]);
  });

  it("knows that the night rest is running and when the next begins", () => {
    expect(planStatus(night, sleep, now).text).toBe("ab morgen, 22:00");
    expect(planStatus(night, sleep, new Date("2027-01-12T11:00:00Z"))).toEqual({ text: "ab 22:00", active: false });
    const frames = [{ info: { device_id: "f1" }, next_change: null }] as unknown as FrameEntry[];
    const rows = dayLineRows({ frames, rotations: [], places: [], sleep, names: { frame: () => "", place: () => "", rotation: () => "" }, now });
    const rests = rows[0]!.rests.filter((r) => r.start <= minutesOf(now) && minutesOf(now) < r.end);
    expect(rests).toHaveLength(1);
  });

  it("names the next change at 7:00 of the next day", () => {
    const r = wireRotation(rot({ interval_minutes: 120, ...times(window([0, 1, 2, 3, 4], "07:00", "22:00")) }), now.getTime(), "Europe/Berlin");
    expect(activeSpansOn(r, now).map((a) => a.span)).toEqual([{ start: 420, end: 1320 }]);
    expect(nextRun(r, now, (d) => planSpansOn([night], "f1", [], d))!.at.toISOString()).toBe("2027-01-13T06:00:00.000Z");
    expect(whenText("2027-01-13T06:00:00Z", now.getTime())).toBe("Morgen um 7:00");
  });

  it("counts the used up budget down to Home Assistant's midnight", () => {
    expect(plain(countdownText(now))).toBe("30 Minuten");
    // half the share at noon runs out at the end of the day, not somewhere in the browser's day
    expect(formatClock(runOutTime(3000, 4000, new Date("2027-01-12T11:00:00Z"))!)).toBe("16:00");
  });

  it("calls a picture of this evening one of today", () => {
    expect(addedLine("2027-01-12T00:10:00Z", now.getTime())).toBe(addedLine(now.toISOString(), now.getTime()));
  });
});

describe("the day with a clock change", () => {
  beforeAll(() => {
    process.env.TZ = "America/Los_Angeles";
    setTimeZone("Europe/Berlin");
  });

  it("keeps wall clock times in spring and autumn", () => {
    const spring = dayOfIso("2027-03-28");
    expect([homeInstant(spring, 7 * 60), homeInstant(spring, 150), homeInstant(spring + 1)].map((d) => d.toISOString())).toEqual([
      "2027-03-28T05:00:00.000Z",
      "2027-03-28T01:30:00.000Z",
      "2027-03-28T22:00:00.000Z",
    ]);
    const autumn = dayOfIso("2027-10-31");
    expect([homeInstant(autumn), homeInstant(autumn, 150), homeInstant(autumn, 7 * 60)].map((d) => d.toISOString())).toEqual([
      "2027-10-30T22:00:00.000Z",
      "2027-10-31T00:30:00.000Z",
      "2027-10-31T06:00:00.000Z",
    ]);
    expect([weekdayOfDay(autumn), homeMinutes(homeInstant(autumn, 7 * 60))]).toEqual([6, 420]);
  });

  it("falls back to the browser's clock for a zone it does not know", () => {
    setTimeZone("Mars/Olympus");
    expect(formatClock(new Date("2027-01-12T22:30:00Z"))).toBe("14:30");
    setTimeZone("Europe/Berlin");
  });
});
