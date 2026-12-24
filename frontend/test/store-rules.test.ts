// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { CommandName, RotationDraft } from "../src/api/contract";
import { createMockTransport } from "../src/data/mock";
import { Store } from "../src/data/store";
import { haToday } from "../src/data/store-rules";
import { setLanguage } from "../src/i18n";
import { editorServices } from "../src/views/schedules/editor-deps";
import type { Transport } from "../src/data/transport";
import { times, window } from "./support/rules";

/** Wednesday 16 December 2026, 11:00 on the clock of the machine running the test. */
const NOW = new Date(2026, 11, 16, 11, 0).getTime();

/** A store on the mock with the slideshow fixture; `sent` lists every command but the bootstrap in order. */
async function started(): Promise<{ store: Store; sent: { type: CommandName; payload: Record<string, unknown> }[] }> {
  const mock = createMockTransport({ delayScale: 0, fixture: "slideshowTimes", now: () => NOW });
  const sent: { type: CommandName; payload: Record<string, unknown> }[] = [];
  const transport: Transport = {
    ...mock,
    call: (type, payload) => {
      // the store reads the next changes again by itself after a sleep event: no command of the person
      if (type !== "artframe_studio/bootstrap") sent.push({ type, payload: payload as Record<string, unknown> });
      return mock.call(type, payload);
    },
  };
  const store = new Store({ now: () => NOW });
  await store.start(transport);
  return { store, sent };
}

