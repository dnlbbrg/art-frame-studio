import { describe, expect, it } from "vitest";
import type { ImageEntry } from "../src/api/contract";
import { frameOnly } from "../src/data/frame-copies";
import { deleteEach, type DeleteJob } from "../src/data/frame-delete";
import type { Store } from "../src/data/store";
import { PanelError } from "../src/data/transport";

const jobs = (n: number): DeleteJob[] => Array.from({ length: n }, (_, i) => ({ device_id: "dev", target: { image_id: `i${i}` } }));
const storeWith = (deleteOnFrame: (device: string, target: unknown) => Promise<unknown>): Store => ({ actions: { deleteOnFrame } }) as unknown as Store;
const origin = (device: string) => ({ device_id: device, album_id: 4, object_key: null, added_at: "2026-12-01T00:00:00Z", removed_at: null });
const picture = (device_ids: string[]): ImageEntry => ({ id: "x", source: "frame_import", origins: device_ids.map(origin) }) as unknown as ImageEntry;

describe("a delete run on a frame", () => {
  it("counts a waiting reply as pending and a stateless reply as done", async () => {
    const replies = [{ state: "pending" }, { state: "pending" }, undefined, { state: "done" }];
    const run = await deleteEach(
      storeWith(async () => replies.shift()),
      jobs(4),
    );
    expect(run).toMatchObject({ total: 4, pending: 2, done: 2, error: null });
  });

  it("treats a missing reply as a done delete without throwing", async () => {
    const run = await deleteEach(
      storeWith(async () => null),
      jobs(1),
    );
    expect(run).toMatchObject({ pending: 0, done: 1 });
  });

  it("drops only one trailing full stop from the reason that stopped the run", async () => {
    const run = await deleteEach(
      storeWith(async () => {
        throw new PanelError("Frame. offline.", "x");
      }),
      jobs(2),
    );
    expect(run.error).toBe("Frame. offline");
    expect(run.left).toBe(2);
  });
});

describe("a picture only a frame has", () => {
  it("is found on a frame when any of its several origins is that frame", () => {
    expect(frameOnly(picture(["a", "b"]), "b")).toBe(true);
    expect(frameOnly(picture(["a", "b"]), "c")).toBe(false);
  });
});
