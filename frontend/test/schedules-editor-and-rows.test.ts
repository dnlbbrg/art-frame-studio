// @vitest-environment happy-dom
// Diashows and sleep: behaviour no other test exercises.
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import type { Rotation } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import { parseRoute } from "../src/nav";
import { AfEmpty } from "../src/components/af-empty";
import { blankRotation, sharedWith } from "../src/views/schedules/logic";
import { suggestNight } from "../src/views/schedules/sleep-logic";
import "../src/views/schedules/schedules-view";
import { chooseOften, editorOf, mount, oftenOf, q, qa, settle, toastTexts } from "./support/schedules-editor-mount";
import { times, window, wired } from "./support/rules";

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterEach(() => {
  setLanguage("de", "24");
  document.body.innerHTML = "";
});

/** Every text in an element's shadow tree and the shadow trees under it. */
const deepText = (el: Element): string => {
  const parts: string[] = [];
  const walk = (root: ParentNode): void => {
    for (const node of root.querySelectorAll("*")) {
      if (node.shadowRoot) walk(node.shadowRoot);
      for (const child of node.childNodes) if (child.nodeType === 3) parts.push(child.textContent ?? "");
    }
  };
  if (el.shadowRoot) walk(el.shadowRoot);
  return parts.join(" ").replace(/\s+/g, " ");
};

const sleepOf = (view: Element): LitElement => q<LitElement>(view, "af-sleep-section")!;

describe("schedule editor fields", () => {
  it("offers no quiet hours of its own: the backend drops them, quiet time is a sleep plan of the page", async () => {
    const { view } = await mount("default", { path: "/schedules/rot-1" });
    const editor = editorOf(view);
    await settle(editor);
    expect(qa(editor, "af-switch")).toHaveLength(0);
    // the one mention is the line under "Immer": the hours of rest are the page's, not the editor's
    expect(deepText(editor).match(/Ruhezeiten/g)).toHaveLength(1);
    expect(deepText(editor)).not.toContain("In dieser Zeit wechselt kein Bild.");
  });

  it("hours stay whole: switching 90 min to hours reads 2 h, a typed 1,5 h moves to 90 min", async () => {
    const { view } = await mount("default", { path: "/schedules/new" });
    const editor = editorOf(view);
    await settle(editor);
    const field = (): HTMLElement & { value: string; unit: string } => q<HTMLElement & { value: string; unit: string }>(oftenOf(editor), "af-field.interval")!;
    const draft = (): Rotation => (editor as unknown as { draft: Rotation }).draft;
    await chooseOften(editor, { value: "90", unit: "min" });
    expect(field().value).toBe("90");
    q(oftenOf(editor), "af-menu")!.dispatchEvent(new CustomEvent("af-select", { detail: { id: "hours" } }));
    await settle(editor);
    expect(field().value).toBe("2");
    expect(draft().interval_minutes).toBe(120);
    field().dispatchEvent(new CustomEvent("af-input", { detail: "1.5" }));
    await settle(editor);
    expect(field().value).toBe("90");
    expect(field().unit).toBe("Min.");
    expect(draft().interval_minutes).toBe(90);
  });

  it("names the other active schedule that changes the same frame in the same hours", async () => {
    const { view } = await mount("schedulesCoverageShared", { path: "/schedules/rot-2" });
    const editor = editorOf(view);
    await settle(editor);
    expect(q(editor, ".helper.shared")!.textContent).toBe("Büro links wechselt auch mit „Büro tagsüber“. Die Diashows laufen dann nebeneinander, jede in ihrem Abstand.");
  });

  it("writes the shared note in English too", async () => {
    const { view } = await mount("schedulesCoverageShared", { path: "/schedules/rot-2", lang: "en" });
    const editor = editorOf(view);
    await settle(editor);
    expect(q(editor, ".helper.shared")!.textContent).toBe("Büro links also changes with “Büro tagsüber”. The slideshows then run side by side, each at its own interval.");
  });

  it("finds a shared frame only for active schedules whose hours meet, never the one being edited", () => {
    const places = [{ id: "p", name: "P", background_id: "", order: 0, placements: [{ device_id: "A", x: 0, y: 0, width: 0.1, rotation: 0 }] }] as never;
    const other = (patch: Partial<Rotation>): Rotation => wired({ ...blankRotation("x", { type: "place", id: "p" }), id: "o", ...patch });
    const draft = wired({ ...blankRotation("y", { type: "frame", id: "A" }), id: "d", ...times(window([0], "07:00", "12:00", "y")) });
    expect(sharedWith(draft, [other({})], places, null).map((s) => s.deviceIds)).toEqual([["A"]]);
    expect(sharedWith(draft, [other({ enabled: false })], places, null)).toEqual([]);
    expect(sharedWith(draft, [other(times(window([0], "12:00", "18:00", "x")))], places, null)).toEqual([]);
    expect(sharedWith(draft, [other(times(window([1], "07:00", "12:00", "x")))], places, null)).toEqual([]);
    expect(sharedWith(draft, [other({})], places, "o")).toEqual([]);
    expect(sharedWith({ ...draft, enabled: false }, [other({})], places, null)).toEqual([]);
  });
});