describe("rules in the store", () => {
  it("bootstrap fills time zone and rotation status", async () => {
    const { store } = await started();
    expect(store.state.timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(store.state.rotationStatus["rot-gaestezimmer"]).toMatchObject({ holds: false, conditions: [{ index: 0, broken: true }] });
    // a rotations event with its status replaces the status, one without keeps it, the status event replaces it alone
    store.applyEvent({ type: "rotations", rotations: store.state.rotations, status: { "rot-flur": { holds: false, conditions: [] } } });
    expect(Object.keys(store.state.rotationStatus)).toEqual(["rot-flur"]);
    store.applyEvent({ type: "rotations", rotations: store.state.rotations });
    expect(Object.keys(store.state.rotationStatus)).toEqual(["rot-flur"]);
    store.applyEvent({ type: "rotation_status", status: { "rot-sommer": { holds: true, conditions: [] } } });
    expect(Object.keys(store.state.rotationStatus)).toEqual(["rot-sommer"]);
  });

  it("preview rules goes through the transport", async () => {
    const { store, sent } = await started();
    const rules = store.state.rotations.find((r) => r.id === "rot-kinderzimmer")!.rules;
    const preview = await store.actions.previewRules(rules, "albums", "2026-12", 3);
    expect(sent.at(-1)).toEqual({ type: "artframe_studio/rotation/preview_rules", payload: { rules, source: "albums", month: "2026-12", count: 3 } });
    expect(preview.today).toBe("2026-12-16");
    expect(preview.errors).toEqual([]);
    expect(preview.rules.map((r) => r.rule_id)).toEqual(["kim", "wed"]);
    // the count is left out when none is asked for, and a rule that cannot happen is listed instead of failing
    await store.actions.previewRules([{ ...rules[0]!, weekdays: [] }], "albums", "2026-12");
    expect(sent.at(-1)!.payload).not.toHaveProperty("count");
    const broken = await store.actions.previewRules([{ ...rules[0]!, weekdays: [] }], "albums", "2026-12");
    expect(broken.errors).toEqual([{ rule_id: "kim", key: "rule_no_days" }]);
  });

  it("preview rules sends the draft's outside and a slideshow that keeps running is never ended", async () => {
    const { store, sent } = await started();
    const rules = store.state.rotations.find((r) => r.id === "rot-kinderzimmer")!.rules;
    // every rule ended in the past
    const over = rules.map((r) => ({ ...r, start_date: "2026-01-05", end_date: "2026-02-01" }));
    const held = await store.actions.previewRules(over, "albums", "2026-12");
    expect(sent.at(-1)!.payload).not.toHaveProperty("outside");
    expect(held.ended).toBe(true);
    const running = await store.actions.previewRules(over, "albums", "2026-12", undefined, "source");
    expect(sent.at(-1)!.payload).toMatchObject({ outside: "source" });
    expect(running.ended).toBe(false);
    expect((await store.actions.previewRules(over, "albums", "2026-12", undefined, "hold")).ended).toBe(true);
  });

  it("the editor's services pass the draft's outside on to the store", async () => {
    const { store, sent } = await started();
    const rules = store.state.rotations.find((r) => r.id === "rot-kinderzimmer")!.rules;
    await editorServices(store, null).previewRules!(rules, "albums", "2026-12", undefined, "source");
    expect(sent.at(-1)!.payload).toMatchObject({ outside: "source" });
  });

  it("mock preview usage refuses a draft that saving would refuse", async () => {
    const { store } = await started();
    const base = { ...store.state.rotations.find((r) => r.id === "rot-kinderzimmer")!, id: undefined } as unknown as RotationDraft;
    const refused = (draft: RotationDraft): Promise<unknown> =>
      store.actions.previewRotationUsage(draft).then(
        () => "answered",
        (e: { translation?: { key: string } }) => e.translation?.key,
      );
    expect(await refused({ ...base, interval_minutes: 10 })).toBe("interval_too_short");
    expect(await refused({ ...base, interval_minutes: 10_081 })).toBe("interval_too_long");
    expect(await refused({ ...base, rules: [{ ...base.rules![0]!, start: "10:00", end: "10:00", end_day: 0 }] })).toBe("rule_empty");
    expect(await refused({ ...base, rules: [{ ...base.rules![0]!, weekdays: [] }] })).toBe("rule_no_days");
    expect(await refused({ ...base, rules: [{ ...base.rules![0]!, start_date: "2028-06-01" }] })).toBe("rule_far");
    const kinds = [{ kind: "presence" as const, entity_id: null, state: "home" as const, persons: [] }];
    expect(await refused({ ...base, conditions: [...kinds, ...kinds] })).toBe("condition_duplicate");
    expect(await refused(base)).toBe("answered");
  });

  it("candidates are cached per include and refreshed on demand", async () => {
    setLanguage("de", "24");
    const { store, sent } = await started();
    const asked = (): number => sent.filter((c) => c.type === "artframe_studio/conditions/candidates").length;
    const first = await store.actions.conditionCandidates();
    expect(first.persons.map((p) => p.name)).toEqual(["Alex", "Kim"]);
    expect(first.switches.map((s) => s.name)).toEqual(["Gästemodus", "Fenster Küche", "Wochenende"]);
    expect(await store.actions.conditionCandidates()).toBe(first);
    expect(asked()).toBe(1);
    const withLight = await store.actions.conditionCandidates(["light.flur"]);
    expect(withLight.switches.at(-1)).toMatchObject({ entity_id: "light.flur", name: "Flur", state: "on" });
    expect(asked()).toBe(2);
    await store.actions.conditionCandidates(["light.flur"]);
    expect(asked()).toBe(2);
    await store.actions.conditionCandidates([], true);
    expect(asked()).toBe(3);
    expect(sent.filter((c) => c.type === "artframe_studio/conditions/candidates")[1]!.payload).toEqual({ language: "de", include: ["light.flur"] });
  });

  it("setNobodyHome sends only the changed list", async () => {
    const { store, sent } = await started();
    expect(store.state.sleep.nobody_home).toMatchObject({ device_ids: [], persons: [], skipped_30d: { AA0000000001: 12 } });
    await store.actions.setNobodyHome({ persons: ["person.kim"] });
    expect(sent.at(-1)).toEqual({ type: "artframe_studio/sleep/nobody_home", payload: { persons: ["person.kim"] } });
    expect(store.state.sleep.nobody_home).toMatchObject({ device_ids: [], persons: ["person.kim"] });
    await store.actions.setNobodyHome({ device_ids: ["AA0000000001"] });
    expect(sent.at(-1)!.payload).toEqual({ device_ids: ["AA0000000001"] });
    // the other list stays as it was
    expect(store.state.sleep.nobody_home).toMatchObject({ device_ids: ["AA0000000001"], persons: ["person.kim"], skipped_30d: { AA0000000001: 12 } });
  });

  it("mock upsert without rules keeps the stored ones", async () => {
    const { store } = await started();
    const stored = store.state.rotations.find((r) => r.id === "rot-gaestezimmer")!;
    const { rules: _r, outside: _o, conditions: _c, spans: _s, spans_from: _f, next_start: _n, ended: _e, ...fields } = stored;
    const draft: RotationDraft = { ...fields, interval_minutes: 30 };
    const saved = await store.actions.upsertRotation(draft);
    expect([saved.interval_minutes, saved.rules, saved.outside, saved.conditions]).toEqual([30, [], "hold", stored.conditions]);
    // rules the draft names replace them and bring their spans
    const withRules = await store.actions.upsertRotation({ ...draft, rules: times(window([0, 1, 2, 3, 4], "07:00", "09:00")).rules, outside: "source" });
    expect(withRules.rules.map((r) => r.id)).toEqual(["w1"]);
    expect(withRules.outside).toBe("source");
    expect(withRules.spans!.length).toBeGreaterThan(20);
    // and a draft without them keeps those again
    const kept = await store.actions.upsertRotation({ ...draft, interval_minutes: 45 });
    expect([kept.rules.map((r) => r.id), kept.outside, kept.conditions]).toEqual([["w1"], "source", stored.conditions]);
  });

  it("mock preview usage reports peak day and upper bound", async () => {
    const { store } = await started();
    const base = { ...store.state.rotations.find((r) => r.id === "rot-kinderzimmer")!, id: undefined } as unknown as RotationDraft;
    const weekend = await store.actions.previewRotationUsage({ ...base, ...times(window([5, 6], "10:00", "12:00")), conditions: [] });
    expect(weekend.peak_day).toBe("2026-12-19");
    expect(weekend.upper_bound).toBe(false);
    const gated = await store.actions.previewRotationUsage({ ...base, conditions: [{ kind: "entity", entity_id: "light.flur", persons: [], state: "on" }] });
    expect(gated.upper_bound).toBe(true);
    expect(gated.peak_day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await store.actions.previewRotationUsage({ ...base, mode: "static" })).not.toHaveProperty("peak_day");
  });

  it("haToday uses home assistants zone near midnight", () => {
    const late = Date.UTC(2026, 11, 16, 23, 30);
    expect(haToday("Europe/Berlin", late)).toBe("2026-12-17");
    expect(haToday("UTC", late)).toBe("2026-12-16");
    expect(haToday("America/Los_Angeles", late)).toBe("2026-12-16");
    expect(haToday("Pacific/Auckland", late)).toBe("2026-12-17");
  });

  it("the slideshow fixture wires its rotations from now on", async () => {
    const { store } = await started();
    const byId = (id: string) => store.state.rotations.find((r) => r.id === id)!;
    const kim = byId("rot-kinderzimmer").spans!.filter((s) => s.rule_id === "kim");
    expect(new Date(kim[0]!.start).getTime()).toBe(new Date(2026, 11, 19, 16, 0).getTime());
    expect(byId("rot-kinderzimmer").spans!.filter((s) => s.rule_id === "wed")[0]).toMatchObject({ start: new Date(2026, 11, 16, 14, 0).toISOString() });
    expect(byId("rot-sommer")).toMatchObject({ ended: true, next_start: null });
    expect(byId("rot-gaestezimmer")).toMatchObject({ rules: [], ended: false });
    expect(byId("rot-flur").target_type).toBe("place");
    expect(byId("rot-kinderzimmer").next_start).toBe(new Date(2026, 11, 16, 14, 0).toISOString());
  });
});
