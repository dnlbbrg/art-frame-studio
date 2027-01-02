// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { FrameAlbum, FrameEntry } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import type { AfFrameAlbum } from "../src/views/frames/frame-album";
import "../src/views/frames/frame-album";
import { DELETE, rig, type Rig } from "./frames-rig";

type Entry = FrameAlbum["entries"][number];
type Item = { id: string; label: string; disabled?: boolean; hint?: string };
const KEEP = "artframe_studio/frame/keep";

beforeAll(() => setLanguage("en"));

const can = (f: FrameEntry): boolean => f.info.capabilities.delete === "supported" && f.info.capabilities.album_list === "supported";
const entry = (n: number, extra: Partial<Entry> = {}): Entry => ({
  album_id: 1000 + n,
  image_index: 100 + n,
  angle: 0,
  on_frame: true,
  title: `Picture ${n}`,
  description: null,
  created_by_api: false,
  proxied_thumb_url: `/t${n}`,
  image_id: `img-${n}`,
  in_trash: false,
  deletable: "yes",
  ...extra,
});

async function album(r: Rig, entries: Entry[], props: Record<string, unknown> = {}, mostKept: number | undefined = 7): Promise<{ el: AfFrameAlbum; frame: FrameEntry; root: ShadowRoot }> {
  const frame = r.store.state.frames.find(can) as FrameEntry;
  const el = document.createElement("af-frame-album") as AfFrameAlbum;
  Object.assign(el, { load: { status: "ready", entries, capacity: 10, mostKept }, admin: true, deviceId: frame.info.device_id, basePath: "/af", ...props });
  r.host.append(el);
  await el.updateComplete;
  return { el, frame, root: el.shadowRoot! };
}

const items = (root: ShadowRoot, i: number): Item[] => (root.querySelectorAll("af-menu")[i] as unknown as { items: Item[] }).items;
const select = (root: ShadowRoot, i: number, id: string): void => void root.querySelectorAll("af-menu")[i]!.dispatchEvent(new CustomEvent("af-select", { detail: { id } }));