describe("schedule editor docked while another row is chosen", () => {
  const goTo = async (view: Element, path: string): Promise<void> => {
    (view as unknown as { route: unknown }).route = parseRoute(path);
    (view as LitElement).requestUpdate();
    await settle(view as LitElement);
  };
  const draftOf = (editor: LitElement): Rotation => (editor as unknown as { draft: Rotation }).draft;
  const saveButton = (editor: LitElement): HTMLElement => qa(editor, ".actions af-button")[1]!;
  const upserts = (sent: { type: string; payload: { rotation: Rotation } }[]) => sent.filter((s) => s.type === "artframe_studio/rotation/upsert");

  it("shows the chosen row's values and saves them under its own id", async () => {
    const { view, sent } = await mount("default", { path: "/schedules/rot-1" });
    const editor = editorOf(view);
    await settle(editor);
    await goTo(view, "/schedules/rot-2");
    expect(draftOf(editor)).toMatchObject({ target_id: "AA0000000001", album_id: "album-abstrakt", interval_minutes: 240 });
    saveButton(editor).click();
    await settle(editor);
    expect(upserts(sent).map((s) => s.payload.rotation)).toMatchObject([{ id: "rot-2", target_id: "AA0000000001", album_id: "album-abstrakt", interval_minutes: 240 }]);
  });

  it("offers a blank draft for a new schedule instead of a copy of the open one", async () => {
    const { view } = await mount("default", { path: "/schedules/rot-1" });
    const editor = editorOf(view);
    await settle(editor);
    await goTo(view, "/schedules/new");
    expect(draftOf(editor).rules).toEqual([]);
    expect(draftOf(editor).interval_minutes).not.toBe(120);
    expect((editor as unknown as { rotation: Rotation | null }).rotation).toBeNull();
  });

  it("keeps the draft while the same schedule updates in the store", async () => {
    const { view, store } = await mount("default", { path: "/schedules/rot-1" });
    const editor = editorOf(view);
    await settle(editor);
    q(editor, "af-field")!.dispatchEvent(new CustomEvent("af-input", { detail: "Tagsüber" }));
    await settle(editor);
    await store.actions.setRotationEnabled("rot-1", false);
    await settle(editor);
    expect(draftOf(editor).name).toBe("Tagsüber");
  });

  it("does not close the sheet of the second row when the save of the first one resolves", async () => {
    let release = (): void => undefined;
    const until = new Promise<void>((resolve) => (release = resolve));
    const { view, navigated } = await mount("default", { path: "/schedules/rot-1", hold: { type: "artframe_studio/rotation/upsert", until } });
    const editor = editorOf(view);
    await settle(editor);
    saveButton(editor).click();
    await settle(editor);
    await goTo(view, "/schedules/rot-2");
    release();
    await settle(editor);
    expect(navigated).toEqual([]);
    expect(draftOf(editor).album_id).toBe("album-abstrakt");
  });
});

