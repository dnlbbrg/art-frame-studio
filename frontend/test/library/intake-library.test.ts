// @vitest-environment happy-dom
import { html, render } from "lit";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ImageEntry, TidyStatus } from "../../src/api/contract";
import { setLanguage, t } from "../../src/i18n";
import { focusButton } from "../../src/styles/focus";
import type { LibCompareLayer } from "../../src/views/library/lib-dupes";
import type { GridItem, LibGrid } from "../../src/views/library/lib-grid";
import type { LibImport } from "../../src/views/library/lib-import";
import type { NearPair } from "../../src/views/library/tidy-logic";
import type { UploadJob } from "../../src/views/library/uploads";
import { mountLibrary, picture, settle } from "../support/library-rig";
import "../../src/views/library/strings";

beforeAll(async () => {
  setLanguage("de");
  await Promise.all([import("../../src/views/library/library-view"), import("../../src/views/library/lib-import")]);
});
afterEach(() => document.body.replaceChildren());

const tick = async (el: { updateComplete: Promise<unknown> }, rounds = 6): Promise<void> => {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise((r) => setTimeout(r, 5));
    await el.updateComplete;
  }
};

const failed = (id: number, image: { width: number; height: number } | null = null): GridItem => ({
  kind: "job",
  key: `job-${id}`,
  job: { id, kind: "upload", title: `Foto ${id}`, fileName: `foto-${id}.png`, state: "error", progress: 0, preview: "", problem: { code: "other" }, image, albumId: null } as unknown as UploadJob,
});

async function grid(items: GridItem[]): Promise<LibGrid> {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  const el = document.createElement("lib-grid") as LibGrid;
  el.items = items;
  document.body.append(el);
  await tick(el);
  return el;
}
const cell = (el: LibGrid, id: number): HTMLElement => el.shadowRoot!.querySelector<HTMLElement>(`.cell[data-key="job-${id}"]`)!;

describe("a failed upload tile", () => {
  it("takes icon buttons on a wide panel too when the tile cuts its words short", async () => {
    const el = await grid([failed(1)]);
    const button = cell(el, 1).querySelector<HTMLElement>(".btns af-button")!;
    const label = button.shadowRoot!.querySelector<HTMLElement>(".label")!;
    Object.defineProperty(label, "scrollWidth", { get: () => 142 });
    Object.defineProperty(label, "clientWidth", { get: () => 90 });
    el.requestUpdate();
    await tick(el);
    expect(cell(el, 1).querySelectorAll(".btns af-button")).toHaveLength(0);
    expect(cell(el, 1).querySelectorAll(".btns af-icon-button")).toHaveLength(2);
  });

  it("hands the focus to the neighbour when its tile is removed, to its own tile when it is tried again", async () => {
    const el = await grid([failed(1), failed(2), failed(3)]);
    el.addEventListener("lib-job", (e) => {
      const { action, id } = (e as CustomEvent<{ action: string; id: number }>).detail;
      el.items = action === "remove" ? el.items.filter((i) => i.key !== `job-${id}`) : [...el.items];
    });
    const press = async (id: number, name: string): Promise<void> => {
      const button = [...cell(el, id).querySelectorAll<HTMLElement>(".btns > *")].find((b) => (b.getAttribute("label") ?? b.textContent?.trim()) === name)!;
      button.focus();
      button.click();
      await tick(el);
    };
    await press(2, t("lib.job.remove"));
    expect(el.shadowRoot!.activeElement).toBe(cell(el, 3).querySelector(".tile"));
    await press(1, t("lib.job.retry"));
    expect(el.shadowRoot!.activeElement).toBe(cell(el, 1).querySelector(".tile"));
  });
});

describe("the only failed tile", () => {
  /**
   * Two browser rules happy-dom leaves out: an empty state reports its slotted actions before the next frame,
   * and a button in a row that is still hidden takes no focus.
   */
  function asABrowser(view: HTMLElement): void {
    const focus = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
      const host = (this.getRootNode() as ShadowRoot).host;
      const row = host?.closest("af-empty")?.shadowRoot?.querySelector<HTMLElement>(".actions");
      if (!row?.hidden) focus.call(this, options);
    });
    const frame = window.requestAnimationFrame.bind(window);
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) =>
      frame((now) => {
        const empty = view.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>("af-empty");
        empty?.shadowRoot?.querySelector(".actions slot")?.dispatchEvent(new Event("slotchange"));
        void (empty?.updateComplete ?? Promise.resolve()).then(() => run(now));
      }),
    );
  }

  async function removeIt(album: boolean): Promise<{ view: HTMLElement; action: Element }> {
    const probe = await mountLibrary("/library", { fixture: "nopictures" });
    const id = probe.store.state.albums[0]!.id;
    document.body.replaceChildren();
    const { view } = await mountLibrary(album ? `/library/album/${id}` : "/library", { fixture: "nopictures" });
    view.queue.options.upload = async () => Promise.reject(new Error("socket closed"));
    view.addFiles([picture("a.png")], album ? id : null);
    await settle(view, 15);
    const gridRoot = view.shadowRoot!.querySelector("lib-grid")!.shadowRoot!;
    const button = [...gridRoot.querySelectorAll<HTMLElement>(".btns > *")].find((b) => (b.getAttribute("label") ?? b.textContent?.trim()) === t("lib.job.remove"))!;
    focusButton(button);
    asABrowser(view);
    button.click();
    await settle(view, 6);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    expect(gridRoot.querySelectorAll(".cell")).toHaveLength(0);
    return { view, action: view.shadowRoot!.querySelector("af-empty af-button")! };
  }

  it("hands the focus to the empty library's action when it is removed", async () => {
    const { view, action } = await removeIt(false);
    expect(view.shadowRoot!.activeElement).toBe(action);
  });

  it("hands the focus to the empty album's action when it is removed", async () => {
    const { view, action } = await removeIt(true);
    expect(action.getAttribute("data-action")).toBe("upload");
    expect(view.shadowRoot!.activeElement).toBe(action);
  });
});

