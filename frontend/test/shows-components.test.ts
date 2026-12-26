// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Rotation } from "../src/api/contract";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import type { Transport } from "../src/data/transport";
import { setLanguage } from "../src/i18n";
import type { AfFrameShows } from "../src/views/frames/frame-shows";
import type { AfShowsEditor } from "../src/views/frames/shows-editor";
import "../src/views/frames/frame-shows";
import "../src/views/frames/shows-editor";

const SOFA = "AA0000000003";

interface Rig {
  store: Store;
  host: HTMLElement;
  calls: { type: string; payload: Record<string, unknown> }[];
}

async function rig(fixture: string, preview?: () => Promise<unknown>): Promise<Rig> {
  const mock = createMockTransport({ delayScale: 0, fixture });
  const calls: Rig["calls"] = [];
  const transport: Transport = {
    call: (async (type: string, payload: Record<string, unknown>) => {
      calls.push({ type, payload });
      if (preview && type === "artframe_studio/rotation/preview_usage") return preview();
      return mock.call(type as never, payload as never);
    }) as Transport["call"],
    subscribe: (h) => mock.subscribe(h),
    upload: (f, o) => mock.upload(f, o),
    uploadBackground: (f, n, o) => mock.uploadBackground(f, n, o),
  };
  const store = new Store();
  await store.start(transport);
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  document.body.append(host);
  return { store, host, calls };
}

async function section(r: Rig): Promise<{ el: AfFrameShows; root: ShadowRoot }> {
  const el = document.createElement("af-frame-shows") as AfFrameShows;
  el.deviceId = SOFA;
  el.basePath = "/artframe";
  r.host.append(el);
  await vi.waitFor(() => expect(el.shadowRoot?.querySelector(".sentence")).toBeTruthy());
  return { el, root: el.shadowRoot! };
}

async function editor(r: Rig): Promise<{ el: AfShowsEditor; root: ShadowRoot }> {
  const el = document.createElement("af-shows-editor") as AfShowsEditor;
  el.deviceId = SOFA;
  el.basePath = "/artframe";
  r.host.append(el);
  el.open = true;
  await el.updateComplete;
  await vi.waitFor(() => expect(el.shadowRoot?.querySelector(".live")).toBeTruthy());
  return { el, root: el.shadowRoot! };
}

const text = (e: Node | null | undefined): string => (e?.textContent ?? "").replace(/\s+/g, " ").trim();
const mode = (root: ShadowRoot, id: string): void => {
  root.querySelector("af-segmented.mode")!.dispatchEvent(new CustomEvent("af-change", { detail: id, bubbles: true, composed: true }));
};
const save = (root: ShadowRoot): HTMLElement => root.querySelector<HTMLElement>("af-button[variant=primary]")!;
const upserts = (r: Rig): Record<string, unknown>[] => r.calls.filter((c) => c.type === "artframe_studio/rotation/upsert").map((c) => c.payload.rotation as Record<string, unknown>);
const rotationsOf = (r: Rig): Rotation[] => r.store.state.rotations.filter((x) => x.target_id === SOFA);

beforeAll(() => setLanguage("de"));
afterEach(() => {
  document.body.replaceChildren();
});

