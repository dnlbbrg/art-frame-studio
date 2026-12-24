// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { DeliveryEntry, FrameEntry } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import { createMockTransport } from "../src/data/mock";
import { frameState } from "../src/data/frame-state";
import { sizeContext, type PanelSize } from "../src/data/layout";
import { Store, storeContext } from "../src/data/store";
import { PanelError, type Transport } from "../src/data/transport";
import { AfFrameDetail } from "../src/views/frames/frame-detail";
import type { AfFrameAlbum } from "../src/views/frames/frame-album";
import type { AfFrameUnit } from "../src/views/frames/frame-unit";
import type { AfToolbar } from "../src/components/af-toolbar";
import { type AfViewFrames } from "../src/views/frames/frames-view";
import { whenText } from "../src/views/frames/logic";
import { flipped } from "../src/views/frames/frame-settings";
import { TOOLBAR_BACK_EVENT, TOOLBAR_EVENT, type ToolbarBack, type ToolbarSpec } from "../src/views/mobile/chrome";
import "../src/views/frames/frames-view";
import "../src/views/frames/frame-detail";
import "../src/views/frames/frame-album";
import "../src/views/frames/frame-unit";
import "../src/components/af-toolbar";

const UPDATE = "artframe_studio/frame/update";

interface Rig {
  store: Store;
  host: HTMLElement;
  calls: { type: string; payload: unknown }[];
}

interface RigOptions {
  /** `frame/update` fails with this message. */
  updateError?: string;
  /** `frame/update` waits for this promise (a write still on its way). */
  updateGate?: Promise<void>;
  size?: PanelSize;
}

