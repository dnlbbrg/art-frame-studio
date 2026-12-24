import { describe, expect, it } from "vitest";
import type { Place, Rotation } from "../src/api/contract";
import { dictionaries } from "../src/i18n";
import "../src/views/schedules/strings";
import { at, rot } from "./support/schedules-logic-fixtures";
import { times, window } from "./support/rules";
import {
  agenda,
  budgetLevel,
  callsPerDay,
  clockText,
  dayRow,
  minIntervalMinutes,
  nextRun,
  parseClock,
  plannedChanges,
  subtractSpans,
  targetFrameIds,
  validationProblem,
} from "../src/views/schedules/logic";

describe("clock parsing", () => {
  it("parses and formats clock times", () => {
    expect(parseClock("07:30")).toBe(450);
    expect(parseClock("24:00")).toBe(1440);
    expect(parseClock("7:05")).toBe(425);
    expect(parseClock("25:00")).toBeNaN();
    expect(parseClock("12:60")).toBeNaN();
    expect(parseClock("abc")).toBeNaN();
    expect(clockText(450)).toBe("07:30");
  });
});

describe("planned changes", () => {
  it("steps by the interval across the whole day without windows", () => {
    expect(plannedChanges(rot({ interval_minutes: 360 }), 3).map((c) => c.at)).toEqual([0, 360, 720, 1080]);
  });

  it("skips the sleep spans it is given, also across midnight", () => {
    const r = rot({ interval_minutes: 180 });
    expect(
      plannedChanges(r, 3, [
        { start: 1320, end: 1440 },
        { start: 0, end: 420 },
      ]).map((c) => c.at),
    ).toEqual([420, 600, 780, 960, 1140]);
  });

  it("restricts changes to the days and hours of a window", () => {
    const r = rot({ interval_minutes: 120, ...times(window([0, 1, 2, 3, 4], "07:00", "13:00", "a2")) });
    expect(plannedChanges(r, 3)).toEqual([
      { at: 420, albumId: "a2" },
      { at: 540, albumId: "a2" },
      { at: 660, albumId: "a2" },
    ]);
    expect(plannedChanges(r, 5)).toEqual([]);
  });

  it("carries a window that crosses midnight into the next day", () => {
    const r = rot({ interval_minutes: 60, ...times(window([4], "22:00", "02:00", "a1")) });
    expect(plannedChanges(r, 4).map((c) => c.at)).toEqual([1320, 1380]);
    expect(plannedChanges(r, 5).map((c) => c.at)).toEqual([0, 60]);
  });
});

describe("next run", () => {
  it("finds the next tick today", () => {
    expect(nextRun(rot({ interval_minutes: 120 }), at(14, 32))?.at).toEqual(at(16));
  });

  it("rolls over to the next day after a sleep span", () => {
    const r = rot({ interval_minutes: 180 });
    const night = () => [
      { start: 1320, end: 1440 },
      { start: 0, end: 420 },
    ];
    expect(nextRun(r, at(18, 30), night)?.at).toEqual(at(19));
    expect(nextRun(r, at(19, 30), night)?.at).toEqual(at(7, 0, 11));
    expect(nextRun(r, at(21, 30), night)?.at).toEqual(at(7, 0, 11));
  });

  it("is null when disabled and finds a window days away", () => {
    expect(nextRun(rot({ enabled: false }), at(10))).toBeNull();
    const r = rot(times(window([0], "08:00", "10:00", "a1")));
    expect(nextRun(r, at(10))?.at).toEqual(at(8, 0, 14));
  });

  it("orders the agenda by time", () => {
    const list = agenda([rot({ id: "a", interval_minutes: 240 }), rot({ id: "b", interval_minutes: 60 })], at(14, 32));
    expect(list.map((i) => i.rotation.id)).toEqual(["b", "a"]);
  });
});

describe("spans", () => {
  it("cuts spans", () => {
    expect(subtractSpans([{ start: 0, end: 100 }], [{ start: 20, end: 40 }])).toEqual([
      { start: 0, end: 20 },
      { start: 40, end: 100 },
    ]);
  });
});

