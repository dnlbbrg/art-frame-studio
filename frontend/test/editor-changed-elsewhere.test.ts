// @vitest-environment happy-dom
// Both slideshow editors while the record changes elsewhere: a save writes only what the person changed, and a
// slideshow deleted or switched off meanwhile is said in words without losing the draft.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../src/i18n";
import type { AfShowsEditor } from "../src/views/frames/shows-editor";
import { chooseOften, editorOf, mount, q, qa, settle } from "./support/schedules-editor-mount";
import { editor, mode, patchRotation, rig, save, text, upserts, type Rig } from "./support/shows-rig";
import { times, window } from "./support/rules";

beforeAll(() => setLanguage("de", "24"));
afterEach(() => document.body.replaceChildren());

type Stored = { id: string; enabled?: boolean; name?: string; interval_minutes: number };

const drop = (r: Rig, id: string): void => {
  r.store.state = { ...r.store.state, rotations: r.store.state.rotations.filter((x) => x.id !== id) };
};
const change = async (r: Rig, el: AfShowsEditor, patch: object): Promise<void> => {
  patchRotation(r, "own-1", patch);
  el.requestUpdate();
  await el.updateComplete;
};

describe("the frame's sheet while its slideshow changes elsewhere", () => {
  it("writes only what was changed; a slideshow switched off meanwhile stays off and is said", async () => {
    const r = await rig("sourceOwnAlbums");
    const { el, root } = await editor(r);
    mode(root, "static");
    await change(r, el, { enabled: false, interval_minutes: 720 });
    expect(root.querySelector(".footer af-notice")!.getAttribute("text")).toContain("Sie bleibt aus");
    save(root).click();
    await vi.waitFor(() => expect(upserts(r)).toHaveLength(1));
    expect(upserts(r)[0]).toMatchObject({ id: "own-1", mode: "static", enabled: false, interval_minutes: 720 });
  });

  it("a slideshow deleted elsewhere is said, keeps the draft and is only created again by that name", async () => {
    const r = await rig("sourceOwnAlbums");
    const { el, root } = await editor(r);
    mode(root, "static");
    drop(r, "own-1");
    el.requestUpdate();
    await el.updateComplete;
    expect(root.querySelector(".footer af-notice")!.getAttribute("text")).toContain("woanders gelöscht");
    expect(text(save(root))).toBe("Neu anlegen");
    expect(el.isDirty()).toBe(true);
    expect(upserts(r)).toHaveLength(0);
  });

  it("saves although a time's album was deleted elsewhere", async () => {
    const r = await rig("sourceOwnAlbums");
    const [gone, kept] = [r.store.state.albums[1]!.id, r.store.state.albums[0]!.id];
    const rules = times(window([0], "08:00", "10:00")).rules!.map((x) => ({ ...x, album_id: gone }));
    patchRotation(r, "own-1", { rules, outside: "source", album_id: kept, album_ids: [kept] });
    const { el, root } = await editor(r);
    r.store.state = { ...r.store.state, albums: r.store.state.albums.filter((a) => a.id !== gone) };
    el.requestUpdate();
    await el.updateComplete;
    save(root).click();
    await vi.waitFor(() => expect(upserts(r)).toHaveLength(1));
    expect(upserts(r)[0]).toMatchObject({ outside: "hold", rules: [expect.objectContaining({ album_id: "" })] });
  });

  it("the upload link asks first while the sheet stays open", async () => {
    const r = await rig("sourceOwnAlbums");
    r.store.state = { ...r.store.state, albums: [], rotations: [] };
    const { el, root } = await editor(r);
    mode(root, "shuffle");
    await el.updateComplete;
    const left = vi.fn();
    el.addEventListener("af-navigate", left);
    root.querySelector<HTMLElement>(".albums-empty af-button")!.click();
    await el.updateComplete;
    // nothing reaches the page before the answer: it would close the sheet under the question
    expect(left).not.toHaveBeenCalled();
    expect(root.querySelector<HTMLElement & { open: boolean }>("af-confirm")!.open).toBe(true);
  });
});

describe("the slideshow editor while its slideshow changes elsewhere", () => {
  const open = async () => {
    const m = await mount("default", { path: "/schedules/rot-1" });
    const el = editorOf(m.view);
    await settle(el);
    return { ...m, el };
  };
  const primary = (el: Element): HTMLElement => qa<HTMLElement>(el, "af-button[variant=primary]")[0]!;
  const written = (sent: { type: string; payload: { rotation: unknown } }[]): Stored[] => sent.filter((c) => c.type === "artframe_studio/rotation/upsert").map((c) => c.payload.rotation as Stored);
  const nameIt = (el: Element, name: string): void => void q(el, "af-field")!.dispatchEvent(new CustomEvent("af-input", { detail: name }));

  it("writes only what was changed; a slideshow switched off meanwhile stays off and is said", async () => {
    const s = await open();
    nameIt(s.el, "Abends");
    await s.store.actions.setRotationEnabled("rot-1", false);
    await s.store.actions.upsertRotation({ ...s.store.state.rotations.find((x) => x.id === "rot-1")!, interval_minutes: 720 });
    await settle(s.view);
    await settle(s.el);
    expect(q(s.el, ".footer af-notice")!.getAttribute("text")).toContain("Sie bleibt aus");
    s.sent.length = 0;
    primary(s.el).click();
    await settle(s.el);
    expect(written(s.sent)[0]).toMatchObject({ id: "rot-1", name: "Abends", enabled: false, interval_minutes: 720 });
  });

  it("what the person changed wins over the change elsewhere", async () => {
    const s = await open();
    await chooseOften(s.el, 60);
    await s.store.actions.upsertRotation({ ...s.store.state.rotations.find((x) => x.id === "rot-1")!, interval_minutes: 720 });
    await settle(s.view);
    await settle(s.el);
    s.sent.length = 0;
    primary(s.el).click();
    await settle(s.el);
    expect(written(s.sent)[0]).toMatchObject({ interval_minutes: 60 });
  });

  it("deleted elsewhere: the sheet stays with what was typed, says so and creates it again when asked", async () => {
    const s = await open();
    nameIt(s.el, "Abends");
    await s.store.actions.deleteRotation("rot-1");
    await settle(s.view);
    await settle(s.el);
    expect((s.el as unknown as { open: boolean }).open).toBe(true);
    expect(q(s.el, ".footer af-notice")!.getAttribute("text")).toContain("woanders gelöscht");
    expect(text(primary(s.el))).toBe("Neu anlegen");
    s.sent.length = 0;
    primary(s.el).click();
    await settle(s.el);
    expect(written(s.sent)[0]).toMatchObject({ id: "rot-1", name: "Abends" });
  });
});
