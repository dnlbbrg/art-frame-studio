/**
 * The mock's frame albums and the delete of one picture on a frame. Like the backend, a Generation 1 frame is asleep
 * when asked: its picture goes "pending" and stays listed; a Generation 2 frame lets go at once. The picture on
 * display is never deleted. In the `unknown` fixture a Generation 1 frame holds stored pictures that are in no album.
 */
import type { CommandMap, FrameAlbum, FrameEntry, ImageEntry } from "../api/contract";
import { makeArt } from "./art";
import { delay } from "./mock-tidy";
import { ApiError } from "./transport";

type Album = CommandMap["artframe_studio/frame/album"]["res"];
type Entry = FrameAlbum["entries"][number];
type Deleted = CommandMap["artframe_studio/frame/delete"];
type Kept = CommandMap["artframe_studio/frame/keep"];

/** Like the backend: a picture on display, one on its way and one that makes room are never kept. */
const MOST_KEPT = 7;

export function mockFrameAlbums(deps: { frames: () => FrameEntry[]; images: () => ImageEntry[]; fixture: string | undefined; scale: number; changed: (frame: FrameEntry) => void }) {
  const { frames, images, fixture, scale, changed } = deps;
  const gone = new Set<string>();
  // the fifth picture of a Generation 1 frame waits for the frame to wake
  const pending = new Set<string>(
    frames()
      .filter((f) => f.info.generation === 1)
      .map((f) => `${f.info.device_id}:1004`),
  );
  // the sixth picture of every frame is kept
  const kept = new Set<string>(frames().map((f) => `${f.info.device_id}:1005`));
  const key = (device: string, albumId: number): string => `${device}:${albumId}`;

  const entriesOf = (device: string): Entry[] => {
    const frame = frames().find((f) => f.info.device_id === device);
    const gen1 = frame?.info.generation === 1;
    // a picture chosen in the SwitchBot app is not matched to the list: the frame has no position
    const matched = !!frame?.current_title;
    const list = images();
    return Array.from({ length: gen1 ? 10 : 6 }, (_, i): Entry => {
      const art = makeArt(i + 3);
      const on = matched && i === 0;
      return {
        album_id: 1000 + i,
        image_index: 100 + i,
        angle: 0,
        on_frame: on,
        title: gen1 ? null : (list[i]?.title ?? null),
        description: null,
        created_by_api: i % 2 === 0,
        proxied_thumb_url: art.url,
        // each picture has its library copy; the third one's copy lies in the trash, the picture stays on the frame
        image_id: list[i]?.id ?? null,
        in_trash: i === 2 || (gen1 && i === 6) || !!list[i]?.trashed_at,
        pending: pending.has(key(device, 1000 + i)),
        kept: kept.has(key(device, 1000 + i)),
        deletable: on ? "on_display" : "yes",
      };
    }).filter((e) => !gone.has(key(device, e.album_id)));
  };

  /** What the library and the send screen know about it; a frame without the app account can keep nothing. */
  const note = (f: FrameEntry): void => {
    const ids = entriesOf(f.info.device_id).flatMap((e) => (e.kept && e.image_id ? [e.image_id] : []));
    f.kept = f.info.capabilities.delete === "supported" ? { image_ids: ids, coming: [], taken: ids.length, most: MOST_KEPT } : null;
  };
  frames().forEach(note);
  const noted = (device: string): void => {
    const frame = frames().find((f) => f.info.device_id === device);
    if (!frame) return;
    note(frame);
    changed(frame);
  };

  return {
    "artframe_studio/frame/album": ({ device_id }: { device_id: string }): Album => {
      const gen1 = frames().find((f) => f.info.device_id === device_id)?.info.generation === 1;
      const unknown_stored = gen1 && fixture === "unknown" ? 4 : 0;
      return { entries: entriesOf(device_id), capacity: 10, unknown_stored, most_kept: MOST_KEPT };
    },
    "artframe_studio/frame/delete": async (req: Deleted["req"]): Promise<Deleted["res"]> => {
      // the frame takes a moment: the question stays busy in the lab
      await delay(1500 * scale);
      const entries = entriesOf(req.device_id);
      const target = "album_id" in req ? entries.find((e) => e.album_id === req.album_id) : "image_id" in req ? entries.find((e) => e.image_id === req.image_id) : entries[0];
      if (!target) throw new ApiError("That picture is not on the frame any more", "delete_not_found");
      if (target.on_frame) throw new ApiError("It is on display right now", "picture_on_display");
      if (target.kept && !req.kept_too) throw new ApiError("It is kept on the frame", "picture_kept");
      kept.delete(key(req.device_id, target.album_id));
      const slept = frames().find((f) => f.info.device_id === req.device_id)?.info.generation === 1;
      (slept ? pending : gone).add(key(req.device_id, target.album_id));
      if (target.kept) noted(req.device_id);
      return { deleted_index: target.image_index, remaining: entries.length - (slept ? 0 : 1), state: slept ? "pending" : "done" };
    },
    "artframe_studio/frame/keep": (req: Kept["req"]): Kept["res"] => {
      const entries = entriesOf(req.device_id);
      const target = entries.find((e) => ("album_id" in req ? e.album_id === req.album_id : e.image_id === req.image_id));
      if (!target) throw new ApiError("That picture is not on the frame any more", "delete_not_found");
      const count = entries.filter((e) => e.kept).length;
      if (req.keep && !target.kept && count >= MOST_KEPT) throw new ApiError("No more pictures can be kept", "keep_limit");
      const id = key(req.device_id, target.album_id);
      if (req.keep) pending.delete(id);
      if (req.keep) kept.add(id);
      else kept.delete(id);
      noted(req.device_id);
      return { kept: entriesOf(req.device_id).filter((e) => e.kept).length, most_kept: MOST_KEPT };
    },
  };
}