describe("budget", () => {
  it("scales the minimum interval with the frame count", () => {
    expect(minIntervalMinutes(1)).toBe(15);
    expect(minIntervalMinutes(4)).toBe(30);
    expect(minIntervalMinutes(6)).toBe(45);
  });

  it("estimates calls per day", () => {
    expect(callsPerDay(rot({ interval_minutes: 180 }), 1)).toBe(88);
    expect(callsPerDay(rot({ interval_minutes: 180 }), 4)).toBe(352);
    // a step on the frame's own pictures sends nothing up
    expect(callsPerDay(rot({ interval_minutes: 180, source: "frame" }), 1)).toBe(24);
  });

  it("grades levels at 85 % and above the share", () => {
    expect(budgetLevel(4000, 5000)).toBe("ok");
    expect(budgetLevel(4250, 5000)).toBe("tight");
    expect(budgetLevel(5001, 5000)).toBe("over");
  });
});

describe("targets and rows", () => {
  const places: Place[] = [
    {
      id: "p1",
      name: "Büro",
      background_id: "b",
      order: 0,
      placements: [
        { device_id: "F1", x: 0, y: 0, width: 0.1, rotation: 0 },
        { device_id: "F2", x: 0, y: 0, width: 0.1, rotation: 0 },
      ],
    },
  ];
  it("resolves places to their frames", () => {
    expect(targetFrameIds({ target_type: "place", target_id: "p1" }, places)).toEqual(["F1", "F2"]);
    expect(targetFrameIds({ target_type: "place", target_id: "gone" }, places)).toEqual([]);
    expect(targetFrameIds({ target_type: "frame", target_id: "F9" }, places)).toEqual(["F9"]);
  });

  it("builds a frame track with blocks, sleep spans from the plans and ticks", () => {
    const r = rot({ target_type: "place", target_id: "p1", interval_minutes: 360 });
    const row = dayRow([r, rot({ id: "off", enabled: false })], places, "F2", 3, [
      { start: 1320, end: 1440 },
      { start: 0, end: 420 },
    ]);
    expect(row.blocks).toEqual([{ rotationId: "r1", albumId: "a1", start: 420, end: 1320 }]);
    expect(row.quiet).toEqual([
      { start: 1320, end: 1440 },
      { start: 0, end: 420 },
    ]);
    expect(row.ticks.map((t) => t.at)).toEqual([420, 780, 1140]);
    expect(dayRow([r], places, "F3", 3).blocks).toEqual([]);
  });
});

describe("validation", () => {
  const base = { ...rot(), id: undefined } as unknown as Omit<Rotation, "id">;
  it("names the first problem", () => {
    expect(validationProblem({ ...base, target_id: "" }, 15)).toBe("target");
    expect(validationProblem({ ...base, album_id: "", album_ids: [] }, 15)).toBe("album");
    expect(validationProblem({ ...base, interval_minutes: 10 }, 15)).toBe("interval");
    expect(validationProblem(base, 15, 1)).toBe("rules");
    expect(validationProblem({ ...base, interval_minutes: 10 }, 15, 1)).toBe("interval");
    expect(validationProblem(base, 15)).toBeNull();
  });
});

describe("schedule strings", () => {
  it("have identical keys in both languages and no dash punctuation", () => {
    expect(Object.keys(dictionaries.de).sort()).toEqual(Object.keys(dictionaries.en).sort());
    for (const lang of ["de", "en"] as const) {
      for (const [key, value] of Object.entries(dictionaries[lang])) expect(value, key).not.toMatch(/[—–]/);
    }
  });
});

