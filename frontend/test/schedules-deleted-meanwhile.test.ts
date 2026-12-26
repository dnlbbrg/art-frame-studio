// @vitest-environment happy-dom
// What a slideshow points at is deleted while it is still shown: its albums (duplicate, Rückgängig, the times of the
// editor) and its wall or frame (Save waits for a new target instead of sending one the backend refuses).
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Rotation, TimeRule } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import { newRule } from "../src/views/schedules/rule-draft";
import { editor } from "./support/editor-direct";
import { settle } from "./support/schedules-components";
import { mount, q, qa, settle as settleView } from "./support/schedules-editor-mount";

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterEach(() => {
  vi.useRealTimers();
  setLanguage("de", "24");
  document.body.innerHTML = "";
});

type Sent = Awaited<ReturnType<typeof mount>>["sent"];
const upserts = (sent: Sent): Rotation[] => sent.filter((s) => s.type === "artframe_studio/rotation/upsert").map((s) => s.payload.rotation);

const saveButton = (el: LitElement): HTMLElement & { disabled: boolean; disabledReason: string } => qa(el, ".actions af-button").at(-1) as HTMLElement & { disabled: boolean; disabledReason: string };

describe("albums deleted after a slideshow was stored", () => {
  async function page(lang: "de" | "en" = "de") {
    const m = await mount("default", { lang });
    const first = m.store.state.rotations[0]!;
    const gone = m.store.state.albums[0]!.id;
    const kept = m.store.state.albums[1]!.id;
    const rule: TimeRule = { ...newRule("2026-12-10", []), album_id: gone };
    await m.store.actions.upsertRotation({ ...first, name: "Abend", source: "albums", album_id: gone, album_ids: [gone, kept], rules: [rule], outside: "source" });
    await settleView(m.view);
    const menu = async (id: string): Promise<void> => {
      q(m.view, `[data-id="${first.id}"] af-menu`)!.dispatchEvent(new CustomEvent("af-select", { detail: { id } }));
      await settleView(m.view);
    };
    return { ...m, gone, kept, menu };
  }
  const clean = (kept: string) => ({ album_id: kept, album_ids: [kept], outside: "hold", rules: [{ album_id: "" }] });

  it("duplicates without them", async () => {
    const m = await page();
    await m.store.actions.deleteAlbum(m.gone);
    await m.menu("duplicate");
    expect(upserts(m.sent).at(-1)).toMatchObject(clean(m.kept));
  });

  const NOTICE = { de: "Das Album dieser Diashow wurde gelöscht. Wähle ein anderes, dann läuft sie weiter.", en: "This slideshow's album was deleted. Choose another one and it runs again." };
  const noticesOf = (view: Element, id: string): string[] => qa(view, `[data-id="${id}"] af-notice`).map((n) => n.getAttribute("text") ?? "");

  // the same end whether the slideshow was there while its albums were deleted or came back by an undo
  it.each([
    ["one of two", 1, "de"],
    ["all", 2, "de"],
    ["all", 2, "en"],
  ] as const)("an undo ends where a slideshow that was never deleted does (%s, %s, %s)", async (_, count, lang) => {
    const stayed = await page(lang);
    const undone = await page(lang);
    const id = stayed.store.state.rotations[0]!.id;
    await undone.menu("delete");
    for (const m of [stayed, undone]) {
      for (const album of [m.gone, m.kept].slice(0, count)) await m.store.actions.deleteAlbum(album);
    }
    undone.store.state.toasts.find((x) => x.action)!.action!.run();
    await settleView(undone.view);
    await settleView(stayed.view);
    const find = (m: typeof stayed): Rotation => m.store.state.rotations.find((r) => r.id === id)!;
    expect(find(undone)).toEqual(find(stayed));
    expect(find(undone)).toMatchObject({ album_ids: [undone.gone, undone.kept], outside: "hold", rules: [{ album_id: "" }] });
    // it asks for an album only once none is left
    expect(noticesOf(undone.view, id)).toEqual(noticesOf(stayed.view, id));
    expect(noticesOf(undone.view, id).includes(NOTICE[lang])).toBe(count === 2);
    expect(undone.store.state.toasts.some((x) => x.tone === "red")).toBe(false);
  });

  it("puts back what a refused save of the frame's sheet replaced, also without any album left", async () => {
    const m = await page();
    const before = m.store.state.rotations[0]!;
    for (const album of [m.gone, m.kept]) await m.store.actions.deleteAlbum(album);
    const draft = { ...before, id: undefined, source: "albums" as const, album_id: "", album_ids: [], rules: [], outside: "hold" as const };
    const device = m.store.state.frames[0]!.info.device_id;
    await expect(m.store.actions.saveFrameShows(device, draft, [before.id])).rejects.toMatchObject({ translation: { key: "source_needs_album" } });
    expect(m.store.state.rotations.find((r) => r.id === before.id)).toMatchObject({ name: before.name, album_ids: [m.gone, m.kept] });
  });

  it("refuses a plain save that names a deleted album, like the backend", async () => {
    const m = await page();
    const stored = m.store.state.rotations[0]!;
    await m.store.actions.deleteAlbum(m.gone);
    await expect(m.store.actions.upsertRotation(stored)).rejects.toMatchObject({ translation: { key: "unknown_album" } });
    await expect(m.store.actions.upsertRotation({ ...stored, album_ids: [m.kept], rules: [{ ...stored.rules[0]!, album_id: m.gone }] })).rejects.toMatchObject({
      translation: { key: "unknown_album" },
    });
    await expect(m.store.actions.upsertRotation({ ...stored, album_id: "", album_ids: [] })).rejects.toMatchObject({ translation: { key: "source_needs_album" } });
  });
});

