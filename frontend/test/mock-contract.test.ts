import { describe, expect, it } from "vitest";
import { COMMANDS } from "../src/api/contract";
import { BOOTSTRAP_KEYS, DELIVERY_KEYS, FRAME_ENTRY_KEYS, IMAGE_ENTRY_KEYS, KEYS_ARE_EXHAUSTIVE } from "../src/api/contract-keys";
import { buildFixture, FIXTURE_NAMES } from "../src/data/fixtures";
import { createMockTransport } from "../src/data/mock";

const sorted = (o: object): string[] => Object.keys(o).sort();

describe("mock and contract", () => {
  it("stay in sync", async () => {
    // Type level: the key lists cover every field of the wire types (checked by tsc, asserted here).
    expect(KEYS_ARE_EXHAUSTIVE).toEqual([true, true, true, true]);

    // Runtime: the mock answers exactly the commands of the contract.
    const mock = createMockTransport({ delayScale: 0 });
    expect([...mock.handled].sort()).toEqual([...COMMANDS].sort());

    // Runtime: every fixture builds records with exactly the wire keys.
    for (const name of FIXTURE_NAMES) {
      const data = buildFixture(name, Date.UTC(2026, 11, 10, 12));
      // `home` is optional for the fixtures that predate it (their hashes are pinned); the house fixtures carry it
      // `time_zone`, `rotation_status` and `insights` are optional for the same reason: only the mock fills them in
      const optional = ["home", "entry_id", "sleep", "time_zone", "rotation_status", "insights"] as const;
      const keys = BOOTSTRAP_KEYS.filter((k) => !(optional as readonly string[]).includes(k) || data.bootstrap[k as (typeof optional)[number]] !== undefined);
      expect(sorted(data.bootstrap), name).toEqual([...keys].sort());
      if (data.bootstrap.home) {
        const { home, frames } = data.bootstrap;
        expect(sorted(home), name).toEqual(["areas", "floors", "labels"]);
        for (const a of home.areas) expect(sorted(a), name).toEqual(["area_id", "floor_id", "icon", "name", "picture"]);
        for (const f of home.floors) expect(sorted(f), name).toEqual(["floor_id", "icon", "level", "name"]);
        const known = new Set(home.areas.map((a) => a.area_id));
        for (const f of frames) {
          expect(["ha", "panel", "device"], name).toContain(f.info.name_source);
          expect(f.info.area_id === null || known.has(f.info.area_id as string), name).toBe(true);
        }
      }
      for (const f of data.bootstrap.frames) expect(sorted(f), name).toEqual(FRAME_ENTRY_KEYS.filter((k) => (k !== "shown_reason" && k !== "kept") || f[k] !== undefined).sort());
      // `credit` is optional: the fixtures predate it (their hashes are pinned) and hold no starter pictures
      for (const i of data.images) expect(sorted(i), name).toEqual(IMAGE_ENTRY_KEYS.filter((k) => k !== "credit" || i.credit !== undefined).sort());
      // `wait_until` and `work_started_at` are optional: the fixtures predate them (their hashes are pinned)
      for (const d of data.bootstrap.deliveries) {
        expect(sorted(d), name).toEqual(DELIVERY_KEYS.filter((k) => (k !== "wait_until" && k !== "work_started_at") || d[k] !== undefined).sort());
      }
    }

    // Answers carry the same shape as the fixtures.
    const boot = await mock.call("artframe_studio/bootstrap", {});
    expect(sorted(boot)).toEqual([...BOOTSTRAP_KEYS].sort());
    expect(boot.home).toEqual({ floors: [], areas: [], labels: [] });
    // sleep: the mock fills an empty state for a fixture without one, and the sleep fixtures carry the full shape
    expect(boot.sleep).toEqual({ plans: [], holds: [], frames: expect.any(Array) });
    for (const name of ["sleepleer", "sleepnacht", "sleepnie", "sleepautomation", "sleepaway"] as const) {
      const sleep = buildFixture(name, Date.UTC(2026, 11, 11, 14)).bootstrap.sleep!;
      expect(sleep.frames.length, name).toBeGreaterThan(0);
      for (const f of sleep.frames) {
        expect(sorted(f), name).toEqual(["asleep", "battery", "dead_rotation_ids", "device_id", "plan_ids", "planned_7d", "planned_7d_without_sleep", "reasons", "skipped_7d", "until"]);
        expect(f.planned_7d, name).toBeLessThanOrEqual(f.planned_7d_without_sleep);
        expect(f.skipped_7d, name).toBeLessThanOrEqual(f.planned_7d_without_sleep);
      }
    }
    const tidy = await createMockTransport({ delayScale: 0, fixture: "housetidy" }).call("artframe_studio/bootstrap", {});
    expect(tidy.home?.areas.length).toBeGreaterThan(0);

    // frame/update writes the name and the room like the backend: an unknown area is refused
    const house = createMockTransport({ delayScale: 0, fixture: "housetidy" });
    const id = (await house.call("artframe_studio/bootstrap", {})).frames[0]!.info.device_id;
    const renamed = await house.call("artframe_studio/frame/update", { device_id: id, name: " Lesesessel ", area_id: "keller" });
    expect([renamed.info.name, renamed.info.name_source, renamed.info.area_id]).toEqual(["Lesesessel", "ha", "keller"]);
    await expect(house.call("artframe_studio/frame/update", { device_id: id, area_id: "nowhere" })).rejects.toThrow(/Unknown area/);
    expect(boot.app_connection).toBe("none");
    const login = await createMockTransport({ delayScale: 0, fixture: "appNeedsLogin" }).call("artframe_studio/bootstrap", {});
    expect(login.app_connection).toBe("needs_login");

    // battery runtime: the four states of the akku prototype, every answer with the wire keys of BatteryRuntime
    const battery = createMockTransport({ delayScale: 0, fixture: "battery" });
    const runtimeKeys = [
      "bound_from",
      "capped",
      "charge_from",
      "charge_to",
      "charged_at",
      "days",
      "drop_points",
      "high",
      "last_seen",
      "level",
      "low",
      "method",
      "missing_days",
      "missing_points",
      "reason",
      "rising_from",
      "rising_since",
      "status",
      "step",
      "window_days",
    ];
    const states: string[] = [];
    for (const f of (await battery.call("artframe_studio/bootstrap", {})).frames) {
      const reply = await battery.call("artframe_studio/battery_runtime", { device_id: f.info.device_id });
      expect(sorted(reply.runtime ?? {}), f.info.device_id).toEqual(runtimeKeys);
      states.push(reply.runtime?.status ?? "none");
      for (const row of reply.what_if) expect(sorted(row)).toEqual(["capped", "current", "days_high", "days_low", "method", "per_day"]);
    }
    expect(states).toEqual(["estimate", "estimate", "lower_bound", "collecting"]);
    const preview = await battery.call("artframe_studio/rotation/preview_usage", { rotation: { ...(await battery.call("artframe_studio/bootstrap", {})).rotations[0]!, interval_minutes: 60 } });
    expect(Object.keys(preview.battery).length).toBeGreaterThan(0);
    expect((await createMockTransport({ delayScale: 0 }).call("artframe_studio/battery_runtime", { device_id: "AA0000000001" })).runtime?.status).toBe("no_history");
  });
});
