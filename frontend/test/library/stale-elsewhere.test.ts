// @vitest-environment happy-dom
// What another person or tab does while a surface is open: the send dialog, the selection and a direct link follow
// it. A save that fails leaves nothing on screen that looks saved.
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sizeContext } from "../../src/data/layout";
import { createMockTransport } from "../../src/data/mock";
import { Store, storeContext } from "../../src/data/store";
import { setLanguage } from "../../src/i18n";
import { parseRoute } from "../../src/nav";
import type { LibSend } from "../../src/views/library/lib-send";
import { libGridStylesPart2 } from "../../src/views/library/lib-grid-styles-part2";
import { PictureLookup } from "../../src/views/library/picture-lookup";
import "../../src/views/library/strings";

beforeAll(async () => {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  setLanguage("de");
  await import("../../src/views/library/library-view");
  await import("../../src/views/library/lib-send");
}, 30_000);
afterEach(() => document.body.replaceChildren());

type View = HTMLElement & {
  route: unknown;
  updateComplete: Promise<boolean>;
  selected: ReadonlySet<string>;
  openSend(ids: string[], preselect: string[]): void;
  images(): { id: string }[];
};

async function settle(view: View): Promise<void> {
  for (let i = 0; i < 25; i += 1) {
    await new Promise((r) => setTimeout(r, 10));
    await view.updateComplete;
  }
}

async function mount(path = "/library") {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0 }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const view = document.createElement("af-view-library") as unknown as View;
  view.route = parseRoute(path);
  host.append(view);
  document.body.append(host);
  await settle(view);
  return { store, view };
}

const dialogOf = (view: View): LibSend => view.shadowRoot!.querySelector("lib-send")!;
const inDialog = <T extends Element = HTMLElement>(view: View, selector: string): T | null => dialogOf(view).shadowRoot!.querySelector<T>(selector);
const ticked = (view: View): string[] => [...dialogOf(view).shadowRoot!.querySelectorAll("af-list-item[checked]")].map((r) => r.getAttribute("data-id")!);

async function openWith(count: number) {
  const { store, view } = await mount();
  const ids = view
    .images()
    .slice(0, count)
    .map((i) => i.id);
  const frames = store.state.frames.slice(0, count).map((f) => f.info.device_id);
  view.selected = new Set(ids);
  view.openSend(ids, frames);
  await settle(view);
  return { store, view, ids };
}

describe("a picture leaves the library while the send dialog is open", () => {
  it("leaves the dialog and the selection, frees its frame, says so and the rest is sent", async () => {
    const { store, view, ids } = await openWith(3);
    const before = ticked(view);
    expect(inDialog(view, "af-notice.gone")).toBeNull();
    expect(inDialog(view, ".fit-note")!.textContent).toContain("Jedes Bild");

    await store.actions.trashImages([ids[1]!]);
    await settle(view);
    expect(inDialog(view, "af-notice.gone")!.getAttribute("text")).toBe("Ein Bild ist nicht mehr in der Bibliothek und wurde aus diesem Versand genommen.");
    expect(dialogOf(view).shadowRoot!.querySelectorAll(".pairs li")).toHaveLength(2);
    expect(ticked(view)).toHaveLength(2);
    expect(before).toEqual(expect.arrayContaining(ticked(view)));
    expect([...view.selected]).toEqual([ids[0], ids[2]]);

    const send = vi.spyOn(store.actions, "send");
    inDialog(view, "af-button.submit")!.shadowRoot!.querySelector("button")!.click();
    await settle(view);
    expect(send.mock.calls.flatMap(([c]) => c.image_ids)).toEqual([ids[0], ids[2]]);
  });

  it("never hands the remaining picture to a frame that was to get none", async () => {
    const { store, view } = await mount();
    const ids = view
      .images()
      .slice(0, 2)
      .map((i) => i.id);
    view.openSend(
      ids,
      store.state.frames.slice(0, 3).map((f) => f.info.device_id),
    );
    await settle(view);
    const rows = ticked(view);
    expect(rows).toHaveLength(3);

    await store.actions.trashImages([ids[1]!]);
    await settle(view);
    expect(ticked(view)).toEqual([rows[0]]);
  });

  it("offers only closing once every picture is gone", async () => {
    const { store, view, ids } = await openWith(2);
    await store.actions.trashImages(ids);
    await settle(view);
    expect(inDialog(view, "af-notice.gone")!.getAttribute("text")).toContain("2\u00a0Bilder sind nicht mehr");
    expect(inDialog(view, "af-button.submit")).toBeNull();
    expect(inDialog(view, ".cols")).toBeNull();
    expect(inDialog(view, 'af-button[slot="footer"]')!.textContent!.trim()).toBe("Schließen");
  });
});

