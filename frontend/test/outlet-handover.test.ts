// @vitest-environment happy-dom
/**
 * Motion: a page change never shows two pages, nor the bare ground, nor lets a tap of the
 * commit frame reach the old page; the toolbar names the new page in the click's frame and never
 * shows two titles; a skeleton arrives in the colours of the pictures the store holds.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContextProvider } from "@lit/context";
import { LitElement, html } from "lit";
import "../src/components/af-router-outlet";
import "../src/components/af-toolbar";
import { libraryTints } from "../src/components/af-view-skeleton";
import type { AfRouterOutlet, OutletCommit } from "../src/components/af-router-outlet";
import { CUT_IN, WAIT_DIM } from "../src/components/outlet-engine";
import { storeContext, type Store } from "../src/data/store";
import type { NavDirection } from "../src/nav";
import { DUR } from "../src/styles/motion";
import { VIEWS } from "../src/views/registry";

class HandoverPage extends LitElement {
  override render() {
    return html`<button>tap</button>`;
  }
}
customElements.define("af-handover-page", HandoverPage);

const entry = (key: string, section: "wall" | "frames" = "wall", params: string[] = [key]) => ({
  key,
  def: { tag: "af-handover-page", load: () => Promise.resolve(), titleKey: "nav.wall", pageTitle: VIEWS.frames.pageTitle },
  route: { section, params, path: `/${section}/${params.join("/")}`, query: {} },
  basePath: "/x",
});

interface FakeAnim {
  el: Element;
  frames: Keyframe[];
  fill: string;
  cancelled: boolean;
  reversed: boolean;
  finish: () => void;
}
let anims: FakeAnim[] = [];

/** WAAPI stand-in: animations run until the test finishes them, like a compositor fade the main thread waits for. */
function stubAnimate(): void {
  anims = [];
  vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(function (this: HTMLElement, frames, opts) {
    let done: () => void = () => undefined;
    const finished = new Promise<Animation>((ok) => (done = () => ok(a as unknown as Animation)));
    const rec: FakeAnim = { el: this, frames: frames as Keyframe[], fill: (opts as KeyframeAnimationOptions).fill as string, cancelled: false, reversed: false, finish: () => done() };
    const a = {
      finished,
      ready: Promise.resolve(),
      currentTime: 0,
      effect: { updateTiming: () => undefined },
      cancel: () => (rec.cancelled = true),
      reverse: () => (rec.reversed = true),
      pause: () => undefined,
      commitStyles: () => undefined,
    };
    anims.push(rec);
    return a as unknown as Animation;
  });
}

const layerOf = (outlet: AfRouterOutlet, key: string) => outlet.shadowRoot!.querySelector<HTMLElement>(`section[data-key="${key}"]`)!;
const ticks = async (n = 5) => {
  for (let i = 0; i < n; i += 1) await Promise.resolve();
};

async function mounted(narrow: boolean, store?: Partial<Store>): Promise<{ outlet: AfRouterOutlet; commits: OutletCommit[] }> {
  const host = document.createElement("div");
  document.body.append(host);
  if (store) new ContextProvider(host, { context: storeContext, initialValue: store as Store });
  const outlet = document.createElement("af-router-outlet") as AfRouterOutlet;
  outlet.narrow = narrow;
  host.append(outlet);
  await outlet.updateComplete;
  const commits: OutletCommit[] = [];
  outlet.addEventListener("af-outlet-commit", (e) => commits.push((e as CustomEvent<OutletCommit>).detail));
  await outlet.show(entry("a"), { direction: "none" });
  return { outlet, commits };
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  // a page change publishes its phases after the next paint: let that run while there still is a window
  await new Promise((ok) => setTimeout(ok, DUR.hold));
});