describe("schedule rows", () => {
  it("a reader without admin rights sees each row's state once: the time or Pausiert, no second label", async () => {
    const { view } = await mount("schedulesCoverageNonAdmin");
    const rows = qa(view, ".row");
    expect(rows).toHaveLength(2);
    const paused = rows.find((r) => r.classList.contains("off"))!;
    // the columns beside the summary: the next change column says Pausiert, nothing beside it repeats it
    expect([...paused.children].filter((c) => c.textContent!.trim() === "Pausiert")).toHaveLength(1);
    expect(rows.some((r) => [...r.children].some((c) => c.textContent!.trim() === "Aktiv"))).toBe(false);
    expect(qa(view, "af-switch")).toHaveLength(0);
    expect(qa(view, ".row af-menu")).toHaveLength(0);
  });

  it("switches a schedule off and on through its switch", async () => {
    const { view, store, sent } = await mount("default");
    const sw = qa(view, ".row af-switch")[0]!;
    sw.dispatchEvent(new CustomEvent("af-change", { detail: false }));
    await settle(view);
    expect(sent.at(-1)).toMatchObject({ type: "artframe_studio/rotation/enable", payload: { rotation_id: "rot-1", enabled: false } });
    expect(store.state.rotations.find((r) => r.id === "rot-1")!.enabled).toBe(false);
  });

  it("duplicates a schedule as a new one with the same settings", async () => {
    const { view, store } = await mount("default");
    q(view, ".row af-menu")!.dispatchEvent(new CustomEvent("af-select", { detail: { id: "duplicate" } }));
    await settle(view);
    expect(store.state.rotations).toHaveLength(3);
    const copy = store.state.rotations.at(-1)!;
    const { id: _a, ...a } = store.state.rotations[0]!;
    const { id: _b, ...b } = copy;
    expect(b).toEqual(a);
    expect(toastTexts(store)).toContain("Diashow dupliziert");
  });

  it("deletes a schedule, and Rückgängig brings it back", async () => {
    const { view, store } = await mount("default");
    q(view, ".row af-menu")!.dispatchEvent(new CustomEvent("af-select", { detail: { id: "delete" } }));
    await settle(view);
    expect(store.state.rotations.map((r) => r.id)).toEqual(["rot-2"]);
    const toast = store.state.toasts.find((t) => t.text === "Diashow gelöscht")!;
    toast.action!.run();
    await settle(view);
    expect(store.state.rotations).toHaveLength(2);
    expect(store.state.rotations.at(-1)).toMatchObject({ target_id: "place-wohnzimmer", album_id: "album-natur", interval_minutes: 120 });
  });

  it("a failed delete keeps the row and says so", async () => {
    const { view, store } = await mount("default", { fail: ["artframe_studio/rotation/delete"] });
    q(view, ".row af-menu")!.dispatchEvent(new CustomEvent("af-select", { detail: { id: "delete" } }));
    await settle(view);
    expect(store.state.rotations).toHaveLength(2);
    expect(toastTexts(store)).toContain("Die Diashow konnte nicht gelöscht werden. Die Antwort hat zu lange gedauert. Versuch es noch einmal.");
  });
});