describe("the tidy", () => {
  it("leaves no focus on the body when the done notice is dismissed", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    const done = {
      state: "done",
      phase: null,
      done: 1,
      total: 1,
      pending: 0,
      finished_at: "2026-02-01T10:00:00Z",
      error: null,
      plan: null,
      result: { smaller: 1, titled: 1, merged: 1, held: 0, failed: 0, bytes_before: 2e6, bytes_after: 1e6 },
    } as unknown as TidyStatus;
    (rig.store as unknown as { set(p: object): void }).set({ tidy: done });
    await settle(rig.view, 3);
    const notices = rig.view.shadowRoot!.querySelector("lib-tidy-notices")!.shadowRoot!;
    const row = notices.querySelector("af-notice[data-notice=tidy]")!;
    expect(row.getAttribute("detail")).toBe("1 Foto kleiner gespeichert, 1 Titel gesetzt, 1 doppeltes Bild im Papierkorb.");
    const button = row.querySelector<HTMLElement>("af-button")!;
    focusButton(button);
    button.click();
    await settle(rig.view, 4);
    const gridRoot = rig.view.shadowRoot!.querySelector("lib-grid")!.shadowRoot!;
    expect(gridRoot.activeElement?.classList.contains("tile")).toBe(true);
  });

  it("says one copy in the singular, in both languages", () => {
    const say = (): string => t("tidy.plan.groups", { n: 1, copies: t("tidy.plan.copies", { n: 1 }) });
    expect(say()).toBe("Ein Bild kommt mehrfach vor. Die beste Fassung bleibt, 1 Kopie kommt in den Papierkorb.");
    setLanguage("en");
    expect(say()).toBe("One image is there more than once. The best version stays, 1 copy goes to the trash.");
    setLanguage("de");
  });

  it("breaks a long title inside the near duplicate notice and inside its version's column", async () => {
    const styles = (tag: string): string => (customElements.get(tag) as unknown as { styles: { cssText: string }[] }).styles.map((s) => s.cssText).join("");
    expect(styles("lib-tidy-notices")).toMatch(/\.line \{[^}]*overflow-wrap: anywhere/);
    expect(styles("lib-compare-layer")).toMatch(/\.version \{[^}]*overflow-wrap: anywhere/);
  });

  it("keeps a pair's row with its pair when the one above is decided, so a button's state never moves", async () => {
    const image = (id: string): ImageEntry =>
      ({ id, title: id, width: 10, height: 10, source: "upload", adjustments: {}, focal: [0.5, 0.5], thumb_url: "", image_url: "", avg_color: "#888888", created_at: id }) as unknown as ImageEntry;
    const pair = (a: string, b: string): NearPair => ({ image: image(a), near: image(b) });
    const first = pair("a", "b");
    const second = pair("c", "d");
    const host = document.createElement("div");
    document.body.append(host);
    const draw = (pairs: NearPair[]): void => void render(html`<lib-compare-layer open .pairs=${pairs}></lib-compare-layer>`, host);
    draw([first, second]);
    const layer = host.querySelector<LibCompareLayer>("lib-compare-layer")!;
    await tick(layer);
    const rows = (): Element[] => [...layer.shadowRoot!.querySelectorAll(".group")];
    const kept = rows()[1]!;
    draw([second]);
    await tick(layer);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toBe(kept);
  });
});

describe("the import dialog", () => {
  it("keeps the focus in the dialog when a folder opens, then puts it on the first entry", async () => {
    const el = document.createElement("lib-import") as LibImport;
    el.browse = async (id) =>
      ({
        title: "x",
        media_content_id: id ?? "",
        children: [{ title: id ? "Innen" : "Meine Medien", media_content_id: `${id ?? ""}/a`, media_class: "directory", can_expand: true, can_play: false, children_media_class: "image" }],
      }) as never;
    el.open = true;
    document.body.append(el);
    await tick(el);
    const row = el.shadowRoot!.querySelector<HTMLElement>(".pane af-list-item")!;
    row.shadowRoot!.querySelector<HTMLElement>("button")!.focus();
    row.dispatchEvent(new CustomEvent("af-activate"));
    await tick(el, 10);
    const next = el.shadowRoot!.querySelector<HTMLElement>(".pane af-list-item")!;
    expect(next.textContent).toContain("Innen");
    // the real button inside the row, not the host, which takes no focus in a browser
    expect(el.shadowRoot!.activeElement).toBe(next);
    expect(next.shadowRoot!.activeElement?.localName).toBe("button");
  });
});
