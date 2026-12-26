/** The next change is the one the backend reports; a slideshow that waits announces none; counts keep the frame's dwell. */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { FrameEntry, Rotation, RotationStatus, SleepState } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import { createMockTransport } from "../src/data/mock";
import { Store } from "../src/data/store";
import { clockOrWhen, timeLabel } from "../src/views/schedules/describe";
import { headline } from "../src/views/frames/logic";
import { rowWhen } from "../src/views/schedules/row-when";
import { dayLineRows, plannedBetween } from "../src/views/schedules/sleep-logic";
import { nextChangeFor, nextChanges, type NextState } from "../src/views/schedules/sleep-next";
import { at, rot } from "./support/schedules-logic-fixtures";
import { times, window } from "./support/rules";

beforeAll(() => setLanguage("de", "24"));
afterEach(() => setLanguage("de", "24"));

const EMPTY: SleepState = { plans: [], holds: [], frames: [] };
const frame = (next: Date | null, rotationId = "r1", battery = 80, title: string | null = null): FrameEntry =>
  ({
    info: { device_id: "F1", name: "Flur", capabilities: {} },
    status: { battery, online: true },
    next_change: next && { at: next.toISOString(), title, rotation_id: rotationId },
  }) as unknown as FrameEntry;
const state = (rotations: Rotation[], frames: FrameEntry[], more: Partial<NextState> = {}): NextState => ({ frames, rotations, places: [], sleep: EMPTY, rotationStatus: {}, ...more });
const ticks = (s: NextState, now: Date): number[] => dayLineRows({ ...s, names: { frame: () => "", place: () => "", rotation: () => "" }, now, status: s.rotationStatus })[0]!.ticks;

describe("the next change", () => {
  const six = rot({ interval_minutes: 360 });

  it("is the reported one, not the grid from midnight", () => {
    const s = state([six], [frame(at(16, 17))]);
    expect(nextChangeFor(six, "F1", at(11), s)!.at).toEqual(at(16, 17));
    expect(nextChanges(s, at(11))!.at).toEqual(at(16, 17));
  });

  it("is none when the backend plans none", () => {
    expect(nextChangeFor(six, "F1", at(11), state([six], [frame(null)]))).toBeNull();
  });

  it("is the plan's own for a frame the panel does not know yet", () => {
    expect(nextChangeFor(six, "F1", at(11), state([six], []))!.at).toEqual(at(12));
  });

  it("goes to the slideshow it is reported for, the other is never earlier", () => {
    const a = rot({ id: "a", name: "A", interval_minutes: 360 } as Partial<Rotation>);
    const b = rot({ id: "b", name: "B", interval_minutes: 60 } as Partial<Rotation>);
    const s = state([a, b], [frame(at(16, 17), "a", 80, "A")]);
    expect(nextChangeFor(a, "F1", at(11), s)!.at).toEqual(at(16, 17));
    expect(nextChangeFor(b, "F1", at(11), s)!.at).toEqual(at(17));
  });

  it.each([
    ["without a name", {}],
    ["of the same name", { name: "Natur" }],
  ])("goes by the id to the one of two slideshows %s", (_case, name) => {
    // 10 December 2026 is a Thursday, the weekend starts on the 12th
    const a = rot({ id: "a", interval_minutes: 360, ...name, ...times(window([0, 1, 2, 3, 4], "00:00", "24:00")) } as Partial<Rotation>);
    const b = rot({ id: "b", interval_minutes: 360, ...name, ...times(window([5, 6], "00:00", "24:00")) } as Partial<Rotation>);
    const title = a.name || null;
    for (const rotations of [
      [a, b],
      [b, a],
    ]) {
      const s = state(rotations, [frame(at(16, 17), "a", 80, title)]);
      expect(nextChangeFor(a, "F1", at(11), s)!.at).toEqual(at(16, 17));
      expect(nextChangeFor(b, "F1", at(11), s)!.at).toEqual(at(0, 0, 12));
      expect(nextChanges(s, at(11))!.at).toEqual(at(16, 17));
      const names = { persons: {}, entities: {} };
      const ctx = { store: { state: s, budgetExhausted: () => false } as unknown as Store, now: at(11), names };
      expect(rowWhen(ctx, a).text).toBe("Nächster Wechsel um 16:17");
      // the day line: the plan's grid up to now, then the reported change and every dwell after it
      expect(ticks(s, at(11))).toEqual([0, 360, 977, 1337]);
    }
    const weekend = state([a, b], [frame(at(16, 17, 12), "b", 80, title)]);
    expect(nextChangeFor(b, "F1", at(11, 0, 12), weekend)!.at).toEqual(at(16, 17, 12));
    expect(nextChangeFor(a, "F1", at(11, 0, 12), weekend)!.at).toEqual(at(0, 0, 14));
  });

  it("goes to one of two unnamed slideshows that are open together, the other keeps its own times", () => {
    const s = state([rot({ id: "a", interval_minutes: 360 }), rot({ id: "b", interval_minutes: 720 })], [frame(at(16, 17), "a")]);
    expect(nextChanges(s, at(11))!.at).toEqual(at(16, 17));
    expect(nextChangeFor(s.rotations[1]!, "F1", at(11), s)!.at).not.toEqual(at(16, 17));
    expect(ticks(s, at(11)).filter((m) => m > 660)[0]).toBe(977);
  });

  it("goes to the unnamed slideshow of the id, beyond the spans the backend sends", () => {
    const start = new Date(2027, 1, 20, 8);
    const far = (id: string, next: Date): Rotation => ({ ...rot({ id, ...times(window([0], "08:00", "10:00")) }), spans: [], next_start: next.toISOString() });
    const [a, b] = [far("a", start), far("b", new Date(2027, 2, 20, 8))];
    const s = state([a, b], [frame(start, "a")]);
    expect(nextChangeFor(a, "F1", at(11), s)!.at).toEqual(start);
    expect(nextChangeFor(b, "F1", at(11), s)!.at).toEqual(new Date(2027, 2, 20, 8));
  });

  it("names the album of the time window the change falls into", () => {
    const r = rot({ interval_minutes: 60, ...times(window([0, 1, 2, 3, 4, 5, 6], "14:00", "18:00", "evening")) });
    expect(nextChangeFor(r, "F1", at(11), state([r], [frame(at(14, 5))]))!.albumId).toBe("evening");
  });

  it("draws the day line's coming changes from the reported one on, by the battery's dwell", () => {
    const quick = rot({ interval_minutes: 15 });
    const coming = ticks(state([quick], [frame(at(12, 30), "r1", 20)]), at(12, 5)).filter((m) => m > 725);
    expect(coming.slice(0, 3)).toEqual([750, 780, 810]);
    expect(coming).toHaveLength(23);
  });
});