describe("sleep section", () => {
  it("offers the night without a figure when it would skip nothing", async () => {
    const { view, store } = await mount("default");
    expect(suggestNight(store.state.frames, store.state.rotations, store.state.places)).toBeNull();
    const sleep = sleepOf(view);
    expect(q(sleep, ".suggest")).toBeNull();
    expect(qa(sleep, "af-empty af-button").map((b) => [b.textContent!.trim(), b.getAttribute("variant")])).toEqual([
      ["Nachtruhe anlegen", "secondary"],
      ["Andere Zeit wählen", "quiet"],
      ["Abwesend", "quiet"],
    ]);
    expect(qa(sleep, ".more"), "the alternatives sit in the action group, not alone below it").toHaveLength(0);
  });

  it("names the figure when the night would skip changes", async () => {
    const { view } = await mount("schedulesCoverageShared");
    expect(q(sleepOf(view), ".suggest")!.textContent).toMatch(/würde bei deinen Diashows \d+ von \d+ geplanten Wechseln pro Woche auslassen/);
  });

  it("a failed wake says the frames stayed asleep, never that copying failed", async () => {
    const { view, store } = await mount("sleepautomation", { fail: ["artframe_studio/sleep/wake"] });
    q(sleepOf(view), ".banner af-button")!.click();
    await settle(view);
    expect(toastTexts(store)).toEqual(["Die Rahmen konnten nicht aufgeweckt werden."]);
  });

  it("a failed end of away says so in words about away", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 11, 10, 12) }); // the away banner goes with its return date
    onTestFinished(() => void vi.useRealTimers());
    const { view, store } = await mount("sleepaway", { fail: ["artframe_studio/sleep/away"] });
    q(sleepOf(view), ".banner af-button")!.click();
    await settle(view);
    expect(toastTexts(store)).toEqual(["Die Abwesenheit konnte nicht beendet werden."]);
  });

  it("a failed switch of a sleep time names the sleep time, not a schedule", async () => {
    const { view, store } = await mount("sleepnacht", { fail: ["artframe_studio/sleep/plan_enable"] });
    const row = q(sleepOf(view), "af-sleep-plan-row")!;
    row.dispatchEvent(new CustomEvent("af-toggle", { detail: false }));
    await settle(view);
    expect(toastTexts(store)).toEqual(["Die Ruhezeit konnte nicht umgeschaltet werden."]);
  });

  it("a failed away keeps the sheet open with the reason instead of failing silently", async () => {
    const { view, store } = await mount("sleepnacht", { fail: ["artframe_studio/sleep/away"] });
    const sleep = sleepOf(view);
    const awayRow = qa(sleep, ".row af-button").find((b) => b.textContent!.trim() === "Einschalten")!;
    awayRow.click();
    await settle(view);
    const sheet = q<LitElement>(sleep, "af-sleep-away")!;
    await settle(sheet);
    const on = qa(sheet, "[slot=footer] af-button").at(-1)!;
    on.click();
    await settle(sheet);
    expect(q(sheet, ".error")!.textContent).toBe("Die Abwesenheit konnte nicht eingeschaltet werden.");
    expect((sheet as unknown as { open: boolean }).open).toBe(true);
    expect(store.state.sleep.holds).toEqual([]);
  });
});

