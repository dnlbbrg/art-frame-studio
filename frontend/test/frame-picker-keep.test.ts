// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { FrameEntry } from "../src/api/contract";
import { sizeContext, type PanelSize } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import type { AfFramePicker } from "../src/views/frames/frame-picker";
import "../src/views/frames/frame-picker";

(HTMLElement.prototype as { animate?: unknown }).animate = undefined;
beforeAll(() => setLanguage("en"));

type Box = HTMLElement & { checked: boolean; disabled: boolean; label: string };

async function open(kept: FrameEntry["kept"], size: PanelSize = "wide") {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0 }));
  const frame = store.state.frames[0]!;
  store.applyFrame({ ...frame, kept });
  const send = vi.spyOn(store.actions, "send").mockResolvedValue([]);
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  document.body.append(host);
  const el = document.createElement("af-frame-picker") as AfFramePicker;
  el.deviceId = frame.info.device_id;
  host.append(el);
  el.open = true;
  await vi.waitFor(() => expect(store.library((el as unknown as { query: never }).query)?.images.length).toBeGreaterThan(0));
  await el.updateComplete;
  const box = (): Box | null => el.shadowRoot!.querySelector("af-checkbox.keep");
  const choose = async (id: string): Promise<void> => {
    (el as unknown as { selected: string }).selected = id;
    await el.updateComplete;
  };
  const submit = async (): Promise<unknown> => {
    el.shadowRoot!.querySelector("af-send-button")!.dispatchEvent(new CustomEvent("af-send"));
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    return send.mock.calls.at(-1)![0];
  };
  return { el, box, choose, submit };
}

describe("a frame's own picture chooser: keep the picture", () => {
  it.each(["wide", "narrow"] as const)("sends the tick (%s)", async (size) => {
    const { el, box, choose, submit } = await open({ image_ids: [], coming: [], taken: 0, most: 7 }, size);
    await choose("img-0002");
    expect([box()!.label, box()!.checked, box()!.disabled]).toEqual(["Keep on this frame", false, false]);
    box()!.dispatchEvent(new CustomEvent("af-change", { detail: true }));
    await el.updateComplete;
    expect(box()!.checked).toBe(true);
    expect(await submit()).toMatchObject({ image_ids: ["img-0002"], keep: true });
  });

  it("says that no more can be kept", async () => {
    const { box, choose, submit } = await open({ image_ids: [], coming: [], taken: 7, most: 7 });
    await choose("img-0002");
    expect(box()!.disabled).toBe(true);
    expect(await submit()).not.toHaveProperty("keep");
  });

  it("starts ticked for each picture that waits to be kept, and a tick of the person's own stays", async () => {
    const { el, box, choose, submit } = await open({ image_ids: [], coming: ["img-0002", "img-0003"], taken: 2, most: 7 });
    const set = async (on: boolean): Promise<void> => {
      box()!.dispatchEvent(new CustomEvent("af-change", { detail: on }));
      await el.updateComplete;
    };
    await choose("img-0002");
    expect([box()!.checked, box()!.disabled]).toEqual([true, false]);
    await choose("img-0004");
    expect(box()!.checked).toBe(false);
    await choose("img-0002");
    await set(false);
    expect(box()!.checked).toBe(false);
    // emptied for that picture only: the next one has a wish of its own
    await choose("img-0003");
    expect(box()!.checked).toBe(true);
    await choose("img-0004");
    await set(true);
    await choose("img-0005");
    expect(box()!.checked).toBe(true);
    expect(await submit()).toMatchObject({ image_ids: ["img-0005"], keep: true });
  });

  it("is not there when the frame can keep nothing", async () => {
    const { box, choose, submit } = await open(null);
    await choose("img-0002");
    expect(box()).toBeNull();
    expect(await submit()).not.toHaveProperty("keep");
  });
});
