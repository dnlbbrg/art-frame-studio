// @vitest-environment happy-dom
// A frame has one slideshow of its own. A copy needs another frame, and what saving replaces is said before.
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Rotation } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import { parseRoute } from "../src/nav";
import type { EditorDeps } from "../src/views/schedules/editor-deps";
import { decidesAlone, replacedBy } from "../src/views/schedules/own-slideshow";
import { blankRotation } from "../src/views/schedules/logic";
import { wired } from "./support/rules";
import { editorOf, mount, q, qa, settle, toastTexts } from "./support/schedules-editor-mount";

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterEach(() => {
  setLanguage("de", "24");
  document.body.innerHTML = "";
});

const LEFT = "AA0000000001";
const RIGHT = "AA0000000002";
const UPSERT = "artframe_studio/rotation/upsert";

async function page(opts: { lang?: "de" | "en"; path?: string } = {}) {
  const m = await mount("default", opts);
  const { name: _n, id: _i, ...wall } = m.store.state.rotations[0]!;
  const own = await m.store.actions.upsertRotation({ ...wall, name: "Abendlicht", interval_minutes: 240, target_type: "frame", target_id: LEFT, replaces_place: true });
  await settle(m.view);
  m.sent.length = 0;
  const view = m.view as LitElement & { route?: unknown; leaveGuard: (href: string) => Promise<boolean> | null };
  /** The shell's part: the address asked for becomes the route. */
  const follow = async (): Promise<string> => {
    const href = m.navigated.at(-1)!;
    view.route = parseRoute(href.slice(href.indexOf("/schedules")));
    await settle(view);
    await settle(editorOf(view));
    return href;
  };
  const duplicate = async (id: string): Promise<void> => {
    q(view, `[data-id="${id}"] af-menu`)!.dispatchEvent(new CustomEvent("af-select", { detail: { id: "duplicate" } }));
    await settle(view);
  };
  const upserts = (): Rotation[] => m.sent.filter((s) => s.type === UPSERT).map((s) => s.payload.rotation);
  return { ...m, view, own, follow, duplicate, upserts };
}

const draftOf = (view: Element): Rotation => (editorOf(view) as unknown as { draft: Rotation }).draft;
const saveButton = (view: Element) => qa(editorOf(view), ".actions af-button").at(-1) as HTMLElement & { disabled: boolean; disabledReason: string; action: () => Promise<unknown> };
const line = (view: Element): string => q(editorOf(view), ".helper.shared")?.textContent ?? "";
const frames = (view: Element): HTMLElement[] => qa(editorOf(view), ".picks af-list-item");
async function pickFrame(view: LitElement, name: string): Promise<void> {
  frames(view)
    .find((f) => !f.querySelector("[slot=meta]") && f.textContent!.includes(name))!
    .dispatchEvent(new CustomEvent("af-activate"));
  await settle(editorOf(view));
}

describe("duplicating the own slideshow of a frame (#16)", () => {
  it("opens the copy in the editor and leaves the original alone", async () => {
    const m = await page();
    const before = m.store.state.rotations;
    await m.duplicate(m.own.id);
    await m.follow();
    expect(m.upserts()).toEqual([]);
    expect(m.store.state.rotations).toEqual(before);
    expect(toastTexts(m.store)).not.toContain("Diashow dupliziert");
    expect(draftOf(m.view)).toMatchObject({ name: "Abendlicht", interval_minutes: 240, target_type: "frame", target_id: "" });
    expect(frames(m.view).some((f) => (f as HTMLElement & { selected: boolean }).selected)).toBe(false);
    expect([saveButton(m.view).disabled, saveButton(m.view).disabledReason]).toEqual([true, "Wähle einen Rahmen oder eine Wand."]);
  });

  it("saves the copy for the chosen frame beside the original", async () => {
    const m = await page();
    await m.duplicate(m.own.id);
    await m.follow();
    await pickFrame(m.view, m.store.frameName(RIGHT));
    expect(line(m.view)).toBe("");
    await saveButton(m.view).action();
    await settle(m.view);
    const mine = m.store.state.rotations.filter((r) => r.name === "Abendlicht");
    expect(mine.map((r) => [r.target_id, r.replaces_place])).toEqual([
      [LEFT, true],
      [RIGHT, true],
    ]);
    expect(new Set(mine.map((r) => r.id)).size).toBe(2);
    expect(toastTexts(m.store)).toContain("Diashow angelegt");
  });

  it("keeps the open copy with its changes when the original is deleted meanwhile", async () => {
    const m = await page();
    await m.duplicate(m.own.id);
    await m.follow();
    q(editorOf(m.view), "af-field")!.dispatchEvent(new CustomEvent("af-input", { detail: "Morgenlicht" }));
    await m.store.actions.deleteRotation(m.own.id);
    await settle(m.view);
    expect(draftOf(m.view)).toMatchObject({ name: "Morgenlicht", interval_minutes: 240, target_id: "" });
    expect((editorOf(m.view) as unknown as { isDirty: () => boolean }).isDirty()).toBe(true);
    // the same address asked for again later finds no original: an empty one
    m.view.route = parseRoute("/schedules");
    await settle(m.view);
    m.view.route = parseRoute(`/schedules/new?copy=${m.own.id}`);
    await settle(m.view);
    expect(draftOf(m.view).name ?? "").toBe("");
  });

  it("saves the copy on the original's own frame although the original goes before the answer comes", async () => {
    const m = await page();
    await m.duplicate(m.own.id);
    await m.follow();
    await pickFrame(m.view, m.store.frameName(LEFT));
    expect(line(m.view)).toBe("Büro links hat schon die Diashow „Abendlicht“. Speichern ersetzt sie.");
    const editor = editorOf(m.view) as unknown as { deps: EditorDeps };
    const save = editor.deps.save;
    editor.deps = {
      ...editor.deps,
      save: async (draft) => {
        const saved = await save(draft);
        await settle(m.view); // the live event is drawn first
        return saved;
      },
    };
    await saveButton(m.view).action();
    await settle(m.view);
    expect(m.store.state.rotations.filter((r) => r.name === "Abendlicht").map((r) => r.target_id)).toEqual([LEFT]);
    expect(m.store.state.rotations.map((r) => r.id)).not.toContain(m.own.id);
    expect(toastTexts(m.store)).toContain("Diashow angelegt");
  });

  it("asks for no preview of what fits before the copy has a frame", async () => {
    const m = await page();
    const { name: _n, ...own } = m.own;
    await m.store.actions.upsertRotation({ ...own, order: "fitting" });
    await m.duplicate(m.own.id);
    m.sent.length = 0;
    await m.follow();
    const asked = () => m.sent.filter((s) => s.type === "artframe_studio/rotation/preview_fitting").length;
    await new Promise((r) => setTimeout(r, 700));
    expect(asked()).toBe(0);
    await pickFrame(m.view, m.store.frameName(RIGHT));
    await new Promise((r) => setTimeout(r, 700));
    expect(asked()).toBeGreaterThan(0);
  });

  it("begins the copy although an empty editor is open beside the list, after asking about changes there", async () => {
    const m = await page({ path: "/schedules/new" });
    const editor = editorOf(m.view);
    q(editor, "af-field")!.dispatchEvent(new CustomEvent("af-input", { detail: "Entwurf" }));
    await settle(editor);
    await m.duplicate(m.own.id);
    const href = m.navigated.at(-1)!;
    expect(m.view.leaveGuard(href)).not.toBeNull();
    await m.follow();
    expect(draftOf(m.view).name).toBe("Abendlicht");
    // its own address is no leaving
    q(editor, "af-field")!.dispatchEvent(new CustomEvent("af-input", { detail: "Andere" }));
    await settle(editor);
    expect(m.view.leaveGuard(href)).toBeNull();
  });

  it("copies a wall's slideshow at once, as before", async () => {
    const m = await page();
    const count = m.store.state.rotations.length;
    await m.duplicate("rot-1");
    expect(m.navigated).toEqual([]);
    expect(m.store.state.rotations).toHaveLength(count + 1);
    expect(toastTexts(m.store)).toContain("Diashow dupliziert");
  });
});