describe("af-frame-shows", () => {
  it("tells the own setting in one sentence with its origin, and opens the editor from the row", async () => {
    const r = await rig("sourceOwnAlbums");
    const { el, root } = await section(r);
    expect(text(root.querySelector(".sentence"))).toBe("Wechselt alle 3 Stunden zum nächsten Bild aus den Alben „Natur“ und „Abstrakt“.");
    expect(text(root)).toContain("Eigene Einstellung statt der Wand Wohnzimmer");
    const opened = vi.fn();
    el.addEventListener("af-edit", opened);
    root.querySelector<HTMLElement>("af-list-item")!.click();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("a non-admin reads the row and has no way to change it", async () => {
    const { root } = await section(await rig("sourceNonAdmin"));
    expect(root.querySelector(".sentence")).toBeTruthy();
    expect(root.querySelector("af-button[variant=link]")).toBeNull();
    expect(root.querySelector("af-list-item")!.hasAttribute("static")).toBe(true);
  });

  it("the head button invites to set a Diashow up until one runs", async () => {
    const r = await rig("sourceOwnAlbums");
    const { root } = await section(r);
    const head = (): string => text(root.querySelector(".sec-head af-button"));
    expect(head()).toBe("Ändern");
    r.store.state = { ...r.store.state, rotations: [] };
    await vi.waitFor(() => expect(head()).toBe("Diashow einrichten"));
  });

  it("the vendor's slideshow is named once", async () => {
    const { root } = await section(await rig("sourceSlideshow"));
    expect(root.querySelector('af-notice[tone="warning"]')!.getAttribute("text")).toContain("Diashow des Rahmens");
  });
});

describe("af-shows-editor", () => {
  const metaSk = (root: ShadowRoot): number => [...root.querySelectorAll("af-list-item[radio] af-skeleton-gate")].filter((g) => g.shadowRoot?.querySelector(".skeleton")).length;

  it("interval rows show a skeleton only while the preview is in flight", async () => {
    const r = await rig("sourceOwnAlbums", () => new Promise(() => {}));
    const { root } = await editor(r);
    await vi.waitFor(() => expect(metaSk(root)).toBeGreaterThan(0));
  });

  it("interval rows show their figures once the preview arrived, without a skeleton", async () => {
    const { root } = await editor(await rig("sourceOwnAlbums"));
    await vi.waitFor(() => expect(text(root.querySelector('af-list-item[radio][data-key="180"]'))).toContain("Bilder am Tag"));
    expect(metaSk(root)).toBe(0);
  });

  it("interval rows end the skeleton when the preview fails or has no estimate", async () => {
    const { root } = await editor(await rig("sourceOwnAlbums", () => Promise.reject(new Error("no forecast"))));
    await vi.waitFor(() => expect(root.querySelector("af-list-item[radio]")).toBeTruthy());
    await new Promise((res) => setTimeout(res, 400));
    expect(metaSk(root)).toBe(0);
  });

  it("opens on the own setting: its albums are ticked and its interval is chosen", async () => {
    const { root } = await editor(await rig("sourceOwnAlbums"));
    expect(text(root.querySelector(".live"))).toContain("„Natur“ und „Abstrakt“");
    const ticked = [...root.querySelectorAll("af-list-item[checkable]")].filter((i) => (i as HTMLElement & { checked: boolean }).checked);
    expect(ticked).toHaveLength(2);
    expect(root.querySelectorAll("af-list-item[checkable][rule]")).toHaveLength(0);
    expect(root.querySelector('af-list-item[radio][selected][data-key="180"]')).toBeTruthy();
  });

  it("Statisch needs no album and saves a setting that never runs", async () => {
    const r = await rig("sourceOwnAlbums");
    const { root } = await editor(r);
    mode(root, "static");
    await vi.waitFor(() => expect(root.querySelector(".group af-list-item[static]")).toBeTruthy());
    save(root).click();
    await vi.waitFor(() => expect(upserts(r)).toHaveLength(1));
    expect(upserts(r)[0]).toMatchObject({ mode: "static", target_type: "frame", target_id: SOFA, replaces_place: true });
    await vi.waitFor(() => expect(rotationsOf(r).map((x) => x.mode)).toEqual(["static"]));
  });

  it("a frame that follows its wall gets its own setting, and the wall stays", async () => {
    const r = await rig("sourceWall");
    const { root } = await editor(r);
    expect(root.querySelector("af-notice")!.getAttribute("text")).toContain("Wohnzimmer");
    save(root).click();
    await vi.waitFor(() => expect(upserts(r)).toHaveLength(1));
    expect(upserts(r)[0]).toMatchObject({ target_type: "frame", replaces_place: true });
    await vi.waitFor(() => expect(r.store.state.rotations.find((x) => x.id === "rot-1")).toBeTruthy());
  });

  it("the frame's own pictures can only step in order: shuffle is off and a shuffled draft switches over", async () => {
    const r = await rig("sourceOwnOverWall");
    const { root, el } = await editor(r);
    const source = [...root.querySelectorAll('.group[role="radiogroup"] > af-list-item[radio]')][2] as HTMLElement;
    source.dispatchEvent(new CustomEvent("af-activate", { bubbles: true, composed: true }));
    await el.updateComplete;
    const cards = root.querySelector("af-segmented.mode") as HTMLElement & { options: { id: string; disabled?: boolean }[]; value: string };
    expect(cards.options.find((o) => o.id === "shuffle")?.disabled).toBe(true);
    expect(cards.value).toBe("sequential");
    expect(root.querySelector('[role="status"]')).toBeTruthy();
  });

  it("without a ticked album Speichern says why it is off", async () => {
    const { root, el } = await editor(await rig("sourceOwnOverWall"));
    [...root.querySelectorAll("af-list-item[checkable]")]
      .find((i) => (i as HTMLElement & { checked: boolean }).checked)!
      .dispatchEvent(new CustomEvent("af-toggle", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(save(root).getAttribute("disabled-reason")).toBe("Wähle mindestens ein Album.");
  });

  it("closing a changed draft asks first; a clean one closes at once", async () => {
    const r = await rig("sourceOwnAlbums");
    const { root, el } = await editor(r);
    const closed = vi.fn();
    el.addEventListener("af-close", closed);
    const cancel = [...root.querySelectorAll("af-button")].find((b) => text(b) === "Abbrechen")!;
    cancel.click();
    expect(closed).toHaveBeenCalledTimes(1);
    mode(root, "static");
    await el.updateComplete;
    cancel.click();
    await el.updateComplete;
    expect(closed).toHaveBeenCalledTimes(1);
    expect(root.querySelector("af-confirm")!.hasAttribute("open")).toBe(true);
  });

  it("old schedules are replaced by one: the others are deleted and Rückgängig brings them back", async () => {
    const r = await rig("sourceSeveral");
    const { root } = await editor(r);
    save(root).click();
    await vi.waitFor(() => expect(r.calls.filter((c) => c.type === "artframe_studio/rotation/delete")).toHaveLength(1));
    await vi.waitFor(() => expect(rotationsOf(r)).toHaveLength(1));
    expect(r.store.state.toasts.at(-1)?.action?.label).toBe("Rückgängig");
  });

  it("the 3 hour sentence and the pictures a day agree", async () => {
    const { root } = await section(await rig("sourceOwnAlbums"));
    expect(text(root)).toContain("alle 3 Stunden");
    expect(text(root)).toContain("Etwa 8 Bilder");
    expect(text(root)).not.toContain("Seltener");
  });

  it("the mode picker is one compact row with a single chosen option and one line that explains it", async () => {
    const { root } = await editor(await rig("sourceOwnAlbums"));
    const seg = root.querySelector("af-segmented.mode") as HTMLElement & { variant: string; value: string };
    expect(seg.variant).toBe("segmented");
    expect(seg.value).toBe("sequential");
    expect(text(seg.nextElementSibling)).toBe("In der Reihenfolge der Quelle, danach von vorn.");
  });

  it("the budget sits with the settings, and the own setting's deletion says what it does", async () => {
    const { root } = await editor(await rig("sourceOwnOverWall"));
    const form = root.querySelector(".form")!;
    expect(form.querySelector("af-budget-meter")).toBeTruthy();
    expect(root.querySelector("[slot=footer] af-budget-meter")).toBeNull();
    const back = form.querySelector(".back")!;
    expect(text(back)).toContain("Löscht die eigene Einstellung");
    expect(back.querySelector("af-button")!.getAttribute("variant")).toBe("destructive-quiet");
  });

  it("saving over old schedules deletes them first, so the budget check sees only the final state", async () => {
    const r = await rig("sourceSeveral");
    const { root } = await editor(r);
    save(root).click();
    await vi.waitFor(() => expect(upserts(r)).toHaveLength(1));
    const order = r.calls.map((c) => c.type).filter((t) => t.endsWith("rotation/delete") || t.endsWith("rotation/upsert"));
    expect(order).toEqual(["artframe_studio/rotation/delete", "artframe_studio/rotation/upsert"]);
  });

  it("a refused save puts the deleted schedules back", async () => {
    const r = await rig("sourceSeveral");
    const before = rotationsOf(r)
      .map((x) => x.id)
      .sort();
    const real = r.store.actions.upsertRotation;
    let refuse = true;
    r.store.actions.upsertRotation = (async (d: never) => {
      if (refuse) {
        refuse = false;
        throw new Error("budget_exceeded");
      }
      return real(d);
    }) as never;
    const first = before[0]!;
    await expect(r.store.actions.saveFrameShows(SOFA, { ...rotationsOf(r)[0]!, id: first } as never, before.slice(1))).rejects.toThrow("budget_exceeded");
    expect(
      rotationsOf(r)
        .map((x) => x.id)
        .sort(),
    ).toEqual(before);
  });

  it("'Wieder wie die Wand' removes the own setting", async () => {
    const r = await rig("sourceOwnOverWall");
    const { root } = await editor(r);
    [...root.querySelectorAll("af-button")].find((b) => text(b).startsWith("Wieder wie die Wand"))!.click();
    await vi.waitFor(() => expect(rotationsOf(r)).toEqual([]));
  });

  it("the undo of 'Wieder wie die Wand' brings the own setting back though its albums were deleted", async () => {
    const r = await rig("sourceOwnOverWall");
    const own = rotationsOf(r)[0]!;
    const { root } = await editor(r);
    [...root.querySelectorAll("af-button")].find((b) => text(b).startsWith("Wieder wie die Wand"))!.click();
    await vi.waitFor(() => expect(r.store.state.toasts.some((x) => x.action)).toBe(true));
    for (const album of r.store.state.albums) await r.store.actions.deleteAlbum(album.id);
    r.store.state.toasts.find((x) => x.action)!.action!.run();
    await vi.waitFor(() => expect(rotationsOf(r)).toHaveLength(1));
    expect(rotationsOf(r)[0]).toMatchObject({ id: own.id, album_ids: own.album_ids, enabled: own.enabled });
    const page = await section(r);
    expect(page.root.innerHTML).toContain("Die gewählten Alben gibt es nicht mehr. Es wechselt nichts, bis du eine neue Quelle wählst.");
  });
});

describe("af-shows-editor without albums", () => {
  it("the empty state follows the source choice as its own block, spaced by tokens", async () => {
    const r = await rig("sourceOwnAlbums");
    const { root, el } = await editor(r);
    for (const item of root.querySelectorAll("af-list-item[checkable]")) {
      if ((item as HTMLElement & { checked: boolean }).checked) item.dispatchEvent(new CustomEvent("af-toggle", { bubbles: true, composed: true }));
    }
    r.store.state = { ...r.store.state, albums: [] };
    await el.updateComplete;
    const group = root.querySelector('.group[role="radiogroup"]')!;
    expect(group.querySelector(".albums-empty")).toBeNull();
    const box = root.querySelector(".albums-empty")!;
    expect(box.previousElementSibling).toBe(group);
    const empty = box.querySelector("af-empty[tier=section]")!;
    expect(empty.getAttribute("headline")).toBe("Noch kein Album.");
    expect(empty.querySelector("af-button")).toBeTruthy();
    const css = (el.constructor as unknown as { elementStyles: { cssText: string }[] }).elementStyles.map((s) => s.cssText).join("");
    const rule = /\.albums-empty \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toContain("var(--af-space-4)");
    expect(rule).not.toMatch(/\d+px|#[0-9a-f]{3,6}/i);
  });
});

describe("af-shows-editor source picker", () => {
  const sourceRows = (root: ShadowRoot): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('.group[role="radiogroup"][aria-label="Quelle"] > af-list-item[radio]')];
  const albumRows = (root: ShadowRoot): (HTMLElement & { checked: boolean })[] => [...root.querySelectorAll<HTMLElement & { checked: boolean }>("fieldset.albums af-list-item[checkable]")];
  const press = (row: HTMLElement): void => (row.shadowRoot!.querySelector("button") as HTMLButtonElement).click();

  it("is one radiogroup of sources, with a check on the chosen one and the albums outside of it", async () => {
    const { root } = await editor(await rig("sourceOwnAlbums"));
    const rows = sourceRows(root);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.map((r) => r.shadowRoot!.querySelector("button")!.getAttribute("role"))).toEqual(rows.map(() => "radio"));
    const chosen = rows.filter((r) => r.hasAttribute("selected"));
    expect(chosen).toHaveLength(1);
    expect(chosen[0]!.querySelector('af-icon[slot="trailing"][name="check"]')).toBeTruthy();
    expect(rows.filter((r) => !r.hasAttribute("selected")).every((r) => !r.querySelector('af-icon[name="check"]'))).toBe(true);
    expect(root.querySelector('.group[role="radiogroup"] af-list-item[checkable]')).toBeNull();
  });

  it("lists the albums as checkboxes under a labelled group, only while Alben is the source", async () => {
    const { root, el } = await editor(await rig("sourceOwnAlbums"));
    const fieldset = root.querySelector("fieldset.albums")!;
    expect(text(fieldset.querySelector("legend"))).toBe("Alben wählen, mehrere möglich");
    const rows = albumRows(root);
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const row of rows) expect(row.shadowRoot!.querySelector("button")!.getAttribute("role")).toBe("checkbox");
    for (const row of rows) expect(row.shadowRoot!.querySelector(".check")).toBeTruthy();
    expect(rows.filter((x) => x.checked)).toHaveLength(2);
    press(sourceRows(root)[1]!);
    await el.updateComplete;
    expect(root.querySelector("fieldset.albums")).toBeNull();
    press(sourceRows(root)[0]!);
    await el.updateComplete;
    expect(root.querySelector("fieldset.albums")).toBeTruthy();
  });

  it("asks for an album only while Alben is the chosen source", async () => {
    const { root, el } = await editor(await rig("sourceOwnAlbums"));
    for (const row of albumRows(root).filter((x) => x.checked)) press(row);
    await el.updateComplete;
    const meta = (): string => text(sourceRows(root)[0]!.querySelector('[slot="meta"]'));
    expect(meta()).toBe("Wähle mindestens ein Album.");
    press(sourceRows(root)[1]!);
    await el.updateComplete;
    expect(meta()).toBe("Ein oder mehrere deiner Alben");
  });

  it("ticks and unticks albums independently", async () => {
    const { root, el } = await editor(await rig("sourceOwnAlbums"));
    const before = albumRows(root);
    const off = before.find((x) => !x.checked)!;
    const on = before.find((x) => x.checked)!;
    press(off);
    await el.updateComplete;
    expect(albumRows(root).filter((x) => x.checked)).toHaveLength(3);
    press(on);
    await el.updateComplete;
    const after = albumRows(root);
    expect(after.filter((x) => x.checked)).toHaveLength(2);
    expect(after.filter((x) => x.checked).every((x) => x !== on)).toBe(true);
  });
});