describe("a trashed picture that the same file brought back", () => {
  // the backend announces the return as an upsert only, the store still remembers the trashing
  const bringBack = async (store: Store, view: View, id: string) => {
    const entry = store.image(id)!;
    await store.actions.trashImages([id]);
    await settle(view);
    store.applyEvent({ type: "library", change: "upsert", images: [{ ...entry, trashed_at: null }] });
    await settle(view);
  };

  it("can be selected and sent again without a reload", async () => {
    const { store, view } = await mount();
    const id = view.images()[0]!.id;
    await bringBack(store, view, id);

    view.selected = new Set([id]);
    await settle(view);
    expect([...view.selected]).toEqual([id]);

    view.openSend([id], [store.state.frames[0]!.info.device_id]);
    await settle(view);
    expect(inDialog(view, "af-notice.gone")).toBeNull();
    expect(inDialog(view, "af-button.submit")).not.toBeNull();
  });

  it("leaves a selection made in the trash", async () => {
    const { store, view } = await mount();
    const entry = store.image(view.images()[0]!.id)!;
    await store.actions.trashImages([entry.id]);
    view.route = parseRoute("/library/trash");
    await settle(view);
    view.selected = new Set([entry.id]);
    await settle(view);
    expect([...view.selected]).toEqual([entry.id]);

    store.applyEvent({ type: "library", change: "upsert", images: [{ ...entry, trashed_at: null }] });
    await settle(view);
    expect([...view.selected]).toEqual([]);
  });
});

describe("a title that could not be saved", () => {
  it("gives the field its stored title back", async () => {
    const { store, view } = await mount("/library/image/img-0001");
    const viewer = view.shadowRoot!.querySelector("lib-viewer")!;
    const field = viewer.shadowRoot!.querySelector<HTMLElement & { value: string }>("af-field.title")!;
    const stored = field.value;
    store.actions.updateImage = () => Promise.reject(new Error("nope"));
    field.value = "Neuer Titel";
    field.dispatchEvent(new Event("focusout"));
    await settle(view);
    expect(field.value).toBe(stored);
  });
});

describe("a direct link to a picture", () => {
  it("is asked about again once the picture left the store, so it ends as missing instead of loading for ever", async () => {
    let held: object | undefined;
    const fetchImage = vi.fn(async () => (held = {}));
    const store = { image: () => held, fetchImage } as unknown as Store;
    const lookup = new PictureLookup(() => undefined);
    lookup.ask(store, "a");
    await new Promise((r) => setTimeout(r));
    held = undefined;
    lookup.ask(store, "a");
    expect(fetchImage).toHaveBeenCalledTimes(2);
  });
});

describe("the reason on a failed upload tile", () => {
  it("never shrinks on a phone, so no line of it is cut away without an ellipsis", () => {
    const rule = /:host\(\[narrow\]\) \.fail \.msg \{[^}]*\}/.exec(libGridStylesPart2.cssText)?.[0];
    expect(rule).toContain("flex: none");
  });

  it("leaves no gap or room above and below on a phone, so it stays inside the smallest tile", () => {
    const rule = /:host\(\[narrow\]\) \.fail \{[^}]*\}/.exec(libGridStylesPart2.cssText)?.[0];
    expect(rule).toContain("gap: 0;");
    expect(rule).toContain("padding: 0 var(--af-space-1);");
  });
});
