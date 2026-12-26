// @vitest-environment happy-dom
// Files dropped on a target of the frames page while the real shell, which takes drops anywhere else, is around it.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ArtframeStudioPanel } from "../src/app-shell";
import { createMockTransport } from "../src/data/mock";
import type { Store } from "../src/data/store";
import type { Transport } from "../src/data/transport";
import { setLanguage, t } from "../src/i18n";
import type { AfFramePicker, AfPickerUpload } from "../src/views/frames/frame-picker";
import type { AfViewFrames } from "../src/views/frames/frames-view";

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
  setLanguage("de");
});
afterEach(() => {
  document.body.replaceChildren();
});

async function settle(el: { updateComplete: Promise<unknown> }): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await el.updateComplete;
    await new Promise((ok) => setTimeout(ok, 0));
  }
}

const jpg = (name: string): File => new File(["x"], name, { type: "image/jpeg" });
const $ = <T extends Element = HTMLElement>(el: Element, sel: string): T | null => el.shadowRoot!.querySelector<T>(sel);

/** A drop of real entries, as a file manager hands them over. */
function drop(zone: Element, entries: unknown[], files: File[]): void {
  const e = new Event("drop", { bubbles: true, cancelable: true, composed: true });
  const items = entries.map((entry) => ({ kind: "file", webkitGetAsEntry: () => entry }));
  Object.defineProperty(e, "dataTransfer", { value: { types: ["Files"], files, items } });
  zone.dispatchEvent(e);
}

const fileEntry = (f: File): unknown => ({ isFile: true, isDirectory: false, name: f.name, file: (ok: (x: File) => void) => ok(f) });
function folder(name: string, files: File[]): unknown {
  let left = files.map(fileEntry);
  const readEntries = (ok: (batch: unknown[]) => void): void => {
    ok(left);
    left = [];
  };
  return { isFile: false, isDirectory: true, name, createReader: () => ({ readEntries }) };
}

const toasts = (store: Store): string[] => store.state.toasts.map((x) => x.text);

describe("a drop inside the whole panel", () => {
  /** The real shell on the frames page, with the tray or the picker's empty state as the place the files land. */
  async function panelZone(where: "tray" | "picker"): Promise<{ store: Store; zone: Element; uploads: () => string[] }> {
    const panel = new ArtframeStudioPanel();
    panel.route = { prefix: "/artframe-studio", path: "/frames" };
    const mock = createMockTransport({ delayScale: 0 });
    const uploads: string[] = [];
    await panel.store.start({
      call: (async (type: string, payload: Record<string, unknown>) => {
        if (type === "artframe_studio/library/list" && where === "picker") return { images: [], next_cursor: null, total: 0 };
        return mock.call(type as never, payload as never);
      }) as Transport["call"],
      subscribe: (h) => mock.subscribe(h),
      upload: (f, o) => (uploads.push(f.name), mock.upload(f, o)),
      uploadBackground: (f, n, o) => mock.uploadBackground(f, n, o),
    });
    document.body.append(panel);
    const view = await vi.waitFor(async () => {
      panel.requestUpdate();
      await panel.updateComplete;
      const active = (panel as unknown as { outlet?: { activeView: AfViewFrames | null } }).outlet?.activeView;
      if (active?.localName !== "af-view-frames") throw new Error("the frames page is not shown yet");
      return active;
    }, 10_000);
    await settle(view);
    let zone: Element;
    if (where === "tray") {
      zone = $($<HTMLElement>(view, "af-frames-tray")!, ".panel")!;
    } else {
      // inside the frames page, so the drop bubbles through the shell as it does on screen
      const el = document.createElement("af-frame-picker") as AfFramePicker;
      el.deviceId = panel.store.state.frames[0]!.info.device_id;
      view.shadowRoot!.append(el);
      el.open = true;
      await settle(el);
      const upload = $<AfPickerUpload>(el, "af-picker-upload")!;
      await settle(upload);
      zone = $(upload, ".drop")!;
    }
    const enter = new Event("dragenter", { bubbles: true, composed: true });
    Object.defineProperty(enter, "dataTransfer", { value: { types: ["Files"] } });
    zone.dispatchEvent(enter);
    return { store: panel.store, zone, uploads: () => uploads };
  }
  /** Both handlers have walked the folder and uploaded by now. */
  const rest = (): Promise<void> => new Promise((ok) => setTimeout(ok, 50));

  for (const where of ["tray", "picker"] as const) {
    it(`uploads a folder dropped on the ${where} once and names the other file once`, async () => {
      const p = await panelZone(where);
      drop(p.zone, [folder("Urlaub", [jpg("a.jpg"), new File(["x"], "liste.pdf", { type: "application/pdf" })])], [new File([], "Urlaub")]);
      await vi.waitFor(() => expect(toasts(p.store).length).toBeGreaterThan(1));
      await rest();
      expect(p.uploads()).toEqual(["a.jpg"]);
      expect(toasts(p.store)).toHaveLength(2);
    });

    it(`says once that a folder of system files dropped on the ${where} holds none`, async () => {
      const p = await panelZone(where);
      drop(p.zone, [folder("Leer", [new File(["x"], ".DS_Store")])], [new File([], "Leer")]);
      await vi.waitFor(() => expect(toasts(p.store)).not.toEqual([]));
      await rest();
      expect(p.uploads()).toEqual([]);
      expect(toasts(p.store)).toEqual([t("toast.folderEmpty")]);
    });
  }
});