describe("album strip: pictures that are kept", () => {
  it("shows the pin at all times, says it in the name and counts", async () => {
    const r = await rig();
    const { root } = await album(r, [entry(1, { kept: true }), entry(2)]);
    expect([...root.querySelectorAll(".cell")].map((c) => !!c.querySelector(".pin"))).toEqual([true, false]);
    expect(root.querySelector(".cell")!.getAttribute("aria-label")).toContain("kept on the frame");
    expect(root.textContent).toContain("1 of 7 kept");
  });

  it("shows the pin to someone who may not change it", async () => {
    const r = await rig();
    const { root } = await album(r, [entry(1, { kept: true })], { admin: false });
    expect(root.querySelector(".pin")).not.toBeNull();
    expect(root.querySelector("af-menu")).toBeNull();
  });

  it("offers the one that fits and sends it, then asks only for the marks", async () => {
    const r = await rig();
    const { el, frame, root } = await album(r, [entry(1, { kept: true }), entry(2)]);
    expect(items(root, 0).map((i) => i.id)).toEqual(["open", "allow", "delete"]);
    expect(items(root, 1).map((i) => i.id)).toEqual(["open", "keep", "delete"]);
    const changed = vi.fn();
    el.addEventListener("af-album-changed", (e) => changed((e as CustomEvent).detail));
    select(root, 1, "keep");
    await vi.waitFor(() => expect(changed).toHaveBeenCalledWith({ marks: true }));
    select(root, 0, "allow");
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
    expect(r.calls.filter((c) => c.type === KEEP).map((c) => c.payload)).toEqual([
      { device_id: frame.info.device_id, album_id: 1002, keep: true },
      { device_id: frame.info.device_id, album_id: 1001, keep: false },
    ]);
  });

  it("names the fill right after the pictures, and only that part warns", async () => {
    const r = await rig();
    const ten = Array.from({ length: 10 }, (_, i) => entry(i, { kept: i < 3 }));
    const { root } = await album(r, ten);
    expect(root.querySelector(".count")!.textContent).toBe("10 of 10, Full · 3 of 7 kept");
    expect(root.querySelector(".count .full")!.textContent).toBe("10 of 10, Full");
    expect(root.querySelector(".count")!.classList.contains("full")).toBe(false);
  });

  it("counts the pictures on their way as the frame does, and lets one of them be kept", async () => {
    const r = await rig();
    const frame = r.store.state.frames.find(can) as FrameEntry;
    r.store.applyFrame({ ...frame, kept: { image_ids: ["img-1"], coming: ["img-3"], taken: 2, most: 2 } });
    const { root } = await album(r, [entry(1, { kept: true }), entry(2), entry(3)], {}, 2);
    const keep = (i: number): Item => items(root, i).find((x) => x.id === "keep")!;
    expect([keep(1).disabled, keep(1).hint]).toEqual([true, "The frame can keep 2 pictures at most. Allow deletion of one first."]);
    expect([keep(2).disabled, keep(2).hint]).toEqual([false, undefined]);
  });

  it("says how many are on their way, so the places taken add up", async () => {
    const r = await rig();
    const frame = r.store.state.frames.find(can) as FrameEntry;
    r.store.applyFrame({ ...frame, kept: { image_ids: ["img-1"], coming: ["img-8", "img-9"], taken: 3, most: 7 } });
    const { el, root } = await album(r, [entry(1, { kept: true }), entry(2)]);
    expect(root.querySelector(".count")!.textContent).toBe("2 of 10 · 1 of 7 kept, 2 on the way");
    // nothing kept yet: the places on their way still show
    el.load = { status: "ready", entries: [entry(2)], capacity: 10, mostKept: 7 };
    await el.updateComplete;
    expect(root.querySelector(".count")!.textContent).toBe("1 of 10 · 0 of 7 kept, 2 on the way");
  });

  it("says why no more can be kept, and still allows deletion", async () => {
    const r = await rig();
    // without the frame's own count the marks in the strip decide
    r.store.applyFrame({ ...(r.store.state.frames.find(can) as FrameEntry), kept: null });
    const { root } = await album(r, [entry(1, { kept: true }), entry(2, { kept: true }), entry(3)], {}, 2);
    const keep = items(root, 2).find((i) => i.id === "keep")!;
    expect([keep.disabled, keep.hint]).toEqual([true, "The frame can keep 2 pictures at most. Allow deletion of one first."]);
    expect(items(root, 0).find((i) => i.id === "allow")!.disabled).toBeFalsy();
  });

  it("offers nothing on an older backend", async () => {
    const r = await rig();
    const frame = r.store.state.frames.find(can) as FrameEntry;
    const el = document.createElement("af-frame-album") as AfFrameAlbum;
    Object.assign(el, { load: { status: "ready", entries: [entry(1)], capacity: 10 }, admin: true, deviceId: frame.info.device_id, basePath: "/af" });
    r.host.append(el);
    await el.updateComplete;
    expect(items(el.shadowRoot!, 0).map((i) => i.id)).toEqual(["open", "delete"]);
  });

  it("asks a question of its own before a kept picture goes and tells the server that it was asked", async () => {
    const r = await rig();
    const { frame, root, el } = await album(r, [entry(1, { kept: true })]);
    select(root, 0, "delete");
    await el.updateComplete;
    const confirm = root.querySelector("af-confirm")!;
    expect(confirm.getAttribute("heading")).toBe("Delete a kept picture?");
    confirm.dispatchEvent(new CustomEvent("af-confirm"));
    await vi.waitFor(() => expect(r.calls.filter((c) => c.type === DELETE).map((c) => c.payload)).toEqual([{ device_id: frame.info.device_id, album_id: 1001, kept_too: true }]));
  });

  it("marks only the picture on display, not every picture the frame has fetched", async () => {
    const r = await rig();
    const { root } = await album(r, [entry(1, { deletable: "on_display" }), entry(2)]);
    expect([...root.querySelectorAll(".cell")].map((c) => c.classList.contains("on"))).toEqual([true, false]);
    expect(items(root, 1).find((i) => i.id === "delete")!.disabled).toBe(false);
  });
});
