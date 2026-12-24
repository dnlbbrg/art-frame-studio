// @vitest-environment happy-dom
// A day form of "Passend" that was typed into is part of the editor around it: its Save writes it, leaving asks, and
// neither another row nor another mode drops it.
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../src/i18n";
import type { AfOwnDays } from "../src/views/fitting/own-days";
import "../src/views/fitting/fitting-block";
import { editor as scheduleEditor } from "./support/editor-direct";
import { button, fire, mount, rig as dayRig, sent, text } from "./support/fitting-rig";
import { editor, mode, rig, save, text as words, upserts, type Rig } from "./support/shows-rig";

beforeAll(() => setLanguage("de"));
afterEach(() => document.body.replaceChildren());

const days = async (root: ShadowRoot): Promise<{ el: AfOwnDays; form: ShadowRoot }> =>
  vi.waitFor(() => {
    const el = root.querySelector("af-fitting-block")?.shadowRoot?.querySelector<AfOwnDays>("af-own-days");
    expect(el?.shadowRoot?.querySelector("fieldset")).toBeTruthy();
    return { el: el!, form: el!.shadowRoot! };
  });

/** Opens "Tag hinzufügen" and types into it; without a day it stays unfinished. */
async function startDay(el: AfOwnDays, form: ShadowRoot, album: string, day = "3"): Promise<void> {
  button(form, ".add").click();
  await el.updateComplete;
  fire(form.querySelector(".name"), "af-input", "Idas Geburtstag");
  if (day) fire(form.querySelector(".day"), "af-input", day);
  fire(form.querySelector(".album"), "af-change", album);
  await el.updateComplete;
}

async function fitting(r: Rig) {
  const ed = await editor(r);
  mode(ed.root, "fitting");
  await ed.el.updateComplete;
  const own = await days(ed.root);
  return { ...ed, own, album: r.store.state.albums[0]!.id };
}

const setDays = (r: Rig): unknown[] => r.calls.filter((c) => c.type === "artframe_studio/insights/set_days");
const asks = (root: ShadowRoot): boolean => root.querySelector<HTMLElement & { open: boolean }>("af-confirm")!.open;

