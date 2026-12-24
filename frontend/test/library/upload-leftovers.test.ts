// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ImageEntry } from "../../src/api/contract";
import { setLanguage } from "../../src/i18n";
import { mountLibrary, picture, settle, type LibraryView } from "../support/library-rig";
import "../../src/views/library/strings";

beforeAll(async () => {
  setLanguage("de");
  await import("../../src/views/library/library-view");
});
afterEach(() => document.body.replaceChildren());

type Inside = LibraryView & { onJob(action: "retry" | "cancel" | "remove", id: number): void };
const ok = (name: string): ImageEntry => ({ id: name, title: name, created_at: new Date().toISOString(), albums: [] }) as unknown as ImageEntry;
const notice = (view: LibraryView): string | undefined => view.shadowRoot!.querySelector("af-notice[rule]")?.getAttribute("text") ?? undefined;
const detail = (view: LibraryView): string | undefined => view.shadowRoot!.querySelector("af-notice[rule]")?.getAttribute("detail") ?? undefined;

describe("the rejected files notice after a retry", () => {
  /** a.png arrives, big.png is refused for good, flaky.png fails once and can be tried again. */
  async function threeFiles(retry: "arrives" | "refused" | "known") {
    const { view } = await mountLibrary("/library");
    let flaky = 0;
    view.queue.options.upload = async (file) => {
      if (file.name === "big.png") throw Object.assign(new Error("x"), { code: "too_large" });
      if (file.name === "flaky.png" && (flaky += 1) === 1) throw new Error("socket closed");
      if (file.name === "flaky.png" && retry === "refused") throw Object.assign(new Error("x"), { code: "too_large" });
      return file.name === "flaky.png" && retry === "known" ? { ...ok(file.name), existing: true } : ok(file.name);
    };
    view.addFiles([picture("a.png"), picture("big.png", 2), picture("flaky.png", 3)]);
    await settle(view, 15);
    // neither the refused file nor the one with a retry tile has arrived
    expect(notice(view)).toBe("2 von 3 Dateien nicht hochgeladen");
    const job = view.jobs.find((j) => j.fileName === "flaky.png")!;
    (view as Inside).onJob("retry", job.id);
    await settle(view, 15);
    return view;
  }

  it("counts a retried file that arrives as arrived, the total stays the files of the run", async () => {
    const view = await threeFiles("arrives");
    expect(notice(view)).toBe("1 von 3 Dateien nicht hochgeladen");
    expect(detail(view)).toBe("Die anderen 2 sind angekommen und stehen vorn in der Bibliothek.");
  });

  it("counts a retried file that is refused as one more refusal of the same run", async () => {
    const view = await threeFiles("refused");
    expect(notice(view)).toBe("2 von 3 Dateien nicht hochgeladen");
    expect(detail(view)).toBe("Das andere ist angekommen und steht vorn in der Bibliothek.");
  });

  it("no longer counts a retried file the library turns out to hold already", async () => {
    const view = await threeFiles("known");
    expect(notice(view)).toBe("1 von 3\u00a0Dateien nicht hochgeladen");
  });

  it("still counts a failed file whose tile was removed", async () => {
    const { view } = await mountLibrary("/library");
    view.queue.options.upload = async (file) => {
      throw file.name === "big.png" ? Object.assign(new Error("x"), { code: "too_large" }) : new Error("socket closed");
    };
    view.addFiles([picture("big.png"), picture("flaky.png", 2)]);
    await settle(view, 15);
    (view as Inside).onJob("remove", view.jobs.find((j) => j.fileName === "flaky.png")!.id);
    await settle(view, 15);
    expect(notice(view)).toBe("2 von 2\u00a0Dateien nicht hochgeladen");
  });

  it.each([
    ["narrow", ["flaky.png"]],
    ["wide", []],
  ] as const)("lists a failure that keeps its tile with its whole reason only where the tile cannot hold it (%s)", async (size, listed) => {
    const { view } = await mountLibrary("/library", { size });
    view.queue.options.upload = async () => {
      throw new Error("socket closed");
    };
    view.addFiles([picture("flaky.png")]);
    await settle(view, 15);
    const rows = [...view.shadowRoot!.querySelectorAll("af-notice:not([rule])")].filter((n) => n.closest(".rejected"));
    expect(rows.map((n) => n.getAttribute("text"))).toEqual(listed);
    for (const row of rows) expect(row.getAttribute("detail")).toBe("Unerwarteter Fehler. Genaueres steht im Protokoll von Home Assistant.");
    // nothing was refused, so neither other files nor a guide about formats is offered
    const head = view.shadowRoot!.querySelector(".rejected af-notice[rule]");
    expect(head?.getAttribute("help") || "").toBe("");
    expect(view.shadowRoot!.querySelector(".rejected af-button")).toBeNull();
  });

  it("counts every file of a run the client refused whole", async () => {
    const { view } = await mountLibrary("/library");
    view.addFiles([new File(["x"], "a.pdf", { type: "application/pdf" }), new File(["x"], "b.pdf", { type: "application/pdf" })]);
    await settle(view, 15);
    expect(notice(view)).toBe("2 von 2\u00a0Dateien nicht hochgeladen");
  });

  it("does not take a later import for an arrival of the refused run", async () => {
    const { view } = await mountLibrary("/library");
    view.queue.options.upload = async () => {
      throw Object.assign(new Error("x"), { code: "too_large" });
    };
    view.addFiles([picture("big.png")]);
    await settle(view, 15);
    const queue = view.queue as unknown as { addImport(title: string, thumb: string, album: null, run: () => Promise<ImageEntry>): void };
    queue.addImport("media", "", null, async () => ok("media"));
    await settle(view, 15);
    expect(notice(view)).toBe("Datei nicht hochgeladen");
    expect(detail(view) ?? "").toBe("");
  });

  it("does not count a cancelled upload, which has no tile", async () => {
    const { view } = await mountLibrary("/library");
    let flaky = 0;
    view.queue.options.upload = async (file, ctx) => {
      if (file.name === "big.png") throw Object.assign(new Error("x"), { code: "too_large" });
      if (file.name === "flaky.png" && (flaky += 1) === 1) throw new Error("socket closed");
      // c.png stays under way until the user cancels it
      if (file.name === "c.png") await new Promise((_, reject) => ctx.signal.addEventListener("abort", () => reject(new Error("aborted"))));
      return file.name === "flaky.png" ? { ...ok(file.name), existing: true } : ok(file.name);
    };
    view.addFiles([picture("a.png"), picture("big.png", 2), picture("flaky.png", 3), picture("c.png", 4)]);
    await settle(view, 15);
    const id = (name: string): number => view.jobs.find((j) => j.fileName === name)!.id;
    (view as Inside).onJob("cancel", id("c.png"));
    await settle(view, 15);
    (view as Inside).onJob("retry", id("flaky.png"));
    await settle(view, 15);
    expect(notice(view)).toBe("1 von 3\u00a0Dateien nicht hochgeladen");
  });
});

describe("emptying the trash", () => {
  it("leaves no selection behind for pictures that are gone", async () => {
    const { view, store } = await mountLibrary("/library/trash");
    const trashed = store.library({ view: "trash" })!.images.map((i) => i.id);
    expect(trashed.length).toBeGreaterThan(0);
    view.selected = new Set(trashed.slice(0, 2));
    (view as unknown as { confirm: unknown }).confirm = { kind: "empty" };
    await settle(view, 3);
    view.shadowRoot!.querySelector("af-confirm")!.dispatchEvent(new CustomEvent("af-confirm"));
    await settle(view, 10);
    expect(store.library({ view: "trash" })!.images).toHaveLength(0);
    expect(view.selected.size).toBe(0);
    expect(view.shadowRoot!.querySelector(".selbar")).toBeNull();
  });
});
