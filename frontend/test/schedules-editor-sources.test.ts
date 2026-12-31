// @vitest-environment happy-dom
// The slideshow editor and list row on what the frame page can store: off, several albums, the library, the frame's own pictures.
import { html, render } from "lit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Rotation } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import { editorServices } from "../src/views/schedules/editor-deps";
import { FRAME_SOURCE } from "../src/views/schedules/editor-source";
import { NO_NAMES } from "../src/views/frames/shows-when";
import { renderRotationRow, type RowContext } from "../src/views/schedules/schedules-row";
import { slideshowSentence } from "../src/views/schedules/slideshow-sentence";
import { editor, NOW } from "./support/editor-direct";
import { draftOf } from "./support/schedules-editor-rules";
import { lineOf, q, settle } from "./support/schedules-components";
import { rig } from "./support/shows-rig";

beforeAll(() => setLanguage("de", "24"));
afterEach(() => {
  document.body.innerHTML = "";
});

type Menu = HTMLElement & { items: { id: string; checked?: boolean }[] };
const menu = (el: Element) => q<Menu>(el, "fieldset > af-menu")!;
const checked = (el: Element) =>
  menu(el)
    .items.filter((i) => i.checked)
    .map((i) => i.id);

/** The editor opened on the stored slideshow of a frame-sheet fixture, changed by `over`. */
async function opened(name: "sourceStatic" | "sourceOwnAlbums" | "sourceLibrary" | "sourceFrameGen2", over: Partial<Rotation> = {}) {
  const { store } = await rig(name);
  const rotation = { ...store.state.rotations.find((r) => r.id === "own-1")!, ...over };
  const got = await editor({ name, rotation });
  return { ...got, rotation };
}

async function pick(el: Awaited<ReturnType<typeof editor>>["el"], id: string): Promise<void> {
  menu(el).dispatchEvent(new CustomEvent("af-select", { detail: { id } }));
  await settle(el);
}

/** The list row of a stored slideshow. */
async function row(name: string, over: Partial<Rotation> = {}): Promise<HTMLElement> {
  const { store } = await rig(name);
  const ctx: RowContext = {
    store,
    now: new Date(NOW),
    names: NO_NAMES,
    selected: "",
    busy: () => false,
    changing: () => false,
    failed: () => false,
    cover: () => html``,
    notices: () => [html`<p class="waiting"></p>`],
    notice: () => html``,
    go: () => undefined,
    select: () => undefined,
    toggle: () => undefined,
    menu: () => undefined,
  };
  const host = document.createElement("div");
  render(renderRotationRow(ctx, { ...store.state.rotations.find((r) => r.id === "own-1")!, ...over }), host);
  return host;
}

describe("a slideshow that is off", () => {
  it("says so in the editor, offers to start it and nothing that would have no effect", async () => {
    const { el } = await opened("sourceStatic");
    expect(lineOf(el, ".sentence")).toContain("Keine Diashow");
    expect(q(el, "af-schedule-often")).toBeNull();
    expect(q(el, "af-schedule-when")).toBeNull();
    q<HTMLElement>(el, "af-button.start")!.click();
    await settle(el);
    expect(draftOf(el)).toMatchObject({ mode: "rotate", enabled: true });
    expect(lineOf(el, ".sentence")).toContain("Wechselt");
    expect(q(el, "af-schedule-often")).toBeTruthy();
  });

  it("reads Aus in its row, with nothing to switch", async () => {
    const host = await row("sourceStatic", { enabled: true });
    expect(host.querySelector(".run")!.textContent).toBe("Aus");
    expect(host.querySelector("af-switch")).toBeNull();
    expect(host.querySelector(".waiting")).toBeNull();
  });
});

describe("several albums", () => {
  it("are all named and checked, and picking a checked one keeps the others", async () => {
    const { el, rotation, data } = await opened("sourceOwnAlbums");
    const names = rotation.album_ids.map((id) => data.bootstrap.albums.find((a) => a.id === id)!.name);
    expect(names.length).toBe(2);
    for (const name of names) expect(q(el, ".albumbtn")!.textContent).toContain(name);
    expect(checked(el).sort()).toEqual([...rotation.album_ids].sort());
    await pick(el, rotation.album_ids[0]!);
    expect(draftOf(el).album_ids).toEqual(rotation.album_ids);
  });
});

describe("the library and the frame's own pictures", () => {
  it("title the row and are never a missing album", async () => {
    expect((await row("sourceLibrary", { name: "" })).querySelector("b")!.textContent).toBe("Ganze Bibliothek");
    const host = await row("sourceFrameGen2", { name: "" });
    expect(host.querySelector("b")!.textContent).toBe("Bilder auf dem Rahmen");
    expect(host.querySelector(".cover af-icon")!.getAttribute("name")).toBe("frames");
  });

  it("are named where the sleep times speak of the slideshow", async () => {
    const { store } = await rig("sourceLibrary");
    expect(editorServices(store, null).names!.rotation("own-1")).toBe("Ganze Bibliothek");
  });

  it("name the frame source in the picker, which can be picked again after an album", async () => {
    const { el, data } = await opened("sourceFrameGen2");
    expect(q(el, ".albumbtn")!.textContent).toContain("Bilder auf dem Rahmen");
    await pick(el, data.bootstrap.albums[0]!.id);
    await pick(el, FRAME_SOURCE);
    expect(draftOf(el)).toMatchObject({ source: "frame", album_ids: [], order: "sequential" });
  });

  it("save no album of a time rule once the frame's own pictures are picked", async () => {
    const rules: Rotation["rules"] = [
      {
        id: "r1",
        repeat: "weekly",
        every: 1,
        weekdays: [2],
        month_day: null,
        month_week: null,
        month_weekday: null,
        start_date: "2026-12-09",
        end_date: null,
        start: "14:00",
        end: "18:00",
        end_day: 0,
        skip: [],
        add: [],
        album_id: "a1",
      },
    ];
    const { el, saved } = await opened("sourceFrameGen2", { source: "albums", album_id: "a1", album_ids: ["a1"], rules });
    await pick(el, FRAME_SOURCE);
    await (el as unknown as { save(): Promise<void> }).save();
    expect(saved).toMatchObject([{ source: "frame", outside: "hold", rules: [{ album_id: "" }] }]);
  });

  it("leave the frame's pictures behind when the target becomes a wall", async () => {
    const { el, data } = await opened("sourceFrameGen2");
    const place = data.bootstrap.places[0]!;
    const radio = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".picks af-list-item")].find((i) => i.textContent!.includes(place.name))!;
    radio.dispatchEvent(new CustomEvent("af-activate"));
    await settle(el);
    expect(draftOf(el)).toMatchObject({ target_type: "place", source: "albums", album_id: data.bootstrap.albums[0]!.id });
  });
});

describe("an interval that cannot be saved", () => {
  it("is not said as a rhythm", () => {
    const ctx = { today: "2026-12-10", source: "dem Album Natur", albumsOf: () => "", names: NO_NAMES };
    for (const interval_minutes of [0, 5, 20000]) {
      expect(slideshowSentence({ interval_minutes, order: "shuffle", source: "albums", rules: [], outside: "hold" }, ctx)).toBe(
        "Wechselt im gewählten Abstand zu einem zufälligen Bild aus dem Album Natur.",
      );
    }
  });
});
