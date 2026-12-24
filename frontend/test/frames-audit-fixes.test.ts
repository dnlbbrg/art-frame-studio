// @vitest-environment happy-dom
/**
 * The name field stops where the backend does, a refused white border goes back, a cancelled job keeps the keyboard
 * focus on the page, a slideshow moved elsewhere is not pulled back and the list's note rules the whole column.
 */
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import type { Transport } from "../src/data/transport";
import { setLanguage } from "../src/i18n";
import { deepActiveElement } from "../src/styles/focus";
import type { AfFrameSettings } from "../src/views/frames/frame-settings";
import { AfViewFrames } from "../src/views/frames/frames-view";
import "../src/views/frames/frame-settings";
import { cssOf } from "./frames-css";
import { detail, rig } from "./frames-rig";
import { editor, mode, patchRotation, rig as showsRig, save, text, upserts } from "./support/shows-rig";

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
  setLanguage("de", "24");
});
afterEach(() => document.body.replaceChildren());

async function sheet(): Promise<{ el: AfFrameSettings; store: Store; id: string; refused: unknown[] }> {
  const mock = createMockTransport({ delayScale: 0 });
  const refused: unknown[] = [];
  const transport: Transport = {
    ...mock,
    call: (async (type: string, payload: unknown) => {
      if (type === "artframe_studio/frame/update") {
        refused.push(payload);
        throw new Error("refused");
      }
      return mock.call(type as never, payload as never);
    }) as Transport["call"],
  };
  const store = new Store();
  await store.start(transport);
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  document.body.append(host);
  const id = store.state.frames[0]!.info.device_id;
  const el = document.createElement("af-frame-settings") as AfFrameSettings;
  Object.assign(el, { deviceId: id, open: true });
  host.append(el);
  await el.updateComplete;
  return { el, store, id, refused };
}

describe("frame settings", () => {
  it("limits the name to the 64 characters the backend accepts", async () => {
    const { el } = await sheet();
    expect(el.shadowRoot!.querySelector("af-field")!.getAttribute("maxlength")).toBe("64");
  });

  it("puts the white border slider and the preview back after a refused save", async () => {
    const { el, store, id, refused } = await sheet();
    const stored = store.frame(id)!.info.mat_percent;
    const previews: unknown[] = [];
    el.addEventListener("af-preview", (e) => previews.push((e as CustomEvent).detail));
    const slider = el.shadowRoot!.querySelector<HTMLElement & { value: number }>("af-slider")!;
    slider.dispatchEvent(new CustomEvent("af-input", { detail: stored + 6 }));
    await el.updateComplete;
    expect(slider.value).toBe(stored + 6);
    await vi.waitFor(() => expect(refused).toHaveLength(1));
    await vi.waitFor(() => expect(slider.value).toBe(stored));
    expect(previews.at(-1)).toBeNull();
  });
});

describe("cancelling a job on the frame page", () => {
  it("hands the focus of the vanished button to the control bar", async () => {
    const r = await rig();
    const job = r.store.dockDeliveries().find((d) => d.device_id === "AA0000000002")!;
    const el = await detail(r, r.store.frame("AA0000000002")!);
    const ticket = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(".notices af-ticket")!;
    await ticket.updateComplete;
    const cancel = ticket.shadowRoot!.querySelector<HTMLElement>(".actions af-button")!;
    cancel.shadowRoot!.querySelector("button")!.focus();
    expect(el.shadowRoot!.activeElement).toBe(ticket);
    await r.store.actions.cancelDelivery(job.id);
    await vi.waitFor(() => expect(deepActiveElement()?.getRootNode()).not.toBe(ticket.shadowRoot));
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement?.closest(".control, .notices af-notice")).toBeTruthy());
  });
});

describe("the frame's slideshow sheet when its slideshow is moved elsewhere", () => {
  it("says so and creates one for this frame without pulling the moved one back", async () => {
    const r = await showsRig("sourceOwnAlbums");
    const { el, root } = await editor(r);
    mode(root, "static");
    patchRotation(r, "own-1", { target_type: "place", target_id: r.store.state.places[0]!.id, replaces_place: false });
    el.requestUpdate();
    await el.updateComplete;
    expect(root.querySelector(".footer af-notice")!.getAttribute("text")).toContain("woanders zugewiesen");
    expect(text(save(root))).toBe("Neu anlegen");
    save(root).click();
    await vi.waitFor(() => expect(upserts(r)).toHaveLength(1));
    expect(upserts(r)[0]).toMatchObject({ target_type: "frame", mode: "static" });
    expect(upserts(r)[0]!.id).toBeUndefined();
    expect(r.store.state.rotations.find((x) => x.id === "own-1")!.target_type).toBe("place");
  });

  it("shows no notice while the closing sheet slides out", async () => {
    const r = await showsRig("sourceOwnAlbums");
    const { el, root } = await editor(r);
    expect(root.querySelector(".footer af-notice")).toBeNull();
    el.open = false;
    await el.updateComplete;
    expect(root.querySelector(".footer af-notice")).toBeNull();
  });
});

describe("frames list note", () => {
  it("caps the words, not the rule above them", () => {
    const css = cssOf(AfViewFrames);
    expect(css).not.toMatch(/\.note\s*\{[^}]*max-width/);
    expect(css).toMatch(/\.note :is\(strong, span\)\s*\{[^}]*max-width: var\(--af-measure\)/);
  });
});
