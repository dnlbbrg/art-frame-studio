import { beforeEach, describe, expect, it } from "vitest";
import type { FitReason, FittingPreview, OwnDay } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import "../src/views/frames/shows-strings";
import { countLine, isSouth, looks, nothingStandsOut } from "../src/views/fitting/look-ahead";
import { comingUp, dateWords, dayFrom, dayProblem, draftOf, isToday } from "../src/views/fitting/own-days-logic";
import { reasonWords, shownReason } from "../src/views/fitting/reasons";

const reason = (kind: FitReason["kind"], value = "", years: number | null = null): FitReason => ({ kind, value, years });
const BERLIN = "Europe/Berlin";

beforeEach(() => setLanguage("de"));

describe("reasons", () => {
  it("says why in plain words, one year and several", () => {
    expect(reasonWords(reason("years_ago", "", 4), "2026-12-22", true)).toBe("Heute vor 4 Jahren");
    expect(reasonWords(reason("years_ago", "", 1), "2026-12-22", true)).toBe("Heute vor einem Jahr");
    expect(reasonWords(reason("years_ago", "", 4), "2026-12-24", false)).toBe("4 Jahre vorher");
    expect(reasonWords(reason("season", "winter"), "2026-12-22", true)).toBe("Winter");
    expect(reasonWords(reason("own_day", "Hochzeitstag", 12), "2026-05-12", true)).toBe("Hochzeitstag, 12 Jahre");
    expect(reasonWords(reason("own_day", "Hochzeitstag"), "2026-05-12", true)).toBe("Hochzeitstag");
    expect(reasonWords(reason("own_day", "Hochzeitstag", 0), "2026-05-12", true)).toBe("Hochzeitstag");
  });

  it("claims nothing for a picture without a reason: it may even speak against it", () => {
    expect(reasonWords(reason("any"), "2026-12-22", true)).toBe("");
  });

  it("calls the weeks before Christmas Eve Advent", () => {
    expect(reasonWords(reason("occasion", "christmas"), "2026-12-23", true)).toBe("Advent");
    expect(reasonWords(reason("occasion", "christmas"), "2026-12-24", true)).toBe("Weihnachten");
  });

  it("tells the frame page only about the picture that hangs there", () => {
    const shown_reason = { image_id: "a", reason: reason("season", "winter") };
    expect(shownReason({ shown_reason, current_image_id: "a" }, "2026-12-22")).toBe("Ausgesucht, weil Winter ist");
    expect(shownReason({ shown_reason, current_image_id: "b" }, "2026-12-22")).toBe("");
    expect(shownReason({ shown_reason: { image_id: "a", reason: reason("any") }, current_image_id: "a" }, "2026-12-22")).toBe("");
    expect(shownReason({ shown_reason: null, current_image_id: null }, "2026-12-22")).toBe("");
  });

  it("has a word and a sentence for every value of the wire, in both languages", () => {
    const values = { season: ["spring", "summer", "autumn", "winter"], time: ["morning", "day", "evening", "night"], occasion: ["christmas", "new_year", "valentine", "easter", "halloween"] } as const;
    for (const lang of ["de", "en"] as const) {
      setLanguage(lang);
      for (const [kind, list] of Object.entries(values)) {
        for (const value of list) {
          const r = reason(kind as FitReason["kind"], value);
          expect(reasonWords(r, "2026-12-24", true)).not.toMatch(/^fit\.|^$/);
          expect(shownReason({ shown_reason: { image_id: "a", reason: r }, current_image_id: "a" }, "2026-12-24")).not.toMatch(/^fit\.|^$/);
        }
      }
    }
  });
});

