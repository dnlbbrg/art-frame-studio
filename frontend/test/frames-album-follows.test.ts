// @vitest-environment happy-dom
// The open album follows what the frame keeps: changed in another window, by the action or by a wish that came true.
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { FrameEntry } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import { detail, rig } from "./frames-rig";

type Album = { entries: never[]; capacity: number; most_kept: number };
const ALBUM: Album = { entries: [], capacity: 10, most_kept: 7 };
const NONE = { image_ids: [] as string[], coming: [] as string[], taken: 0, most: 7 };

beforeAll(() => setLanguage("en"));

async function open() {
  const r = await rig();
  const first = r.store.state.frames.find((f) => f.info.capabilities.album_list === "supported" && f.kept)!;
  const id = first.info.device_id;
  const change = (extra: Partial<FrameEntry>): void => r.store.applyFrame({ ...r.store.frame(id)!, ...extra });
  change({ kept: NONE });
  // each read waits for its answer
  const answers: { ok: () => void; fail: () => void }[] = [];
  const read = vi.spyOn(r.store.actions, "frameAlbum").mockImplementation(() => new Promise((ok, no) => answers.push({ ok: () => ok(ALBUM as never), fail: () => no(new Error("x")) })));
  const el = await detail(r, r.store.frame(id)!);
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i += 1) {
      await new Promise((done) => setTimeout(done, 0));
      await el.updateComplete;
    }
  };
  await settle();
  return { ...r, el, id, change, read, answers, settle };
}

describe("album strip: follows the kept pictures of the frame", () => {
  it("reads the marks again once, without asking the cloud, and not on first sight", async () => {
    const { change, read, answers, settle, id } = await open();
    answers[0]!.ok();
    await settle();
    expect(read.mock.calls).toEqual([[id, true]]);
    change({ kept: { ...NONE, image_ids: ["b", "a"], taken: 2 } });
    await settle();
    expect(read.mock.calls.slice(1)).toEqual([[id, false]]);
    answers[1]!.ok();
    await settle();
    // the same pictures in another order and a picture that is only on its way change no mark
    change({ kept: { ...NONE, image_ids: ["a", "b"], coming: ["c"], taken: 3 } });
    await settle();
    expect(read).toHaveBeenCalledTimes(2);
    change({ kept: { ...NONE, image_ids: ["a", "b"], coming: ["c"], taken: 3, most: 5 } });
    await settle();
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("does not lose a change that comes while the album is read", async () => {
    const { change, read, answers, settle, id } = await open();
    change({ kept: { ...NONE, image_ids: ["a"], taken: 1 } });
    await settle();
    expect(read).toHaveBeenCalledTimes(1);
    answers[0]!.ok();
    await settle();
    expect(read.mock.calls.slice(1)).toEqual([[id, false]]);
    // the same while the shown album is read again
    change({ kept: NONE });
    await settle();
    expect(read).toHaveBeenCalledTimes(2);
    answers[1]!.ok();
    await settle();
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("reads once when the picture on display changes at the same time", async () => {
    const { change, read, answers, settle, store, id } = await open();
    answers[0]!.ok();
    await settle();
    const status = store.frame(id)!.status!;
    change({ status: { ...status, reported: { ...status.reported!, object_key: "another" } }, kept: { ...NONE, image_ids: ["a"], taken: 1 } });
    await settle();
    answers[1]!.ok();
    await settle();
    expect(read.mock.calls.slice(1)).toEqual([[id, true]]);
  });

  it("asks once and keeps the shown album when that read fails", async () => {
    const { el, change, read, answers, settle } = await open();
    answers[0]!.ok();
    await settle();
    change({ kept: { ...NONE, image_ids: ["a"], taken: 1 } });
    await settle();
    answers[1]!.fail();
    await settle();
    expect(read).toHaveBeenCalledTimes(2);
    expect((el as unknown as { album: { status: string } }).album.status).toBe("ready");
  });
});
