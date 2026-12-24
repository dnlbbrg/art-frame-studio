// @vitest-environment happy-dom
// The day line at the ends of the day, the status of a held sleep time, the sleep note's grammar, and a slideshow whose
// album was deleted elsewhere.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { SleepState } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import { type EditorDeps, sleepFirstNote } from "../src/views/schedules/editor-deps";
import "../src/views/schedules/day-line";
import { AfRuleCard } from "../src/views/schedules/rule-card";
import { planStatus } from "../src/views/schedules/sleep-next";
import { editorOf, mount, q, qa, settle } from "./support/schedules-editor-mount";

beforeAll(() => setLanguage("de", "24"));
afterEach(() => {
  vi.restoreAllMocks();
  setLanguage("de", "24");
  document.body.replaceChildren();
});

const box = (left: number, width: number): DOMRect => ({ left, right: left + width, width, top: 0, bottom: 16, height: 16, x: left, y: 0 }) as DOMRect;

/** A day line on an axis starting at 16 px; "Jetzt" is 80 px wide and centred on its minute. */
async function dayLine(hour: number, minute: number, width = 300): Promise<HTMLElement> {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.classList.contains("axis")) return box(16, width);
    if (this.classList.contains("now")) {
      const shift = Number(/translate(?:X|3d)?\((-?[\d.]+)px/.exec((this as HTMLElement).style.transform.replace("translateX(-50%)", ""))?.[1] ?? 0);
      return box(16 + (width * (hour * 60 + minute)) / 1440 - 40 + shift, 80);
    }
    const h = Number((this as HTMLElement).dataset.h ?? 0);
    return box(16 + (width * h) / 24 - (h === 0 ? 0 : h === 24 ? 30 : 15), 30);
  });
  const line = document.createElement("af-sleep-day-line");
  line.now = new Date(2026, 11, 10, hour, minute);
  line.rows = [{ deviceId: "d", name: "Bett", rests: [], names: [], runs: [{ start: 600, end: 900 }], ticks: [700], figure: { kind: "none" } }];
  document.body.append(line);
  await line.updateComplete;
  return line;
}

describe("the day line's Jetzt label", () => {
  // phone to desktop: every width meets the two ends of the axis and the hour labels between them
  it.each([250, 300, 600])("stays over its line inside a %i px axis and touches no hour label, all day", async (width) => {
    const off: string[] = [];
    for (let at = 0; at < 1440; at += 10) {
      const root = await dayLine(Math.floor(at / 60), at % 60, width);
      const { left, right } = q(root, ".axis .now")!.getBoundingClientRect();
      const line = 16 + (width * at) / 1440;
      const hit = qa(root, ".axis span[data-h]").some((h) => !h.hidden && left < h.getBoundingClientRect().right && right > h.getBoundingClientRect().left);
      if (left < 15.5 || right > 16.5 + width || line < left - 0.5 || line > right + 0.5 || hit) off.push(`${Math.floor(at / 60)}:${at % 60}`);
      root.remove();
    }
    expect(off).toEqual([]);
  });
});

describe("a rest name", () => {
  it("is shown when its box, rounded to whole pixels, holds it", async () => {
    // a stretch of 291.667 px: both widths of the box round up to 292, the text is narrower
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(292);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(292);
    const line = document.createElement("af-sleep-day-line");
    const rest = { start: 0, end: 420, label: "Nachtruhe" };
    line.now = new Date(2026, 11, 10, 14, 0);
    line.rows = [{ deviceId: "d", name: "Bett", rests: [rest], names: [rest], runs: [], ticks: [], figure: { kind: "none" } }];
    document.body.append(line);
    await line.updateComplete;
    expect(q(line, ".rest-name")!.hidden).toBe(false);
  });
});

describe("a sleep time held on without an end", () => {
  const night = {
    id: "p1",
    name: "Nacht",
    enabled: true,
    target_type: "home",
    target_id: null,
    windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: "22:00", end: "07:00" }],
  } as unknown as SleepState["plans"][number];
  const held = {
    plans: [night],
    holds: [{ source: "switch", until: null }],
    frames: [{ device_id: "F1", asleep: true, until: null, plan_ids: ["p1"], reasons: ["plan", "switch"] }],
  } as unknown as SleepState;

  it("says that it runs, not when it starts again", () => {
    expect(planStatus(night, held, new Date(2026, 11, 10, 23, 30))).toEqual({ text: "Läuft jetzt", active: true });
    setLanguage("en", "24");
    expect(planStatus(night, held, new Date(2026, 11, 10, 23, 30))).toEqual({ text: "On now", active: true });
  });

  it("says its next start outside its window", () => {
    expect(planStatus(night, held, new Date(2026, 11, 10, 12, 0))).toEqual({ text: "ab 22:00", active: false });
  });
});

