// @vitest-environment happy-dom
// What the send dialog shows as pairing is exactly what is sent (G9-1).
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FrameEntry, ImageEntry, SendRequest } from "../../src/api/contract";
import { sizeContext } from "../../src/data/layout";
import { Store, storeContext } from "../../src/data/store";
import { setLanguage } from "../../src/i18n";
import type { LibSend } from "../../src/views/library/lib-send";
import "../../src/views/library/strings";

beforeAll(async () => {
  setLanguage("de");
  await import("../../src/views/library/lib-send");
});
afterEach(() => document.body.replaceChildren());

/** Names in list order, so frame "a" is the first row. */
const frame = (id: string): FrameEntry =>
  ({
    info: { device_id: id, name: id.toUpperCase(), capabilities: { upload: "supported" }, mounting: 0, mat_percent: 6, size_class_set: true },
    status: { online: true },
  }) as unknown as FrameEntry;
const picture = (n: number): ImageEntry => ({ id: `img-${n}`, title: `Bild ${n}`, focal: [0.5, 0.5], width: 1200, height: 1600, thumb_url: "" }) as ImageEntry;

interface Rig {
  send: LibSend;
  calls: SendRequest[];
  /** Commands from this number on (0 based) are refused until it is raised again. */
  refuseFrom: number;
  sent: number;
}

async function mount(pictures: number, picked: string[]): Promise<Rig> {
  const store = new Store();
  for (const id of ["a", "b", "c"]) store.applyFrame(frame(id));
  const rig = { calls: [] as SendRequest[], refuseFrom: Infinity, sent: 0 } as Rig;
  store.actions.send = async (request) => {
    if (rig.calls.length >= rig.refuseFrom) throw new Error("offline");
    rig.calls.push(request);
    return [];
  };
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const send = document.createElement("lib-send") as LibSend;
  send.images = Array.from({ length: pictures }, (_, i) => picture(i + 1));
  send.addEventListener("lib-sent", () => (rig.sent += 1));
  host.append(send);
  document.body.append(host);
  send.open = true;
  await send.updateComplete;
  (send as unknown as { picked: string[] }).picked = picked;
  await send.updateComplete;
  rig.send = send;
  return rig;
}

const root = (rig: Rig): ShadowRoot => rig.send.shadowRoot!;
const words = (node: Element): string => node.textContent!.replace(/\s+/g, " ").trim();
const pairsShown = (rig: Rig): string[] => [...root(rig).querySelectorAll(".pairs li")].map(words);
const metaOf = (rig: Rig, id: string): string => root(rig).querySelector(`af-list-item[data-id="${id}"] [slot=meta]`)?.textContent?.trim() ?? "";
const button = (rig: Rig): HTMLElement & { disabled: boolean; action: () => Promise<unknown> } => root(rig).querySelector("af-button.submit")!;
/** What reaches the frames: the command sends every picture to every target. */
const delivered = (calls: SendRequest[]): string[] => calls.flatMap((c) => c.image_ids.flatMap((i) => c.targets.map((d) => `${i}>${d}`)));

describe("the pairing the send dialog shows is what it sends", () => {
  const combos: [number, string[]][] = [];
  for (const pictures of [1, 2, 3]) for (const picked of [["a"], ["a", "b"], ["a", "b", "c"], ["c", "b"]]) if (pictures <= picked.length) combos.push([pictures, picked]);

  it.each(combos)("%i picture(s) on frames %j", async (pictures, picked) => {
    for (const fit of ["cover", "contain"]) {
      for (const temporary of [false, true]) {
        document.body.replaceChildren();
        const rig = await mount(pictures, picked);
        Object.assign(rig.send, { fit, temporary });
        await rig.send.updateComplete;
        const ordered = [...picked].sort();
        const expected = pictures === 1 ? ordered.map((d) => `img-1>${d}`) : Array.from({ length: pictures }, (_, i) => `img-${i + 1}>${ordered[i]}`);
        if (pictures > 1) expect(pairsShown(rig)).toEqual(expected.map((_, i) => `Bild ${i + 1} an ${ordered[i]!.toUpperCase()}`));
        expect(button(rig).textContent!.trim()).toBe(expected.length === 1 ? `An ${ordered[0]!.toUpperCase()} senden` : `An ${expected.length} Rahmen senden`);
        await button(rig).action();
        expect(delivered(rig.calls)).toEqual(expected);
        expect(rig.calls.every((c) => c.fit === fit && c.temporary_seconds === (temporary ? 3600 : null))).toBe(true);
        expect(rig.sent).toBe(1);
      }
    }
  });

  it("says which ticked frame gets no picture and leaves it off the button", async () => {
    const rig = await mount(2, ["a", "b", "c"]);
    expect(metaOf(rig, "c")).toBe("Bekommt kein Bild");
    expect(metaOf(rig, "a")).not.toBe("Bekommt kein Bild");
    expect(button(rig).textContent!.trim()).toBe("An 2 Rahmen senden");
  });

  it("keeps only what did not go out, so a second press sends nothing twice", async () => {
    const rig = await mount(3, ["a", "b", "c"]);
    rig.refuseFrom = 1;
    await button(rig).action();
    await rig.send.updateComplete;
    expect(rig.sent).toBe(0);
    expect(pairsShown(rig)).toEqual(["Bild 2 an B", "Bild 3 an C"]);
    rig.refuseFrom = Infinity;
    await button(rig).action();
    expect(delivered(rig.calls)).toEqual(["img-1>a", "img-2>b", "img-3>c"]);
    expect(rig.sent).toBe(1);
  });

  it("sends the last picture left only to its own frame, not to a surplus one", async () => {
    const rig = await mount(2, ["a", "b", "c"]);
    rig.refuseFrom = 1;
    await button(rig).action();
    await rig.send.updateComplete;
    rig.refuseFrom = Infinity;
    await button(rig).action();
    expect(delivered(rig.calls)).toEqual(["img-1>a", "img-2>b"]);
  });

  it("starts whole again when it is opened anew", async () => {
    const rig = await mount(2, ["a", "b"]);
    rig.refuseFrom = 1;
    await button(rig).action();
    rig.send.open = false;
    await rig.send.updateComplete;
    rig.send.open = true;
    await rig.send.updateComplete;
    expect(root(rig).querySelectorAll(".thumbs .crop")).toHaveLength(2);
  });
});