describe("describe", async () => {
  const { timeLabel, joinNames, intervalLabel, whenPhrase, untilNewDay } = await import("../src/views/schedules/describe");
  const { setLanguage } = await import("../src/i18n");

  it("labels an interval in minutes", () => {
    setLanguage("de", "24");
    expect(intervalLabel(90)).toBe("90 Min.");
  });

  it("labels the next run by day", () => {
    setLanguage("de", "24");
    expect(timeLabel(at(16), at(14, 32))).toBe("16:00");
    expect(timeLabel(at(7, 0, 11), at(14, 32))).toBe("Morgen, 7:00");
    expect(timeLabel(at(7, 0, 14), at(14, 32))).toMatch(/^Mo\.?, 7:00$/);
    expect(joinNames(["Büro links", "Büro rechts"])).toBe("Büro links und Büro rechts");
  });

  it("writes the next change inside a sentence in lower case with 'um' (today, tomorrow, a later weekday)", () => {
    setLanguage("de", "24");
    expect(whenPhrase(at(16), at(14, 32))).toBe("um 16:00");
    expect(whenPhrase(at(7, 0, 11), at(14, 32))).toBe("morgen um 7:00");
    expect(whenPhrase(at(7, 0, 14), at(14, 32))).toBe("am Montag um 7:00");
    expect(dictionaries.de["sched.next"]!.replace("{when}", whenPhrase(at(7, 0, 11), at(14, 32)))).toBe("Als Nächstes morgen um 7:00: {frames} aus {album}");
    setLanguage("en", "24");
    expect(whenPhrase(at(16), at(14, 32))).toBe("at 16:00");
    expect(whenPhrase(at(7, 0, 11), at(14, 32))).toMatch(/^tomorrow at 0?7:00$/);
    expect(whenPhrase(at(7, 0, 14), at(14, 32))).toMatch(/^on Monday at 0?7:00$/);
    expect(timeLabel(at(7, 0, 11), at(14, 32))).toMatch(/^Tomorrow, 0?7:00$/);
    setLanguage("de", "24");
  });

  it("counts down to the new day as a duration, never like a clock time", () => {
    setLanguage("de", "24");
    expect(untilNewDay(at(21, 31))).toBe("2 Std. 29 Min.");
    expect(untilNewDay(at(21, 0))).toBe("3 Std.");
    expect(untilNewDay(at(23, 20))).toBe("40 Min.");
    expect(untilNewDay(new Date(2026, 11, 10, 23, 59, 30))).toBe("weniger als 1 Min.");
    expect(untilNewDay(new Date(2026, 11, 10, 23, 58, 30))).toBe("2 Min.");
    expect(untilNewDay(at(0, 0))).toBe("24 Std.");
    setLanguage("en", "24");
    expect(untilNewDay(at(21, 31))).toBe("2 h 29 min");
    expect(untilNewDay(at(23, 20))).toBe("40 min");
    expect(untilNewDay(new Date(2026, 11, 10, 23, 59, 30))).toBe("less than 1 min");
    setLanguage("de", "24");
  });

  it("names the pause and who caused it", () => {
    setLanguage("de", "24");
    expect(dictionaries.de["sched.row.paused"]).toBe("Pausiert bis {time}, weil du ein Bild von Hand gesendet hast.");
    expect(dictionaries.en["sched.row.paused"]).toBe("Paused until {time} because you sent an image by hand.");
  });
});

describe("budget pace", async () => {
  const { runOutTime, minutesToMidnight, pollTier } = await import("../src/views/schedules/logic");
  it("extrapolates when the share runs out", () => {
    // 3000 used by 12:00 against a 5000 share runs out at 20:00.
    expect(runOutTime(3000, 5000, at(12))).toEqual(at(20));
    expect(runOutTime(1000, 5000, at(12))).toBeNull();
    expect(runOutTime(0, 5000, at(12))).toBeNull();
    expect(runOutTime(5000, 5000, at(12))).toEqual(at(12));
  });
  it("adds requests planned later today to the run out time", () => {
    // 3000 by 12:00 is 250 an hour. 500 more at 14:00 bring 20:00 forward by two hours.
    expect(runOutTime(3000, 5000, at(12), [{ at: 14 * 60, calls: 500 }])).toEqual(at(18));
    // A change at 11:00 is already in the pace.
    expect(runOutTime(3000, 5000, at(12), [{ at: 11 * 60, calls: 500 }])).toEqual(at(20));
    // A jump past the share runs out at the jump.
    expect(runOutTime(3000, 5000, at(12), [{ at: 13 * 60, calls: 2000 }])).toEqual(at(13));
    // Fewer requests later push the run out past midnight.
    expect(runOutTime(3000, 5000, at(12), [{ at: 13 * 60, calls: -1000 }])).toBeNull();
  });
  it("counts down to midnight and picks the poll tier", () => {
    expect(minutesToMidnight(at(14, 20))).toBe(580);
    expect(pollTier(0.69)).toBe("calm");
    expect(pollTier(0.7)).toBe("tight");
  });
});