describe("the old page never comes back (it showed through the new page when its fade ended first)", () => {
  it.each([
    ["narrow", true, "forward"],
    ["narrow", true, "back"],
    ["narrow", true, "replace"],
    ["wide", false, "forward"],
    ["wide", false, "back"],
    ["wide", false, "replace"],
    ["wide", false, "push"],
    ["wide", false, "pop"],
  ] as const)("%s %s: the leaving page rests at opacity 0 under its animation, until it is hidden", async (_n, narrow, direction) => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 4));
    stubAnimate();
    const { outlet } = await mounted(narrow);
    const done = outlet.show(entry("b"), { direction: direction as NavDirection });
    await new Promise((ok) => setTimeout(ok, DUR.hold + 60));
    const a = layerOf(outlet, "a");
    expect(a.dataset.state).toBe("outgoing");
    expect(a.style.opacity, "its rest is where its role ends").toBe("0");
    for (const x of anims) x.finish();
    await done;
    expect(a.dataset.state).toBe("hidden");
    expect(a.style.opacity, "at rest nothing is left inline").toBe("");
  });

  it("a container push moves the list without fading it: it keeps its rest opacity", async () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 4));
    stubAnimate();
    const { outlet } = await mounted(true);
    void outlet.show(entry("b"), { direction: "push" });
    await ticks();
    expect(layerOf(outlet, "a").style.opacity).toBe("");
  });

  it("wide: the old page dims while the new one gets ready, then leaves in the frame the new one shows", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    stubAnimate();
    const { outlet } = await mounted(false);
    void outlet.show(entry("b"), { direction: "forward" });
    await ticks();
    const dim = anims.find((x) => x.el === layerOf(outlet, "a"))!;
    expect(dim.frames.at(-1)!.opacity, "dims, never to the ground").toBe(WAIT_DIM);
    expect(dim.fill).toBe("forwards");
    expect(layerOf(outlet, "b").style.opacity, "the new page waits invisible").toBe("0");
    await new Promise((ok) => setTimeout(ok, DUR.hold + 40));
    expect(dim.cancelled, "the dim gives way to the change").toBe(true);
    const inc = anims.find((x) => x.el === layerOf(outlet, "b") && x.frames.some((k) => "opacity" in k))!;
    expect(inc.frames[0]!.opacity, "the new page shows readable in its first frame").toBe(CUT_IN.from.wide);
    const out = anims.filter((x) => x.el === layerOf(outlet, "a") && !x.cancelled);
    expect(
      out.every((x) => x.frames.every((k) => k.opacity === 0)),
      "the old page is gone in that frame",
    ).toBe(true);
  });

  it("going back mid change hands the old page its own rest again and holds the new one at its first frame", async () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 4));
    stubAnimate();
    const { outlet } = await mounted(true);
    void outlet.show(entry("b"), { direction: "forward" });
    await new Promise((ok) => setTimeout(ok, 30));
    expect(layerOf(outlet, "a").style.opacity).toBe("0");
    void outlet.show(entry("a"), { direction: "back" });
    await ticks();
    expect(layerOf(outlet, "a").style.opacity, "plays back to its full rest").toBe("");
    // played back, the new page (its skeleton, shown whole) rests at its first frame: off by its slide
    expect(layerOf(outlet, "b").style.transform).toBe("translateX(12px)");
    expect(layerOf(outlet, "b").style.opacity).toBe("");
    const layerAnims = anims.filter((x) => (x.el as HTMLElement).localName === "section" && !x.cancelled);
    expect(layerAnims.length).toBeGreaterThan(0);
    expect(
      layerAnims.every((x) => x.reversed),
      "both pages play back",
    ).toBe(true);
  });
});

describe("taps in the commit frame", () => {
  const shield = (outlet: AfRouterOutlet) => outlet.shadowRoot!.querySelector<HTMLElement>(".shield")!;

  it.each([
    ["narrow", true],
    ["wide", false],
  ] as const)("%s: a shield over the stack takes the taps until the layers turn inert, then lets them through", async (_n, narrow) => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const { outlet } = await mounted(narrow);
    expect(shield(outlet).hasAttribute("data-on"), "at rest taps reach the page").toBe(false);
    void outlet.show(entry("b"), { direction: "forward" });
    await ticks();
    // the commit frame: the old page is not inert yet, the shield is on
    expect(layerOf(outlet, "a").inert).toBe(false);
    expect(shield(outlet).hasAttribute("data-on")).toBe(true);
    await new Promise((ok) => setTimeout(ok, DUR.hold + 40));
    expect(layerOf(outlet, "a").inert).toBe(true);
    expect(shield(outlet).hasAttribute("data-on")).toBe(false);
  });

  it("the shield is transparent, over every layer, and catches pointers only while on", () => {
    const css = [customElements.get("af-router-outlet") as unknown as { styles: unknown }]
      .map((c) => [c.styles].flat(Infinity))
      .flat()
      .map((x) => (x as { cssText: string }).cssText)
      .join("\n");
    const rest = css.match(/\.shield\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rest).toMatch(/position:\s*absolute/);
    expect(rest).toMatch(/inset:\s*0/);
    expect(rest).toMatch(/z-index:\s*var\(--af-z-sticky\)/);
    expect(rest).toMatch(/pointer-events:\s*none/);
    expect(rest).not.toMatch(/background/);
    expect(css).toMatch(/\.shield\[data-on\]\s*\{[^}]*pointer-events:\s*auto/);
  });

  it("a cut (no animation) needs no shield", async () => {
    const { outlet } = await mounted(true);
    await outlet.show(entry("b"), { direction: "none" });
    expect(shield(outlet).hasAttribute("data-on")).toBe(false);
  });
});

