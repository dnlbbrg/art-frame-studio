import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { DeliveryEntry, FrameEntry } from "../src/api/contract";
import { buildFixture } from "../src/data/fixtures";
import { frameGeometry, MIN_SLOT_SHARE } from "../src/data/frame-specs";
import { frameState } from "../src/data/frame-state";
import { dictionaries, setLanguage } from "../src/i18n";
import {
  albumPosition,
  albumFill,
  batteryLevel,
  deleteGate,
  frameUnits,
  SLOT_UNITS,
  everyText,
  headline,
  historyFor,
  namedPlacesOf,
  offers,
  placesOf,
  resolutionFor,
  rotationFor,
  scheduleText,
  showsBattery,
  slideshowConflict,
  stateGroup,
  stateSummary,
  whenText,
} from "../src/views/frames/logic";
import "../src/views/frames/battery-chart-strings";
import { DE, EN } from "../src/views/frames/strings";

const NOW = Date.parse("2026-12-10T15:00:00");
const fixture = buildFixture("default", NOW);
const frames = fixture.bootstrap.frames;
const places = fixture.bootstrap.places;
const rotations = fixture.bootstrap.rotations;
const deliveries = fixture.bootstrap.deliveries;
const frame = (id: string): FrameEntry => frames.find((f) => f.info.device_id === id)!;

function delivery(over: Partial<DeliveryEntry>): DeliveryEntry {
  return { ...deliveries[0]!, ...over };
}

beforeAll(() => setLanguage("de", "24"));

