// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sizeContext } from "../../src/data/layout";
import { createMockTransport } from "../../src/data/mock";
import { Store, storeContext } from "../../src/data/store";
import { setLanguage } from "../../src/i18n";
import { parseRoute } from "../../src/nav";
import "../../src/views/library/strings";

vi.mock("../../src/editor/gl", async (orig) => ({ ...(await orig<typeof import("../../src/editor/gl")>()), analyseTilt: () => ({ found: false, angle: 0 }) }));

beforeAll(async () => {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  setLanguage("de");
  await import("../../src/views/library/library-view");
});
afterEach(() => document.body.replaceChildren());

type View = HTMLElement & { route: unknown; updateComplete: Promise<boolean> };

async function settle(view: View): Promise<void> {
  // af-studio is a lazy chunk: under a loaded machine its import takes longer than a few frames, so wait for it.
  for (let i = 0; i < 200 && (i < 20 || !customElements.get("af-studio")); i += 1) {
    await new Promise((r) => setTimeout(r, 10));
    await view.updateComplete;
  }
}

async function mount(path: string) {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0 }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const routes: string[] = [];
  host.addEventListener("af-navigate", (e) => routes.push((e as CustomEvent<string>).detail));
  const view = document.createElement("af-view-library") as unknown as View;
  view.route = parseRoute(path);
  host.append(view);
  document.body.append(host);
  await settle(view);
  return { store, view, routes };
}

const studioOf = (view: View): HTMLElement | null => view.shadowRoot!.querySelector("af-studio");
const emptyOf = (studio: HTMLElement): HTMLElement => studio.shadowRoot!.querySelector("af-empty")!;
const headlineOf = (e: HTMLElement): string => e.shadowRoot!.querySelector("[data-headline]")!.textContent!.trim();

describe("the studio inside the library says when its image is gone", () => {
  it("I1: a studio link without an image keeps af-studio and its primary leads to the library", async () => {
    const { view, routes } = await mount("/library/image/nope/studio");
    const studio = studioOf(view)!;
    expect(headlineOf(emptyOf(studio))).toBe("Kein Bild geöffnet");
    (emptyOf(studio).querySelector("af-button") as HTMLElement).click();
    expect(routes.at(-1)).toBe("/library");
  });

  it("I2: an image deleted while the studio is open stays in af-studio as Das Original fehlt", async () => {
    const { view, store, routes } = await mount("/library/image/img-0001/studio");
    const id = "img-0001";
    expect(studioOf(view)).not.toBeNull();
    await store.actions.trashImages([id]);
    await store.actions.purgeImages([id]);
    // the backend pushes this after a purge, the mock does not; without it the store keeps the copy it fetched
    store["applyLibrary"]("deleted", [], [{ id }]);
    await store.loadLibrary({ view: "trash" });
    await settle(view);
    const studio = studioOf(view)!;
    expect(headlineOf(emptyOf(studio))).toBe("Das Original fehlt");
    (emptyOf(studio).querySelector("af-button") as HTMLElement).click();
    expect(routes.at(-1)).toBe("/library");
  });
});
