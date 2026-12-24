// @vitest-environment happy-dom
// The state lines of the frame page's Diashow section: why a slideshow waits and when it goes on, in the Diashows list's words.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrameSleep, RotationCondition, RotationStatus } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import { rowWhen } from "../src/views/schedules/row-when";
import { patchRotation, rig, section, SOFA, text, type Rig } from "./support/shows-rig";

// Thursday 10 December 2026, 13:00 in Berlin: between the Wednesday window and the next one
const NOW = Date.UTC(2026, 11, 10, 12);
const zone = process.env.TZ;
const NEXT_WEDNESDAY = new Date(2026, 11, 16, 14).toISOString();

beforeAll(() => {
  process.env.TZ = "Europe/Berlin";
  setLanguage("de");
});
afterAll(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  setLanguage("de");
  document.body.replaceChildren();
});

const presence = (state: "home" | "away"): RotationCondition => ({ kind: "presence", entity_id: null, persons: [], state });
const status = (...conditions: Partial<RotationStatus["conditions"][number]>[]): RotationStatus => ({
  holds: false,
  conditions: conditions.map((c, index) => ({ index, holds: false, broken: false, detail: null, ...c })),
});
const ORIGIN = "Eigene Einstellung statt der Wand Wohnzimmer";
/** The state lines without the origin line that always closes the block. */
const lines = (root: ShadowRoot): string[] => [...root.querySelectorAll(".lines > span")].map((s) => text(s)).filter((line) => !/^(Eigene Einstellung|Own setting)/.test(line));
const notices = (root: ShadowRoot): string[] => [...root.querySelectorAll("af-notice")].map((n) => n.getAttribute("text") ?? "");
const setStatus = (r: Rig, id: string, s: RotationStatus): void => {
  r.store.state = { ...r.store.state, rotationStatus: { ...r.store.state.rotationStatus, [id]: s } };
};
/** The backend's next change of the frame, which the line shows while the slideshow runs. */
const planNext = (r: Rig, at: string): void => {
  r.store.state = {
    ...r.store.state,
    frames: r.store.state.frames.map((f) => (f.info.device_id === SOFA ? { ...f, next_change: { at, title: null, rotation_id: r.store.state.rotations.find((x) => x.target_id === SOFA)!.id } } : f)),
  };
};
const nobodyHome = (device_id: string): FrameSleep => ({
  device_id,
  asleep: true,
  reasons: ["nobody_home"],
  plan_ids: [],
  until: null,
  skipped_7d: 0,
  planned_7d: 0,
  planned_7d_without_sleep: 0,
  dead_rotation_ids: [],
  battery: null,
});