describe("frames wall", () => {
  it("all slots share one scale: each frame's width is its outer millimetres over the home's longest side", () => {
    const base = frame("AA0000000001");
    const as = (generation: number, mounting: number, size_class: "7.1" | "7.3" | "13.3" | "31.5"): FrameEntry => ({ ...base, info: { ...base.info, generation, mounting, size_class } });
    // four frames at 13.3 in: Gen 1 landscape 410 mm, Gen 1 portrait 310, two Gen 2 landscape 335
    const fourFrames = [as(1, 90, "13.3"), as(1, 0, "13.3"), as(2, 270, "13.3"), as(2, 270, "13.3")];
    [410, 310, 335, 335].forEach((mm, i) => expect(frameUnits(fourFrames[i]!, fourFrames)).toBeCloseTo((mm / 410) * SLOT_UNITS, 9));
    // a 31.5 in Gen 1 in the home: it fills the slot; a 7.1 in Gen 2 (208 : 910) would be a dot, so its long
    // side keeps the readable minimum share of the slot
    const mixed = [as(1, 90, "31.5"), as(2, 270, "7.1")];
    expect(frameUnits(mixed[0]!, mixed)).toBeCloseTo(SLOT_UNITS, 5);
    expect(frameUnits(mixed[1]!, mixed) / frameUnits(mixed[0]!, mixed)).toBeGreaterThanOrEqual(MIN_SLOT_SHARE);
  });

  it("heads the wall with a state sentence and one fact", () => {
    expect(headline([], NOW)).toMatchObject({ title: "", fact: "" });
    const online = frames.map((f) => ({ ...f, status: f.status && { ...f.status, online: true, battery: 80 } }));
    // the title counts the cards' state words: the frame on a temporary show is "vorübergehend", not "angezeigt"
    expect(headline(online, NOW)).toMatchObject({ title: "4 Rahmen: 2 zeigen ein Bild, 1 vorübergehend und 1 ohne Meldung.", tone: "" });
    // Büro links changes in 95 minutes, Sofa in 150
    expect(headline(online, NOW).fact).toMatch(/^Als Nächstes wechselt Büro links um \d{1,2}:\d{2}\.$/);
    const quiet = online.map((f) => ({ ...f, next_change: null }));
    // the fixture has Gen 1 frames, whose own slideshow may change the picture: no "every picture stays"
    expect(headline(quiet, NOW).fact).toBe("Keine Diashow läuft.");
    const steady = quiet.map((f) => ({ ...f, reported_may_lag: false }));
    // B24: the sentence names the count, replaces the state sentence and asks for the action
    expect(headline(steady, NOW)).toMatchObject({ title: "", fact: "Alle 4\u00a0Rahmen online. Keine Diashow läuft, jedes Bild bleibt, bis du es wechselst.", noSchedule: true });
    // one Gen 1 frame among Gen 2 frames is enough to leave the claim out
    expect(
      headline(
        steady.map((f, i) => (i === 0 ? { ...f, reported_may_lag: true } : f)),
        NOW,
      ).fact,
    ).toBe("Keine Diashow läuft.");
    expect(headline([online[0]!], NOW).title).toBe("1 Rahmen, zeigt ein Bild.");
    const low = online.map((f, i) => (i === 1 ? { ...f, status: f.status && { ...f.status, battery: 12 } } : f));
    expect(headline(low, NOW)).toMatchObject({ fact: "Flur hat noch 12\u00a0% Akku. Bald aufladen.", tone: "warning" });
    // the fixture has one offline frame (Bett)
    const one = headline(frames, NOW);
    expect(one).toMatchObject({ tone: "danger", allOffline: false });
    // one sentence, no loose "Seit 10:16." fragment after it
    expect(one.title).toMatch(/^Bett ist seit \d{1,2}:\d{2} offline\.$/);
    // the item of the offline frame says that new pictures wait; the sentence says the rest is online
    expect(one.fact).toBe("Die anderen 3 Rahmen sind online.");
    const none = frames.map((f) => ({ ...f, status: f.status && { ...f.status, online: false } }));
    expect(headline(none, NOW)).toMatchObject({ title: "Kein Rahmen erreichbar.", allOffline: true, tone: "danger" });
    const two = headline([none[0]!, none[1]!, online[2]!], NOW);
    expect(two.title).toBe("2 von 3 Rahmen offline.");
    expect(two.fact).toMatch(/^Der andere Rahmen ist online\.$/);
  });

  it("names a schedule by its album and interval", () => {
    const albums = fixture.bootstrap.albums;
    expect(scheduleText(rotations[0]!, albums)).toBe("Diashow Natur, alle 2 Std.");
    expect(scheduleText(rotations[1]!, albums)).toBe("Diashow Abstrakt, pausiert");
    expect(everyText(60)).toBe("jede Stunde");
    expect(everyText(30)).toBe("alle 30 Min.");
  });

  it("says when the next change comes in plain days", () => {
    expect(whenText("2026-12-10T18:00:00", NOW)).toBe("Heute um 18:00");
    expect(whenText("2026-12-11T07:00:00", NOW)).toBe("Morgen um 7:00");
    expect(whenText("2026-12-12T07:00:00", NOW)).toBe("Samstag um 7:00");
    // the same weekday is two weeks off: only the date is clear
    expect(whenText("2026-12-26T07:00:00", NOW)).toBe("26. Dezember um 7:00");
  });
});

describe("frame detail history", () => {
  it("leaves out only the job still running: a finished job with a ticket stays in the history", () => {
    const id = "AA0000000004";
    const failed = delivery({ id: "f1", device_id: id, phase: "failed" });
    const running = delivery({ id: "r1", device_id: id, phase: "confirming" });
    const other = delivery({ id: "o1", device_id: "AA0000000001", phase: "shown" });
    expect(historyFor([running, failed, other], id, 8).map((d) => d.id)).toEqual(["f1"]);
    expect(historyFor([failed, { ...failed, id: "f2" }], id, 1).map((d) => d.id)).toEqual(["f1"]);
  });

  it("finds the shown picture's place in the frame's album", () => {
    const entries = [
      { image_index: 4, on_frame: false },
      { image_index: 1, on_frame: false },
      { image_index: 2, on_frame: true },
    ];
    expect(albumPosition(entries)).toEqual({ n: 2, of: 3 });
    expect(albumPosition(entries.map((e) => ({ ...e, on_frame: false })))).toBeNull();
    // a Generation 1 frame has fetched every picture: only the one on display counts
    const fetched = entries.map((e) => ({ ...e, on_frame: true, deletable: e.image_index === 4 ? ("on_display" as const) : ("yes" as const) }));
    expect(albumPosition(fetched)).toEqual({ n: 3, of: 3 });
    expect(albumPosition(fetched.map((e) => ({ ...e, deletable: "yes" as const })))).toBeNull();
  });
});

