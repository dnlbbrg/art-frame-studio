import { describe, expect, it } from "vitest";
import { createMockTransport } from "../src/data/mock";

// The mock answers like the backend: a sleeping Generation 1 frame answers pending, a Generation 2 frame is done, the shown picture stays.
describe("mock frame album and delete", () => {
  async function frames() {
    const mock = createMockTransport({ delayScale: 0 });
    const boot = await mock.call("artframe_studio/bootstrap", {});
    const find = (gen: number) => boot.frames.find((f) => f.info.generation === gen && f.info.capabilities.delete === "supported" && f.current_title)!.info.device_id;
    return { mock, gen1: find(1), gen2: find(2) };
  }

  it("lists a Generation 2 picture as gone after it was deleted", async () => {
    const { mock, gen2 } = await frames();
    const before = await mock.call("artframe_studio/frame/album", { device_id: gen2 });
    const target = before.entries.find((e) => e.deletable === "yes")!;
    const res = await mock.call("artframe_studio/frame/delete", { device_id: gen2, album_id: target.album_id });
    expect(res.state).toBe("done");
    const after = await mock.call("artframe_studio/frame/album", { device_id: gen2 });
    expect(after.entries.length).toBe(before.entries.length - 1);
  });

  it("keeps a Generation 1 picture listed as pending", async () => {
    const { mock, gen1 } = await frames();
    const before = await mock.call("artframe_studio/frame/album", { device_id: gen1 });
    const target = before.entries.find((e) => e.deletable === "yes" && !e.pending)!;
    expect((await mock.call("artframe_studio/frame/delete", { device_id: gen1, album_id: target.album_id })).state).toBe("pending");
    const after = await mock.call("artframe_studio/frame/album", { device_id: gen1 });
    expect(after.entries.length).toBe(before.entries.length);
    expect(after.entries.find((e) => e.album_id === target.album_id)?.pending).toBe(true);
  });

  it("tells with the frame what it keeps, nothing is on its way", async () => {
    const mock = createMockTransport({ delayScale: 0 });
    const { frames: all } = await mock.call("artframe_studio/bootstrap", {});
    const kept = all.find((f) => f.kept)!.kept!;
    expect(kept).toEqual({ image_ids: [expect.any(String)], coming: [], taken: 1, most: 7 });
  });

  it("refuses the picture on display and an unknown one", async () => {
    const { mock, gen2 } = await frames();
    const { entries } = await mock.call("artframe_studio/frame/album", { device_id: gen2 });
    const shown = entries.find((e) => e.on_frame)!;
    expect(shown.deletable).toBe("on_display");
    await expect(mock.call("artframe_studio/frame/delete", { device_id: gen2, album_id: shown.album_id })).rejects.toMatchObject({ code: "picture_on_display" });
    await expect(mock.call("artframe_studio/frame/delete", { device_id: gen2, album_id: 1 })).rejects.toMatchObject({ code: "delete_not_found" });
  });
});
