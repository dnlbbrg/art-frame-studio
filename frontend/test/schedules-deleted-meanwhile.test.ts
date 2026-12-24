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
  async function page() {
    const m = await mount("default");
    const first = m.store.state.rotations[0]!;
    const gone = m.store.state.albums[0]!.id;
    const kept = m.store.state.albums[1]!.id;
    const rule: TimeRule = { ...newRule("2026-12-10", []), album_id: gone };
    await m.store.actions.upsertRotation({ ...first, source: "albums", album_id: gone, album_ids: [gone, kept], rules: [rule], outside: "source" });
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

  it("are left out when the frame's sheet puts a slideshow back", async () => {
    const m = await page();
    const before = m.store.state.rotations[0]!;
    await m.store.actions.deleteAlbum(m.gone);
    await m.store.actions.restoreRotations([before]);
    expect(upserts(m.sent).at(-1)).toMatchObject({ ...clean(m.kept), id: before.id });
  });

  it("brings a deleted slideshow back without them, also one deleted after the slideshow", async () => {
    const m = await page();
    await m.menu("delete");
    await m.store.actions.deleteAlbum(m.gone);
    m.store.state.toasts.find((x) => x.action)!.action!.run();
    await settleView(m.view);
    expect(upserts(m.sent).at(-1)).toMatchObject(clean(m.kept));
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