describe("frame state line", () => {
  it("says since when an image shows only when the change was seen", () => {
    // frames whose cloud report follows what they show (Gen 2 without its own slideshow)
    const seen = { ...frame("AA0000000001"), reported_may_lag: false };
    expect(frameState({ entry: seen, nowMs: NOW }).text).toMatch(/^Angezeigt seit \d\d:\d\d$/);
    // the image found at the first poll after a restart: the poll time is not when it began, so no "seit"
    const found = { ...frame("AA0000000002"), reported_may_lag: false };
    expect(found.status?.reported?.shown_since).toBeNull();
    // glossary: a report that matches the image HA sent reads "Angezeigt", "Gemeldet" is for lagging reports only
    expect(frameState({ entry: found, nowMs: NOW }).text).toBe("Angezeigt");
  });

  it("never claims a Gen 1 frame shows the image the cloud last reported", () => {
    // the frame's own slideshow can change the picture while the cloud keeps the old one
    const gen1 = frame("AA0000000001");
    expect(gen1.reported_may_lag).toBe(true);
    const state = frameState({ entry: gen1, nowMs: NOW });
    expect(state.kind).toBe("reported");
    expect(state.text).toMatch(/^Gemeldet \d\d:\d\d$/);
    expect(state.swatch).not.toBe("var(--af-green)");
    setLanguage("en", "24");
    expect(frameState({ entry: gen1, nowMs: NOW }).text).toMatch(/^Reported \d\d:\d\d$/);
    setLanguage("de", "24");
  });
});

describe("capability gates", () => {
  it("hides what a model cannot do and keeps unverified controls", () => {
    const gen1 = frame("AA0000000001");
    const gen2 = frame("AA0000000003");
    expect(offers(gen1.info, "display_mode")).toBe(false);
    expect(offers(gen2.info, "display_mode")).toBe(true);
    expect(offers({ ...gen1.info, capabilities: { upload: "unverified" } }, "upload")).toBe(true);
    expect(showsBattery(gen1)).toBe(true);
    expect(showsBattery({ ...gen1, info: { ...gen1.info, capabilities: { battery: "unsupported" } } })).toBe(false);
    expect(showsBattery({ ...gen1, status: gen1.status && { ...gen1.status, battery: null } })).toBe(false);
  });

  it("shows the slideshow hint only where display mode is meaningful", () => {
    const gen2 = frame("AA0000000003");
    const slideshow = { ...gen2, status: gen2.status && { ...gen2.status, display_mode: 1 } };
    expect(slideshowConflict(slideshow)).toBe(true);
    expect(slideshowConflict(gen2)).toBe(false);
    const gen1 = frame("AA0000000001");
    expect(slideshowConflict({ ...gen1, status: gen1.status && { ...gen1.status, display_mode: 1 } })).toBe(false);
  });

  it("allows delete on the frame only for admins with a working app login", () => {
    const info = frame("AA0000000003").info;
    expect(deleteGate(info, true, false).available).toBe(true);
    expect(deleteGate(info, false, false).available).toBe(false);
    expect(deleteGate(info, true, true).available).toBe(false);
    expect(deleteGate({ ...info, capabilities: { ...info.capabilities, delete: "unsupported" } }, true, false).available).toBe(false);
    expect(deleteGate({ ...info, capabilities: { ...info.capabilities, album_list: "unsupported" } }, true, false).available).toBe(false);
  });

  it("grades battery and album fill at the documented limits", () => {
    expect([14, 15, 29, 30].map(batteryLevel)).toEqual(["low", "warn", "warn", "ok"]);
    expect([7, 8, 9, 10].map((n) => albumFill(n, 10))).toEqual(["ok", "ok", "almost", "full"]);
  });

  it("derives places, rotation and resolution", () => {
    expect(placesOf("AA0000000001", places).map((p) => p.name)).toEqual(["Büro", "Schlafzimmer"]);
    expect(rotationFor("AA0000000001", places, rotations)?.id).toBe("rot-2");
    expect(rotationFor("AA0000000003", places, rotations)?.id).toBe("rot-1");
    expect(rotationFor("AA0000000004", places, rotations)).toBeUndefined();
    expect(resolutionFor(0)).toBe("1200 × 1600");
    expect(resolutionFor(90)).toBe("1600 × 1200");
  });
});

