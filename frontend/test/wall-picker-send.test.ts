// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createMockTransport } from "../src/data/mock";
import { sizeContext } from "../src/data/layout";
import { Store, storeContext } from "../src/data/store";
import type { AfWallPicker } from "../src/views/wall/wall-picker";

/** The wall's send button without a chosen frame: a picked picture opens the library's "Senden an" dialog. */

class FakeResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeAll(async () => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 2000 });
  await import("../src/views/wall/wall-picker");
});

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts.splice(0)) h.remove();
});

async function settle(el: AfWallPicker, until: () => unknown): Promise<void> {
  for (let i = 0; i < 60 && !until(); i++) {
    await el.updateComplete;
    await new Promise((r) => setTimeout(r, 10));
  }
  await el.updateComplete;
}

async function mount(frameId: string): Promise<{ picker: AfWallPicker; store: Store }> {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0, fixture: "default" }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const picker = document.createElement("af-wall-picker") as AfWallPicker;
  picker.frameId = frameId;
  host.append(picker);
  document.body.append(host);
  hosts.push(host);
  await settle(picker, () => picker.shadowRoot?.querySelector("af-thumb.tile"));
  return { picker, store };
}

const sendButton = (p: AfWallPicker): HTMLElement & { disabled: boolean } => p.shadowRoot!.querySelector(".send af-button, .send af-send-button") as HTMLElement & { disabled: boolean };

describe("wall send without a chosen frame", () => {
  it("is blocked until a picture is picked, then opens Senden an with that picture", async () => {
    const { picker } = await mount("");
    expect(sendButton(picker).disabled).toBe(true);
    expect(picker.shadowRoot!.querySelector("lib-send")).toBeNull();

    const tile = picker.shadowRoot!.querySelector("af-thumb.tile") as HTMLElement & { image: { id: string } };
    tile.click();
    await picker.updateComplete;
    const button = sendButton(picker);
    expect(button.tagName.toLowerCase()).toBe("af-button");
    expect(button.disabled).toBe(false);

    button.click();
    await settle(picker, () => (picker.shadowRoot!.querySelector("lib-send") as { open?: boolean } | null)?.open);
    const dialog = picker.shadowRoot!.querySelector("lib-send") as HTMLElement & { open: boolean; images: { id: string }[] };
    expect(dialog).not.toBeNull();
    expect(dialog.open).toBe(true);
    expect(dialog.images.map((i) => i.id)).toEqual([tile.image.id]);
    // nothing is chosen yet and nothing floats over the dialog: the frames are listed in it
    expect(dialog.shadowRoot?.querySelectorAll("af-list-item[checkable]").length).toBeGreaterThan(1);

    dialog.dispatchEvent(new CustomEvent("lib-close"));
    await picker.updateComplete;
    expect(dialog.open).toBe(false);
  });

  it("with a chosen frame keeps the direct send button and no dialog", async () => {
    const { store } = await mount("");
    const frame = store.state.frames[0]!.info.device_id;
    const { picker } = await mount(frame);
    expect(sendButton(picker).tagName.toLowerCase()).toBe("af-send-button");
    expect(picker.shadowRoot!.querySelector("lib-send")).toBeNull();
  });
});
