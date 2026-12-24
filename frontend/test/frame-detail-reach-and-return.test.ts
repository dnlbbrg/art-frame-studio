// @vitest-environment happy-dom
/**
 * The frame page: its control bar on a narrow phone, which picture "delete the oldest" may name, where the focus
 * goes after a sheet or a notice, the slideshow draft that is not dropped unasked, and the small facts around them.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { BatteryReply, FrameAlbum, FrameEntry } from "../src/api/contract";
import { ArtframeStudioPanel } from "../src/app-shell";
import { setLanguage, t } from "../src/i18n";
import { parseRoute } from "../src/nav";
import { deepActiveElement } from "../src/styles/focus";
import { AfFrameAlbum } from "../src/views/frames/frame-album";
import type { AfFrameDetail } from "../src/views/frames/frame-detail";
import { AfFrameSettings } from "../src/views/frames/frame-settings";
import type { AfShowsEditor } from "../src/views/frames/shows-editor";
import type { AfViewFrames } from "../src/views/frames/frames-view";
import "../src/views/frames/frames-view";
import "../src/views/frames/battery-chart";
import "../src/views/frames/shows-strings";
import { cssOf } from "./frames-css";
import { detail, rig } from "./frames-rig";
import { editor, mode, rig as showsRig, SOFA } from "./support/shows-rig";

const supported = (f: FrameEntry): boolean => f.info.capabilities.delete === "supported" && f.info.capabilities.album_list === "supported";
const menuIds = (el: AfFrameDetail): string[] => (el.shadowRoot!.querySelector("af-menu") as unknown as { items: { id: string }[] }).items.map((i) => i.id);

beforeAll(() => {
  setLanguage("de");
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterEach(() => document.body.replaceChildren());

interface Inner {
  width: number;
  album: unknown;
  showsOpen: boolean;
  settingsOpen: boolean;
  onMenu(id: string, entry: FrameEntry): Promise<void>;
}
const inner = (el: AfFrameDetail): Inner => el as unknown as Inner;

async function page(width = 1200): Promise<{ el: AfFrameDetail; r: Awaited<ReturnType<typeof rig>>; entry: FrameEntry }> {
  const r = await rig();
  const entry = r.store.state.frames.find(supported) as FrameEntry;
  const el = await detail(r, entry);
  await resize(el, width);
  return { el, r, entry };
}

async function resize(el: AfFrameDetail, width: number): Promise<void> {
  inner(el).width = width;
  await el.updateComplete;
}

const picture = (album_id: number, over: Partial<FrameAlbum["entries"][number]> = {}): FrameAlbum["entries"][number] =>
  ({
    album_id,
    image_index: album_id,
    title: `P${album_id}`,
    image_id: null,
    proxied_thumb_url: "",
    on_frame: false,
    in_trash: false,
    pending: false,
    deletable: "yes",
    ...over,
  }) as FrameAlbum["entries"][number];

const ready = async (el: AfFrameDetail, entries: FrameAlbum["entries"]): Promise<void> => {
  inner(el).album = { status: "ready", entries, capacity: 10, unknown: 0 };
  await el.updateComplete;
};

const q = (el: Element, selector: string): HTMLElement => el.shadowRoot!.querySelector<HTMLElement>(selector)!;
const button = (host: Element): HTMLElement => host.shadowRoot!.querySelector<HTMLElement>("button, a")!;

describe("the control bar on a narrow phone", () => {
  it("turns the pick button into its icon, the words kept as its name, so the menu stays on screen", async () => {
    const { el } = await page(360);
    const pick = q(el, ".control .pick");
    expect(pick.getAttribute("icon")).toBe("");
    expect(pick.querySelector("af-icon")).toBeTruthy();
    expect(pick.querySelector(".sr-only")?.textContent).toBe(t("frames.control.pickShort"));
    await resize(el, 390);
    expect(q(el, ".control .pick").querySelector(".sr-only")).toBeNull();
    expect(q(el, ".control .pick").textContent?.trim()).toBe(t("frames.control.pickShort"));
  });
});

describe("delete the oldest picture", () => {
  const question = (el: AfFrameDetail): string => q(el, "af-confirm").textContent ?? "";

  it("names the oldest picture that may go: not the one on display, not one already waiting", async () => {
    const { el, r, entry } = await page();
    await ready(el, [picture(1, { on_frame: true, deletable: "on_display" }), picture(2, { pending: true }), picture(3), picture(4)]);
    await inner(el).onMenu("delete", entry);
    await el.updateComplete;
    expect(question(el)).toContain("P3");
    await (el as unknown as { confirmDelete(): Promise<void> }).confirmDelete();
    expect(r.calls.find((c) => c.type.endsWith("frame/delete"))?.payload).toMatchObject({ album_id: 3 });
  });

  it("is not offered when no picture may go", async () => {
    const { el } = await page();
    await ready(el, [picture(1, { on_frame: true, deletable: "on_display" }), picture(2, { pending: true })]);
    expect(menuIds(el)).not.toContain("delete");
  });
});

describe("the focus after a docked sheet", () => {
  async function throughDock(open: (el: AfFrameDetail, entry: FrameEntry) => Promise<HTMLElement>, sheet: string): Promise<AfFrameDetail> {
    const { el, entry } = await page();
    const opener = await open(el, entry);
    await el.updateComplete;
    // the docked sheet narrows the page: one column, every control of the page is a new one
    await resize(el, 700);
    expect(opener.isConnected).toBe(false);
    const host = q(el, sheet);
    host.dispatchEvent(new CustomEvent("af-close"));
    await el.updateComplete;
    await resize(el, 1200);
    return el;
  }

  it("returns from the frame settings to the more button", async () => {
    const el = await throughDock(async (page, entry) => {
      const trigger = q(page, ".control af-menu [slot=trigger]");
      await (trigger as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
      button(trigger).focus();
      await inner(page).onMenu("settings", entry);
      return trigger;
    }, "af-frame-settings");
    await vi.waitFor(() => expect(deepActiveElement()).toBe(button(q(el, ".control af-menu [slot=trigger]"))), { timeout: 4000 });
  });

  it("returns from the slideshow editor to Ändern", async () => {
    const link = (page: AfFrameDetail): HTMLElement => q(page, "af-frame-shows").shadowRoot!.querySelector<HTMLElement>(".more-link")!;
    const el = await throughDock(async (page) => {
      await vi.waitFor(() => expect(link(page)).toBeTruthy());
      const trigger = link(page);
      await (trigger as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
      button(trigger).focus();
      button(trigger).click();
      return trigger;
    }, "af-shows-editor");
    await vi.waitFor(() => expect(deepActiveElement()).toBe(button(link(el))), { timeout: 4000 });
  });
});

describe("a notice that goes with its button", () => {
  it("hands the focus to the control bar when the slideshow is resumed", async () => {
    const { el, r, entry } = await page();
    r.store.state = {
      ...r.store.state,
      frames: r.store.state.frames.map((f) => (f === entry ? { ...f, temporary: null, schedule_paused: { until: new Date(Date.now() + 3_600_000).toISOString() } } : f)),
    };
    el.requestUpdate();
    await el.updateComplete;
    const resume = q(el, ".notices .schedule-paused af-button");
    await (resume as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    button(resume).focus();
    button(resume).click();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(".schedule-paused")).toBeNull());
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement?.closest(".control, .notices")).toBeTruthy();
  });
});

describe("a changed slideshow draft", () => {
  const sheetClose = (from: Element): void => void from.dispatchEvent(new CustomEvent("af-close", { bubbles: true, composed: true }));
  const question = (root: ShadowRoot): boolean => root.querySelector("af-confirm")!.hasAttribute("open");

  it.each(["af-sheet", "af-frame-picker"])("an af-close of %s inside the editor does not reach the page", async (tag) => {
    const r = await showsRig("sourceOwnAlbums");
    const { el, root } = await editor(r);
    const closed = vi.fn();
    r.host.addEventListener("af-close", closed);
    mode(root, "static");
    await el.updateComplete;
    sheetClose(root.querySelector(tag)!);
    await el.updateComplete;
    expect(closed).not.toHaveBeenCalled();
    expect(question(root)).toBe(tag === "af-sheet");
  });

  it("holds a tab change and browser back for the question, asked by the shell through the frames view", async () => {
    const r = await showsRig("sourceOwnAlbums");
    const view = document.createElement("af-view-frames") as AfViewFrames;
    Object.assign(view, { basePath: "/artframe-studio", route: parseRoute(`/frames/${SOFA}`) });
    r.host.append(view);
    await view.updateComplete;
    const el = q(view, "af-frame-detail") as AfFrameDetail;
    await vi.waitFor(() => expect(q(el, "af-shows-editor")).toBeTruthy());
    const panel = new ArtframeStudioPanel();
    Object.defineProperty(panel, "outlet", { get: () => ({ activeView: view, scrollActiveToTop: () => undefined }) });
    const shell = panel as unknown as { path: string; shownRoute: unknown; route: unknown; willUpdate(changed: Map<string, unknown>): void };
    shell.path = `/frames/${SOFA}`;
    shell.shownRoute = parseRoute(shell.path);

    inner(el).showsOpen = true;
    await el.updateComplete;
    const shows = q(el, "af-shows-editor") as AfShowsEditor;
    await vi.waitFor(() => expect(shows.shadowRoot?.querySelector(".live")).toBeTruthy());
    mode(shows.shadowRoot!, "static");
    await shows.updateComplete;
    const answer = async (event: "af-cancel" | "af-confirm"): Promise<void> => {
      await shows.updateComplete;
      expect(question(shows.shadowRoot!)).toBe(true);
      shows.shadowRoot!.querySelector("af-confirm")!.dispatchEvent(new CustomEvent(event));
      await new Promise((ok) => setTimeout(ok, 5));
    };

    panel.navigate("/artframe-studio/library");
    await answer("af-cancel");
    expect(shell.path).toBe(`/frames/${SOFA}`);
    expect(inner(el).showsOpen).toBe(true);
    expect(shows.isDirty()).toBe(true);

    shell.route = { prefix: "/artframe-studio", path: "/library" };
    shell.willUpdate(new Map([["route", undefined]]));
    expect(shell.path).toBe(`/frames/${SOFA}`);
    await answer("af-cancel");
    expect(shows.isDirty()).toBe(true);

    panel.navigate("/artframe-studio/library");
    await answer("af-confirm");
    expect(shell.path).toBe("/library");
    expect(inner(el).showsOpen).toBe(false);
  });
});

describe("mounted upside down, tapped again before the save answered", () => {
  it("takes the first tap back, also after a new orientation", async () => {
    const r = await rig();
    const info = r.store.state.frames[0]!.info;
    info.mounting = 0;
    const sent: Record<string, unknown>[] = [];
    r.store.actions.updateFrame = ((_id: string, patch: Record<string, unknown>) => {
      sent.push(patch);
      return new Promise(() => undefined);
    }) as never;
    const el = document.createElement("af-frame-settings") as AfFrameSettings;
    Object.assign(el, { deviceId: info.device_id, open: true });
    r.host.append(el);
    await el.updateComplete;
    const tap = async (): Promise<void> => {
      q(el, "af-switch").dispatchEvent(new CustomEvent("af-change", { detail: true }));
      await new Promise((ok) => setTimeout(ok, 5));
      await el.updateComplete;
    };
    await tap();
    await tap();
    expect(sent).toEqual([{ mounting: 180 }, { mounting: 0 }]);
    q(el, "af-segmented").dispatchEvent(new CustomEvent("af-change", { detail: "landscape" }));
    await el.updateComplete;
    await tap();
    expect(sent.at(-1)).toMatchObject({ mounting: 90 });
  });

  it("keeps the save line at the lower edge of the scrolling sheet", async () => {
    const css = cssOf(AfFrameSettings).replace(/\s+/g, " ");
    expect(css).toMatch(/\.status \{[^}]*position: sticky; bottom: calc\(-1 \* var\(--af-sheet-inset\)\);/);
    expect(css).toMatch(/\.status\.on \{[^}]*background: var\(--af-surface-raised\)/);
  });
});

describe("the album", () => {
  async function album(entries: FrameAlbum["entries"]): Promise<string> {
    const r = await rig();
    const el = document.createElement("af-frame-album") as AfFrameAlbum;
    Object.assign(el, { deviceId: r.store.state.frames[0]!.info.device_id, load: { status: "ready", entries, capacity: 10 } });
    r.host.append(el);
    await el.updateComplete;
    return el.shadowRoot!.querySelector(".trash-note")?.getAttribute("text") ?? "";
  }

  it("says trashed pictures that already wait for the frame leave at its next wake", async () => {
    expect(await album([picture(1, { in_trash: true, pending: true }), picture(2, { in_trash: true, pending: true })])).toBe(
      "2 Bilder aus dem Papierkorb werden beim nächsten Aufwachen vom Rahmen entfernt.",
    );
    expect(await album([picture(1, { in_trash: true, pending: true }), picture(2, { in_trash: true })])).toBe(t("frames.album.trashed.single"));
  });

  it("gives a landscape strip fewer columns before a tile falls under the touch target", async () => {
    expect(cssOf(AfFrameAlbum).replace(/\s+/g, " ")).toMatch(/\[orientation="landscape"\]\) \.strip \{[^}]*auto-fill, minmax\(max\(calc\(var\(--af-target-min\) \* 4 \/ 3\)/);
  });
});

describe("small facts", () => {
  it("names the year of a chart date that is not in this year", async () => {
    const now = Date.parse("2026-12-24T12:00:00Z");
    const day = 86_400_000;
    const chart = document.createElement("af-battery-chart") as HTMLElement & { reply: BatteryReply; now: number; updateComplete: Promise<unknown> };
    chart.now = now;
    chart.reply = {
      runtime: { status: "lower_bound", level: 80, low: 630, high: null, days: null, capped: true, window_days: 0, charged_at: null },
      history: [
        [100, new Date(now - 200 * day).toISOString()],
        [80, new Date(now - day).toISOString()],
      ],
    } as unknown as BatteryReply;
    document.body.append(chart);
    await chart.updateComplete;
    const labels = [...chart.shadowRoot!.querySelectorAll(".xl:not(.today)")].map((l) => l.textContent!.trim());
    expect(labels).toHaveLength(2);
    expect(labels[0]).toMatch(/Juni\u00a02026$|Juni$/);
    expect(labels[0]).not.toContain("2026");
    expect(labels[1]).toMatch(/\u00a02028$/);
  });

  it("keeps the figure and its percent sign on one line", () => {
    expect(t("shows.cost.lessThanOne")).toBe("unter 1\u00a0%");
  });
});
