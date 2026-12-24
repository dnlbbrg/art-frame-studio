// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { ArtframeStudioPanel } from "../src/app-shell";
import { t } from "../src/i18n";

/** A detached shell on one section, with its router outlet and file input replaced by probes. */
function shell(section: string, activeTag = "af-view-library", isAdmin = true) {
  const panel = new ArtframeStudioPanel();
  (panel.store as unknown as { set(p: object): void }).set({ isAdmin });
  const view = document.createElement(activeTag);
  let shellPicker = 0;
  const viewUploads: Event[] = [];
  view.addEventListener("af-upload", (e) => viewUploads.push(e));
  Object.defineProperty(panel, "outlet", { get: () => ({ activeView: view }) });
  Object.defineProperty(panel, "parsed", { get: () => ({ section, params: [] }) });
  Object.defineProperty(panel, "fileInput", { get: () => ({ click: () => (shellPicker += 1) }) });
  const dropTarget = (types: string[]) => {
    (panel.store as unknown as { set(p: object): void }).set({ status: "ready" });
    return (panel as unknown as { dropTarget(e: unknown): boolean }).dropTarget({ dataTransfer: { types } });
  };
  const start = () => (panel as unknown as { startUpload(): void }).startUpload();
  /** A file drag entering the panel, then the drop that ends it, through the shell's own handlers. */
  const dragAndDrop = async (dataTransfer?: object) => {
    (panel.store as unknown as { set(p: object): void }).set({ status: "ready" });
    const handlers = panel as unknown as { onDragEnter(e: unknown): void; onDrop(e: unknown): void };
    handlers.onDragEnter({ dataTransfer: { types: ["Files"] } });
    handlers.onDrop({ preventDefault: () => undefined, dataTransfer });
    await new Promise((r) => setTimeout(r));
    return panel.store.state.toasts.map((toast) => toast.text);
  };
  return { start, dropTarget, dragAndDrop, picker: () => shellPicker, viewUploads };
}

describe("app shell upload", () => {
  it("hands the toolbar upload to the library view, which uploads into its own queue and album", () => {
    const s = shell("library");
    s.start();
    expect(s.viewUploads.length).toBe(1);
    expect(s.picker()).toBe(0);
  });

  it("opens the shell's own picker on every other view", () => {
    const s = shell("wall");
    s.start();
    expect(s.viewUploads.length).toBe(0);
    expect(s.picker()).toBe(1);
  });

  it("never hands the upload to a page the outlet has not committed yet", () => {
    const s = shell("library", "af-view-wall");
    s.start();
    expect(s.viewUploads.length).toBe(0);
    expect(s.picker()).toBe(1);
  });

  it("does nothing for a member: no shell picker, no library hand-off (admin only)", () => {
    for (const section of ["library", "wall"]) {
      const s = shell(section, "af-view-library", false);
      s.start();
      expect(s.viewUploads.length).toBe(0);
      expect(s.picker()).toBe(0);
    }
  });

  it("says nothing about the bare drop that only ends the drag (the frame picker took the files)", async () => {
    expect(await shell("frames").dragAndDrop(undefined)).toEqual([]);
  });

  it("says that a dropped folder holds no files", async () => {
    expect(await shell("frames").dragAndDrop({ files: [], items: [] })).toEqual([t("toast.folderEmpty")]);
  });

  it("leaves the files alone that a zone of the page already took (tray, wall photo, own photo)", async () => {
    const panel = new ArtframeStudioPanel();
    (panel.store as unknown as { set(p: object): void }).set({ status: "ready", isAdmin: true });
    Object.defineProperty(panel, "parsed", { get: () => ({ section: "wall", params: [], query: {}, path: "/wall" }) });
    const upload = vi.spyOn(panel.store.actions, "upload").mockResolvedValue({} as never);
    document.body.append(panel);
    const zone = document.createElement("div");
    zone.addEventListener("dragover", (e) => e.preventDefault());
    zone.addEventListener("drop", (e) => e.preventDefault());
    panel.shadowRoot!.append(zone);
    const dataTransfer = { types: ["Files"], files: [new File(["x"], "wall.jpg", { type: "image/jpeg" })], items: [] };
    const fire = (target: Element, type: string): void => {
      const e = new Event(type, { bubbles: true, composed: true, cancelable: true });
      Object.defineProperty(e, "dataTransfer", { value: dataTransfer });
      target.dispatchEvent(e);
    };
    const card = async (): Promise<unknown> => {
      await panel.updateComplete;
      return panel.shadowRoot!.querySelector(".drop");
    };
    fire(panel, "dragenter");
    fire(panel, "dragover");
    expect(await card()).not.toBeNull();
    // over the zone the panel's own card (which promises the library) steps aside
    fire(zone, "dragover");
    expect(await card()).toBeNull();
    fire(zone, "drop");
    await new Promise((r) => setTimeout(r));
    expect(upload).not.toHaveBeenCalled();
    // beside the zones the panel still uploads
    fire(panel, "dragenter");
    fire(panel, "drop");
    await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    panel.remove();
  });

  it("says that a folder holds no files also when a zone of the page took the drop", async () => {
    const panel = new ArtframeStudioPanel();
    (panel.store as unknown as { set(p: object): void }).set({ status: "ready", isAdmin: true });
    const upload = vi.spyOn(panel.store.actions, "upload").mockResolvedValue({} as never);
    const handlers = panel as unknown as { onDragEnter(e: unknown): void; onDrop(e: unknown): void };
    // the folder is in `files` too, as a browser lists it; the walk finds nothing but what the file manager keeps there
    const kept = { isFile: true, name: ".DS_Store" };
    const batches = [[kept], []];
    const folder = { isDirectory: true, name: "leer", createReader: () => ({ readEntries: (ok: (b: object[]) => void) => ok(batches.shift()!) }) };
    const dataTransfer = { types: ["Files"], files: [new File([], "leer")], items: [{ kind: "file", webkitGetAsEntry: () => folder }] };
    handlers.onDragEnter({ dataTransfer });
    handlers.onDrop({ defaultPrevented: true, preventDefault: () => undefined, dataTransfer });
    await new Promise((r) => setTimeout(r));
    expect(panel.store.state.toasts.map((toast) => toast.text)).toEqual([t("toast.folderEmpty")]);
    expect(upload).not.toHaveBeenCalled();
  });

  it("takes a dragged file only for an admin, so a member gets no drop overlay", () => {
    expect(shell("wall").dropTarget(["Files"])).toBe(true);
    expect(shell("wall", "af-view-library", false).dropTarget(["Files"])).toBe(false);
  });
});
