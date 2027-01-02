// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { FrameAlbum, FrameEntry } from "../src/api/contract";
import { setLanguage, t } from "../src/i18n";
import type { AfFrameAlbum } from "../src/views/frames/frame-album";
import type { AfFrameDetail } from "../src/views/frames/frame-detail";
import "../src/views/frames/frame-album";
import { DELETE, detail, rig, type Rig } from "./frames-rig";

type Entry = FrameAlbum["entries"][number];
type Item = { id: string; label: string; disabled?: boolean; hint?: string; destructive?: boolean };

beforeAll(() => setLanguage("de"));

const can = (f: FrameEntry): boolean => f.info.capabilities.delete === "supported" && f.info.capabilities.album_list === "supported";
const entry = (n: number, extra: Partial<Entry> = {}): Entry => ({
  album_id: 1000 + n,
  image_index: 100 + n,
  angle: 0,
  on_frame: false,
  title: `Bild ${n}`,
  description: null,
  created_by_api: false,
  proxied_thumb_url: `/t${n}`,
  image_id: `img-${n}`,
  in_trash: false,
  ...extra,
});

async function album(r: Rig, entries: Entry[], props: Record<string, unknown> = {}): Promise<{ el: AfFrameAlbum; frame: FrameEntry; root: ShadowRoot }> {
  const frame = r.store.state.frames.find(can) as FrameEntry;
  const el = document.createElement("af-frame-album") as AfFrameAlbum;
  Object.assign(el, { load: { status: "ready", entries, capacity: 10 }, admin: true, deviceId: frame.info.device_id, basePath: "/af", ...props });
  r.host.append(el);
  await el.updateComplete;
  return { el, frame, root: el.shadowRoot! };
}

const items = (root: ShadowRoot, i: number): Item[] => (root.querySelectorAll("af-menu")[i] as unknown as { items: Item[] }).items;
const select = (root: ShadowRoot, i: number, id: string): void => void root.querySelectorAll("af-menu")[i]!.dispatchEvent(new CustomEvent("af-select", { detail: { id } }));
const confirmEl = (root: ShadowRoot): HTMLElement => root.querySelector("af-confirm")!;
const deletes = (r: Rig): unknown[] => r.calls.filter((c) => c.type === DELETE).map((c) => c.payload);

describe("album strip: a menu per picture", () => {
  it("keeps the menu next to the link, never inside it, and every list item owns its children", async () => {
    const r = await rig();
    const { root } = await album(r, [entry(1), entry(2, { image_id: null })]);
    const list = root.querySelector(".strip")!;
    expect([...list.children].every((c) => c.getAttribute("role") === "listitem")).toBe(true);
    expect(root.querySelectorAll("a af-menu, a af-icon-button").length).toBe(0);
    // an uncopied picture has no library copy to open but can still leave the frame
    expect([...list.children].map((c) => c.querySelectorAll(":scope > af-menu").length)).toEqual([1, 1]);
    expect(items(root, 0).map((i) => i.id)).toEqual(["open", "delete"]);
    expect(items(root, 1).map((i) => i.id)).toEqual(["delete"]);
    const trigger = root.querySelector("af-menu af-icon-button")!;
    expect(trigger.getAttribute("label")).toBe("Mehr zu Bild 1");
  });

  it("shows no menu and no trash button to anyone but an admin", async () => {
    const r = await rig();
    const { root } = await album(r, [entry(1, { in_trash: true })], { admin: false });
    expect(root.querySelector("af-menu")).toBeNull();
    expect(root.querySelector("af-notice.trash-note af-button")).toBeNull();
  });

  it("shows no menu on a frame that cannot delete", async () => {
    const r = await rig();
    const frame = r.store.state.frames.find(can) as FrameEntry;
    frame.info.capabilities.delete = "unsupported";
    const { root } = await album(r, [entry(1)], { deviceId: frame.info.device_id });
    expect(root.querySelector("af-menu")).toBeNull();
  });

  it("disables the picture on display with its reason, and one the frame already lets go of", async () => {
    const r = await rig();
    const { root } = await album(r, [entry(1, { on_frame: true, deletable: "on_display" }), entry(2, { pending: true }), entry(3)]);
    const del = (i: number): Item => items(root, i).find((x) => x.id === "delete")!;
    expect([del(0).disabled, del(0).hint]).toEqual([true, "Wird gerade angezeigt. Schick zuerst ein anderes Bild."]);
    expect([del(1).disabled, del(1).hint]).toEqual([true, "Wird beim nächsten Aufwachen entfernt"]);
    expect([del(2).disabled, del(2).hint]).toEqual([false, undefined]);
  });

  it("dims a pending picture and says why in its name", async () => {
    const r = await rig();
    const { root } = await album(r, [entry(1, { pending: true })]);
    const cell = root.querySelector(".cell")!;
    expect(cell.classList.contains("pending")).toBe(true);
    expect(cell.getAttribute("aria-label")).toContain("Wird beim nächsten Aufwachen entfernt");
    expect(root.querySelector(".mark af-icon")?.getAttribute("name")).toBe("moon");
  });

  it("copes with a reply of an older backend that has none of the new fields", async () => {
    const r = await rig();
    const { root } = await album(r, [entry(1), entry(2)]);
    expect(items(root, 0).find((i) => i.id === "delete")?.disabled).toBe(false);
    expect(root.querySelector(".unknown-note")).toBeNull();
  });

  it("says once how many stored pictures are in no album", async () => {
    const r = await rig();
    const text = async (n: number | undefined): Promise<string | null> => {
      const { root } = await album(r, [entry(1)], { load: { status: "ready", entries: [entry(1)], capacity: 10, unknown: n } });
      return root.querySelector(".unknown-note")?.getAttribute("text") ?? null;
    };
    expect(await text(4)).toBe("Auf dem Rahmen belegen 4 Bilder einen Platz, die in keinem Album stehen. Wir kennen sie nicht und löschen sie deshalb nicht.");
    expect(await text(1)).toContain("belegt ein Bild einen Platz");
    expect(await text(0)).toBeNull();
    expect(await text(undefined)).toBeNull();
  });
});

