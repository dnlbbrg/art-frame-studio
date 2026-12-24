// Shared rig of the frame detail tests: a store on the mock transport inside a context host.
import { ContextProvider } from "@lit/context";
import { expect, vi } from "vitest";
import type { FrameEntry } from "../src/api/contract";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { PanelError, type Transport } from "../src/data/transport";
import type { AfFrameDetail } from "../src/views/frames/frame-detail";
import "../src/views/frames/frame-detail";

export const DELETE = "artframe_studio/frame/delete";

export interface Rig {
  store: Store;
  host: HTMLElement;
  calls: { type: string; payload: unknown }[];
}

/** A store on the mock transport; `frame/delete` is answered (or refused) here because the mock has no handler for it. */
export async function rig(options: { deleteError?: string; onDelete?: (payload: unknown) => unknown } = {}): Promise<Rig> {
  const mock = createMockTransport({ delayScale: 0 });
  const calls: Rig["calls"] = [];
  const transport: Transport = {
    call: (async (type: string, payload: unknown) => {
      calls.push({ type, payload });
      if (type === DELETE) {
        if (options.deleteError) throw new PanelError(options.deleteError, "x");
        return options.onDelete ? options.onDelete(payload) : {};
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
  document.body.append(host);
  return { store, host, calls };
}

/** The sections below the fold follow the first frame (FRAMES-DETAIL-DEFER): wait for them. */
async function settled(el: HTMLElement & { updateComplete: Promise<unknown> }): Promise<void> {
  await vi.waitFor(() => expect((el as unknown as { settled: boolean }).settled).toBe(true));
  await el.updateComplete;
}

export async function detail(r: Rig, entry: FrameEntry): Promise<AfFrameDetail> {
  const el = document.createElement("af-frame-detail") as AfFrameDetail;
  el.deviceId = entry.info.device_id;
  r.host.append(el);
  await el.updateComplete;
  await settled(el);
  return el;
}