describe("a slideshow that waits", () => {
  const hourly = rot({ interval_minutes: 60 });

  it("for a condition announces nothing", () => {
    const status = { r1: { holds: false, conditions: [{ index: 0, holds: false, broken: false, detail: null }] } } as unknown as Record<string, RotationStatus>;
    // the backend may still carry an older time until its next push
    expect(nextChanges(state([hourly], [frame(at(12))], { rotationStatus: status }), at(11, 30))).toBeNull();
    const holds = { r1: { holds: true, conditions: [{ index: 0, holds: true, broken: false, detail: null }] } } as unknown as Record<string, RotationStatus>;
    expect(nextChanges(state([hourly], [frame(at(12))], { rotationStatus: holds }), at(11, 30))!.at).toEqual(at(12));
  });

  it("for someone to come home announces nothing", () => {
    const asleep = { ...EMPTY, frames: [{ device_id: "F1", asleep: true, reasons: ["nobody_home"], dead_rotation_ids: [] }] } as unknown as SleepState;
    expect(nextChanges(state([hourly], [frame(at(12))], { sleep: asleep }), at(11))).toBeNull();
  });
});

describe("the changes an absence skips", () => {
  const quick = rot({ interval_minutes: 15 });
  it("follow the 30 minutes a low battery leaves between two changes", () => {
    // Monday 12:05 to the next Monday: 23 more today, then six days of 48
    expect(plannedBetween("F1", [quick], [], at(12, 5, 14), at(0, 0, 21), 20)).toBe(23 + 6 * 48);
    expect(plannedBetween("F1", [quick], [], at(12, 5, 14), at(0, 0, 21), 80)).toBe(47 + 6 * 96);
  });
  it("carry an interval of more than a day over midnight", () => {
    expect(plannedBetween("F1", [rot({ interval_minutes: 2880 })], [], at(0, 0, 14), at(0, 0, 21))).toBe(3);
  });
});

describe("a change weeks ahead", () => {
  const now = at(12, 0, 24);
  const far = new Date(2027, 0, 15, 7);
  it("names its date in every place", () => {
    expect(clockOrWhen(at(18, 0, 24), now)).toBe("18:00");
    expect(clockOrWhen(at(7, 0, 25), now)).toBe("morgen um 7:00");
    expect(clockOrWhen(far, now)).toBe("am 15. Januar um 7:00");
    expect(timeLabel(far, now)).toBe("15. Januar, 7:00");
    expect(headline([frame(far)], now.getTime()).fact).toBe("Als Nächstes wechselt Flur am 15. Januar um 7:00.");
    setLanguage("en", "24");
    expect(headline([frame(far)], now.getTime()).fact).toBe("Flur changes next on 15 January at 07:00.");
  });
});