describe("copy", () => {
  it("has the same keys in German and English, without dash punctuation", () => {
    expect(Object.keys(DE).sort()).toEqual(Object.keys(EN).sort());
    for (const [key, value] of [...Object.entries(DE), ...Object.entries(EN)]) {
      expect(value, key).not.toMatch(/[—–]/);
    }
    for (const [key, value] of Object.entries(DE)) {
      expect(value, key).not.toMatch(/(fuer|ueber|koennen|waehlen|loeschen|aelteste|aendern|Pruefe|Aktivitaet)/i);
    }
    expect(dictionaries.de["frames.history"]).toBe("Verlauf");
  });

  it("defines every key the view sources use", () => {
    const dir = join(__dirname, "../src/views/frames");
    const used = new Set<string>();
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts") && f !== "strings.ts")) {
      const src = readFileSync(join(dir, file), "utf8");
      for (const m of src.matchAll(/\bt\(\s*["`]((?:frames|activity)\.[A-Za-z0-9.]+)(\$\{[^}]*\})?/g)) {
        if (m[2]) continue;
        used.add(m[1]!);
      }
    }
    expect(used.size).toBeGreaterThan(60);
    for (const key of used) {
      // the battery chart keeps its counted sentences in its own module
      const known = key in DE || `${key}.one` in DE || `${key}.other` in DE || `${key}.other` in dictionaries.de;
      expect(known, key).toBe(true);
    }
    for (const id of ["temporary", "random", "event"]) expect(DE[`activity.auto.${id}`]).toBeTruthy();
    for (const id of ["blur", "black", "white"]) expect(DE[`frames.settings.background.${id}`]).toBeTruthy();
  });
});

describe("state vocabulary: one word per state on cards, wall and summary", () => {
  const base = (over: Partial<FrameEntry>, status: Partial<NonNullable<FrameEntry["status"]>> = {}): FrameEntry => {
    const f = frame("AA0000000001");
    return { ...f, poll_interval_s: 300, ...over, status: f.status && { ...f.status, online: true, observed_at: new Date(NOW - 60_000).toISOString(), ...status } };
  };
  const shown = base({ reported_may_lag: false });
  const reported = base({ reported_may_lag: true });
  const stale = base({ reported_may_lag: false }, { observed_at: new Date(NOW - 3 * 300_000 - 60_000).toISOString() });
  const none = base({ reported_may_lag: false }, { reported: null });

  it.each([
    ["de", shown, "shown", /^Angezeigt( seit \d{1,2}:\d\d)?$/],
    ["de", reported, "reported", /^Gemeldet \d{1,2}:\d\d$/],
    ["de", stale, "stale", /^Ohne Meldung seit 16 Min\.$/],
    ["de", none, "none", /^Noch ohne Bild$/],
    ["en", shown, "shown", /^Showing( since \d{1,2}:\d\d)?$|^Shown$/],
    ["en", reported, "reported", /^Reported \d{1,2}:\d\d$/],
    ["en", stale, "stale", /^Not reported for 16 min$/],
    ["en", none, "none", /^No picture yet$/],
  ] as const)("%s: a %s frame reads the same on the card and in the summary", (lang, entry, group, text) => {
    setLanguage(lang, "24");
    try {
      expect(stateGroup(entry, NOW)).toBe(group);
      expect(frameState({ entry, nowMs: NOW }).text).toMatch(text);
      // one phrasing per state, never "vor 4 Min." or "ago"
      expect(frameState({ entry, nowMs: NOW }).text).not.toMatch(/vor |ago/);
    } finally {
      setLanguage("de", "24");
    }
  });

  it.each([
    [[shown], "1 Rahmen, zeigt ein Bild.", "1 frame, showing a picture."],
    [[shown, shown], "2 Rahmen, alle zeigen ein Bild.", "2 frames, all showing a picture."],
    [[reported, reported, reported], "3 Rahmen, alle zeigen ein Bild.", "3 frames, all showing a picture."],
    [[shown, shown, reported, reported], "4 Rahmen, alle zeigen ein Bild.", "4 frames, all showing a picture."],
    [[none, reported, stale, shown], "4 Rahmen: 2 zeigen ein Bild, 1 ohne Meldung und 1 noch ohne Bild.", "4 frames: 2 showing a picture, 1 not reported and 1 with no picture yet."],
    [[stale], "1 Rahmen, ohne Meldung.", "1 frame, not reported."],
    [[none, none], "2 Rahmen, alle noch ohne Bild.", "2 frames, all with no picture yet."],
  ] as const)("summarises %#: %s", (list, de, en) => {
    expect(stateSummary([...list], NOW)).toBe(de);
    // no comma next to "und"
    expect(de).not.toMatch(/, und|und,/);
    setLanguage("en", "24");
    try {
      expect(stateSummary([...list], NOW)).toBe(en);
    } finally {
      setLanguage("de", "24");
    }
  });

  const offline = base({}, { online: false });
  it.each([
    [[offline, shown, reported, none], "Die anderen 3 Rahmen sind online.", "The other 3 frames are online."],
    [[offline, reported, reported], "Die anderen 2 Rahmen sind online.", "The other 2 frames are online."],
    [[offline, stale], "Der andere Rahmen ist online.", "The other frame is online."],
    [[offline, offline, shown, none], "Die anderen 2 Rahmen sind online.", "The other 2 frames are online."],
  ] as const)("names the rest of the house after an offline frame, the item says what waits (case %#)", (list, de, en) => {
    const fact = headline([...list], NOW).fact;
    expect(fact.endsWith(de), fact).toBe(true);
    expect(fact).not.toMatch(/Neue Bilder warten|, und|und,/);
    setLanguage("en", "24");
    try {
      expect(headline([...list], NOW).fact.endsWith(en)).toBe(true);
    } finally {
      setLanguage("de", "24");
    }
  });

  it("names the offline frame the way the page's items do", () => {
    const f = { ...offline, info: { ...offline.info, name: "Links" } };
    expect(headline([f, shown], NOW, undefined, () => "Links, Büro").title).toMatch(/^Links, Büro ist seit \d{1,2}:\d{2} offline\.$/);
  });

  // a running job, a stuck one, a temporary show and a change made elsewhere: the passing states
  // the summary used to count as "angezeigt" or "gemeldet" while the card showed the job's step
  const job = (phase: DeliveryEntry["phase"], ageS: number): DeliveryEntry =>
    delivery({ device_id: "AA0000000001", phase, updated_at: new Date(NOW - ageS * 1000).toISOString(), created_at: new Date(NOW - ageS * 1000).toISOString() });
  const running = { entry: shown, delivery: job("uploading", 2) };
  const stuck = { entry: reported, delivery: job("confirming", 3600) };
  const temporary = { entry: { ...shown, temporary: { until: new Date(NOW + 600_000).toISOString() } as FrameEntry["temporary"] } };
  const external = { entry: shown, externalAt: NOW - 1000 };
  const loading = { entry: { ...shown, status: null } };
  const plain = (entry: FrameEntry) => ({ entry });
  type Case = { entry: FrameEntry; delivery?: DeliveryEntry; externalAt?: number };
  const summaryOf = (cases: readonly Case[]): string => {
    const byEntry = new Map(cases.map((c, i) => [`${i}`, c]));
    const list = cases.map((c, i) => ({ ...c.entry, info: { ...c.entry.info, device_id: `${i}` } }));
    return stateSummary(list, NOW, (e) => frameState({ ...byEntry.get(e.info.device_id)!, entry: e, nowMs: NOW }));
  };

  it.each([
    ["de", [plain(shown), running, stuck, temporary], "4 Rahmen: 1 zeigt ein Bild, 1 im Wechsel, 1 dauert zu lang und 1 vorübergehend."],
    ["en", [plain(shown), running, stuck, temporary], "4 frames: 1 showing a picture, 1 changing, 1 taking too long and 1 on a temporary picture."],
    ["de", [stuck, stuck], "2 Rahmen, alle dauern zu lang."],
    ["de", [running, running, plain(reported)], "3 Rahmen: 1 zeigt ein Bild und 2 im Wechsel."],
    ["de", [external, loading], "2 Rahmen: 1 von anderer Stelle geändert und 1 lädt."],
    ["en", [external, loading, loading], "3 frames: 1 changed elsewhere and 2 loading."],
    ["de", [loading, loading], "2 Rahmen, alle laden."],
  ] as const)("%s: counts a passing state under its own word, never under the resting picture (case %#)", (lang, cases, want) => {
    setLanguage(lang, "24");
    try {
      expect(summaryOf(cases as readonly Case[])).toBe(want);
    } finally {
      setLanguage("de", "24");
    }
  });

  it.each(["de", "en"] as const)("%s: every word the summary uses for a settled state is on the card (but a frame that simply shows its picture)", (lang) => {
    setLanguage(lang, "24");
    try {
      // a confirmed picture and a cloud report have no word on the item (nothing is going on): the summary gives both one phrase
      expect(summaryOf([plain(shown)])).toBe(summaryOf([plain(reported)]));
      for (const c of [plain(stale), plain(none), stuck, external, loading, plain(offline)] as Case[]) {
        const card = frameState({ ...c, nowMs: NOW });
        const word = summaryOf([c]).replace(/^1 [^,]+, (.*)\.$/, "$1");
        expect(card.text.toLowerCase(), `${card.kind}: "${word}"`).toContain(word.replace(/^with /, "").toLowerCase());
      }
    } finally {
      setLanguage("de", "24");
    }
  });

  it("the page passes the card's state: a frame mid job is not counted as shown", () => {
    const entry = { ...shown, info: { ...shown.info, device_id: "AA0000000001" } };
    expect(stateGroup(entry, NOW)).toBe("shown");
    expect(stateGroup(entry, NOW, (e) => frameState({ entry: e, delivery: running.delivery, nowMs: NOW }))).toBe("changing");
    expect(headline([entry], NOW, (e) => frameState({ entry: e, delivery: running.delivery, nowMs: NOW })).title).toBe("1 Rahmen, im Wechsel.");
  });

  it("names only places the user named: the default place is no Ort of the frame", () => {
    const id = "AA0000000001";
    const at = (pid: string, name: string, def: boolean) => ({
      id: pid,
      name,
      order: 0,
      background_id: "wand-sideboard",
      default_name: def,
      placements: [{ device_id: id, x: 0, y: 0, width: 0.1, rotation: 0 }],
    });
    expect(namedPlacesOf(id, [at("p0", "Alle Rahmen", true)])).toEqual([]);
    expect(namedPlacesOf(id, [at("p0", "Alle Rahmen", true), at("p1", "Flur", false)]).map((p) => p.name)).toEqual(["Flur"]);
    expect(namedPlacesOf(id, [])).toEqual([]);
  });
});