describe("look ahead", () => {
  const ids = (ms: number, tz = BERLIN): string[] => looks(tz, ms).map((l) => l.id);

  it("offers this evening until 17:00 in the time zone of Home Assistant, then tomorrow morning", () => {
    expect(looks(BERLIN, Date.parse("2026-12-22T15:59:00Z"))[1]).toEqual({ id: "evening", at: "2026-12-22T19:00:00", day: "2026-12-22" });
    expect(looks(BERLIN, Date.parse("2026-12-22T16:00:00Z"))[1]).toEqual({ id: "morning", at: "2026-12-23T07:00:00", day: "2026-12-23" });
    expect(ids(Date.parse("2026-12-22T16:00:00Z"), "America/New_York")).toContain("evening");
  });

  it("asks for now without a time and for the next Christmas Eve and midsummer", () => {
    const [now, , christmas, midsummer] = looks(BERLIN, Date.parse("2026-12-22T12:00:00Z"));
    expect(now!.at).toBe("");
    expect(christmas!.day).toBe("2026-12-24");
    expect(midsummer!.day).toBe("2027-06-21");
    expect(looks(BERLIN, Date.parse("2026-12-24T12:00:00Z"))[2]!.day).toBe("2026-12-24");
    expect(looks(BERLIN, Date.parse("2026-12-25T12:00:00Z"))[2]!.day).toBe("2027-12-24");
    expect(looks(BERLIN, Date.parse("2026-12-31T20:00:00Z"))[1]!.day).toBe("2027-01-01");
  });

  it("puts midsummer in December south of the equator", () => {
    expect(isSouth("summer", "2026-12-22")).toBe(true);
    expect(isSouth("winter", "2026-12-22")).toBe(false);
    expect(looks("Australia/Sydney", Date.parse("2026-12-01T02:00:00Z"), true)[3]!.day).toBe("2026-12-21");
  });

  const preview = (over: Partial<FittingPreview>): FittingPreview => ({
    read: 0,
    fitting: 34,
    total: 120,
    picks: [{ image_id: "a", reason: reason("season", "winter") }],
    moment: { season: "winter", time: "day", occasions: [], own_days: [] },
    ...over,
  });

  it("counts what fits, or says what else holds", () => {
    const albums: Record<string, { name: string; image_ids: string[] }> = { x: { name: "Familie", image_ids: ["a"] }, y: { name: "Reisen", image_ids: ["b"] }, z: { name: "Leer", image_ids: [] } };
    const line = (over: Partial<FittingPreview>, now = true): string => countLine(preview(over), now, (id) => albums[id]);
    expect(line({})).toBe("34 von 120 Bildern passen gerade.");
    // the one that fits leads, the rest follows by chance
    expect(line({ fitting: 1 })).toBe("Nur eins von 120 Bildern passt gerade. Danach entscheidet der Zufall.");
    expect(line({}, false)).toBe("34 von 120 Bildern passen dann.");
    const picks = [{ image_id: "a", reason: reason("any") }];
    const all = "Gerade sticht kein Bild heraus. Deshalb entscheidet der Zufall.";
    // twenty neutral pictures fit in winter, a hundred summer ones do not run
    expect(line({ picks, fitting: 20 })).toBe("20 von 120 Bildern passen gerade.");
    expect(line({ picks, fitting: 2 })).toBe("2 von 120 Bildern passen gerade.");
    expect(line({ picks, fitting: 120 })).toBe(all);
    // fewer than two fit: the backend keeps all of them in the running
    expect(line({ picks, fitting: 1 })).toBe(all);
    expect(line({ picks, fitting: 0 })).toBe(all);
    expect(line({ total: 0, fitting: 0, picks: [] })).toMatch(/^Sobald Bilder/);
    const own_days = [{ name: "Hochzeitstag", album_id: "x", years: 12 }] as unknown as FittingPreview["moment"]["own_days"];
    const moment = { season: "winter", time: "day", occasions: [], own_days } as FittingPreview["moment"];
    expect(line({ moment, picks: [{ image_id: "a", reason: reason("own_day", "Hochzeitstag", 12) }] })).toBe("Heute ist „Hochzeitstag“. Bis Mitternacht laufen nur Bilder aus „Familie“.");
    // two days on one date: both albums run, also when the six pictures show one of them only; an empty album does not
    const two = [...own_days, { name: "Omas Geburtstag", album_id: "y" }, { name: "Umzug", album_id: "z" }] as unknown as FittingPreview["moment"]["own_days"];
    expect(line({ moment: { ...moment, own_days: two }, picks: [{ image_id: "a", reason: reason("own_day", "Hochzeitstag", 12) }] })).toBe(
      "Heute sind „Hochzeitstag“ und „Omas Geburtstag“. Bis Mitternacht laufen nur Bilder aus „Familie“ und „Reisen“.",
    );
    // the day's album is empty: the pictures were picked without it, the line must not claim otherwise
    expect(line({ moment })).toBe("34 von 120 Bildern passen gerade.");
  });

  it("nothing stands out only when every pick is without a reason", () => {
    expect(nothingStandsOut({ fitting: 0, total: 0, picks: [] })).toBe(false);
    expect(
      nothingStandsOut({
        fitting: 2,
        total: 2,
        picks: [
          { image_id: "a", reason: reason("any") },
          { image_id: "b", reason: reason("season", "winter") },
        ],
      }),
    ).toBe(false);
  });
});

