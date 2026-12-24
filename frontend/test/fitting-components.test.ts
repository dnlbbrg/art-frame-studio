// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RotationDraft } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import type { AfOwnDays } from "../src/views/fitting/own-days";
import type { AfPictureReader } from "../src/views/fitting/picture-reader";
import "../src/views/fitting/fitting-block";
import "../src/views/frames/shows-editor";
import "../src/views/schedules/editor";
import { renderFittingFor, renderOrder } from "../src/views/schedules/editor-order";
import { renderShownSince } from "../src/views/frames/shown-since";
import { render } from "lit";
import { button, fire, mount, rig, sent, SOFA, text } from "./support/fitting-rig";
import { editorOf, mount as mountSchedules } from "./support/schedules-editor-mount";

beforeAll(() => setLanguage("de"));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T15:10:00") });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("af-picture-reader", () => {
  const toggle = (root: ShadowRoot, on: boolean): void => fire(root.querySelector("af-switch"), "af-change", on);

  it("asks before the first picture leaves; a no sends nothing", async () => {
    const r = await rig("fittingOff");
    const { el, root } = await mount<AfPictureReader>(r, "af-picture-reader");
    toggle(root, true);
    await el.updateComplete;
    expect(text(root.querySelector(".ask"))).toContain("verlassen die Bilder dafür dein Zuhause");
    expect(sent(r, "insights/configure")).toHaveLength(0);
    button(root, ".no").click();
    await el.updateComplete;
    expect(root.querySelector(".ask")).toBeNull();
    expect((root.querySelector("af-switch") as HTMLElement & { checked: boolean }).checked).toBe(false);
    expect(sent(r, "insights/configure")).toHaveLength(0);
  });

  it("a yes switches it on for the chosen AI", async () => {
    const r = await rig("fittingOff");
    const { el, root } = await mount<AfPictureReader>(r, "af-picture-reader");
    toggle(root, true);
    await el.updateComplete;
    fire(root.querySelector("af-filter-select"), "af-change", "ai_task.ollama_wohnzimmer");
    await el.updateComplete;
    expect(text(root.querySelector(".ask"))).toContain("Ollama im Keller");
    button(root, ".agree").click();
    await vi.waitFor(() => expect(r.store.state.insights.entity_id).toBe("ai_task.ollama_wohnzimmer"));
    expect(sent(r, "insights/configure")).toEqual([{ entity_id: "ai_task.ollama_wohnzimmer" }]);
  });

  it("another AI needs its own yes, the first stays until then", async () => {
    const r = await rig("fitting");
    const { el, root } = await mount<AfPictureReader>(r, "af-picture-reader");
    fire(root.querySelector("af-filter-select"), "af-change", "ai_task.ollama_wohnzimmer");
    await el.updateComplete;
    expect(text(root.querySelector(".ask"))).toContain("Ollama im Keller");
    expect(r.store.state.insights.entity_id).toBe("ai_task.gemini");
  });

  const focused = (root: ShadowRoot): string => root.activeElement?.localName ?? "";

  it("a no hands the focus to the switch", async () => {
    const r = await rig("fittingOff");
    const { el, root } = await mount<AfPictureReader>(r, "af-picture-reader");
    toggle(root, true);
    await el.updateComplete;
    button(root, ".no").focus();
    button(root, ".no").click();
    await vi.waitFor(() => expect(focused(root)).toBe("af-switch"));
  });

  it("the choice of the AI is one element through question and answer, so it keeps the focus and its open sheet", async () => {
    const r = await rig("fitting");
    const { el, root } = await mount<AfPictureReader>(r, "af-picture-reader");
    const choice = root.querySelector("af-filter-select")!;
    fire(choice, "af-change", "ai_task.ollama_wohnzimmer");
    await el.updateComplete;
    expect(root.querySelector(".ask")).toBeTruthy();
    expect(root.querySelector("af-filter-select")).toBe(choice);
    fire(choice, "af-change", "ai_task.gemini");
    await el.updateComplete;
    expect(root.querySelector(".ask")).toBeNull();
    expect(root.querySelector("af-filter-select")).toBe(choice);
  });

  it("switching off happens at once", async () => {
    const r = await rig("fitting");
    const { root } = await mount<AfPictureReader>(r, "af-picture-reader");
    toggle(root, false);
    await vi.waitFor(() => expect(r.store.state.insights.entity_id).toBeNull());
    expect(sent(r, "insights/configure")).toEqual([{ entity_id: null }]);
  });

  it.each([
    ["fitting", /38 von 120 Bildern angesehen/, true],
    ["fittingDone", /angesehen/, false],
    ["fittingPaused", /antwortet gerade nicht\. Um \d+:\d+ geht es weiter/, true],
    ["fittingLimit", /Morgen geht es weiter/, true],
    ["fittingFresh", /sobald diese Diashow gespeichert ist und Bilder hat/, false],
  ])("%s says how far it is", async (fixture, words, bar) => {
    const { root } = await mount<AfPictureReader>(await rig(fixture), "af-picture-reader");
    const line = root.querySelector("af-progress-line") as (HTMLElement & { text: string }) | null;
    expect(!!line).toBe(bar);
    expect(`${line?.text ?? line?.getAttribute("text") ?? ""} ${text(root)}`).toMatch(words);
  });

  it.each([
    ["fittingDone", 3, "117 von 120 Bildern angesehen. Bei 3 Bildern kam keine brauchbare Antwort. Dort zählen Datum und Uhrzeit."],
    ["fitting", 1, "Bei einem Bild kam keine brauchbare Antwort. Dort zählen Datum und Uhrzeit."],
    ["fittingLimit", 2, "Für heute sind genug Bilder angesehen. Morgen geht es weiter. Bei 2 Bildern kam keine brauchbare Antwort. Dort zählen Datum und Uhrzeit."],
  ])("%s with %i failed says so in every state", async (fixture, failed, words) => {
    const r = await rig(fixture);
    r.store.state.insights = { ...r.store.state.insights, failed };
    const { root } = await mount<AfPictureReader>(r, "af-picture-reader");
    expect(text(root.querySelector(".state"))).toBe(words);
  });

  it("a single picture is not called pictures", async () => {
    const r = await rig("fittingDone");
    const words = async (over: object): Promise<string> => {
      r.store.state.insights = { ...r.store.state.insights, total: 1, ...over };
      const { root } = await mount<AfPictureReader>(r, "af-picture-reader");
      return text(root.querySelector(".state")) || (root.querySelector("af-progress-line")?.getAttribute("text") ?? "");
    };
    expect(await words({ read: 1, failed: 0 })).toBe("Das eine Bild ist angesehen.");
    expect(await words({ read: 0, failed: 0, state: "reading" })).toBe("0 von 1 Bild angesehen");
  });

  it("an AI that is gone from Home Assistant is still named by its id, above all where the pictures go", async () => {
    const { root } = await mount<AfPictureReader>(await rig("fittingGone"), "af-picture-reader");
    expect(text(root)).toContain("eine verkleinerte Fassung an ai_task.gemini.");
    expect(text(root.querySelector(".state"))).toBe("ai_task.gemini antwortet gerade nicht. Die Diashow läuft trotzdem weiter.");
  });

  it("without an AI there is no switch, only the way to one", async () => {
    const { root } = await mount<AfPictureReader>(await rig("fittingNoEntity"), "af-picture-reader");
    expect(root.querySelector("af-switch")).toBeNull();
    expect(root.querySelector("af-button")!.getAttribute("href")).toBe("/config/integrations/dashboard");
  });

  it("a failed change is said and nothing pretends to be on", async () => {
    const r = await rig("fittingOff");
    const { el, root } = await mount<AfPictureReader>(r, "af-picture-reader");
    r.fail.add("artframe_studio/insights/configure");
    toggle(root, true);
    await el.updateComplete;
    button(root, ".agree").click();
    await vi.waitFor(() => expect(root.querySelector("[role=alert]")).toBeTruthy());
    expect(r.store.state.insights.entity_id).toBeNull();
  });
});

