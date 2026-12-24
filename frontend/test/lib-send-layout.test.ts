// @vitest-environment happy-dom
// The send dialog is one surface: a picture column and a frame column, no popover, one primary button.
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FrameEntry, ImageEntry } from "../src/api/contract";
import { sizeContext } from "../src/data/layout";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import type { LibSend } from "../src/views/library/lib-send";
import { innerAspect, sendLabel } from "../src/views/library/logic";
import "../src/views/library/strings";

beforeAll(async () => {
  setLanguage("de");
  await import("../src/views/library/lib-send");
});
afterEach(() => document.body.replaceChildren());

const frame = (id: string, name: string): FrameEntry =>
  ({
    info: {
      device_id: id,
      name,
      model: "m",
      generation: 1,
      firmware: null,
      capabilities: { upload: "supported" },
      mounting: 0,
      mat_percent: 6,
      contain_background: "blur",
      size_class: "13.3",
      size_class_set: true,
      frame_color: "black",
      frame_color_set: false,
    },
    status: { online: true, observed_at: "2026-12-10T09:00:00.000Z", reported: null } as unknown as FrameEntry["status"],
    current_url: null,
    avg_color: null,
    current_title: null,
    confirm_stats: null,
    next_change: null,
    temporary: null,
    poll_interval_s: 60,
  }) as FrameEntry;
const picture = (i: number, width = 1600, height = 1200): ImageEntry => ({ id: `img-${i}`, title: `Bild ${i}`, focal: [0.5, 0.5], width, height, thumb_url: "" }) as ImageEntry;

async function mount(images: ImageEntry[] = [picture(1)]): Promise<LibSend> {
  const store = new Store({ now: () => Date.UTC(2026, 11, 10, 12) });
  for (const f of [frame("a", "Sofa"), frame("b", "Flur"), frame("c", "Büro")]) store.applyFrame(f);
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const send = document.createElement("lib-send") as LibSend;
  send.images = images;
  host.append(send);
  document.body.append(host);
  send.open = true;
  await send.updateComplete;
  return send;
}
const root = (s: LibSend): ShadowRoot => s.shadowRoot!;
const rows = (s: LibSend): HTMLElement[] => [...root(s).querySelectorAll<HTMLElement>("af-list-item")];
const rowOf = (s: LibSend, id: string): HTMLElement => rows(s).find((r) => r.getAttribute("data-id") === id)!;
const primary = (s: LibSend): HTMLElement & { disabled: boolean } => root(s).querySelector("af-button[variant=primary]") as never;
const label = (s: LibSend): string => primary(s).textContent!.trim();
async function click(s: LibSend, id: string): Promise<void> {
  rowOf(s, id).shadowRoot!.querySelector<HTMLElement>("button.row")!.click();
  await s.updateComplete;
}
const ar = (s: LibSend): number => Number(/--_ar:([\d.]+)/.exec(root(s).querySelector(".stage")!.getAttribute("style")!)![1]);