async function rig(options: RigOptions = {}): Promise<Rig> {
  const mock = createMockTransport({ delayScale: 0 });
  const calls: Rig["calls"] = [];
  const transport: Transport = {
    call: (async (type: string, payload: unknown) => {
      calls.push({ type, payload });
      if (type === UPDATE) {
        if (options.updateGate) await options.updateGate;
        if (options.updateError) throw new PanelError(options.updateError, "x");
      }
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
  new ContextProvider(host, { context: sizeContext, initialValue: options.size ?? "wide" });
  document.body.append(host);
  return { store, host, calls };
}

async function mount<T extends HTMLElement & { updateComplete: Promise<unknown> }>(r: Rig, tag: string, props: Record<string, unknown>): Promise<T> {
  const el = document.createElement(tag) as T;
  Object.assign(el, props);
  r.host.append(el);
  await el.updateComplete;
  return el;
}

/** The sections below the fold follow the first frame (FRAMES-DETAIL-DEFER): wait for them. */
async function settled(el: HTMLElement & { updateComplete: Promise<unknown> }): Promise<void> {
  await vi.waitFor(() => expect((el as unknown as { settled: boolean }).settled).toBe(true));
  await el.updateComplete;
}

const detail = async (r: Rig, id: string): Promise<AfFrameDetail> => {
  const el = await mount<AfFrameDetail>(r, "af-frame-detail", { deviceId: id, basePath: "/af" });
  await settled(el);
  return el;
};

/** Replace one frame in the store (a fresh entry, so the element sees the change). */
function patchFrame(r: Rig, id: string, change: (f: FrameEntry) => FrameEntry): FrameEntry {
  const frames = r.store.state.frames.map((f) => (f.info.device_id === id ? change(structuredClone(f)) : f));
  r.store.state = { ...r.store.state, frames };
  return r.store.frame(id)!;
}

const text = (el: Element | null | undefined): string => el?.textContent?.replace(/\s+/g, " ").trim() ?? "";

/** The component's own stylesheet (the last entry, after the shared base styles). */
function ownCss(cls: unknown): string {
  const list = [(cls as { styles: unknown }).styles].flat(3) as { cssText?: string }[];
  return list.at(-1)?.cssText ?? "";
}

function cssOf(cls: unknown): string {
  return [(cls as { styles: unknown }).styles]
    .flat(3)
    .map((s) => (s as { cssText?: string }).cssText ?? "")
    .join("\n");
}

function delivery(phase: DeliveryEntry["phase"], deviceId: string, overrides: Partial<DeliveryEntry> = {}): DeliveryEntry {
  return {
    id: `d-${phase}`,
    device_id: deviceId,
    image_id: "img-0001",
    variant_key: "v",
    priority: 0,
    phase,
    created_at: new Date(Date.now() - 20_000).toISOString(),
    updated_at: new Date(Date.now() - 5_000).toISOString(),
    source: "manual",
    fit: "cover",
    temporary_seconds: null,
    error: null,
    timings: {},
    image_title: "Dünen",
    image_thumb_url: null,
    image_avg_color: null,
    ...overrides,
  };
}

beforeAll(() => setLanguage("de"));

afterEach(() => {
  document.body.innerHTML = "";
  setLanguage("de");
});

/* ------------------------------------------------------------------ FRAMES-1 Umdrehen */

describe("frame detail: Umdrehen next to the current picture", () => {
  const flipButton = (el: AfFrameDetail): HTMLElement | null => el.shadowRoot?.querySelector(".caption .flip af-button") ?? null;
  /** Counts how often the preview turns half way round. */
  const turns = () => vi.spyOn(AfFrameDetail.prototype as unknown as { playFlip: () => Promise<void> }, "playFlip");
  afterEach(() => vi.restoreAllMocks());

  for (const gen of [1, 2] as const) {
    for (const mounting of [0, 90, 180, 270]) {
      for (const size of ["wide", "narrow"] as const) {
        it(`Gen ${gen}, mounting ${mounting}, ${size}: one tap turns by 180, a second tap undoes`, async () => {
          const r = await rig({ size });
          const id = gen === 1 ? "AA0000000001" : "AA0000000003";
          patchFrame(r, id, (f) => ({ ...f, info: { ...f.info, mounting } }));
          const el = await detail(r, id);
          const turned = turns();
          const button = flipButton(el);
          expect(text(el.shadowRoot?.querySelector(".caption .flip"))).toBe("Steht auf dem Kopf? Umdrehen");
          expect(button?.getAttribute("aria-label")).toContain("um 180° drehen");
          button!.click();
          await vi.waitFor(() => expect(r.store.frame(id)?.info.mounting).toBe(flipped(mounting)));
          expect(r.calls.filter((c) => c.type === UPDATE).map((c) => c.payload)).toEqual([{ device_id: id, mounting: flipped(mounting) }]);
          // the orientation stays: portrait stays portrait, landscape stays landscape
          expect(flipped(mounting) % 180).toBe(mounting % 180);
          await el.updateComplete;
          expect((el as unknown as { flipping: boolean }).flipping).toBe(false);
          // the preview turned once for the tap, not again when the server's answer reached the store
          expect(turned).toHaveBeenCalledTimes(1);
          flipButton(el)!.click();
          await vi.waitFor(() => expect(r.store.frame(id)?.info.mounting).toBe(mounting));
          await el.updateComplete;
          expect(turned).toHaveBeenCalledTimes(2);
        });
      }
    }
  }

  it("shows the write on its way and takes no second tap meanwhile", async () => {
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    const r = await rig({ updateGate: gate });
    const el = await detail(r, "AA0000000002");
    const turned = turns();
    flipButton(el)!.click();
    await el.updateComplete;
    expect(flipButton(el)?.hasAttribute("loading")).toBe(true);
    // the preview turns live, before the server answers
    expect(turned).toHaveBeenCalledTimes(1);
    flipButton(el)!.click();
    expect(r.calls.filter((c) => c.type === UPDATE)).toHaveLength(1);
    release();
    await vi.waitFor(() => expect(flipButton(el)?.hasAttribute("loading")).toBe(false));
    expect(r.store.frame("AA0000000002")?.info.mounting).toBe(270);
    await el.updateComplete;
    expect(turned).toHaveBeenCalledTimes(1);
  });

  for (const size of ["wide", "narrow"] as const)
    it(`a failed write keeps the mounting, says why and lets the user try again (${size})`, async () => {
      const r = await rig({ size, updateError: "frame_busy" });
      const el = await detail(r, "AA0000000002");
      const turned = turns();
      flipButton(el)!.click();
      await vi.waitFor(() => expect(r.store.state.toasts.at(-1)?.tone).toBe("red"));
      expect(r.store.state.toasts.at(-1)?.text).toContain("frame_busy");
      expect(r.store.frame("AA0000000002")?.info.mounting).toBe(90);
      await el.updateComplete;
      expect(flipButton(el)?.hasAttribute("loading")).toBe(false);
      // turned on the tap, turned back on the failure, nothing more
      expect(turned).toHaveBeenCalledTimes(2);
    });

  it("a mounting changed elsewhere turns the preview once", async () => {
    const r = await rig();
    const el = await detail(r, "AA0000000002");
    const turned = turns();
    const entry = structuredClone(r.store.frame("AA0000000002")!);
    r.store.applyFrame({ ...entry, info: { ...entry.info, mounting: 270 } });
    await vi.waitFor(() => expect(turned).toHaveBeenCalledTimes(1));
    await el.updateComplete;
    expect(turned).toHaveBeenCalledTimes(1);
  });

  for (const size of ["wide", "narrow"] as const)
    it(`is left out for non-admins (${size})`, async () => {
      const r = await rig({ size });
      r.store.state = { ...r.store.state, isAdmin: false };
      const el = await detail(r, "AA0000000001");
      expect(el.shadowRoot?.querySelector(".caption")).toBeTruthy();
      expect(flipButton(el)).toBeNull();
    });

  it("en: names the action in English", async () => {
    setLanguage("en");
    const r = await rig({ size: "narrow" });
    const el = await detail(r, "AA0000000003");
    expect(text(el.shadowRoot?.querySelector(".caption .flip"))).toBe("Upside down? Turn over");
  });

  it("sits under the lagging cloud report too, after its recheck", async () => {
    const r = await rig();
    patchFrame(r, "AA0000000001", (f) => ({ ...f, reported_may_lag: true }));
    const el = await detail(r, "AA0000000001");
    const caption = el.shadowRoot?.querySelector(".caption");
    const kids = [...(caption?.children ?? [])].map((c) => c.className);
    expect(kids.indexOf("flip")).toBeGreaterThan(kids.findIndex((k) => k.includes("recheck")));
  });
});

/* ------------------------------------------------------------------ FRAMES-2 plate */

describe("frame plate: never cuts the state or the offline time", () => {
  const states: [string, (r: Rig, id: string) => void][] = [
    ["online", () => undefined],
    ["offline with time", (r, id) => patchFrame(r, id, (f) => ({ ...f, status: { ...f.status!, online: false } }))],
    ["preparing", (r, id) => (r.store.state = { ...r.store.state, deliveries: [delivery("preparing", id)] })],
    ["sending", (r, id) => (r.store.state = { ...r.store.state, deliveries: [delivery("uploading", id)] })],
    ["failed", (r, id) => (r.store.state = { ...r.store.state, deliveries: [delivery("failed", id, { error: "x" })] })],
    ["stuck", (r, id) => (r.store.state = { ...r.store.state, deliveries: [delivery("preparing", id, { created_at: new Date(Date.now() - 3 * 3_600_000).toISOString() })] })],
    ["unknown", (r, id) => patchFrame(r, id, (f) => ({ ...f, status: null }))],
  ];
  for (const lang of ["de", "en"]) {
    for (const [name, setup] of states) {
      it(`${name}, ${lang}: the whole state text is on the plate`, async () => {
        setLanguage(lang);
        const r = await rig();
        const id = "AA0000000003";
        setup(r, id);
        const unit = await mount<AfFrameUnit>(r, "af-frame-unit", { deviceId: id });
        const entry = r.store.frame(id)!;
        const expected = frameState({ entry, delivery: r.store.activeDelivery(id), nowMs: Date.now() }).text;
        const state = frameState({ entry, delivery: r.store.activeDelivery(id), nowMs: Date.now() });
        // a frame that simply shows its picture has no state word
        if (state.kind === "shown" || state.kind === "reported") expect(unit.shadowRoot?.querySelector(".state")).toBeNull();
        else expect(text(unit.shadowRoot?.querySelector(".state span:last-child"))).toBe(expected.replace(/\s+/g, " "));
        const sub = unit.shadowRoot?.querySelector(".sub");
        if (entry.current_title) expect(sub?.getAttribute("title")).toBe(entry.current_title);
      });
    }
  }

  it("lets the state line wrap and the title take two lines instead of an ellipsis", async () => {
    const { AfFrameUnit } = await import("../src/views/frames/frame-unit");
    const css = ownCss(AfFrameUnit);
    expect(css).not.toMatch(/text-overflow:\s*ellipsis/);
    expect(css).not.toMatch(/white-space:\s*nowrap/);
    expect(css).not.toMatch(/\.line\.state\s*\{[^}]*flex-wrap:\s*nowrap/);
    // the headline: two balanced lines, broken between whole words (fitTitles ends a longer one on a whole word)
    const art = css.match(/\.art\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(art).toMatch(/max-height:\s*2lh/);
    expect(art).toMatch(/text-wrap:\s*balance/);
    expect(art).not.toMatch(/line-clamp|overflow-wrap:\s*anywhere|hyphens:\s*auto/);
  });

  for (const width of [390, 768, 1024, 1440]) {
    it(`at ${width} px: the item's frame is ${width < 600 ? "narrow" : width < 1100 ? "medium" : "wide"}`, async () => {
      const r = await rig();
      const view = await mount<AfViewFrames>(r, "af-view-frames", { route: { section: "frames", params: [], path: "/frames", query: {} }, basePath: "/af" });
      (view as unknown as { measure(a: number): void }).measure(width);
      await view.updateComplete;
      expect(view.hasAttribute("narrow")).toBe(width < 600);
      expect(view.hasAttribute("wide")).toBe(width >= 1100);
      const units = [...(view.shadowRoot?.querySelectorAll("af-frame-unit") ?? [])] as AfFrameUnit[];
      expect(units.length).toBeGreaterThan(0);
      const size = width < 600 ? "narrow" : width < 1100 ? "medium" : "wide";
      expect(units.every((u) => u.size === size)).toBe(true);
      // the library column leaves the phone page and stands beside the board from 1100 px
      expect(view.shadowRoot?.querySelector("af-frames-tray") === null).toBe(width < 600);
    });
  }
});

/* ------------------------------------------------------------------ FRAMES-3 room headers */

/* ------------------------------------------------------------------ FRAMES-4 and 5 page header and empty wall */

describe("frames list: page header and empty wall", () => {
  const list = (r: Rig): Promise<AfViewFrames> => mount<AfViewFrames>(r, "af-view-frames", { route: { section: "frames", params: [], path: "/frames", query: {} }, basePath: "/af" });
  const cardStates = async (v: AfViewFrames): Promise<string[]> => {
    const units = [...(v.shadowRoot?.querySelectorAll<AfFrameUnit>("af-frame-unit") ?? [])];
    await Promise.all(units.map((u) => u.updateComplete));
    return units.map((u) => text(u.shadowRoot?.querySelector(".state span:last-child")));
  };
  const header = (v: AfViewFrames): (HTMLElement & { heading: string; fact: string; problem: boolean }) | null => v.shadowRoot?.querySelector("af-page-header") ?? null;

  it("opens with the page title and the state sentence as its fact (one offline: a problem)", async () => {
    const r = await rig();
    const v = await list(r);
    expect(header(v)?.heading).toBe("Rahmen");
    // the fixture's frames are mid job: the summary counts them as their cards show them
    expect(header(v)?.fact).toMatch(/^Bett ist seit \d{1,2}:\d{2} offline\. Die anderen 3 Rahmen sind online\.$/);
    expect(await cardStates(v)).toEqual(expect.arrayContaining(["Dauert zu lang"]));
    expect(header(v)?.problem).toBe(true);
    expect(header(v)?.querySelector("af-button")).toBeNull();
  });

  it("all online: a calm fact with the next change", async () => {
    const r = await rig();
    r.store.state = { ...r.store.state, frames: r.store.state.frames.map((f) => ({ ...f, status: f.status ? { ...f.status, online: true, battery: 90 } : f.status })) };
    const v = await list(r);
    // the summary uses the cards' words, never "alle online": every frame is mid job in the fixture
    expect(header(v)?.fact).toMatch(/^4 Rahmen: 3 im Wechsel und 1 dauert zu lang\. Als Nächstes wechselt/);
    const cards = await cardStates(v);
    expect(cards.filter((c) => c === "Dauert zu lang")).toHaveLength(1);
    expect(cards.filter((c) => /^(Angezeigt|Gemeldet)/.test(c))).toEqual([]);
    // once the jobs are done the same frames read as their pictures
    r.store.state = { ...r.store.state, deliveries: [] };
    v.requestUpdate();
    await v.updateComplete;
    expect(header(v)?.fact).toMatch(/^4 Rahmen: 2 zeigen ein Bild, 1 vorübergehend und 1 ohne Meldung\. /);
    expect(header(v)?.fact).not.toMatch(/online/);
    expect(header(v)?.problem).toBe(false);
  });

  it("all offline: Erneut prüfen sits in the header", async () => {
    const r = await rig();
    r.store.state = { ...r.store.state, frames: r.store.state.frames.map((f) => ({ ...f, status: f.status ? { ...f.status, online: false } : f.status })) };
    const v = await list(r);
    expect(header(v)?.heading).toBe("Rahmen");
    const button = header(v)?.querySelector("af-button");
    expect(text(button)).toBe("Erneut prüfen");
    expect(button?.getAttribute("variant")).toBe("primary");
    expect(header(v)?.fact).toMatch(/^Kein Rahmen erreichbar\. Seit \d{1,2}:\d{2} meldet sich keiner deiner 4\u00a0Rahmen/);
  });

  it("empty: the statement and its three causes on the page ground, no drawn frame", async () => {
    const r = await rig();
    r.store.state = { ...r.store.state, frames: [] };
    const v = await list(r);
    const empty = v.shadowRoot!.querySelector("af-empty") as (HTMLElement & { headline: string; causes: string[] }) | null;
    expect(empty?.headline).toBe("Noch keine Rahmen");
    expect(empty?.causes).toHaveLength(3);
    expect(v.shadowRoot!.querySelector("af-frame")).toBeNull();
    expect(empty?.querySelector("af-button[variant=primary]")?.getAttribute("icon")).toBe("rotate");
  });
});

/* ------------------------------------------------------------------ FRAMES-6 control bar on narrow */

describe("frame detail: the control bar at 390 px", () => {
  for (const lang of ["de", "en"]) {
    it(`${lang}: a short pick label and the full position`, async () => {
      setLanguage(lang);
      const r = await rig({ size: "narrow" });
      const el = await detail(r, "AA0000000003");
      const inner = el as unknown as { width: number; resize: ResizeObserver };
      inner.resize.disconnect();
      inner.width = 390;
      await el.updateComplete;
      expect(text(el.shadowRoot?.querySelector(".control .pick"))).toBe(lang === "de" ? "Bild wählen" : "Choose");
      await vi.waitFor(() => expect(text(el.shadowRoot?.querySelector(".pos"))).toMatch(/^\d+ \/ \d+$/));
      inner.width = 1024;
      await el.updateComplete;
      expect(text(el.shadowRoot?.querySelector(".control .pick"))).toBe(lang === "de" ? "Bild wählen" : "Choose image");
    });
  }

  it("never truncates the position", async () => {
    const { AfFrameDetail } = await import("../src/views/frames/frame-detail");
    const css = cssOf(AfFrameDetail);
    const pos = css.match(/\.one \.pos\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(pos).toMatch(/min-width:\s*max-content/);
    expect(pos).not.toMatch(/ellipsis|overflow:\s*hidden/);
  });
});

/* ------------------------------------------------------------------ FRAMES-7 album strip */

describe("album strip: no cut captions, the title in the tooltip", () => {
  const entries = [
    { image_index: 1, on_frame: false, title: "Morgenlicht über dem Fjord", proxied_thumb_url: "/a" },
    { image_index: 2, on_frame: true, title: null, proxied_thumb_url: "/b" },
  ];
  for (const gen1 of [false, true]) {
    for (const lang of ["de", "en"]) {
      it(`gen1 ${gen1}, ${lang}`, async () => {
        setLanguage(lang);
        const r = await rig();
        const album = await mount<AfFrameAlbum>(r, "af-frame-album", { load: { status: "ready", entries, capacity: 10 }, gen1, titles: !gen1 });
        const root = album.shadowRoot!;
        expect(root.querySelector(".caption")).toBeNull();
        const tips = [...root.querySelectorAll("af-tooltip")].map((t) => t.getAttribute("text"));
        expect(tips).toEqual(lang === "de" ? ["Morgenlicht über dem Fjord", "Bild 2, wird angezeigt"] : ["Morgenlicht über dem Fjord", "Image 2, showing now"]);
        // the list owns its items directly: the item holds the tooltip, the cell inside it carries the name
        expect([...root.querySelectorAll(".strip > [role=listitem] > af-tooltip > .cell")].map((c) => c.getAttribute("aria-label"))).toEqual(tips);
      });
    }
  }
});

describe("album strip: a picture opens its library copy, a trashed copy is said", () => {
  const entries = [
    { image_index: 1, on_frame: true, title: "Reiter", proxied_thumb_url: "/a", image_id: "img-a", in_trash: false },
    { image_index: 2, on_frame: false, title: "Reiter", proxied_thumb_url: "/b", image_id: "img-b", in_trash: true },
    { image_index: 3, on_frame: false, title: null, proxied_thumb_url: "/c", image_id: null, in_trash: false },
  ];

  it("links each copied picture to the library viewer with the pointer, the uncopied one stays a plain tile", async () => {
    setLanguage("de");
    const r = await rig();
    const album = await mount<AfFrameAlbum>(r, "af-frame-album", { load: { status: "ready", entries, capacity: 10 }, basePath: "/artframe-studio" });
    const root = album.shadowRoot!;
    const links = [...root.querySelectorAll<HTMLAnchorElement>("a.cell")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/artframe-studio/library/image/img-a", "/artframe-studio/library/image/img-b"]);
    expect(links.map((a) => a.getAttribute("aria-label"))).toEqual(["Reiter, wird angezeigt. In der Bibliothek öffnen", "Reiter, Kopie im Papierkorb. In der Bibliothek öffnen"]);
    expect(root.querySelectorAll("div.cell").length).toBe(1);
    const { AfFrameAlbum: Album } = await import("../src/views/frames/frame-album");
    expect(cssOf(Album)).toMatch(/a\.cell\s*\{[^}]*cursor:\s*pointer/);
    // the hover cue is the picture mask of every picture in the panel, on the link itself
    expect(cssOf(Album)).toMatch(/a\.cell::after\s*\{[^}]*background:\s*var\(--af-layer-hover\)[^}]*opacity:\s*0;/);
    expect(cssOf(Album)).toMatch(/@media \(hover: hover\)\s*\{\s*a\.cell:hover::after\s*\{\s*opacity:\s*1;/);
  });

  it("marks the trashed copy and says once that it is still on the frame", async () => {
    setLanguage("de");
    const r = await rig();
    const album = await mount<AfFrameAlbum>(r, "af-frame-album", { load: { status: "ready", entries, capacity: 10 }, basePath: "" });
    const root = album.shadowRoot!;
    expect([...root.querySelectorAll(".cell")].map((c) => c.classList.contains("trashed"))).toEqual([false, true, false]);
    expect(root.querySelectorAll(".cell .mark").length).toBe(1);
    const note = root.querySelector("af-notice.trash-note")!;
    expect(note.getAttribute("text")).toBe("Ein Bild liegt im Papierkorb, ist aber noch auf dem Rahmen.");
    expect(note.getAttribute("detail")).toBeNull();
  });

  it("says nothing when no copy is in the trash", async () => {
    setLanguage("de");
    const r = await rig();
    const clean = entries.map((e) => ({ ...e, in_trash: false }));
    const album = await mount<AfFrameAlbum>(r, "af-frame-album", { load: { status: "ready", entries: clean, capacity: 10 } });
    expect(album.shadowRoot!.querySelector("af-notice.trash-note")).toBeNull();
  });
});

/* ------------------------------------------------------------------ FRAMES-8 heading */

describe("frame name heading in the page type", () => {
  it("on the detail", async () => {
    const { AfFrameDetail } = await import("../src/views/frames/frame-detail");
    for (const cls of [AfFrameDetail]) {
      const h1 = cssOf(cls).match(/(?:^|\n|\})\s*h1\s*\{([^}]*)\}/)?.[1] ?? "";
      expect(h1).toMatch(/font:\s*var\(--af-type-page\)/);
    }
    expect(cssOf(AfFrameDetail)).not.toMatch(/\.one h1\s*\{/);
  });
});

/* ------------------------------------------------------------------ FRAMES-9 hangs line */

describe("frame detail: how and where it hangs", () => {
  const cases: [string, number, string[], string, string][] = [
    ["portrait on two walls", 0, ["Büro", "Schlafzimmer"], "Hochformat, an den Wänden Büro und Schlafzimmer", "Portrait, on the walls Büro and Schlafzimmer"],
    ["landscape on two walls", 90, ["Büro", "Schlafzimmer"], "Querformat, an den Wänden Büro und Schlafzimmer", "Landscape, on the walls Büro and Schlafzimmer"],
    ["portrait on one wall", 180, ["Flur"], "Hochformat, an der Wand Flur", "Portrait, on the wall Flur"],
    ["landscape on one wall", 270, ["Flur"], "Querformat, an der Wand Flur", "Landscape, on the wall Flur"],
    ["portrait on no wall", 0, [], "Hochformat, an keiner Wand", "Portrait, on no wall"],
    ["landscape on no wall", 90, [], "Querformat, an keiner Wand", "Landscape, on no wall"],
    // the default place ("Alle Rahmen") is no Ort: a frame only there says how it hangs, nothing about a wall
    ["portrait on the default place only", 0, ["*Alle Rahmen"], "Hochformat", "Portrait"],
    ["landscape on the default and a named place", 90, ["*Alle Rahmen", "Flur"], "Querformat, an der Wand Flur", "Landscape, on the wall Flur"],
  ];
  for (const [name, mounting, walls, de, en] of cases) {
    for (const lang of ["de", "en"]) {
      it(`${name}, ${lang}`, async () => {
        setLanguage(lang);
        const r = await rig();
        const id = "AA0000000003";
        patchFrame(r, id, (f) => ({ ...f, info: { ...f.info, mounting } }));
        const places = walls.map((w, i) => ({
          id: `p${i}`,
          name: w.replace("*", ""),
          default_name: w.startsWith("*"),
          background_id: null,
          order: i,
          placements: [{ device_id: id, x: 0.5, y: 0.5, width: 0.1, rotation: 0 }],
        }));
        r.store.state = { ...r.store.state, places: places as never };
        const el = await detail(r, id);
        expect(text(el.shadowRoot?.querySelector(".hangs"))).toBe(lang === "de" ? de : en);
      });
    }
  }
});

/* ------------------------------------------------------------------ FRAMES-10 and 11 next change */

describe("next change: the schedule in plain text, clock times with a day word", () => {
  it("detail: the schedule of the frame, never as a picture title", async () => {
    const r = await rig();
    const el = await detail(r, "AA0000000001");
    const shows = el.shadowRoot?.querySelector("af-frame-shows")?.shadowRoot;
    expect(shows?.querySelector(".next-title")).toBeNull();
    expect(text(shows?.querySelector(".sentence"))).toBe("Wechselt alle 4 Stunden zum nächsten Bild aus dem Album „Abstrakt“.");
    expect(text(shows?.querySelector('af-notice[tone="warning"]'))).toBe("");
  });

  it("detail: without a stored rotation the section says nothing runs and keeps the backend's plan out of it", async () => {
    const r = await rig();
    r.store.state = { ...r.store.state, rotations: [] };
    const el = await detail(r, "AA0000000001");
    const shows = el.shadowRoot?.querySelector("af-frame-shows")?.shadowRoot;
    expect(text(shows?.querySelector(".sentence"))).toContain("Keine Diashow");
  });

  const at = (base: Date, dayOffset: number, h: number, m: number): string => {
    const d = new Date(base);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(h, m, 0, 0);
    return d.toISOString();
  };
  const now = new Date(2026, 11, 10, 21, 30).getTime();
  const cases: [string, string, string, string][] = [
    ["today", at(new Date(now), 0, 23, 6), "Heute um 23:06", "Today at 11:06 PM"],
    ["tomorrow", at(new Date(now), 1, 7, 0), "Morgen um 7:00", "Tomorrow at 7:00 AM"],
    ["just after midnight", at(new Date(now), 1, 0, 1), "Morgen um 0:01", "Tomorrow at 12:01 AM"],
  ];
  for (const [name, iso, de, en] of cases) {
    it(`whenText ${name}`, () => {
      setLanguage("de");
      expect(whenText(iso, now)).toBe(de);
      setLanguage("en");
      expect(whenText(iso, now).replace(/ /g, " ")).toBe(en);
    });
  }

  for (const lang of ["de", "en"]) {
    it(`plate, ${lang}: day word and time, then the schedule`, async () => {
      setLanguage(lang);
      const r = await rig();
      const unit = await mount<AfFrameUnit>(r, "af-frame-unit", { deviceId: "AA0000000001" });
      const line = text(unit.shadowRoot?.querySelector(".line.next"));
      expect(line).toMatch(lang === "de" ? /^(Heute|Morgen) um \d{1,2}:\d\d Diashow Abstrakt$/ : /^(Today|Tomorrow) at .+ Slideshow Abstrakt$/);
    });
  }
});

/* ------------------------------------------------------------------ FRAMES-12 back in the toolbar */

describe("narrow frame detail: back chevron in the toolbar", () => {
  const backEvent = (detail: ToolbarBack): boolean => window.dispatchEvent(new CustomEvent(TOOLBAR_BACK_EVENT, { detail }));

  async function toolbar(pageTitle: string): Promise<AfToolbar> {
    const tb = document.createElement("af-toolbar") as AfToolbar;
    tb.size = "narrow";
    tb.haMenu = true;
    tb.pageTitle = pageTitle;
    document.body.append(tb);
    await tb.updateComplete;
    return tb;
  }

  it("swaps the menu button for the chevron while the pushed page is shown, and it leads back", async () => {
    const tb = await toolbar("Sofa");
    expect(tb.shadowRoot?.querySelector("af-icon-button[icon=menu]")).toBeTruthy();
    backEvent({ title: "Sofa", href: "/af/frames", label: "Zu den Rahmen" });
    await tb.updateComplete;
    const back = tb.shadowRoot?.querySelector("af-icon-button.back") as HTMLElement | null;
    expect(back?.getAttribute("icon")).toBe("previous");
    expect(back?.getAttribute("label")).toBe("Zu den Rahmen");
    expect(tb.shadowRoot?.querySelector("af-icon-button[icon=menu]")).toBeNull();
    const go = vi.fn();
    tb.addEventListener("af-navigate", ((e: CustomEvent<string>) => go(e.detail)) as EventListener);
    back!.click();
    expect(go).toHaveBeenCalledWith("/af/frames");
  });

  it("shows the menu again on another page title and after the page leaves", async () => {
    const tb = await toolbar("Sofa");
    backEvent({ title: "Sofa", href: "/af/frames" });
    tb.pageTitle = "Rahmen";
    await tb.updateComplete;
    expect(tb.shadowRoot?.querySelector(".back")).toBeNull();
    tb.pageTitle = "Sofa";
    await tb.updateComplete;
    expect(tb.shadowRoot?.querySelector(".back")).toBeTruthy();
    backEvent({ title: "Sofa", href: null });
    await tb.updateComplete;
    expect(tb.shadowRoot?.querySelector(".back")).toBeNull();
    expect(tb.shadowRoot?.querySelector("af-icon-button[icon=menu]")).toBeTruthy();
  });

  it("wide toolbar never shows the chevron", async () => {
    const tb = await toolbar("Sofa");
    tb.size = "wide";
    backEvent({ title: "Sofa", href: "/af/frames" });
    await tb.updateComplete;
    expect(tb.shadowRoot?.querySelector(".back")).toBeNull();
  });

  it("deep link or reload: the detail names the frame and announces the way back; leaving withdraws it", async () => {
    const backs: ToolbarBack[] = [];
    const onBack = (e: Event): number => backs.push((e as CustomEvent<ToolbarBack>).detail);
    window.addEventListener(TOOLBAR_BACK_EVENT, onBack);
    const r = await rig({ size: "narrow" });
    const specs: (ToolbarSpec | null)[] = [];
    r.host.addEventListener(TOOLBAR_EVENT, (e) => specs.push((e as CustomEvent<ToolbarSpec | null>).detail));
    const el = await detail(r, "AA0000000003");
    await vi.waitFor(() => expect(specs.at(-1)?.title).toBe("Sofa"));
    expect(backs.at(-1)).toEqual({ title: "Sofa", href: "/af/frames", label: "Zu den Rahmen" });
    // no second back link on the page
    expect(el.shadowRoot?.querySelector("a.back")).toBeNull();
    el.remove();
    expect(backs.at(-1)).toEqual({ title: "Sofa", href: null });
    window.removeEventListener(TOOLBAR_BACK_EVENT, onBack);
  });

  it("wide: keeps the page's own back link and the shell's title", async () => {
    const r = await rig({ size: "wide" });
    const el = await detail(r, "AA0000000003");
    expect(el.shadowRoot?.querySelector("a.back")).toBeTruthy();
  });

  it("Escape goes back to the list, but not while a sheet is open", async () => {
    const r = await rig({ size: "narrow" });
    const el = await detail(r, "AA0000000003");
    const go = vi.fn();
    r.host.addEventListener("af-navigate", ((e: CustomEvent<string>) => go(e.detail)) as EventListener);
    (el as unknown as { pickerOpen: boolean }).pickerOpen = true;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(go).not.toHaveBeenCalled();
    (el as unknown as { pickerOpen: boolean }).pickerOpen = false;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(go).toHaveBeenCalledWith("/af/frames");
    // a kept-alive layer the shell made inert does not react
    go.mockClear();
    r.host.inert = true;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(go).not.toHaveBeenCalled();
  });
});