describe("af-own-days", () => {
  const type = (root: ShadowRoot, field: string, value: string): void => fire(root.querySelector(field), "af-input", value);

  it("adds a day once everything is there", async () => {
    const r = await rig("fittingOff");
    const { el, root } = await mount<AfOwnDays>(r, "af-own-days");
    button(root, ".add").click();
    await el.updateComplete;
    button(root, ".save").click();
    await el.updateComplete;
    expect(sent(r, "insights/set_days")).toHaveLength(0);
    expect(root.querySelector("af-field.name")!.hasAttribute("error")).toBe(true);
    type(root, ".name", "Idas Geburtstag");
    type(root, ".day", "3");
    fire(root.querySelector(".month"), "af-change", "9");
    fire(root.querySelector(".album"), "af-change", r.store.state.albums[0]!.id);
    await el.updateComplete;
    button(root, ".save").click();
    await vi.waitFor(() => expect(r.store.state.insights.days).toHaveLength(1));
    expect(r.store.state.insights.days[0]).toMatchObject({ name: "Idas Geburtstag", month: 9, day: 3, year: null });
    expect(r.store.state.insights.days[0]!.id).not.toBe("");
    await vi.waitFor(() => expect(root.querySelector(".form")).toBeNull());
  });

  it("names its own Save after the day, apart from the Save of the sheet around it", async () => {
    const { el, root } = await mount<AfOwnDays>(await rig("fittingOff"), "af-own-days");
    button(root, ".add").click();
    await el.updateComplete;
    expect(text(root.querySelector(".form af-button.save"))).toBe("Tag speichern");
  });

  it("edits a day in its row and keeps its id", async () => {
    const r = await rig("fitting");
    const { el, root } = await mount<AfOwnDays>(r, "af-own-days");
    const before = [...r.store.state.insights.days];
    const row = root.querySelector("af-list-item")!;
    fire(row, "af-activate");
    await el.updateComplete;
    type(root, ".name", "Kirchliche Hochzeit");
    await el.updateComplete;
    button(root, ".save").click();
    await vi.waitFor(() => expect(r.store.state.insights.days.some((d) => d.name === "Kirchliche Hochzeit")).toBe(true));
    expect(r.store.state.insights.days.map((d) => d.id).sort()).toEqual(before.map((d) => d.id).sort());
  });

  it("Escape closes the form and not the sheet around it", async () => {
    const { el, root } = await mount<AfOwnDays>(await rig("fittingOff"), "af-own-days");
    const outside = vi.fn();
    document.body.addEventListener("keydown", outside);
    button(root, ".add").click();
    await el.updateComplete;
    root.querySelector(".form")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    await el.updateComplete;
    document.body.removeEventListener("keydown", outside);
    expect(root.querySelector(".form")).toBeNull();
    expect(outside).not.toHaveBeenCalled();
  });

  it("Escape from a choice that is open as a sheet stays with that sheet", async () => {
    const { el, root } = await mount<AfOwnDays>(await rig("fittingOff"), "af-own-days");
    button(root, ".add").click();
    await el.updateComplete;
    // what a narrow af-menu renders inside the form: its bottom sheet, with the focus on the sheet's title
    const sheet = document.createElement("af-sheet");
    root.querySelector(".month")!.append(sheet);
    const outside = vi.fn();
    document.body.addEventListener("keydown", outside);
    sheet.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    await el.updateComplete;
    document.body.removeEventListener("keydown", outside);
    expect(root.querySelector(".form")).toBeTruthy();
    expect(outside).toHaveBeenCalledOnce();
  });

  it("keeps the form and the stored year when the Year field cannot be read", async () => {
    const r = await rig("fitting");
    const { el, root } = await mount<AfOwnDays>(r, "af-own-days");
    fire(root.querySelector("af-list-item"), "af-activate");
    await el.updateComplete;
    // a number input would report "" for these, and "" saves the day without a year
    expect([".day", ".year"].map((f) => root.querySelector(`af-field${f}`)!.getAttribute("type"))).toEqual(["tel", "tel"]);
    type(root, ".year", "20e");
    button(root, ".save").click();
    await el.updateComplete;
    expect(sent(r, "insights/set_days")).toHaveLength(0);
    expect(text(root.querySelector(".form [role=alert]"))).toBe("Das Jahr liegt zwischen 1900 und heute.");
  });

  it("asks for a missing day instead of calling the date impossible", async () => {
    const r = await rig("fittingOff");
    const { el, root } = await mount<AfOwnDays>(r, "af-own-days");
    button(root, ".add").click();
    await el.updateComplete;
    type(root, ".name", "Idas Geburtstag");
    button(root, ".save").click();
    await el.updateComplete;
    expect(text(root.querySelector(".form [role=alert]"))).toBe("Gib den Tag an.");
    expect(root.querySelector("af-field.day")!.hasAttribute("error")).toBe(true);
  });

  it("a removed day comes back with Undo", async () => {
    const r = await rig("fitting");
    const toast = vi.spyOn(r.store, "toast");
    const { root } = await mount<AfOwnDays>(r, "af-own-days");
    const before = r.store.state.insights.days.map((d) => d.id).sort();
    root.querySelector<HTMLElement>("af-icon-button")!.click();
    await vi.waitFor(() => expect(toast).toHaveBeenCalled());
    expect(r.store.state.insights.days).toHaveLength(before.length - 1);
    toast.mock.calls[0]![1]!.action!.run();
    await vi.waitFor(() => expect(r.store.state.insights.days.map((d) => d.id).sort()).toEqual(before));
  });
});

