// @vitest-environment happy-dom
// The focus after a retry that works (LI-17), and the refused-files notice of a run with imports (LI-09).
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ImageEntry } from "../../src/api/contract";
import { setLanguage, t } from "../../src/i18n";
import { focusButton } from "../../src/styles/focus";
import { mountLibrary, picture, settle, type LibraryView } from "../support/library-rig";
import "../../src/views/library/strings";

beforeAll(async () => {
  setLanguage("de");
  await import("../../src/views/library/library-view");
});
afterEach(() => document.body.replaceChildren());

const notice = (view: LibraryView): string | undefined => view.shadowRoot!.querySelector("af-notice[rule]")?.getAttribute("text") ?? undefined;
const detail = (view: LibraryView): string | undefined => view.shadowRoot!.querySelector("af-notice[rule]")?.getAttribute("detail") ?? undefined;

describe("a retry that works", () => {
  it("moves the keyboard from the upload's tile to the picture that arrived", async () => {
    const rig = await mountLibrary("/library");
    const stored = { ...rig.store.library({ view: "all" })!.images[0]!, id: "img-new", created_at: new Date().toISOString() } as ImageEntry;
    let tries = 0;
    let arrive = (): void => {};
    rig.view.queue.options.upload = async () => {
      if ((tries += 1) === 1) throw new Error("socket closed");
      await new Promise<void>((resolve) => (arrive = resolve));
      (rig.store as unknown as { applyLibrary(kind: string, images: ImageEntry[]): void }).applyLibrary("upsert", [stored]);
      return stored;
    };
    rig.view.addFiles([picture("a.png")]);
    await settle(rig.view, 15);
    const tiles = rig.view.shadowRoot!.querySelector("lib-grid")!.shadowRoot!;
    const retry = [...tiles.querySelectorAll<HTMLElement>(".btns > *")].find((b) => (b.getAttribute("label") ?? b.textContent?.trim()) === t("lib.job.retry"))!;
    focusButton(retry);
    retry.click();
    await settle(rig.view, 15);
    // the person scrolls down while it uploads
    const grid = rig.view.shadowRoot!.querySelector("lib-grid")!;
    const scroller = { scrollTop: 900, clientHeight: 600, scrollTo: vi.fn(), getBoundingClientRect: () => ({ top: 0 }) as DOMRect, removeEventListener: () => {} };
    (grid as unknown as { scroller: unknown }).scroller = scroller;
    tiles.querySelector<HTMLElement>(".surface")!.getBoundingClientRect = () => ({ top: -scroller.scrollTop }) as DOMRect;
    arrive();
    await settle(rig.view, 15);
    expect(scroller.scrollTo).not.toHaveBeenCalled();
    expect(tiles.querySelector('.cell[data-key^="job:"]')).toBeNull();
    expect(tiles.activeElement).toBe(tiles.querySelector('.cell[data-key="img-new"] .tile'));
  });
});

type Importing = LibraryView & { onImport(items: { id: string; title: string; thumb: string }[], album: null): void };

/** Imports of the media ids "bad*" are refused for good, the others arrive. */
async function library() {
  const rig = await mountLibrary("/library");
  rig.store.actions.importMedia = async (id: string) => {
    if (id.startsWith("bad")) throw Object.assign(new Error("x"), { code: "too_large" });
    return { id, title: id, created_at: new Date().toISOString(), albums: [] } as never;
  };
  const view = rig.view as Importing;
  const media = async (...ids: string[]): Promise<void> => {
    view.onImport(
      ids.map((id) => ({ id, title: id, thumb: "" })),
      null,
    );
    await settle(view, 15);
  };
  return { view, media };
}

describe("the import dialog's album", () => {
  it("imports without an album once the chosen one is deleted elsewhere, as its label says", async () => {
    await import("../../src/views/library/lib-import");
    const dialog = document.createElement("lib-import") as HTMLElement & { open: boolean; albumId: string; albums: unknown[]; updateComplete: Promise<unknown> };
    dialog.albums = [{ id: "album-urlaub", name: "Urlaub" }];
    dialog.albumId = "album-urlaub";
    Object.assign(dialog, {
      browse: async () => ({ children: [{ media_content_id: "m1", title: "a.jpg", media_class: "image", media_content_type: "image/jpeg", can_play: true, can_expand: false }] }),
    });
    let sent: unknown;
    dialog.addEventListener("lib-import", (e) => (sent = (e as CustomEvent<{ albumId: unknown }>).detail.albumId));
    document.body.append(dialog);
    dialog.open = true;
    for (let i = 0; i < 5; i += 1) await new Promise((r) => setTimeout(r, 10));
    Object.assign(dialog, { picked: [{ id: "m1", title: "a", thumb: "" }] });
    dialog.albums = [];
    await dialog.updateComplete;
    dialog.shadowRoot!.querySelector("af-button.confirm")!.dispatchEvent(new Event("click"));
    expect(sent).toBeNull();
  });
});

describe("the refused files notice and media imports", () => {
  it("counts the whole import run", async () => {
    const { view, media } = await library();
    await media("one", "bad", "two");
    expect(notice(view)).toBe("1 von 3\u00a0Dateien nicht hochgeladen");
    expect(detail(view)).toBe("Die anderen 2 sind angekommen und stehen vorn in der Bibliothek.");
  });

  it("does not count the files of an earlier upload for a later import", async () => {
    const { view, media } = await library();
    view.queue.options.upload = async (file) => ({ id: file.name, title: file.name, created_at: new Date().toISOString(), albums: [] }) as never;
    view.addFiles([picture("a.png"), picture("b.png", 2), picture("c.png", 3)]);
    await settle(view, 15);
    await media("bad");
    expect(notice(view)).toBe("Datei nicht hochgeladen");
    expect(detail(view) ?? "").toBe("");
  });
});