describe("the sleep note of the slideshow editor", () => {
  const plan = (id: string, name: string): unknown => ({ id, name, enabled: true, target_type: "home", target_id: null, windows: [] });
  const note = (names: string[]): string => {
    const deps = { sleep: { plans: names.map((n) => plan(n, n)), holds: [], frames: [] }, names: { frame: () => "Sofa", place: () => "", rotation: () => "" } } as unknown as EditorDeps;
    return sleepFirstNote(deps, [], ["F1"], 0)!.text;
  };

  it("takes the verb of its number", () => {
    expect(note(["Nachtruhe"])).toBe("Ruhezeiten gehen vor: Nachtruhe hält Sofa an.");
    expect(note(["Nachtruhe", "Mittag"])).toBe("Ruhezeiten gehen vor: Nachtruhe und Mittag halten Sofa an.");
    setLanguage("en", "24");
    expect(note(["Night"])).toBe("Sleep times come first: Night stops Sofa.");
    expect(note(["Night", "Noon"])).toBe("Sleep times come first: Night and Noon stop Sofa.");
  });

  // the name is optional: an unnamed plan is called after whom it reaches, and that can be a plural
  it.each([
    ["all frames", { target_type: "home" }, "Alle Rahmen halten Sofa an.", "All frames stop Sofa."],
    ["a room of two", { target_type: "place", target_id: "two" }, "Wohnzimmer, 2 Rahmen halten Sofa an.", "Wohnzimmer, 2 frames stop Sofa."],
    ["a room of one", { target_type: "place", target_id: "one" }, "Flur, 1 Rahmen hält Sofa an.", "Flur, 1 frame stops Sofa."],
    ["one frame", { target_type: "frame", target_id: "F1" }, "Sofa hält Sofa an.", "Sofa stops Sofa."],
    ["a migrated plan", { target_type: "home", origin_rotation_id: "r" }, "Ruhezeit aus „Abend“ hält Sofa an.", 'Sleep time from "Abend" stops Sofa.'],
  ])("agrees with the generated name of %s", (_, target, de, en) => {
    const places = [
      { id: "two", name: "Wohnzimmer", placements: [{ device_id: "F1" }, { device_id: "F2" }] },
      { id: "one", name: "Flur", placements: [{ device_id: "F1" }] },
    ] as unknown as Parameters<typeof sleepFirstNote>[1];
    const names = { frame: () => "Sofa", place: (id: string) => places.find((p) => p.id === id)!.name, rotation: () => "Abend" };
    const deps = { sleep: { plans: [{ id: "p", name: null, enabled: true, target_id: null, windows: [], ...target }], holds: [], frames: [] }, names } as unknown as EditorDeps;
    expect(sleepFirstNote(deps, places, ["F1"], 0)!.text).toBe(`Ruhezeiten gehen vor: ${de}`);
    setLanguage("en", "24");
    expect(sleepFirstNote(deps, places, ["F1"], 0)!.text).toBe(`Sleep times come first: ${en}`);
  });
});

describe("the slideshows page editor after an album was deleted elsewhere", () => {
  async function opened(deleted: number) {
    const page = await mount("sourceOwnAlbums", { path: "/schedules/own-1" });
    const [a, b] = page.store.state.albums.map((x) => x.id) as [string, string];
    page.store.state = { ...page.store.state, rotations: page.store.state.rotations.map((r) => (r.id === "own-1" ? { ...r, album_id: a, album_ids: [a, b] } : r)) };
    const editor = editorOf(page.view) as ReturnType<typeof editorOf> & { rotation: unknown; albums: unknown };
    editor.rotation = page.store.state.rotations.find((r) => r.id === "own-1")!;
    await settle(editor);
    editor.albums = page.store.state.albums.filter((x) => ![a, b].slice(0, deleted).includes(x.id));
    await settle(editor);
    return { ...page, editor, left: b };
  }
  const primary = (editor: Element): HTMLElement => qa(editor, "af-button").find((x) => x.getAttribute("variant") === "primary")!;

  it("saves without the deleted one", async () => {
    const { editor, sent, left } = await opened(1);
    primary(editor).click();
    await vi.waitFor(() => expect(sent.some((c) => c.type === "artframe_studio/rotation/upsert")).toBe(true));
    expect(sent.find((c) => c.type === "artframe_studio/rotation/upsert")!.payload.rotation).toMatchObject({ album_id: left, album_ids: [left] });
  });

  it("asks for an album once none is left", async () => {
    const { editor } = await opened(2);
    expect(primary(editor).getAttribute("disabled-reason")).toBe("Wähle ein Album.");
    expect(q(editor, ".sentence")!.textContent).not.toContain("keinem Album");
  });
});

describe("the end of a time rule on a narrow phone", () => {
  it("gives the time a line of its own before a weekday is cut", () => {
    const css = ([AfRuleCard.styles].flat(Infinity) as { cssText?: string }[])
      .map((x) => x.cssText ?? "")
      .join(" ")
      .replace(/\s+/g, " ");
    expect(css).toContain(".until-row > * { flex: 1 1 calc(var(--af-space-12) * 3); min-width: 0; }");
  });
});
