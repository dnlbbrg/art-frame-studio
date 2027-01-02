// @vitest-environment happy-dom
// The direct send answers after a moment: a second click on the same picture in that time sends nothing more, the
// send buttons of that picture show it is working, and the picture can be sent again once the answer is in.
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sizeContext } from "../../src/data/layout";
import { createMockTransport } from "../../src/data/mock";
import { Store, storeContext } from "../../src/data/store";
import { budgetExhaustedText, setLanguage, t } from "../../src/i18n";
import { parseRoute } from "../../src/nav";
import "../../src/views/library/strings";

beforeAll(async () => {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  setLanguage("de");
  await import("../../src/views/library/library-view");
}, 30_000);
afterEach(() => document.body.replaceChildren());

type View = HTMLElement & { route: unknown; updateComplete: Promise<boolean> };

async function settle(view: View): Promise<void> {
  for (let i = 0; i < 12; i += 1) {
    await new Promise((r) => setTimeout(r, 10));
    await view.updateComplete;
  }
}

async function mount(path: string) {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0, fixture: "tileSendOne" }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const view = document.createElement("af-view-library") as unknown as View;
  view.route = parseRoute(path);
  host.append(view);
  document.body.append(host);
  await settle(view);
  let answer!: () => void;
  const gate = new Promise<undefined>((ok) => (answer = () => ok(undefined)));
  const send = vi.spyOn(store.actions, "send").mockReturnValue(gate as never);
  return { store, view, send, answer };
}

const sendEvent = (el: Element, id: string): void => void el.dispatchEvent(new CustomEvent("lib-send", { detail: [id], bubbles: true, composed: true }));

describe("sending one picture straight to the one frame", () => {
  it("queues the picture once for a double click and takes the next send after the answer", async () => {
    const { store, view, send, answer } = await mount("/library");
    const grid = view.shadowRoot!.querySelector("lib-grid")! as HTMLElement & { sending: ReadonlySet<string> };
    const id = store.library({ view: "all" })!.images[0]!.id;
    const other = store.library({ view: "all" })!.images[1]!.id;

    sendEvent(grid, id);
    sendEvent(grid, id);
    await settle(view);
    expect(send).toHaveBeenCalledTimes(1);
    expect([...grid.sending]).toEqual([id]);

    // another picture is not held up by it
    sendEvent(grid, other);
    await settle(view);
    expect(send).toHaveBeenCalledTimes(2);

    answer();
    await settle(view);
    expect(grid.sending.size).toBe(0);
    sendEvent(grid, id);
    await settle(view);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("shows the send button of the open picture as working until the answer is in", async () => {
    const probe = await mount("/library");
    const id = probe.store.library({ view: "all" })!.images[0]!.id;
    document.body.replaceChildren();
    const { view, send, answer } = await mount(`/library/image/${id}`);
    const viewer = view.shadowRoot!.querySelector("lib-viewer")!;
    const sendButton = (): HTMLElement => viewer.shadowRoot!.querySelector<HTMLElement>('af-button[icon="send"]')!;
    expect(sendButton().hasAttribute("loading")).toBe(false);

    sendEvent(viewer, id);
    await settle(view);
    expect(sendButton().hasAttribute("loading")).toBe(true);
    sendEvent(viewer, id);
    await settle(view);
    expect(send).toHaveBeenCalledTimes(1);

    answer();
    await settle(view);
    expect(sendButton().hasAttribute("loading")).toBe(false);
  });

  // "send and keep it there" is the same send with one more word, from the grid's menu and from the viewer's
  it.each(["lib-grid", "lib-viewer"])("sends and keeps through the same guard (%s)", async (from) => {
    const probe = await mount("/library");
    const image = probe.store.library({ view: "all" })!.images[0]!;
    document.body.replaceChildren();
    const { store, view, send, answer } = await mount(from === "lib-grid" ? "/library" : `/library/image/${image.id}`);
    const direct = store.state.frames.find((f) => f.info.capabilities.upload === "supported")!;
    store.applyFrame({ ...direct, status: { ...direct.status!, online: false }, kept: { image_ids: [], coming: [], taken: 0, most: 7 } });
    const toast = vi.spyOn(store, "toast");
    await settle(view);
    const el = view.shadowRoot!.querySelector(from)!;
    // a tile builds its menu once it is pointed at
    el.shadowRoot!.querySelector(".cell")?.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
    await settle(view);
    const id = `send:${direct.info.device_id}`;
    const item = () => [...el.shadowRoot!.querySelectorAll("af-menu")].flatMap((m) => (m as unknown as { items: { id: string; disabled?: boolean }[] }).items).find((i) => i.id === id)!;
    const press = (): void => void el.dispatchEvent(new CustomEvent("lib-menu", { detail: { id, image }, bubbles: true, composed: true }));
    expect(item().disabled).toBe(false);
    press();
    press();
    sendEvent(el, image.id);
    await settle(view);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ image_ids: [image.id], targets: [direct.info.device_id], fit: "cover", temporary_seconds: null, keep: true });
    expect(item().disabled).toBe(true);
    answer();
    await settle(view);
    expect(item().disabled).toBe(false);
    expect(toast).toHaveBeenCalledWith(t("lib.send.sentToOffline", { frame: store.frameName(direct.info.device_id) }));
    send.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "budget_exhausted" }));
    press();
    await settle(view);
    expect(toast).toHaveBeenLastCalledWith(budgetExhaustedText(), { tone: "red" });
  });
});
