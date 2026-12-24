// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "../src/i18n";
import type { Rotation } from "../src/api/contract";
import { LIBRARY_SOURCE } from "../src/views/schedules/editor-source";
import { editor } from "./support/editor-direct";
import { draftOf } from "./support/schedules-editor-rules";
import { q, settle } from "./support/schedules-components";

beforeAll(() => setLanguage("de", "24"));
afterEach(() => {
  document.body.innerHTML = "";
});

const trigger = (el: Element): string => q(el, ".albumbtn")!.textContent!.replace(/\s+/g, " ").trim();
const menu = (el: Element) => q<HTMLElement & { items: { id: string; label: string; checked?: boolean }[] }>(el, "fieldset > af-menu")!;

async function pick(el: Awaited<ReturnType<typeof editor>>["el"], id: string): Promise<void> {
  menu(el).dispatchEvent(new CustomEvent("af-select", { detail: { id } }));
  await settle(el);
}

describe("schedule editor, where the pictures come from", () => {
  it("names the whole library, and an album picked instead is kept with its source", async () => {
    const { el, data } = await editor();
    const host = el as typeof el & { open: boolean; rotation: Rotation | null };
    host.open = false;
    await settle(el);
    host.rotation = { ...data.bootstrap.rotations[0]!, source: "library", album_id: "", album_ids: [] };
    host.open = true;
    await settle(el);
    await settle(el);
    expect(trigger(el)).toContain("Ganze Bibliothek");
    expect(
      menu(el)
        .items.filter((i) => i.checked)
        .map((i) => i.id),
    ).toEqual([LIBRARY_SOURCE]);
    const album = data.bootstrap.albums[0]!;
    await pick(el, album.id);
    expect(trigger(el)).toContain(album.name);
    expect(draftOf(el)).toMatchObject({ source: "albums", album_id: album.id, album_ids: [album.id] });
    await pick(el, LIBRARY_SOURCE);
    expect(draftOf(el)).toMatchObject({ source: "library", album_id: "", album_ids: [] });
  });
});