describe("the toolbar names the new page at commit", () => {
  const store = { frame: (id: string) => (id === "F1" ? ({ info: { name: "Flur" } } as never) : undefined) } as Partial<Store>;

  it("narrow: a frame detail not built yet is named from the store in the commit", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const { outlet, commits } = await mounted(true, store);
    void outlet.show(entry("frames/F1", "frames", ["F1"]), { direction: "push" });
    await ticks();
    expect(commits.at(-1)!.toolbar).toEqual({ title: "Flur", actions: [] });
  });

  it("narrow: a frame the store does not know, or the list, leaves the section title", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const { outlet, commits } = await mounted(true, store);
    void outlet.show(entry("frames/F9", "frames", ["F9"]), { direction: "push" });
    await ticks();
    expect(commits.at(-1)!.toolbar).toBeNull();
    void outlet.show(entry("frames", "frames", []), { direction: "pop" });
    await ticks();
    expect(commits.at(-1)!.toolbar).toBeNull();
  });

  it("wide: the shell's own title (the detail names itself only on a phone)", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const { outlet, commits } = await mounted(false, store);
    void outlet.show(entry("frames/F1", "frames", ["F1"]), { direction: "push" });
    await ticks();
    expect(commits.at(-1)!.toolbar).toBeNull();
  });

  it("outside a store (tests, the kit) nothing is named", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const { outlet, commits } = await mounted(true);
    void outlet.show(entry("frames/F1", "frames", ["F1"]), { direction: "push" });
    await ticks();
    expect(commits.at(-1)!.toolbar).toBeNull();
  });

  it("the frames definition names a detail by its frame and the list not at all", () => {
    const s = store as Store;
    expect(VIEWS.frames.pageTitle!({ section: "frames", params: ["F1"], path: "/frames/F1", query: {} }, s)).toBe("Flur");
    expect(VIEWS.frames.pageTitle!({ section: "frames", params: [], path: "/frames", query: {} }, s)).toBeUndefined();
  });
});

describe("toolbar title: one at a time", () => {
  it.each(["narrow", "wide"] as const)("%s: a new title replaces the old one, never drawn over it", async (size) => {
    stubAnimate();
    const bar = document.createElement("af-toolbar");
    bar.size = size;
    bar.pageTitle = "Rahmen";
    document.body.append(bar);
    await bar.updateComplete;
    bar.pageTitle = "Bibliothek";
    await bar.updateComplete;
    const spans = [...(bar.shadowRoot?.querySelectorAll(".page-title > span") ?? [])].map((s) => s.textContent);
    expect(spans).toEqual(size === "narrow" ? ["Bibliothek"] : []);
    const fade = anims.find((x) => (x.el as HTMLElement).classList?.contains("in"));
    if (size === "narrow") expect(fade!.frames[0]!.opacity, "settles in from a readable opacity").toBe(CUT_IN.from.narrow);
    else expect(fade).toBeUndefined();
  });

  it("the first title and an unchanged one do not animate", async () => {
    stubAnimate();
    const bar = document.createElement("af-toolbar");
    bar.size = "narrow";
    bar.pageTitle = "Rahmen";
    document.body.append(bar);
    await bar.updateComplete;
    bar.budget = 0.5;
    await bar.updateComplete;
    expect(anims.filter((x) => (x.el as HTMLElement).classList?.contains("in"))).toEqual([]);
  });
});

