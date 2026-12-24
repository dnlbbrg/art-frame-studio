// @vitest-environment happy-dom
// The send action of one picture: the library view sends at once to the one frame that takes
// pictures (the dock's ticket shows it, no toast) and opens the send dialog with several frames or none.
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sizeContext } from "../../src/data/layout";
import { createMockTransport } from "../../src/data/mock";
import { Store, storeContext } from "../../src/data/store";
import { setLanguage } from "../../src/i18n";
import { parseRoute } from "../../src/nav";
import "../../src/views/library/strings";
import { PanelError } from "../../src/data/transport";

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
  for (let i = 0; i < 12; i += 1) {
    await new Promise((r) => setTimeout(r, 10));
    await view.updateComplete;
  }
}

async function mount(fixture: string) {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0, fixture }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const view = document.createElement("af-view-library") as unknown as View;
  view.route = parseRoute("/library");
  host.append(view);
  document.body.append(host);
  await settle(view);
  const send = vi.spyOn(store.actions, "send").mockResolvedValue(undefined as never);
  const toast = vi.spyOn(store, "toast");
  const grid = view.shadowRoot!.querySelector("lib-grid")! as HTMLElement & { items: { kind: string; key: string; image?: { id: string } }[] };
  const first = grid.items.find((i) => i.kind === "image")!.image!;
  // the attribute, not the property: lib-send is loaded on first use and may not be upgraded yet
  const dialogOpen = (): boolean => !!view.shadowRoot!.querySelector("lib-send")?.hasAttribute("open");
  return { store, view, grid, first, send, toast, dialogOpen };
}

describe("library view: sending one picture", () => {
  it("sends at once to the one frame that takes pictures, from the tile and from its menu, the dock says it", async () => {
    const { store, view, grid, first, send, toast, dialogOpen } = await mount("tileSendOne");
    const only = store.state.frames[0]!;
    expect(store.state.frames).toHaveLength(1);
    grid.dispatchEvent(new CustomEvent("lib-send", { detail: [first.id], bubbles: true, composed: true }));
    await settle(view);
    expect(send).toHaveBeenCalledWith({ image_ids: [first.id], targets: [only.info.device_id], fit: "cover", temporary_seconds: null });
    // delivery progress never uses a toast: the dock's ticket carries the send
    expect(toast).not.toHaveBeenCalled();
    expect(dialogOpen()).toBe(false);
    grid.dispatchEvent(new CustomEvent("lib-menu", { detail: { id: "send", image: first }, bubbles: true, composed: true }));
    await settle(view);
    expect(send).toHaveBeenCalledTimes(2);
    expect(dialogOpen()).toBe(false);
  });

  it("says only that an offline frame's job waits, never a success toast", async () => {
    const { store, view, grid, first, send, toast } = await mount("tileSendOne");
    const only = store.state.frames[0]!;
    only.status = { ...only.status!, online: false };
    grid.dispatchEvent(new CustomEvent("lib-send", { detail: [first.id], bubbles: true, composed: true }));
    await settle(view);
    expect(send).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(`${only.info.name} ist offline. Das Bild wird gesendet, sobald er wieder online ist.`);
  });

  it("says a failed direct send in a toast", async () => {
    const { view, grid, first, send, toast } = await mount("tileSendOne");
    send.mockRejectedValueOnce(new PanelError("kaputt", "x"));
    grid.dispatchEvent(new CustomEvent("lib-send", { detail: [first.id], bubbles: true, composed: true }));
    await settle(view);
    expect(toast).toHaveBeenCalledWith("Senden fehlgeschlagen: kaputt", { tone: "red" });
  });

  it("opens the send dialog with several frames, sending nothing yet", async () => {
    const { store, view, grid, first, send, dialogOpen } = await mount("default");
    expect(store.state.frames.length).toBeGreaterThan(1);
    grid.dispatchEvent(new CustomEvent("lib-send", { detail: [first.id], bubbles: true, composed: true }));
    await settle(view);
    expect(dialogOpen()).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });

  it("opens the send dialog without a frame that takes pictures, where it says why", async () => {
    const { view, grid, first, send, dialogOpen } = await mount("tileSendNone");
    grid.dispatchEvent(new CustomEvent("lib-send", { detail: [first.id], bubbles: true, composed: true }));
    await settle(view);
    expect(dialogOpen()).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });
});