describe("the frame's sheet with a started day", () => {
  it("Save writes the day before it says saved", async () => {
    const r = await rig("sourceOwnAlbums");
    const s = await fitting(r);
    await startDay(s.own.el, s.own.form, s.album);
    save(s.root).click();
    await vi.waitFor(() => expect(upserts(r)).toHaveLength(1));
    expect(setDays(r)).toHaveLength(1);
    expect(r.store.state.insights.days.map((d) => d.name)).toContain("Idas Geburtstag");
  });

  it("Save stays when the day is unfinished, and says so", async () => {
    const r = await rig("sourceOwnAlbums");
    const s = await fitting(r);
    const closed = vi.fn();
    s.el.addEventListener("af-close", closed);
    await startDay(s.own.el, s.own.form, s.album, "");
    save(s.root).click();
    await vi.waitFor(() => expect(words(s.root.querySelector(".footer .err"))).toContain("noch nicht gespeichert"));
    expect(upserts(r)).toHaveLength(0);
    expect(closed).not.toHaveBeenCalled();
    expect(r.store.state.toasts).toEqual([]);
  });

  it("a complete day that cannot be written points to its own button", async () => {
    const r = await rig("sourceOwnAlbums");
    const s = await fitting(r);
    await startDay(s.own.el, s.own.form, s.album);
    const write = vi.spyOn(r.store.actions, "setOwnDays").mockRejectedValue(new Error("Keine Verbindung"));
    save(s.root).click();
    await vi.waitFor(() => expect(words(s.root.querySelector(".footer .err"))).toContain("mit „Tag speichern“"));
    expect(words(s.root.querySelector(".footer .err"))).not.toContain("Vervollständige");
    expect(upserts(r)).toHaveLength(0);
    write.mockRestore();
  });

  it("a complete day deleted elsewhere points to its own button too", async () => {
    const r = await rig("sourceOwnAlbums");
    const album = r.store.state.albums[0]!.id;
    await r.store.actions.setOwnDays([{ id: "day-a", name: "Jahrestag", day: 3, month: 5, year: null, album_id: album }]);
    const s = await fitting(r);
    fire(s.own.form.querySelector('af-list-item[data-id="day-a"]'), "af-activate");
    await s.own.el.updateComplete;
    fire(s.own.form.querySelector(".name"), "af-input", "Neuer Name");
    await r.store.actions.setOwnDays([]);
    await s.own.el.updateComplete;
    save(s.root).click();
    await vi.waitFor(() => expect(words(s.root.querySelector(".footer .err"))).toContain("mit „Tag speichern“"));
    expect(upserts(r)).toHaveLength(0);
  });

  it("Cancel asks, and keeping keeps the day", async () => {
    const r = await rig("sourceOwnAlbums");
    const s = await fitting(r);
    // the mode itself is a change: a stored "Passend" leaves only the day
    save(s.root).click();
    await vi.waitFor(() => expect(upserts(r)).toHaveLength(1));
    s.el.open = false;
    await s.el.updateComplete;
    s.el.open = true;
    await s.el.updateComplete;
    const own = await days(s.root);
    expect(own.form.querySelector(".form")).toBeNull();
    await startDay(own.el, own.form, s.album);
    [...s.root.querySelectorAll<HTMLElement>(".footer .actions af-button")].find((b) => words(b) === "Abbrechen")!.click();
    await s.el.updateComplete;
    expect(asks(s.root)).toBe(true);
    expect(s.root.querySelector("af-confirm")!.getAttribute("text")).toBe("Der angefangene Tag wird nicht gespeichert.");
    fire(s.root.querySelector("af-confirm"), "af-cancel");
    await s.el.updateComplete;
    expect(own.form.querySelector(".form")).toBeTruthy();
  });

  it("another mode and back keeps the day", async () => {
    const r = await rig("sourceOwnAlbums");
    const s = await fitting(r);
    await startDay(s.own.el, s.own.form, s.album);
    mode(s.root, "shuffle");
    await s.el.updateComplete;
    expect(s.root.querySelector("af-fitting-block")).toBeNull();
    expect(s.el.isDirty()).toBe(true);
    mode(s.root, "fitting");
    await s.el.updateComplete;
    const back = await days(s.root);
    await vi.waitFor(() => expect(back.form.querySelector<HTMLElement & { value: string }>(".name")?.value).toBe("Idas Geburtstag"));
  });
});

const ENDS: [string, (form: ShadowRoot) => void][] = [
  [
    "Tag speichern",
    (form) => {
      fire(form.querySelector(".day"), "af-input", "3");
      button(form, ".save").click();
    },
  ],
  ["the form's Abbrechen", (form) => button(form, ".cancel").click()],
];

describe.each(ENDS)("the footer's line about a started day, ended with %s", (_, end) => {
  it("goes in the frame's sheet", async () => {
    const r = await rig("sourceOwnAlbums");
    const s = await fitting(r);
    await startDay(s.own.el, s.own.form, s.album, "");
    save(s.root).click();
    await vi.waitFor(() => expect(words(s.root.querySelector(".footer .err"))).toContain("noch nicht gespeichert"));
    end(s.own.form);
    await vi.waitFor(() => expect(s.root.querySelector(".footer .err")).toBeNull());
  });

  it("goes in the slideshow editor", async () => {
    const day = await dayRig("fittingOff");
    const { el, data } = await scheduleEditor();
    day.host.append(el);
    (el as unknown as { patch(c: object): void }).patch({ mode: "rotate", order: "fitting", album_id: data.bootstrap.albums[0]!.id });
    await el.updateComplete;
    const own = await days(el.shadowRoot!);
    await startDay(own.el, own.form, day.store.state.albums[0]!.id, "");
    el.shadowRoot!.querySelector<HTMLElement>("af-button[variant=primary]")!.click();
    await vi.waitFor(() => expect(text(el.shadowRoot!.querySelector(".footer .err"))).toContain("noch nicht gespeichert"));
    end(own.form);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(".footer .err")).toBeNull());
  });
});

