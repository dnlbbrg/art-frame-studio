// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { render } from "lit";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { FrameEntry, ImageEntry } from "../../src/api/contract";
import { sizeContext } from "../../src/data/layout";
import { createMockTransport } from "../../src/data/mock";
import { Store, storeContext } from "../../src/data/store";
import { setLanguage } from "../../src/i18n";
import type { LibSend } from "../../src/views/library/lib-send";
import "../../src/views/library/strings";
import { keepBox, keepField } from "../../src/views/library/keep-box";
import { footMarks, keptItems, keptText, runKept } from "../../src/views/library/kept";
import { alsoOnFrames } from "../../src/views/library/trash-copy-frames";

beforeAll(async () => {
  setLanguage("en");
  await import("../../src/views/library/lib-send");
});
afterEach(() => document.body.replaceChildren());

type Kept = FrameEntry["kept"];
const frame = (id: string, name: string, kept: Kept): FrameEntry => ({ info: { device_id: id, name, capabilities: { upload: "supported" } }, kept }) as unknown as FrameEntry;
const origin = (device_id: string, extra: object = {}) => ({ device_id, album_id: 5, removed_at: null, ...extra });
const picture = (id: string, origins: object[] = [], isProtected = false): ImageEntry => ({ id, title: "Hills", origins, protected: isProtected }) as unknown as ImageEntry;
const room = (ids: string[], taken = ids.length, most = 7): Kept => ({ image_ids: ids, coming: [], taken, most });
/** Every place is taken, one of them by a picture on its way. */
const coming = (id: string): Kept => ({ image_ids: ["a"], coming: [id], taken: 2, most: 2 });

describe("kept pictures in the library", () => {
  it("names the frames that keep a picture", () => {
    const frames = [frame("a", "Living room", room(["x"])), frame("b", "Hall", room([])), frame("c", "Study", null)];
    expect(keptText(frames, "x")).toBe("Kept on Living room");
    expect(keptText(frames, "y")).toBe("");
  });

  it("offers to keep a picture only on frames it is on, and always allows deletion again", () => {
    const frames = [frame("a", "Living room", room(["x"])), frame("b", "Hall", room([])), frame("c", "Study", null), frame("d", "Attic", room([], 7)), frame("e", "Loft", room([]))];
    const image = picture("x", [origin("a"), origin("b"), origin("c"), origin("d"), origin("e", { removed_at: "2026-12-01" })]);
    expect(keptItems(frames, image)).toMatchObject([
      { id: "allow:a", label: "Allow deletion on Living room" },
      { id: "keep:b", label: "Keep on Hall", disabled: false },
      { id: "keep:d", disabled: true, hint: "Attic can keep 7 pictures at most, those on their way included. Allow deletion of one first." },
    ]);
  });

  it("with a single frame, which gets no send dialog, offers to send the picture and keep it there", () => {
    const single = { info: { device_id: "a", name: "Hall", capabilities: { upload: "supported" } }, kept: room([]) } as unknown as FrameEntry;
    expect(keptItems([single], picture("x"))).toMatchObject([{ id: "send:a", label: "Send to Hall and keep it there", disabled: false }]);
    expect(keptItems([{ ...single, kept: room([], 7) }], picture("x"))).toMatchObject([
      { id: "send:a", disabled: true, hint: "Hall can keep 7 pictures at most, those on their way included. Allow deletion of one first." },
    ]);
    expect(keptItems([{ ...single, kept: null }], picture("x"))).toEqual([]);
    expect(keptItems([single, frame("b", "Study", room([]))], picture("x"))).toEqual([]);
  });

  it("does not block a picture that already has its place on a full frame, and takes no second send", () => {
    const single = { info: { device_id: "a", name: "Hall", capabilities: { upload: "supported" } }, kept: coming("x") } as unknown as FrameEntry;
    expect(keptItems([single], picture("x"))).toMatchObject([{ id: "allow:a" }, { id: "send:a", disabled: false, hint: undefined }]);
    expect(keptItems([single], picture("x", [origin("a")]))).toMatchObject([{ id: "allow:a" }, { id: "keep:a", disabled: false, hint: undefined }]);
    expect(keptItems([single], picture("y"))).toMatchObject([{ id: "send:a", disabled: true }]);
    expect(keptItems([single], picture("x"), true)).toMatchObject([{ id: "allow:a" }, { id: "send:a", disabled: true, hint: undefined }]);
  });

  it("lets a picture on its way give up its place again, on a frame it is not on yet too", () => {
    const frames = [frame("a", "Living room", coming("x")), frame("b", "Hall", room([]))];
    expect(keptItems(frames, picture("x", [origin("b")])).map((i) => i.id)).toEqual(["allow:a", "keep:b"]);
    expect(keptItems(frames, picture("x", [origin("a")]))).toMatchObject([
      { id: "allow:a", label: "Allow deletion on Living room" },
      { id: "keep:a", disabled: false },
    ]);
    expect(keptItems(frames, picture("y"))).toEqual([]);
    const single = { info: { device_id: "a", name: "Hall", capabilities: { upload: "supported" } }, kept: coming("x") } as unknown as FrameEntry;
    expect(keptItems([single], picture("x")).map((i) => i.id)).toEqual(["allow:a", "send:a"]);
  });

  it("shows the pin next to the lock, each with its words", () => {
    const at = document.createElement("div");
    render(
      footMarks(picture("x", [], true), "Kept on Hall", () => undefined),
      at,
    );
    expect([...at.querySelectorAll(".chip")].map((c) => [c.querySelector("af-icon")!.getAttribute("name"), c.getAttribute("aria-label")])).toEqual([
      ["pin", "Kept on Hall"],
      ["lock", expect.any(String)],
    ]);
  });

  it("sends the choice of the menu and says why it failed", async () => {
    const keepOnFrame = vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("No more."));
    const toast = vi.fn();
    const store = { actions: { keepOnFrame }, toast } as unknown as Store;
    await runKept(store, "keep:AA:BB", picture("x"));
    expect(keepOnFrame).toHaveBeenLastCalledWith("AA:BB", { image_id: "x" }, true);
    await runKept(store, "allow:b", picture("x"));
    expect(keepOnFrame).toHaveBeenLastCalledWith("b", { image_id: "x" }, false);
    expect(toast).toHaveBeenCalledTimes(1);
    await runKept(store, "trash", picture("x"));
    expect(keepOnFrame).toHaveBeenCalledTimes(2);
  });
});