describe("album strip: the menu button shows", () => {
  it("on hover and focus and while its menu is open", async () => {
    const { AfFrameAlbum: Album } = await import("../src/views/frames/frame-album");
    const css = ([Album.styles].flat(Infinity) as { cssText: string }[]).map((s) => s.cssText).join("\n");
    expect(css).toMatch(/\.more\s*\{[^}]*opacity:\s*0;/);
    expect(css).toMatch(/\.item:hover \.more,\s*\.item:focus-within \.more,\s*\.more\[open\]\s*\{\s*opacity:\s*1;/);
  });

  it("on a touch screen not at all: the picture itself opens the menu", async () => {
    const real = globalThis.matchMedia;
    vi.stubGlobal("matchMedia", (q: string) => (q === "(hover: none)" ? { matches: true, addEventListener() {}, removeEventListener() {} } : real(q)));
    try {
      const r = await rig();
      const { el, root } = await album(r, [entry(1), entry(2)]);
      expect(root.querySelector(".strip af-icon-button, .strip a")).toBeNull();
      const cell = root.querySelectorAll<HTMLElement>(".strip .cell")[1]!;
      expect([cell.getAttribute("role"), cell.getAttribute("aria-haspopup"), cell.getAttribute("aria-label")]).toEqual(["button", "menu", "Bild 2"]);
      cell.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true, cancelable: true }));
      await vi.waitFor(() => expect(root.querySelectorAll("af-menu")[1]!.hasAttribute("open")).toBe(true));
      expect(items(root, 1).map((i) => i.id)).toEqual(["open", "delete"]);
      select(root, 1, "delete");
      await el.updateComplete;
      expect(confirmEl(root).hasAttribute("open")).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("album strip: delete one picture", () => {
  it("asks first with the frame's name, then deletes by album_id and tells the page to read the album again", async () => {
    const r = await rig();
    const { el, frame, root } = await album(r, [entry(1), entry(2)]);
    const changed = vi.fn();
    el.addEventListener("af-album-changed", changed);
    select(root, 1, "delete");
    await el.updateComplete;
    const confirm = confirmEl(root);
    expect(confirm.hasAttribute("open")).toBe(true);
    expect(confirm.getAttribute("heading")).toBe(`Dieses Bild von ${frame.info.name} löschen?`);
    expect(confirm.getAttribute("text")).toBe("Vorher prüfen wir die Kopie in der Bibliothek. Dort bleibt das Bild erhalten.");
    expect(deletes(r)).toEqual([]);
    // the question shows the picture it is about
    expect(root.querySelector(".doomed-title")?.textContent).toBe("Bild 2");
    confirm.dispatchEvent(new CustomEvent("af-confirm"));
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    expect(deletes(r)).toEqual([{ device_id: frame.info.device_id, album_id: 1002 }]);
    expect(r.store.state.toasts.at(-1)?.tone).toBe("green");
    expect(confirm.hasAttribute("open")).toBe(false);
  });

  it("answers pending as its own thing: no green toast that claims the picture is gone", async () => {
    const r = await rig({ onDelete: () => ({ deleted_index: 101, remaining: 2, state: "pending" }) });
    const { el, root } = await album(r, [entry(1)]);
    select(root, 0, "delete");
    await el.updateComplete;
    confirmEl(root).dispatchEvent(new CustomEvent("af-confirm"));
    await vi.waitFor(() => expect(r.store.state.toasts.length).toBeGreaterThan(0));
    const toast = r.store.state.toasts.at(-1)!;
    expect(toast.tone).toBe("neutral");
    expect(toast.text).toBe("Der Rahmen schläft. Das Bild wird beim nächsten Aufwachen entfernt.");
  });

  it("names the reason of a refusal and keeps the picture", async () => {
    const r = await rig({ deleteError: "picture_on_display" });
    const { el, root } = await album(r, [entry(1)]);
    select(root, 0, "delete");
    await el.updateComplete;
    confirmEl(root).dispatchEvent(new CustomEvent("af-confirm"));
    await vi.waitFor(() => expect(r.store.state.toasts.length).toBeGreaterThan(0));
    expect(r.store.state.toasts.at(-1)?.tone).toBe("red");
  });

  it("puts the focus on the next picture once the album is read again", async () => {
    const r = await rig();
    const entries = [entry(1), entry(2), entry(3)];
    const { el, root } = await album(r, entries);
    select(root, 1, "delete");
    await el.updateComplete;
    confirmEl(root).dispatchEvent(new CustomEvent("af-confirm"));
    await vi.waitFor(() => expect(deletes(r).length).toBe(1));
    await vi.waitFor(() => expect(r.store.state.toasts.length).toBeGreaterThan(0));
    el.load = { status: "ready", entries: [entries[0]!, entries[2]!], capacity: 10 };
    await el.updateComplete;
    expect(root.activeElement).toBe(root.querySelectorAll(".strip .cell")[1]);
  });
});

describe("album strip: delete the trashed ones", () => {
  const trashed = [entry(1, { in_trash: true }), entry(2), entry(3, { in_trash: true }), entry(4, { in_trash: true, on_frame: true, deletable: "on_display" })];

  it("offers the button for the trashed pictures the frame may let go of, and no sentence about the SwitchBot app", async () => {
    const r = await rig();
    const { root } = await album(r, trashed);
    const note = root.querySelector("af-notice.trash-note")!;
    expect(note.getAttribute("detail")).toBeNull();
    expect(note.querySelector("af-button")?.textContent?.trim()).toBe("Auch vom Rahmen löschen");
  });

  it("deletes them one after the other with progress, and the one on display stays", async () => {
    const order: string[] = [];
    const release: (() => void)[] = [];
    const r = await rig({
      onDelete: (p) => {
        order.push(`start ${(p as { album_id: number }).album_id}`);
        return new Promise((done) => release.push(() => (order.push("end"), done({ deleted_index: 1, remaining: 1, state: "done" }))));
      },
    });
    const { el, root } = await album(r, trashed);
    root.querySelector<HTMLElement>("af-notice.trash-note af-button")!.click();
    await el.updateComplete;
    const confirm = confirmEl(root);
    expect(confirm.getAttribute("heading")).toContain("2 Bilder von");
    confirm.dispatchEvent(new CustomEvent("af-confirm"));
    await vi.waitFor(() => expect(release.length).toBe(1));
    // the second picture waits for the first
    expect(order).toEqual(["start 1001"]);
    expect(root.querySelector("af-progress-line")?.getAttribute("text")).toBe("Löscht 0 von 2");
    release[0]!();
    await vi.waitFor(() => expect(release.length).toBe(2));
    expect(order).toEqual(["start 1001", "end", "start 1003"]);
    await el.updateComplete;
    expect(root.querySelector("af-progress-line")?.getAttribute("text")).toBe("Löscht 1 von 2");
    release[1]!();
    await vi.waitFor(() => expect(r.store.state.toasts.length).toBeGreaterThan(0));
    expect(r.store.state.toasts.at(-1)?.text).toBe("2 Bilder vom Rahmen gelöscht. Sie bleiben in der Bibliothek.");
  });

  it("finishes the picture in work and leaves the others when the person cancels", async () => {
    const release: (() => void)[] = [];
    const r = await rig({ onDelete: () => new Promise((done) => release.push(() => done({ deleted_index: 1, remaining: 1, state: "done" }))) });
    const { el, root } = await album(r, trashed);
    root.querySelector<HTMLElement>("af-notice.trash-note af-button")!.click();
    await el.updateComplete;
    const confirm = confirmEl(root);
    confirm.dispatchEvent(new CustomEvent("af-confirm"));
    await vi.waitFor(() => expect(release.length).toBe(1));
    confirm.dispatchEvent(new CustomEvent("af-cancel"));
    await el.updateComplete;
    expect(confirm.hasAttribute("open")).toBe(false);
    release[0]!();
    await vi.waitFor(() => expect(r.store.state.toasts.length).toBeGreaterThan(0));
    expect(release.length).toBe(1);
    expect(r.store.state.toasts.at(-1)).toMatchObject({ tone: "neutral", text: "Vom Rahmen gelöscht. Das Bild bleibt in der Bibliothek. Abgebrochen. Ein Bild ist noch auf dem Rahmen." });
  });

  it("stops at the first failure and says how many are still on the frame", async () => {
    let n = 0;
    const r = await rig({
      onDelete: () => {
        if (++n === 2) throw new Error("backup_failed");
        return { deleted_index: 1, remaining: 1, state: "done" };
      },
    });
    const three = [entry(1, { in_trash: true }), entry(2, { in_trash: true }), entry(3, { in_trash: true })];
    const { el, root } = await album(r, three);
    root.querySelector<HTMLElement>("af-notice.trash-note af-button")!.click();
    await el.updateComplete;
    confirmEl(root).dispatchEvent(new CustomEvent("af-confirm"));
    await vi.waitFor(() => expect(r.store.state.toasts.length).toBeGreaterThan(0));
    expect(n).toBe(2);
    const toast = r.store.state.toasts.at(-1)!;
    expect(toast.tone).toBe("red");
    expect(toast.text).toMatch(/^Löschen angehalten: .+\. 2 Bilder sind noch auf dem Rahmen\.$/);
  });

  it("does not call a picture that waits for the frame deleted", async () => {
    const r = await rig({ onDelete: (p) => ({ deleted_index: 1, remaining: 1, state: (p as { album_id: number }).album_id === 1001 ? "done" : "pending" }) });
    const { el, root } = await album(r, [entry(1, { in_trash: true }), entry(2, { in_trash: true })]);
    root.querySelector<HTMLElement>("af-notice.trash-note af-button")!.click();
    await el.updateComplete;
    confirmEl(root).dispatchEvent(new CustomEvent("af-confirm"));
    await vi.waitFor(() => expect(r.store.state.toasts.length).toBeGreaterThan(0));
    const toast = r.store.state.toasts.at(-1)!;
    expect(toast.tone).toBe("neutral");
    expect(toast.text).toBe("Vom Rahmen gelöscht. Das Bild bleibt in der Bibliothek. Ein Bild wird beim nächsten Aufwachen entfernt.");
  });
});

describe("the oldest picture dialog", () => {
  it("previews and deletes the lowest album_id, not the lowest index", async () => {
    const r = await rig();
    const frame = r.store.state.frames.find(can) as FrameEntry;
    const el = (await detail(r, frame)) as AfFrameDetail;
    const odd = [entry(1, { image_index: 250 }), entry(2, { image_index: 7 })];
    (el as unknown as { album: unknown }).album = { status: "ready", entries: odd, capacity: 10 };
    (el as unknown as { deleteOpen: boolean }).deleteOpen = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".doomed-title")?.textContent).toBe("Bild 1");
    // a kept picture or the one on display can be older: the words must not promise the oldest of all
    const ask = el.shadowRoot!.querySelector("af-confirm")!;
    expect(ask.getAttribute("heading")).toMatch(/^Ein Bild auf .+ löschen\?$/);
    expect(ask.getAttribute("text")).toContain("das älteste Bild entfernt, das nicht behalten und nicht angezeigt wird.");
    expect(t("phase.evicting.text")).toBe("Ein älteres Bild wird vom Rahmen entfernt. Es bleibt in der Bibliothek.");
    await (el as unknown as { confirmDelete(): Promise<void> }).confirmDelete();
    expect(deletes(r)).toEqual([{ device_id: frame.info.device_id, album_id: 1001 }]);
  });
});