describe("the slideshow editor with a started day", () => {
  it("Save writes the day first, and stays while it is unfinished", async () => {
    const day = await dayRig("fittingOff");
    const { el, saved, data } = await scheduleEditor();
    // the block gets its store from the panel around the editor
    day.host.append(el);
    (el as unknown as { patch(c: object): void }).patch({ mode: "rotate", order: "fitting", album_id: data.bootstrap.albums[0]!.id });
    await el.updateComplete;
    const own = await days(el.shadowRoot!);
    await startDay(own.el, own.form, day.store.state.albums[0]!.id, "");
    const primary = (el as LitElement).shadowRoot!.querySelector<HTMLElement>("af-button[variant=primary]")!;
    primary.click();
    await vi.waitFor(() => expect(text(el.shadowRoot!.querySelector(".footer .err"))).toContain("noch nicht gespeichert"));
    expect(saved).toHaveLength(0);
    fire(own.form.querySelector(".day"), "af-input", "3");
    await own.el.updateComplete;
    primary.click();
    await vi.waitFor(() => expect(saved).toHaveLength(1));
    expect(sent(day, "insights/set_days")).toHaveLength(1);
  });
});

describe("af-own-days and other rows", () => {
  it("another row saves what was typed, or stays when it is unfinished", async () => {
    const r = await dayRig("fitting");
    const { el, root } = await mount<AfOwnDays>(r, "af-own-days");
    await startDay(el, root, r.store.state.albums[0]!.id, "");
    fire(root.querySelector("af-list-item"), "af-activate");
    await el.updateComplete;
    await el.updateComplete;
    expect(root.querySelector<HTMLElement & { value: string }>(".name")!.value).toBe("Idas Geburtstag");
    fire(root.querySelector(".day"), "af-input", "3");
    await el.updateComplete;
    fire(root.querySelector("af-list-item"), "af-activate");
    await vi.waitFor(() => expect(r.store.state.insights.days.map((d) => d.name)).toContain("Idas Geburtstag"));
    // the other row's form opens after the write and takes the focus
    await vi.waitFor(() => expect(root.activeElement?.matches("af-field.name")).toBe(true));
    expect(root.querySelector<HTMLElement & { value: string }>(".name")!.value).not.toBe("Idas Geburtstag");
  });

  it("a day deleted elsewhere keeps its form and says so; only its own button creates it again", async () => {
    const r = await dayRig("fitting");
    const { el, root } = await mount<AfOwnDays>(r, "af-own-days");
    const day = r.store.state.insights.days[0]!;
    fire(root.querySelector(`af-list-item[data-id="${day.id}"]`), "af-activate");
    await el.updateComplete;
    fire(root.querySelector(".name"), "af-input", "Neuer Name");
    await r.store.actions.setOwnDays(r.store.state.insights.days.filter((d) => d.id !== day.id));
    await el.updateComplete;
    expect(text(root.querySelector(".form [role=alert]"))).toContain("woanders gelöscht");
    expect(await el.commit()).toBe(false);
    button(root, ".save").click();
    await vi.waitFor(() => expect(r.store.state.insights.days.find((d) => d.id === day.id)?.name).toBe("Neuer Name"));
  });

  it("writes only what was typed into a day that changed elsewhere", async () => {
    const r = await dayRig("fitting");
    const { el, root } = await mount<AfOwnDays>(r, "af-own-days");
    const day = r.store.state.insights.days[0]!;
    fire(root.querySelector(`af-list-item[data-id="${day.id}"]`), "af-activate");
    await el.updateComplete;
    fire(root.querySelector(".name"), "af-input", "Neuer Name");
    await r.store.actions.setOwnDays(r.store.state.insights.days.map((d) => (d.id === day.id ? { ...d, day: 28 } : d)));
    button(root, ".save").click();
    await vi.waitFor(() => expect(r.store.state.insights.days.find((d) => d.id === day.id)).toMatchObject({ name: "Neuer Name", day: 28 }));
  });
});