describe("own days", () => {
  const day = (over: Partial<OwnDay>): OwnDay => ({ id: "d", name: "Hochzeitstag", month: 5, day: 12, year: 2014, album_id: "x", ...over });
  const problem = (over: Partial<ReturnType<typeof draftOf>>): string | null => dayProblem({ ...draftOf(day({})), ...over }, "2026-12-22", ["x"]);

  it("words the date with and without a year", () => {
    expect(dateWords(day({}))).toBe("12. Mai 2014");
    expect(dateWords(day({ year: null }))).toBe("12. Mai");
    expect(dateWords(day({ month: 2, day: 29, year: null }))).toBe("29. Februar");
  });

  it("names the first thing that is missing", () => {
    expect(problem({})).toBeNull();
    expect(problem({ name: "  " })).toBe("name");
    expect(problem({ day: "31", month: 2 })).toBe("date");
    expect(problem({ day: "0" })).toBe("date");
    expect(problem({ day: "" })).toBe("day");
    expect(problem({ day: " " })).toBe("day");
    expect(problem({ day: "-" })).toBe("date");
    expect(problem({ year: "-" })).toBe("year");
    expect(problem({ year: "20e" })).toBe("year");
    expect(problem({ day: "29", month: 2, year: "" })).toBeNull();
    expect(problem({ day: "29", month: 2, year: "2015" })).toBe("date");
    expect(problem({ year: "2027" })).toBe("year");
    expect(problem({ year: "14" })).toBe("year");
    expect(problem({ album_id: "gone" })).toBe("album");
  });

  it("a draft goes back to the day it came from", () => {
    expect(dayFrom(draftOf(day({})), "d")).toEqual(day({}));
    expect(dayFrom({ ...draftOf(day({})), name: " Ida ", year: " " }, "d")).toEqual(day({ name: "Ida", year: null }));
  });

  it("29 February falls on the 28th in the other years", () => {
    expect(isToday({ month: 2, day: 29 }, "2027-02-28")).toBe(true);
    expect(isToday({ month: 2, day: 29 }, "2028-02-28")).toBe(false);
    expect(isToday({ month: 2, day: 29 }, "2028-02-29")).toBe(true);
  });

  it("lists the days as they come round, today first and over the turn of the year", () => {
    const list = [day({ id: "may" }), day({ id: "today", month: 12, day: 22 }), day({ id: "dec", month: 12, day: 30 }), day({ id: "nov", month: 11, day: 1 })];
    expect(comingUp(list, "2026-12-22").map((d) => d.id)).toEqual(["today", "dec", "may", "nov"]);
  });
});
