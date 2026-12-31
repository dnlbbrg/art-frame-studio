// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ArtframeStudioPanel } from "../src/app-shell";
import { isEditorRoute, parseRoute } from "../src/nav";

const STUDIO = "/library/image/img-1/studio";

interface ShellProbe {
  path: string;
  route: { prefix: string; path: string };
  willUpdate(changed: Map<string, unknown>): void;
}

/**
 * A detached shell showing the studio (with its `for` query), whose active view answers the leave
 * question with `guard`. Browser back or Home Assistant then hands over `next` as the new route.
 */
function shell(guard: (href: string) => Promise<boolean> | null) {
  const panel = new ArtframeStudioPanel();
  const asked: string[] = [];
  Object.defineProperty(panel, "outlet", {
    get: () => ({
      activeView: {
        leaveGuard: (href: string) => {
          asked.push(href);
          return guard(href);
        },
      },
    }),
  });
  const p = panel as unknown as ShellProbe & { shownRoute: unknown };
  p.path = STUDIO;
  p.shownRoute = parseRoute(`${STUDIO}?for=AA1`);
  const navigated: string[] = [];
  vi.spyOn(panel, "navigate").mockImplementation((href: string) => void navigated.push(href));
  const handOver = (next: string) => {
    p.route = { prefix: "/artframe-studio", path: next };
    p.willUpdate(new Map([["route", undefined]]));
  };
  return { p, asked, navigated, handOver };
}

afterEach(() => {
  vi.restoreAllMocks();
  history.replaceState(null, "", "/");
});

describe("app shell route guard (browser back and Home Assistant routing)", () => {
  it("holds a new route while the shown view asks, brings the studio address back and goes on after yes", async () => {
    history.replaceState(null, "", "/artframe-studio/library");
    let answer: (ok: boolean) => void = () => undefined;
    const s = shell(() => new Promise<boolean>((r) => (answer = r)));
    const changed = vi.fn();
    window.addEventListener("location-changed", changed);
    s.handOver("/library");
    window.removeEventListener("location-changed", changed);
    expect(s.asked).toEqual(["/artframe-studio/library"]);
    expect(s.p.path).toBe(STUDIO);
    expect(location.pathname + location.search).toBe(`/artframe-studio${STUDIO}?for=AA1`);
    expect(changed).toHaveBeenCalledTimes(1);
    answer(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(s.navigated).toEqual(["/artframe-studio/library"]);
  });

  it("stays on the studio when the answer is keep editing", async () => {
    history.replaceState(null, "", "/artframe-studio/wall");
    const s = shell(() => Promise.resolve(false));
    s.handOver("/wall");
    await Promise.resolve();
    await Promise.resolve();
    expect(s.p.path).toBe(STUDIO);
    expect(s.navigated).toEqual([]);
  });

  it("lets the route through when the view does not guard it", () => {
    const s = shell(() => null);
    s.handOver("/frames");
    expect(s.p.path).toBe("/frames");
  });

  it("never asks for the route it already shows (the address coming back)", () => {
    const s = shell(() => Promise.resolve(true));
    s.handOver(STUDIO);
    expect(s.asked).toEqual([]);
    expect(s.p.path).toBe(STUDIO);
  });

  it("asks for the same page with another query too, with the query in the address", async () => {
    history.replaceState(null, "", "/artframe-studio/schedules/new");
    const s = shell(() => Promise.resolve(true));
    s.p.path = "/schedules/new?copy=rot-1";
    (s.p as unknown as { shownRoute: unknown }).shownRoute = parseRoute("/schedules/new?copy=rot-1");
    s.handOver("/schedules/new");
    expect(s.asked).toEqual(["/artframe-studio/schedules/new"]);
    expect(location.pathname + location.search).toBe("/artframe-studio/schedules/new?copy=rot-1");
    // Home Assistant hands the address that came back over again: no second question
    s.handOver("/schedules/new");
    expect(s.asked).toHaveLength(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(s.navigated).toEqual(["/artframe-studio/schedules/new"]);
    history.replaceState(null, "", "/artframe-studio/schedules/new?copy=rot-2");
    s.handOver("/schedules/new");
    expect(s.asked.at(-1)).toBe("/artframe-studio/schedules/new?copy=rot-2");
  });

  it("outside the panel URL (standalone) holds the route without touching the history", async () => {
    history.replaceState(null, "", "/");
    const push = vi.spyOn(history, "pushState");
    const s = shell(() => Promise.resolve(true));
    s.handOver("/library");
    expect(push).not.toHaveBeenCalled();
    expect(s.p.path).toBe(STUDIO);
    await Promise.resolve();
    await Promise.resolve();
    expect(s.navigated).toEqual(["/artframe-studio/library"]);
  });
});

describe("editor route", () => {
  it.each([
    ["/library/image/img-1/studio", true],
    ["/library/image/img-1/studio?for=AA1&return=frame", true],
    ["/library/image/img-1", false],
    ["/library", false],
    ["/frames/AA1", false],
    ["/wall", false],
  ])("%s is the editor: %s", (path, editor) => {
    expect(isEditorRoute(parseRoute(path))).toBe(editor);
  });
});

describe("editor focus mode", () => {
  /** The shell's chrome on `path` while a view (the kept-alive editor layer) holds focus mode. */
  async function chrome(path: string) {
    const { render } = await import("lit");
    const panel = new ArtframeStudioPanel();
    Object.defineProperty(panel, "parsed", { get: () => parseRoute(path) });
    (panel as unknown as { focusMode: number }).focusMode = 1;
    const host = document.createElement("div");
    render((panel as unknown as { render(): unknown }).render(), host);
    return { toolbar: !!host.querySelector("af-toolbar"), dock: !!host.querySelector("af-dock") };
  }

  it("hides the toolbar on the editor route", async () => {
    expect((await chrome("/library/image/img-1/studio")).toolbar).toBe(false);
  });

  it.each(["/library", "/frames/AA1", "/wall", "/settings"])("keeps the toolbar and the dock on %s when a hidden editor layer still holds focus", async (path) => {
    expect(await chrome(path)).toEqual({ toolbar: true, dock: true });
  });
});

describe("kit page", () => {
  it("floats no dock over the specimens it shows", async () => {
    const { render } = await import("lit");
    const panel = new ArtframeStudioPanel();
    Object.defineProperty(panel, "parsed", { get: () => parseRoute("/kit") });
    const host = document.createElement("div");
    render((panel as unknown as { render(): unknown }).render(), host);
    expect(host.querySelector("af-dock")).toBeNull();
  });
});