describe("what saving replaces is said before", () => {
  it.each([
    ["de", "Büro links hat schon die Diashow „Abendlicht“. Speichern ersetzt sie."],
    ["en", "Büro links already has the slideshow “Abendlicht”. Saving replaces it."],
  ] as const)("names the slideshow of the chosen frame (%s)", async (lang, text) => {
    const m = await page({ lang, path: "/schedules/new" });
    await pickFrame(m.view, m.store.frameName(LEFT));
    expect(line(m.view)).toBe(text);
    await saveButton(m.view).action();
    await settle(m.view);
    expect(m.store.state.rotations.filter((r) => r.target_id === LEFT).map((r) => r.id)).not.toContain(m.own.id);
  });

  it.each([
    ["a slideshow whose album is gone is still one that goes", "rotate", "Büro links hat schon die Diashow „Album fehlt“. Speichern ersetzt sie."],
    ["the setting that the picture stays is none", "static", ""],
  ] as const)("%s", async (_what, mode, text) => {
    const m = await page({ path: "/schedules/new" });
    const { name: _n, ...own } = m.own;
    await m.store.actions.upsertRotation({ ...own, mode, album_id: "", album_ids: ["deleted"], source: "albums" }, true);
    await settle(m.view);
    await pickFrame(m.view, m.store.frameName(LEFT));
    expect(line(m.view)).toBe(text);
  });

  it("says nothing while the own slideshow itself is edited", async () => {
    const m = await page();
    m.view.route = parseRoute(`/schedules/${m.own.id}`);
    await settle(m.view);
    await settle(editorOf(m.view));
    expect(line(m.view)).toBe("");
  });

  it("knows which slideshows decide alone and which ones go", () => {
    const at = (id: string, patch: Partial<Rotation> = {}): Rotation => wired({ ...blankRotation("x", { type: "frame", id: "A" }), id, ...patch });
    const others = [at("a"), at("b", { enabled: false }), at("other", { target_id: "B" }), at("wall", { target_type: "place", target_id: "A" })];
    const legacy = at("a");
    expect(decidesAlone(legacy, null)).toBe(true);
    expect(decidesAlone(legacy, legacy)).toBe(false);
    expect(decidesAlone({ ...legacy, replaces_place: true }, legacy)).toBe(true);
    // moved to a frame from a wall or another frame: the same as a new one there
    expect(decidesAlone(legacy, others[3]!)).toBe(true);
    expect(decidesAlone(legacy, others[2]!)).toBe(true);
    expect(decidesAlone(others[3]!, null)).toBe(false);
    expect(replacedBy(legacy, others, null).map((r) => r.id)).toEqual(["a", "b"]);
    expect(replacedBy({ ...legacy, replaces_place: true }, others, legacy).map((r) => r.id)).toEqual(["b"]);
    expect(replacedBy(legacy, others, legacy)).toEqual([]);
    expect(replacedBy(others[3]!, others, null)).toEqual([]);
  });
});