describe("send dialog layout", () => {
  it("has no popover and no split button", async () => {
    const send = await mount();
    expect(root(send).querySelector("af-send-button")).toBeNull();
  });

  it("lists one checkbox row per sendable frame in house order", async () => {
    const send = await mount();
    expect(rows(send).map((r) => r.getAttribute("data-id"))).toEqual(["c", "b", "a"]);
    expect(rows(send).every((r) => r.hasAttribute("checkable"))).toBe(true);
    expect(rowOf(send, "a").shadowRoot!.querySelector("button.row")!.getAttribute("role")).toBe("checkbox");
  });

  it("toggles a row on click and the primary label follows the choice", async () => {
    const send = await mount();
    expect(label(send)).toBe("Senden");
    expect(primary(send).disabled).toBe(true);
    await click(send, "a");
    expect(label(send)).toBe("An Sofa senden");
    expect(primary(send).disabled).toBe(false);
    await click(send, "b");
    expect(label(send)).toBe("An 2 Rahmen senden");
    await click(send, "a");
    await click(send, "b");
    expect(label(send)).toBe("Senden");
  });

  it("switches the fit sentence with Füllen and Einpassen", async () => {
    const send = await mount();
    const note = (): string => root(send).querySelector(".fit-note")!.textContent!.trim();
    expect(note()).toBe("Das Bild füllt den ganzen Rahmen. Was übersteht, wird abgeschnitten.");
    root(send)
      .querySelector("af-segmented")!
      .dispatchEvent(new CustomEvent("af-change", { detail: "contain" }));
    await send.updateComplete;
    expect(note()).toBe("Das ganze Bild bleibt zu sehen. Die freie Fläche bekommt den Hintergrund aus den Einstellungen.");
  });

  it("shows the temporary note while the checkbox is off and the durations only after it is on", async () => {
    const send = await mount();
    const sw = root(send).querySelector("af-checkbox")!;
    expect(sw.getAttribute("description")).toBe("Danach kehrt der Rahmen zum vorherigen Bild zurück.");
    expect(root(send).querySelector(".reveal")).toBeNull();
    sw.dispatchEvent(new CustomEvent("af-change", { detail: true }));
    await send.updateComplete;
    expect(root(send).querySelector(".reveal af-segmented")).not.toBeNull();
  });

  it("offers 'Nur vorübergehend' as a checkbox with its note, not a switch", async () => {
    const send = await mount();
    const box = root(send).querySelector("af-checkbox")!;
    expect(box.textContent?.trim()).toBe("Nur vorübergehend");
    expect(box.getAttribute("description")).toBe("Danach kehrt der Rahmen zum vorherigen Bild zurück.");
    expect(root(send).querySelector("af-switch")).toBeNull();
  });

  it("crops the preview to the one chosen frame and shows the whole picture otherwise", async () => {
    const send = await mount([picture(1, 1600, 1200)]);
    expect(ar(send)).toBeCloseTo(4 / 3, 5);
    expect(root(send).querySelector(".stage .caption")).toBeNull();
    await click(send, "a");
    expect(ar(send)).toBeCloseTo(innerAspect("portrait", 6), 5);
    expect(root(send).querySelector(".stage .caption")!.textContent!.trim()).toBe("So erscheint es auf Sofa.");
    await click(send, "b");
    expect(ar(send)).toBeCloseTo(4 / 3, 5);
  });

  it("starts the preview and its caption on the column's edge like the labels under it", async () => {
    const { LibSend } = await import("../src/views/library/lib-send");
    const css = [LibSend.styles]
      .flat(Infinity)
      .map((x) => (x as { cssText?: string }).cssText ?? "")
      .join(" ")
      .replace(/\s+/g, " ");
    expect(css).toMatch(/\.stage \{[^}]*justify-items: start/);
    expect(css).not.toMatch(/\.stage \{[^}]*justify-items: center/);
  });

  it("lists the pairings of several pictures once the plan is ok", async () => {
    const send = await mount([picture(1), picture(2)]);
    expect(root(send).querySelector(".stage")).toBeNull();
    expect(root(send).querySelectorAll(".thumbs .crop")).toHaveLength(2);
    await click(send, "a");
    await click(send, "b");
    expect([...root(send).querySelectorAll(".pairs li")].map((li) => li.textContent!.replace(/\s+/g, " ").trim())).toEqual(["Bild 1 an Flur", "Bild 2 an Sofa"]);
  });
});

describe("sendLabel", () => {
  it("names nothing, one frame or the count, resting and busy", () => {
    expect(sendLabel([], false)).toBe("Senden");
    expect(sendLabel([], true)).toBe("Sendet");
    expect(sendLabel(["Sofa"], false)).toBe("An Sofa senden");
    expect(sendLabel(["Sofa"], true)).toBe("Sendet an Sofa …");
    expect(sendLabel(["Sofa", "Flur", "Büro"], false)).toBe("An 3 Rahmen senden");
    expect(sendLabel(["Sofa", "Flur"], true)).toBe("Sendet an 2 Rahmen …");
  });
});