describe("keep when sending", () => {
  async function open(kept: Kept, admin = true) {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0 }));
    store.state = { ...store.state, isAdmin: admin };
    const target = store.state.frames.find((f) => f.info.capabilities.upload === "supported")!;
    store.applyFrame({ ...target, kept });
    const send = vi.spyOn(store.actions, "send").mockResolvedValue([]);
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
    const el = document.createElement("lib-send") as LibSend;
    el.images = [{ id: "x", title: "Hills", focal: [0.5, 0.5], width: 1200, height: 1600, thumb_url: "" } as unknown as ImageEntry];
    el.preselect = [target.info.device_id];
    host.append(el);
    document.body.append(host);
    el.open = true;
    await el.updateComplete;
    const box = (): (HTMLElement & { checked: boolean; disabled: boolean; label: string; description: string }) | null => el.shadowRoot!.querySelector("af-checkbox.keep");
    const submit = (): Promise<unknown> => (el.shadowRoot!.querySelector("af-button.submit") as unknown as { action: () => Promise<unknown> }).action();
    return { el, box, submit, sent: () => send.mock.calls.at(-1)![0] };
  }

  it("sends the choice, ticked or not", async () => {
    const { el, box, submit, sent } = await open(room([]));
    expect([box()!.label, box()!.description, box()!.checked]).toEqual(["Keep on this frame", "It won't be removed to make room.", false]);
    await submit();
    expect(sent()).toMatchObject({ keep: false });
    box()!.dispatchEvent(new CustomEvent("af-change", { detail: true }));
    (el as unknown as { busy: boolean }).busy = false;
    await el.updateComplete;
    await submit();
    expect(sent()).toMatchObject({ keep: true });
  });

  it("says before sending that no more can be kept, the picture itself still goes", async () => {
    const { box, submit, sent } = await open(room(["a", "b", "c", "d", "e", "f"], 7));
    expect(box()!.disabled).toBe(true);
    expect(box()!.description).toContain("can keep 7 pictures at most, those on their way included");
    await submit();
    expect(sent()).not.toHaveProperty("keep");
  });

  it("starts ticked for a picture that is to be kept and has its place on a full frame, and can be changed", async () => {
    const { el, box, submit, sent } = await open(coming("x"));
    expect([box()!.checked, box()!.disabled, box()!.description]).toEqual([true, false, "It won't be removed to make room."]);
    await submit();
    expect(sent()).toMatchObject({ keep: true });
    box()!.dispatchEvent(new CustomEvent("af-change", { detail: false }));
    (el as unknown as { busy: boolean }).busy = false;
    await el.updateComplete;
    expect(box()!.checked).toBe(false);
    await submit();
    expect(sent()).toMatchObject({ keep: false });
  });

  it("leaves an earlier choice alone when nobody touched the box and only some frames wait for the picture", () => {
    const frames = [frame("a", "Hall", { image_ids: [], coming: ["x"], taken: 1, most: 7 }), frame("b", "Study", room([]))];
    const store = { state: { isAdmin: true }, frame: (id: string) => frames.find((f) => f.info.device_id === id) } as unknown as Store;
    const pairs = [
      { imageId: "x", deviceId: "a" },
      { imageId: "x", deviceId: "b" },
    ];
    expect(keepField(store, pairs, null)).toEqual({});
    expect(keepField(store, pairs, false)).toEqual({ keep: false });
    expect(keepField(store, pairs, true)).toEqual({ keep: true });
    expect(keepField(store, pairs.slice(0, 1), null)).toEqual({ keep: true });
    expect(keepField(store, pairs.slice(1), null)).toEqual({ keep: false });
  });

  it("shows a kept picture as kept and leaves it so", async () => {
    const { box, submit, sent } = await open(room(["x"]));
    expect([box()!.checked, box()!.disabled, box()!.description]).toEqual([true, true, "This picture is kept there already."]);
    await submit();
    expect(sent()).not.toHaveProperty("keep");
  });

  it.each([
    ["without the app account", null, true],
    ["to someone who is no administrator", room([]), false],
  ])("is not offered %s", async (_, kept, admin) => {
    const { box, submit, sent } = await open(kept, admin);
    expect(box()).toBeNull();
    await submit();
    expect(sent()).not.toHaveProperty("keep");
  });
});