describe("a page whose code is still on its way", () => {
  it("keeps its skeleton on the screen until the page fades in over it", async () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 4));
    const { outlet } = await mounted(false);
    stubAnimate();
    // "loaded" means the page's element is defined
    class ColdPage extends HandoverPage {}
    let arrive: () => void = () => undefined;
    const cold = entry("cold");
    cold.def = {
      ...cold.def,
      tag: "af-cold-page",
      load: () =>
        new Promise<void>((ok) => {
          arrive = () => {
            customElements.define("af-cold-page", ColdPage);
            ok();
          };
        }),
    };
    void outlet.show(cold, { direction: "none" });
    await new Promise((ok) => setTimeout(ok, DUR.wait + DUR.waitMin + 60));
    const gate = layerOf(outlet, "cold").querySelector("af-skeleton-gate")!;
    const drawn = () => gate.shadowRoot!.querySelector(".skeleton") !== null;
    expect(drawn(), "the skeleton shows after the wait").toBe(true);
    arrive();
    const page = () => layerOf(outlet, "cold").querySelector<HTMLElement>("af-cold-page");
    for (let i = 0; i < 100 && !anims.some((x) => x.el === gate); i += 1) {
      expect(drawn(), "nothing takes the skeleton before the page shows").toBe(true);
      await new Promise((ok) => setTimeout(ok, 5));
    }
    expect(
      anims.some((x) => x.el === page()),
      "the page fades in",
    ).toBe(true);
    expect(drawn(), "over the skeleton, not over bare ground").toBe(true);
    for (const x of anims) x.finish();
    await ticks(10);
    expect(gate.isConnected).toBe(false);
  });
});

describe("skeleton tints (the flat grey skeleton read as a blank page)", () => {
  it("takes the average colours of the first pictures the store holds, in order", () => {
    expect(libraryTints([{ avg_color: "#aabbcc" }, { avg_color: "#123" }, { avg_color: "#ffffff" }], 2)).toEqual(["#aabbcc", "#123"]);
  });

  it("never hands anything but a hex colour to a style", () => {
    expect(libraryTints([{ avg_color: "red; background: url(x)" }, { avg_color: null }, {}, { avg_color: "#12345" }, { avg_color: "#abcdef" }], 5)).toEqual(["#abcdef"]);
  });

  it("is empty without data", () => {
    expect(libraryTints(undefined, 18)).toEqual([]);
    expect(libraryTints([], 18)).toEqual([]);
  });

  it.each([
    ["with pictures in the store", ["#aabbcc", "#334455"], ["#aabbcc", "#334455", ""]],
    ["without a library in the store", null, ["", "", ""]],
  ] as const)("the library skeleton's tiles %s", async (_n, colours, expected) => {
    const host = document.createElement("div");
    document.body.append(host);
    const fake = { library: () => (colours ? { images: colours.map((c) => ({ avg_color: c })) } : undefined) } as unknown as Store;
    new ContextProvider(host, { context: storeContext, initialValue: fake });
    const sk = document.createElement("af-view-skeleton") as HTMLElement & { layout: string; updateComplete: Promise<boolean> };
    sk.layout = "library";
    host.append(sk);
    await sk.updateComplete;
    const tiles = [...sk.shadowRoot!.querySelectorAll<HTMLElement>("af-skeleton.tile")];
    expect(tiles).toHaveLength(18);
    expect(tiles.slice(0, 3).map((t) => t.style.background)).toEqual(expected);
  });
});

describe("frame card skeleton tints", () => {
  it.each([
    ["with frames in the store", [{ avg_color: "#aabbcc" }, { avg_color: "#334455" }], ["#aabbcc", "#334455", "", ""]],
    ["without frames", [], ["", "", "", ""]],
  ] as const)("the frames skeleton's cards %s", async (_n, frames, expected) => {
    const host = document.createElement("div");
    document.body.append(host);
    new ContextProvider(host, { context: storeContext, initialValue: { state: { frames } } as unknown as Store });
    const sk = document.createElement("af-view-skeleton") as HTMLElement & { layout: string; updateComplete: Promise<boolean> };
    sk.layout = "frames";
    host.append(sk);
    await sk.updateComplete;
    expect([...sk.shadowRoot!.querySelectorAll<HTMLElement>("af-skeleton.frame")].map((t) => t.style.background)).toEqual(expected);
  });
});
