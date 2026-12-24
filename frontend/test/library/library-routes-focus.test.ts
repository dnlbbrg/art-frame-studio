// @vitest-environment happy-dom
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../../src/i18n";
import { parseRoute } from "../../src/nav";
import type { MenuItem } from "../../src/components/af-menu";
import "../../src/views/library/strings";
import { cssRule, readFlatCss } from "../support/css-text";
import { mountLibrary, settle, type Rig } from "../support/library-rig";

beforeAll(async () => {
  setLanguage("de");
  await import("../../src/views/library/library-view");
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const shadow = (rig: Rig): ShadowRoot => rig.view.shadowRoot!;
const grid = (rig: Rig): HTMLElement & { focusKeyed: (key: string) => void } => shadow(rig).querySelector(".main:not([inert]) lib-grid")!;
const go = async (rig: Rig, path: string): Promise<void> => {
  rig.view.route = parseRoute(path);
  await settle(rig.view);
};

describe("an album that is not there", () => {
  it("becomes the library's own address", async () => {
    const rig = await mountLibrary("/library/album/deleted-album");
    expect(rig.routes).toContain("/library");
  });

  it("leaves an existing album where it is", async () => {
    const rig = await mountLibrary("/library/album/album-urlaub");
    expect(rig.routes).toEqual([]);
  });
});

describe("selection without an action to take", () => {
  const ctrlA = (): boolean => window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, cancelable: true }));

  it("a member selects nothing in the trash, neither by keys nor by the grid's clicks", async () => {
    const rig = await mountLibrary("/library/trash", { admin: false });
    ctrlA();
    grid(rig).dispatchEvent(new CustomEvent("lib-select", { detail: new Set(["img-0020"]) }));
    await settle(rig.view);
    expect(rig.view.selected.size).toBe(0);
    expect(shadow(rig).querySelector(".selbar")).toBeNull();
  });

  it("an admin still does", async () => {
    const rig = await mountLibrary("/library/trash");
    ctrlA();
    expect(rig.view.selected.size).toBeGreaterThan(0);
  });
});

describe("focus around the viewer", () => {
  it("starts on the close button and returns to the picture last shown", async () => {
    const rig = await mountLibrary("/library");
    const ids = [...grid(rig).shadowRoot!.querySelectorAll<HTMLElement>(".cell[data-key]")].map((c) => c.dataset.key!);
    const focus = vi.spyOn(grid(rig), "focusKeyed");

    await go(rig, `/library/image/${ids[3]}`);
    const viewer = shadow(rig).querySelector("lib-viewer")!;
    expect(viewer.shadowRoot!.activeElement?.matches("af-icon-button.close")).toBe(true);

    await go(rig, `/library/image/${ids[4]}`);
    await go(rig, "/library");
    // a tile that already shows in part stays where the restored scroll position put it
    expect(focus).toHaveBeenLastCalledWith(ids[4], true);
  });

  // a hidden list is short: a browser drops the scroll position the moment the viewer hides it
  it("comes back to where the list was scrolled to", async () => {
    const rig = await mountLibrary("/library");
    const host = rig.view.parentElement!;
    host.style.overflowY = "auto";
    let top = 900;
    const hidden = (): boolean => !!shadow(rig).querySelector<HTMLElement>(".list")?.hidden;
    Object.defineProperty(host, "scrollTop", { get: () => (hidden() ? 0 : top), set: (v: number) => (top = v) });
    Object.defineProperty(host, "scrollTo", { value: (o: { top: number }) => (top = o.top) });
    const id = grid(rig).shadowRoot!.querySelector<HTMLElement>(".cell[data-key]")!.dataset.key!;
    await go(rig, `/library/image/${id}`);
    expect(top).toBe(0);
    vi.spyOn(grid(rig), "focusKeyed").mockImplementation(() => {});
    await go(rig, "/library");
    await vi.waitFor(() => expect(top).toBe(900));
  });

  // a focused tile holds its hover actions open, so without a ring (after a mouse) it must let the focus go again
  it.each([
    ["keeps the tile focused after the keyboard", true],
    ["lets the tile go after a mouse, so its actions do not stay open", false],
  ])("%s", async (_, ring) => {
    const rig = await mountLibrary("/library");
    const tiles = grid(rig).shadowRoot!;
    const id = tiles.querySelector<HTMLElement>(".cell[data-key]")!.dataset.key!;
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
      return selector === ":focus-visible" ? ring : matches.call(this, selector);
    });
    await go(rig, `/library/image/${id}`);
    const reached = vi.fn();
    tiles.addEventListener("focusin", reached);

    await go(rig, "/library");
    await vi.waitFor(() => expect(reached).toHaveBeenCalled());
    await settle(rig.view);
    expect(tiles.activeElement?.localName === "af-thumb").toBe(ring);
  });
});

describe("the toolbar of the narrowest phone", () => {
  const actions = (rig: Rig): string[] => rig.view.toolbarSpec()!.actions.map((a) => a.id);
  const filterItems = (rig: Rig): string[] => (shadow(rig).querySelector(".top af-icon-button.filter")!.parentElement as unknown as { items: MenuItem[] }).items.map((i) => i.id);
  const widen = async (rig: Rig, width: number): Promise<void> => {
    (rig.view as unknown as { hostW: number }).hostW = width;
    await settle(rig.view);
  };

  it("moves Auswählen into the filter menu below 360 px, so the title has its room", async () => {
    const rig = await mountLibrary("/library", { size: "narrow" });
    await widen(rig, 390);
    expect(actions(rig)).toEqual(["search", "select", "upload"]);
    expect(filterItems(rig)).not.toContain("select");
    await widen(rig, 320);
    expect(actions(rig)).toEqual(["search", "upload"]);
    expect(filterItems(rig)[0]).toBe("select");
    shadow(rig)
      .querySelector(".top af-icon-button.filter")!
      .parentElement!.dispatchEvent(new CustomEvent("af-select", { detail: { id: "select" } }));
    await settle(rig.view);
    expect(actions(rig)).toEqual(["done"]);
    // the filter button stays beside "Fertig": its menu no longer offers what is already on
    expect(filterItems(rig)).not.toContain("select");
  });
});

describe("layout rules for long words and narrow screens", () => {
  const dir = join(__dirname, "../../src/views/library");
  const view = readFlatCss(dir, "library-view-styles.ts", "library-objects.ts");
  const viewer = readFlatCss(dir, "lib-viewer-styles.ts");

  it("lets a long album name give way in the phone's row", () => {
    expect(cssRule(view, "af-menu.scope")).toContain("min-width: 0");
    expect(cssRule(view, "af-menu.scope af-button")).toContain("max-width: 100%");
  });

  it("lets the viewer's send button give way in its bar", () => {
    expect(cssRule(viewer, ":host([narrow]) .bar > af-button")).toContain("flex: 1 1 auto");
    expect(cssRule(viewer, ':host([narrow]) .bar > af-button[variant="primary"]')).toContain("min-width: 0");
  });

  it("keeps the viewer's statement inside its column", () => {
    expect(cssRule(viewer, ".stage")).toContain("grid-template-columns: minmax(0, 1fr)");
    expect(cssRule(viewer, "af-empty.trashed")).toContain("--af-statement-max: 100%");
  });

  it("keeps the sample pictures of an empty state in one row", () => {
    expect(cssRule(view, ".pics")).toContain("grid-auto-columns: minmax(0, var(--af-thumb-lg))");
  });
});