describe("budget projection", async () => {
  const { projection } = await import("../src/views/schedules/logic");
  it("shows nothing at zero requests, when spent or without a projection", () => {
    expect(projection(0, 5000, 0, at(12))).toBeNull();
    expect(projection(0, 5000, 3100, at(12))).toBeNull();
    expect(projection(5000, 5000, 5000, at(12))).toBeNull();
    expect(projection(1400, 5000, null, at(12))).toBeNull();
  });
  it("lifts a projection below what is used and caps the marker at the share", () => {
    expect(projection(1400, 5000, 900, at(12))).toEqual({ at: 1400, value: 1400, over: false, runOut: null });
    const over = projection(3000, 5000, 5600, at(12))!;
    expect(over.at).toBe(5000);
    expect(over.over).toBe(true);
    expect(over.runOut).toEqual(at(20));
  });
});

describe("forecast rounding (one rule for Settings and the editor)", async () => {
  const { roundForecast, projection } = await import("../src/views/schedules/logic");
  it("rounds to tens and never across the share", () => {
    expect(roundForecast(2908, 5000)).toBe(2910);
    expect(roundForecast(2904, 5000)).toBe(2900);
    expect(roundForecast(4998, 5000)).toBe(5000);
    expect(roundForecast(5000, 5000)).toBe(5000);
    expect(roundForecast(5001, 5000)).toBe(5010);
    expect(roundForecast(5004, 5000)).toBe(5010);
    expect(roundForecast(5600, 5000)).toBe(5600);
    expect(roundForecast(4995, 4995)).toBe(4995);
    expect(roundForecast(4996, 4995)).toBe(5000);
  });
  it("is what the Settings projection shows", () => {
    expect(projection(1400, 5000, 2908, at(12))!.value).toBe(2910);
    expect(projection(4300, 5000, 5004, at(12))).toMatchObject({ value: 5010, over: true });
  });
});

describe("budget countdown and shell line", async () => {
  const { budgetExhaustedText, countdownText, setLanguage } = await import("../src/i18n");
  const { budgetLineLevel } = await import("../src/components/af-toolbar");
  it("spells out the hours and minutes to midnight in words", () => {
    setLanguage("de", "24");
    expect(countdownText(at(14, 19))).toBe("9\u00a0Stunden und 41\u00a0Minuten");
    expect(countdownText(at(23, 55))).toBe("5\u00a0Minuten");
  });
  it("gives every send flow one reason line with the countdown in the banner's words, no clock figure", () => {
    setLanguage("de", "24");
    expect(budgetExhaustedText(at(14, 19))).toBe("Abrufbudget aufgebraucht. Senden geht ab Mitternacht wieder, in 9\u00a0Stunden und 41\u00a0Minuten.");
    expect(budgetExhaustedText(at(14, 19))).not.toMatch(/\(|\d:\d\d Std/);
    setLanguage("en", "24");
    expect(budgetExhaustedText(at(14, 19))).toBe("Request budget used up. Sending works again from midnight, in 9\u00a0hours and 41\u00a0minutes.");
    setLanguage("de", "24");
  });
  it("hides the shell line below 70 %, then goes quiet, yellow from 85 %, red when spent", () => {
    expect(budgetLineLevel(0.28)).toBe("hidden");
    expect(budgetLineLevel(0.7)).toBe("watch");
    expect(budgetLineLevel(0.86)).toBe("tight");
    expect(budgetLineLevel(1)).toBe("over");
  });
});

describe("one implementation per screen (decision 2)", async () => {
  const { mobileView } = await import("../src/views/mobile/registry");
  it("lets the schedules and settings views own narrow", () => {
    expect(mobileView("schedules")).toBeUndefined();
    expect(mobileView("settings")).toBeUndefined();
  });
});