describe("adopting the suggestion", () => {
  const UPSERT = "artframe_studio/rotation/upsert";
  const PLAN = "artframe_studio/sleep/plan_upsert";
  const adoptButton = (view: Element): HTMLElement => qa(view, ".sug-actions af-button")[0]!;

  it("some frames fail: the others keep their schedule and the night, the toast names the failed frames and retries only them", async () => {
    let refuse = "";
    const { view, store, sent } = await mount("schedNone", { failWhen: (type, payload) => type === UPSERT && payload.rotation.target_id === refuse });
    const online = store.state.frames.filter((f) => f.status?.online !== false).map((f) => f.info.device_id);
    refuse = online[1]!;
    sent.length = 0;
    adoptButton(view).click();
    await settle(view);
    expect(store.state.rotations.map((r) => r.target_id)).toEqual(online.filter((id) => id !== refuse));
    expect(store.state.sleep.plans).toHaveLength(1);
    const toast = store.state.toasts.at(-1)!;
    expect(toast).toMatchObject({ tone: "red", text: `Für ${store.frameName(refuse)} konnte keine Diashow gespeichert werden.` });
    expect(toast.action!.label).toBe("Erneut versuchen");
    refuse = "";
    sent.length = 0;
    toast.action!.run();
    await settle(view);
    expect(sent.map((c) => c.type)).toEqual([UPSERT]);
    expect(sent[0]!.payload.rotation.target_id).toBe(online[1]);
    expect(store.state.rotations.map((r) => r.target_id).sort()).toEqual([...online].sort());
    expect(store.state.sleep.plans).toHaveLength(1);
    expect(toastTexts(store).at(-1)).toBe("Diashow angelegt");
  });

  it("every frame fails: nothing is stored, the night waits and the suggestion stays", async () => {
    const { view, store, sent } = await mount("schedNone", { fail: [UPSERT] });
    sent.length = 0;
    adoptButton(view).click();
    await settle(view);
    expect(sent.some((c) => c.type === PLAN)).toBe(false);
    expect(store.state.rotations).toHaveLength(0);
    expect(store.state.sleep.plans).toHaveLength(0);
    expect(q(view, "af-schedule-suggestion")).not.toBeNull();
    expect(toastTexts(store).at(-1)).toBe("Der Vorschlag konnte nicht übernommen werden.");
  });

  it("only the night fails: the schedules stand and the retry stores only the night", async () => {
    let refuse = true;
    const { view, store, sent } = await mount("schedNone", { failWhen: (type) => type === PLAN && refuse });
    adoptButton(view).click();
    await settle(view);
    const toast = store.state.toasts.at(-1)!;
    expect(toast.text).toBe("Die Ruhezeit konnte nicht gespeichert werden.");
    expect(store.state.rotations.length).toBeGreaterThan(0);
    refuse = false;
    sent.length = 0;
    toast.action!.run();
    await settle(view);
    expect(sent.map((c) => c.type)).toEqual([PLAN]);
    expect(store.state.sleep.plans).toHaveLength(1);
  });

  it("after adopting, the sleep figures follow the new schedules and the night (lab mock like the backend)", async () => {
    const { view, store } = await mount("schedNone");
    adoptButton(view).click();
    await settle(view);
    const online = store.state.frames.filter((f) => f.status?.online !== false).map((f) => f.info.device_id);
    const plan = store.state.sleep.plans[0]!;
    for (const id of online) {
      // every 3 hours from midnight is 8 changes a day; the night from 22:00 to 7:00 leaves 7, 10, 13, 16 and 19
      expect(store.state.sleep.frames.find((f) => f.device_id === id)).toMatchObject({ planned_7d_without_sleep: 56, planned_7d: 35, skipped_7d: 21, plan_ids: [plan.id], dead_rotation_ids: [] });
    }
    expect(deepText(sleepOf(view))).toContain(`Die Ruhezeiten lassen ${21 * online.length} von ${56 * online.length} geplanten Wechseln pro Woche aus.`);
  });
});

describe("suggestion album line", () => {
  it("a sentence about the album reads in the body role, the menu row in the UI role", async () => {
    const { view } = await mount("schedNoAlbums");
    const line = q(view, ".sug-album")!;
    expect(line.tagName).toBe("P");
    const css = ((view.constructor as typeof LitElement).elementStyles ?? []).map((x) => (x as { cssText: string }).cssText).join("\n");
    expect(css).toMatch(/p\.sug-album \{[^}]*font: var\(--af-type-body\)/);
  });
});

describe("section empty state", () => {
  it("lets actions that do not fit move under the sentence instead of running past the edge", () => {
    const css = AfEmpty.styles.map((s) => String(s)).join("\n");
    const group = /:host\(\[tier="section"\]\) \.group \{([^}]*)\}/.exec(css)![1]!;
    expect(group).toContain("flex-wrap: wrap");
    const actions = /:host\(\[tier="section"\]\) \.actions \{([^}]*)\}/.exec(css)![1]!;
    expect(actions).not.toContain("flex: none");
    expect(actions).toContain("min-width: 0");
  });
});