describe("the frame page says why a slideshow waits", () => {
  it("between its times it names the day the next change comes", async () => {
    const r = await rig("sourceOwnTimes");
    planNext(r, NEXT_WEDNESDAY);
    const { root } = await section(r);
    await vi.waitFor(() => expect(lines(root)[0]).toContain("nächster Wechsel am Mittwoch um 14:00"));
    expect(text(root)).not.toContain("Wartet");
  });

  it("a condition that does not hold yet is named with its entity and no date", async () => {
    const r = await rig("sourceOwnTimes");
    planNext(r, NEXT_WEDNESDAY);
    setStatus(r, "own-1", status({}));
    const { root } = await section(r);
    await vi.waitFor(() => expect(lines(root)[0]).toMatch(/^Wartet, bis .* aus ist$/));
    expect(lines(root).join(" ")).not.toContain("nächster Wechsel");
    expect(lines(root).join(" ")).not.toContain("Bilder am Tag");
  });

  it("someone coming home and nobody being home read as the list reads them, in both languages", async () => {
    const r = await rig("sourceOwnTimes");
    patchRotation(r, "own-1", { conditions: [presence("home")] });
    setStatus(r, "own-1", status({}));
    const { root } = await section(r);
    await vi.waitFor(() => expect(lines(root)).toEqual(["Wartet, bis jemand heimkommt"]));
    patchRotation(r, "own-1", { conditions: [presence("away")] });
    await vi.waitFor(() => expect(lines(root)).toEqual(["Wartet, bis niemand zu Hause ist"]));
    setLanguage("en");
    patchRotation(r, "own-1", { conditions: [presence("home")] });
    await vi.waitFor(() => expect(lines(root)).toEqual(["Waits until someone comes home"]));
  });

  it("a lost entity says the condition is missing and the note names it with a way to change it", async () => {
    const r = await rig("sourceOwnTimes");
    planNext(r, NEXT_WEDNESDAY);
    setStatus(r, "own-1", status({ broken: true }));
    const { root } = await section(r);
    await vi.waitFor(() => expect(lines(root)).toEqual(["Bedingung fehlt"]));
    const note = root.querySelector("af-notice")!;
    expect(note.getAttribute("tone")).toBe("warning");
    expect(note.getAttribute("text")).toBe("input_boolean.gaestemodus fehlt in Home Assistant. Die Diashow wartet, bis du etwas anderes wählst oder die Bedingung entfernst.");
    expect(text(note.querySelector("af-button"))).toBe("Ändern");
  });

  it("times that are all over say abgelaufen with a quiet note", async () => {
    const r = await rig("sourceOwnTimes");
    planNext(r, NEXT_WEDNESDAY);
    patchRotation(r, "own-1", { ended: true });
    const { root } = await section(r);
    await vi.waitFor(() => expect(lines(root)).toEqual(["Abgelaufen"]));
    expect(notices(root)).toEqual(["Alle Zeitpläne sind vorbei."]);
    expect(root.querySelector("af-notice")!.getAttribute("tone")).toBe("neutral");
  });

  it("nobody being home takes the next change and the pictures a day away", async () => {
    const r = await rig("sourceOwnAlbums");
    planNext(r, NEXT_WEDNESDAY);
    const { root } = await section(r);
    await vi.waitFor(() => expect(lines(root)[0]).toContain("nächster Wechsel"));
    r.store.state = { ...r.store.state, sleep: { ...r.store.state.sleep, frames: r.store.state.sleep.frames.map((f) => (f.device_id === SOFA ? nobodyHome(SOFA) : f)) } };
    await vi.waitFor(() => expect(notices(root)).toEqual(["Niemand zu Hause. Der Rahmen pausiert, bis jemand heimkommt."]));
    expect(lines(root)).toEqual([]);
    expect(text(root.querySelector(".lines"))).toBe(ORIGIN);
  });

  it("a wall's slideshow waits for this frame alone, not for the frames that are home", async () => {
    const r = await rig("sourceWall");
    const wall = r.store.state.rotations.find((x) => x.target_type === "place")!;
    const other = r.store.state.frames.map((f) => f.info.device_id).find((id) => id !== SOFA)!;
    const sleep = { ...r.store.state.sleep, frames: r.store.state.sleep.frames.map((f) => (f.device_id === SOFA ? nobodyHome(SOFA) : f)) };
    const ctx = { store: Object.create(r.store, { state: { value: { ...r.store.state, sleep } } }), now: new Date(NOW), names: { persons: {}, entities: {} } };
    expect(rowWhen(ctx, wall, SOFA).text).toBe("bis jemand heimkommt");
    expect(rowWhen(ctx, wall, other).text).not.toBe("bis jemand heimkommt");
  });
});

describe("the frame page with several slideshows side by side", () => {
  it("each slideshow has its own line, named, in the list's words", async () => {
    const r = await rig("sourceSeveral");
    patchRotation(r, "old-2", { conditions: [presence("home")] });
    setStatus(r, "old-2", status({}));
    const { root } = await section(r);
    // the two of the frame, then the wall's
    await vi.waitFor(() => expect(lines(root)).toHaveLength(3));
    expect(lines(root)[0]).toMatch(/^Natur: Nächster Wechsel /);
    expect(lines(root)[1]).toBe("Abstrakt: Wartet, bis jemand heimkommt");
    // the names are in the lines, so the joined names are not said a second time
    expect(text(root)).not.toContain("Natur und Abstrakt");
  });

  it("a slideshow that is over or lost its entity says so in its line", async () => {
    const r = await rig("sourceSeveral");
    patchRotation(r, "old-1", { ended: true });
    patchRotation(r, "old-2", { conditions: [presence("home")] });
    setStatus(r, "old-2", status({ broken: true }));
    const { root } = await section(r);
    await vi.waitFor(() => expect(lines(root)).toHaveLength(3));
    expect(lines(root).slice(0, 2)).toEqual(["Natur: Abgelaufen", "Abstrakt: Bedingung fehlt"]);
  });
});