describe("notes about several pictures", () => {
  const frames = [frame("a", "Hall", room(["x", "y"])), frame("b", "Study", room(["x"]))];
  const store = (kept = frames) =>
    ({
      state: { isAdmin: true, appAuthFailed: false },
      frame: (id: string) => {
        const f = kept.find((k) => k.info.device_id === id)!;
        return { ...f, info: { ...f.info, capabilities: { upload: "supported", delete: "supported", album_list: "supported" } } };
      },
      frameName: (id: string) => id,
    }) as unknown as Store;
  const drawn = (template: unknown): Element => {
    const at = document.createElement("div");
    render(template, at);
    return at.querySelector("af-checkbox")!;
  };
  const pair = (imageId: string, deviceId: string) => ({ imageId, deviceId });

  it.each([
    ["one picture to two frames stays singular", [pair("x", "a"), pair("x", "b")], "This picture is kept there already."],
    ["several pictures are named as several", [pair("x", "a"), pair("y", "a")], "These pictures are kept there already."],
    ["one picture not kept yet", [pair("z", "a"), pair("z", "b")], "It won't be removed to make room."],
    ["several not kept yet", [pair("z", "a"), pair("w", "b")], "They won't be removed to make room."],
  ])("under the tick box: %s", (_, pairs, note) => {
    expect((drawn(keepBox(store(), pairs, null, () => undefined)) as Element & { description: string }).description).toBe(note);
  });

  const on = (id: string): ImageEntry => picture(id, [origin("a"), origin("b")]);
  it.each([
    ["one copy", ["x"], "You chose to keep it there."],
    ["several copies, one kept", ["y", "z"], "You chose to keep one of them there."],
    ["several copies, two kept on several frames", ["x", "y", "z"], "You chose to keep 2 of them there."],
    ["none kept", ["z", "w"], ""],
  ])("in the trash question: %s", (_, ids, note) => {
    const box = drawn(
      alsoOnFrames(
        store(),
        { kind: "trashCopy", ids } as never,
        (want) => want.map(on),
        () => undefined,
      ),
    );
    expect((box as Element & { description: string }).description).toBe(note);
  });
});