describe("where the mode lives", () => {
  it("the sheet of a frame offers it, saves it and shows its block", async () => {
    const r = await rig("sourceOwnOverWall");
    const { el, root } = await mount(r, "af-shows-editor", { deviceId: SOFA, basePath: "/artframe", open: true } as never);
    await vi.waitFor(() => expect(root.querySelector("af-segmented.mode")).toBeTruthy());
    expect(root.querySelector("af-fitting-block")).toBeNull();
    fire(root.querySelector("af-segmented.mode"), "af-change", "fitting");
    await el.updateComplete;
    expect((root.querySelector("af-segmented.mode") as HTMLElement & { value: string }).value).toBe("fitting");
    const block = root.querySelector("af-fitting-block") as HTMLElement & { rotation: RotationDraft };
    expect(block.rotation.order).toBe("fitting");
    expect(block.getAttribute("device-id")).toBe(SOFA);
    button(root, "af-button[variant=primary]").click();
    await vi.waitFor(() => expect(sent(r, "rotation/upsert")[0]).toMatchObject({ rotation: { order: "fitting" } }));
  });

  it("the frame's own pictures only go in order: the mode is off and a fitting draft switches over", async () => {
    const { el, root } = await mount(await rig("fitting"), "af-shows-editor", { deviceId: SOFA, basePath: "/artframe", open: true } as never);
    await vi.waitFor(() => expect(root.querySelector("af-segmented.mode")).toBeTruthy());
    fire([...root.querySelectorAll('.group[role="radiogroup"] > af-list-item[radio]')][2], "af-activate");
    await el.updateComplete;
    const mode = root.querySelector("af-segmented.mode") as HTMLElement & { options: { id: string; disabled?: boolean }[]; value: string; updateComplete: Promise<boolean> };
    expect(mode.options.find((o) => o.id === "fitting")?.disabled).toBe(true);
    expect(mode.value).toBe("sequential");
    await mode.updateComplete;
    // both modes that are off point at the one line that says why
    expect([...mode.shadowRoot!.querySelectorAll(".reason")].map(text)).toEqual(["Bilder auf dem Rahmen gehen nur der Reihe nach."]);
    expect([...mode.shadowRoot!.querySelectorAll('[aria-disabled="true"]')].map((b) => b.getAttribute("aria-describedby"))).toEqual(["reason-shuffle", "reason-shuffle"]);
    expect(root.querySelector('.helper[role="status"]')).toBeTruthy(); // it says that it switched
    expect(root.querySelector("af-fitting-block")).toBeNull();
  });

  it("the schedule editor offers it next to the other two and passes on the frame that stands for its frames", async () => {
    const r = await rig("fitting");
    const rotation = r.store.state.rotations.find((x) => x.order === "fitting")!;
    const box = document.createElement("div");
    const pick = vi.fn();
    render(renderOrder(rotation, pick), box);
    const rows = [...box.querySelectorAll("af-list-item")];
    expect(rows.map((x) => x.getAttribute("data-key"))).toEqual(["shuffle", "sequential", "fitting"]);
    expect(rows[2]!.hasAttribute("selected")).toBe(true);
    fire(rows[2], "af-activate");
    expect(pick).toHaveBeenCalledWith("fitting");
    const { frames } = r.store.state;
    render(renderFittingFor(rotation, ["AA0000000002"], frames), box);
    expect(box.querySelector("af-fitting-block")!.getAttribute("device-id")).toBe("AA0000000002");
    expect(box.querySelector("af-fitting-block")!.hasAttribute("landscape")).toBe(true);
    // one upright frame first, two sideways: a sideways one asks, so the pictures match the shape they are shown in
    const flur = frames.find((f) => f.info.device_id === "AA0000000002")!;
    const second = { ...flur, info: { ...flur.info, device_id: "AA0000000009" } };
    const block = (ids: string[]): (string | boolean | null)[] => {
      render(renderFittingFor(rotation, ids, [...frames, second]), box);
      const el = box.querySelector("af-fitting-block")!;
      return [el.getAttribute("device-id"), el.hasAttribute("landscape")];
    };
    expect(block([SOFA, "AA0000000002", "AA0000000009"])).toEqual(["AA0000000002", true]);
    expect(block(["AA0000000002", SOFA])).toEqual([SOFA, false]);
    expect(block([])).toEqual(["", false]);
    render(renderFittingFor({ ...rotation, order: "shuffle" }, [SOFA], frames), box);
    expect(box.querySelector("af-fitting-block")).toBeNull();
  });

  it("the schedule editor asks as the saved slideshow, so the backend knows which pictures had their turn", async () => {
    const { view, sent: calls } = await mountSchedules("fitting", { path: "/schedules/own-1" });
    const asked = () => calls.filter((c) => c.type === "artframe_studio/rotation/preview_fitting");
    await vi.waitFor(() => expect(asked().length).toBeGreaterThan(0));
    expect(asked().map((c) => c.payload.rotation.id)).toEqual(asked().map(() => "own-1"));
    expect(editorOf(view).shadowRoot!.querySelector("af-fitting-block")).toBeTruthy();
  });

  it("a new slideshow has no id to ask with", async () => {
    const { view, sent: calls } = await mountSchedules("fitting", { path: "/schedules/new" });
    fire(editorOf(view).shadowRoot!.querySelector('[data-key="fitting"]'), "af-activate");
    const asked = () => calls.filter((c) => c.type === "artframe_studio/rotation/preview_fitting");
    await vi.waitFor(() => expect(asked().length).toBeGreaterThan(0));
    expect(asked()[0]!.payload.rotation.id).toBeUndefined();
  });

  it("the frame page says why, and no time for a frame that may lag behind", async () => {
    const r = await rig("fitting");
    const entry = r.store.state.frames.find((f) => f.info.device_id === SOFA)!;
    const box = document.createElement("div");
    render(renderShownSince(entry, "Europe/Berlin"), box);
    expect(text(box.querySelector(".why"))).toBe("Ausgesucht, weil es am selben Tag vor 4 Jahren entstand");
    render(renderShownSince({ ...entry, reported_may_lag: true }, "Europe/Berlin"), box);
    expect(text(box)).toBe("Ausgesucht, weil es am selben Tag vor 4 Jahren entstand");
    render(renderShownSince({ ...entry, reported_may_lag: true, current_image_id: "another" }, "Europe/Berlin"), box);
    expect(text(box)).toBe("");
  });

  it("the frame page counts Advent by the calendar of Home Assistant", async () => {
    const r = await rig("fitting");
    const entry = r.store.state.frames.find((f) => f.info.device_id === SOFA)!;
    const shown_reason = { image_id: entry.current_image_id!, reason: { kind: "occasion" as const, value: "christmas", years: null } };
    const at = { ...entry, shown_reason, status: { ...entry.status!, reported: { ...entry.status!.reported!, shown_since: "2026-12-24T02:00:00Z" } } };
    const words = (zone: string): string => {
      const box = document.createElement("div");
      render(renderShownSince(at, zone), box);
      return text(box.querySelector(".why"));
    };
    expect(words("Europe/Berlin")).toBe("Ausgesucht für Weihnachten");
    expect(words("America/New_York")).toBe("Ausgesucht für den Advent");
  });
});
