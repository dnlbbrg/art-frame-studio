/** A store on the mock transport for the tests of the fitting slideshow: records every call, can fail one and change an answer. */
import { ContextProvider } from "@lit/context";
import { createMockTransport } from "../../src/data/mock";
import { Store, storeContext } from "../../src/data/store";
import type { Transport } from "../../src/data/transport";

export const SOFA = "AA0000000003";
export const text = (e: Node | null | undefined): string => (e?.textContent ?? "").replace(/\s+/g, " ").trim();
export const fire = (el: Element | null | undefined, type: string, detail?: unknown): void => void el!.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));

export interface Rig {
  store: Store;
  host: HTMLElement;
  calls: { type: string; payload: Record<string, unknown> }[];
  fail: Set<string>;
  /** Changes what the backend answered, by command. */
  answer: Map<string, (res: unknown, payload: Record<string, unknown>) => unknown>;
}

export async function rig(fixture: string): Promise<Rig> {
  const mock = createMockTransport({ delayScale: 0, fixture });
  const calls: Rig["calls"] = [];
  const fail = new Set<string>();
  const answer: Rig["answer"] = new Map();
  const transport: Transport = {
    call: (async (type: string, payload: Record<string, unknown>) => {
      calls.push({ type, payload });
      if (fail.has(type)) throw new Error("Keine Verbindung");
      const res: unknown = await mock.call(type as never, payload as never);
      return answer.get(type)?.(res, payload) ?? res;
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
  return { store, host, calls, fail, answer };
}

export async function mount<T extends HTMLElement & { updateComplete: Promise<boolean> }>(r: Rig, tag: string, props: Partial<T> = {}): Promise<{ el: T; root: ShadowRoot }> {
  const el = Object.assign(document.createElement(tag), props) as T;
  r.host.append(el);
  await el.updateComplete;
  return { el, root: el.shadowRoot! };
}

export const sent = (r: Rig, part: string): Record<string, unknown>[] => r.calls.filter((c) => c.type.endsWith(part)).map((c) => c.payload);
export const button = (root: ShadowRoot, sel: string): HTMLElement => root.querySelector<HTMLElement>(sel)!;