describe("the next change after sleep or a condition changed", () => {
  // The backend sends only the sleep or the condition event, never the frame: the panel has to ask for the new time.
  const NOW = Date.UTC(2026, 11, 10, 22); // 23:00 in Berlin
  const night = { name: null, origin_rotation_id: null, target_type: "home" as const, target_id: null, windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: "22:00", end: "07:00" }], enabled: true };
  const names = { persons: {}, entities: {} };
  /** A running store whose first frame has one slideshow, every hour of the day; `sent` holds what came live after that. */
  const open = async () => {
    const mock = createMockTransport({ delayScale: 0, fixture: "default", now: () => NOW });
    const store = new Store();
    await store.start(mock);
    const id = store.state.frames[0]!.info.device_id;
    for (const { id: other } of store.state.rotations) await store.actions.deleteRotation(other);
    for (const p of store.state.sleep.plans) await store.actions.deleteSleepPlan(p.id);
    const { id: _new, ...draft } = rot({ target_type: "frame", target_id: id, interval_minutes: 60, album_id: store.state.albums[0]!.id, album_ids: [store.state.albums[0]!.id] } as Partial<Rotation>);
    const r = await store.actions.upsertRotation(draft);
    const sent: string[] = [];
    await mock.subscribe((e) => void sent.push(e.type));
    const now = new Date(NOW);
    const next = (): string => {
      const at = nextChanges(store.state, now)?.at;
      return at ? clockOrWhen(at, now) : "";
    };
    return { mock, sent, store, next, row: () => rowWhen({ store, now, names }, r).text };
  };

  it("leaves the time a new night plan covers", async () => {
    const { store, sent, row, next } = await open();
    expect(row()).toBe("Nächster Wechsel morgen um 0:00");
    const { plan } = await store.actions.upsertSleepPlan(night);
    await vi.waitFor(() => expect(row()).toBe("Nächster Wechsel morgen um 7:00"));
    expect(next()).toBe("morgen um 7:00");
    await store.actions.setSleepPlanEnabled(plan.id, false);
    await vi.waitFor(() => expect(row()).toBe("Nächster Wechsel morgen um 0:00"));
    expect(sent).toEqual(["sleep", "sleep"]);
  });

  it("comes back when an absence ends", async () => {
    const { store, sent, row, next } = await open();
    await store.actions.setAway(new Date(Date.UTC(2027, 0, 4, 23)).toISOString());
    await vi.waitFor(() => expect(store.state.frames[0]!.next_change!.at > "2027-01-04").toBe(true));
    await store.actions.setAway(null);
    await vi.waitFor(() => expect(row()).toBe("Nächster Wechsel morgen um 0:00"));
    expect(next()).toBe("morgen um 0:00");
    expect(sent).toEqual(["sleep", "sleep"]);
  });

  it("follows a condition that turns true, keeps a frame sent meanwhile and survives a lost answer", async () => {
    const { store, mock, row } = await open();
    const second = store.state.frames[1]!;
    const reported = store.state.frames[0]!.next_change;
    const stale = store.state.frames.map((f) => ({ ...f, next_change: null }));
    for (const entry of stale) store.applyEvent({ type: "frame", entry });
    expect(row()).toBe("Kein Wechsel geplant");
    const newer = { ...second, next_change: { at: "2026-12-11T10:00:00.000Z", title: "neu", rotation_id: "neu" } };
    store.applyEvent({ type: "rotation_status", status: {} });
    store.applyEvent({ type: "frame", entry: newer });
    await vi.waitFor(() => expect(store.state.frames[0]!.next_change).toEqual(reported));
    expect(row()).toBe("Nächster Wechsel morgen um 0:00");
    expect(store.state.frames[1]).toBe(newer);
    const call = vi.spyOn(mock, "call").mockRejectedValue(new Error("offline"));
    store.applyEvent({ type: "rotation_status", status: {} });
    await vi.waitFor(() => expect(call).toHaveBeenCalled());
    expect(store.state.frames[0]!.next_change).toEqual(reported);
  });
});

describe("the mock's next change", () => {
  it("follows a slideshow that is switched off, like the backend's push", async () => {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "default", now: () => Date.UTC(2026, 11, 10, 12) }));
    const wall = store.state.rotations.find((r) => r.target_type === "place" && r.enabled)!;
    const planned = (): number => store.state.frames.filter((f) => f.next_change?.title === (wall.name || null)).length;
    expect(planned()).toBeGreaterThan(0);
    await store.actions.setRotationEnabled(wall.id, false);
    expect(planned()).toBe(0);
  });
});