describe("slideshow editor, the album of a time rule deleted meanwhile", () => {
  it("shows and saves what stays outside the times", async () => {
    const { el: probe, data } = await editor();
    probe.remove();
    const gone = data.bootstrap.albums[0]!.id;
    const rule: TimeRule = { ...newRule("2026-12-10", []), album_id: gone };
    const stored: Rotation = { ...data.bootstrap.rotations[0]!, source: "library", album_id: "", album_ids: [], rules: [rule], outside: "source" };
    const { el, saved } = await editor({ rotation: stored });
    const when = q<LitElement>(el, "af-schedule-when")!;
    const row = (key: string): boolean => q(when, `af-list-item[data-key="${key}"]`)!.hasAttribute("selected");
    expect([row("hold"), row("source")]).toEqual([false, true]);

    el.albums = el.albums.filter((a) => a.id !== gone);
    await settle(el);
    await settle(when);
    expect([row("hold"), row("source")]).toEqual([true, false]);
    saveButton(el).click();
    await settle(el);
    expect(saved.at(-1)).toMatchObject({ outside: "hold", rules: [{ album_id: "" }] });
  });
});

describe("slideshow editor, its wall or frame deleted meanwhile", () => {
  const CHOOSE = "Wähle einen Rahmen oder eine Wand.";

  it.each([
    ["place", "rotate"],
    ["frame", "rotate"],
    ["frame", "static"],
  ] as const)("holds Save until a new target is picked (%s, %s)", async (type, mode) => {
    const { el: probe, data } = await editor();
    probe.remove();
    const id = type === "place" ? data.bootstrap.places[0]!.id : data.bootstrap.frames[0]!.info.device_id;
    const { el, saved } = await editor({ rotation: { ...data.bootstrap.rotations[0]!, target_type: type, target_id: id, mode } });
    expect(saveButton(el).disabled).toBe(false);

    el.gone = true;
    if (type === "place") el.places = el.places.filter((p) => p.id !== id);
    else el.frames = el.frames.filter((f) => f.info.device_id !== id);
    await settle(el);
    expect(saveButton(el).disabled).toBe(true);
    expect(saveButton(el).disabledReason).toBe(CHOOSE);
    saveButton(el).click();
    await settle(el);
    expect(saved).toHaveLength(0);
  });
});
