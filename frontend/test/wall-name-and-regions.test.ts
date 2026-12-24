// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../src/components/af-router-outlet";
import type { AfRouterOutlet } from "../src/components/af-router-outlet";
import { layerPhaseContext, type LayerPhase } from "../src/data/activity";
import { sizeContext } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import "../src/views/wall/wall-view";
import type { AfViewWall } from "../src/views/wall/wall-view";

beforeEach(() => setLanguage("de"));
afterEach(() => document.body.replaceChildren());

const settle = async (el: { updateComplete: Promise<unknown> }): Promise<void> => {
  for (let i = 0; i < 4; i += 1) {
    await el.updateComplete;
    await new Promise((ok) => setTimeout(ok, 0));
  }
};

describe("outlet page regions", () => {
  it("renames the cached layers on a live language change", async () => {
    const outlet = document.createElement("af-router-outlet") as AfRouterOutlet;
    document.body.append(outlet);
    await outlet.updateComplete;
    await outlet.show(
      { key: "a", def: { tag: "af-test-page", load: () => Promise.resolve(), titleKey: "nav.wall" }, route: { section: "wall", params: [], path: "/a", query: {} }, basePath: "/x" },
      { direction: "none" },
    );
    const region = () => outlet.shadowRoot!.querySelector('section[data-key="a"]')!.getAttribute("aria-label");
    expect(region()).toBe("Wand");
    setLanguage("en");
    await outlet.updateComplete;
    expect(region()).toBe("Wall");
  });
});

describe("the wall name field", () => {
  it("stops at the 60 characters the backend takes", async () => {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "default" }));
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
    new ContextProvider(host, { context: layerPhaseContext, initialValue: "active" as LayerPhase });
    const view = document.createElement("af-view-wall") as AfViewWall;
    view.route = { section: "wall", params: [], path: "/wall", query: {} };
    host.append(view);
    document.body.append(host);
    await settle(view);
    (view as unknown as { onMore: (e: CustomEvent<{ id: string }>) => void }).onMore(new CustomEvent("x", { detail: { id: "rename" } }));
    await settle(view);
    expect(view.shadowRoot!.querySelector('af-dialog[heading="Wand umbenennen"] af-field')!.getAttribute("maxlength")).toBe("60");
  });
});
