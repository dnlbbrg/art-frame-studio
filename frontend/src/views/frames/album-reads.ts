import type { FrameEntry } from "../../api/contract";
import type { Store } from "../../data/store";
import { ApiError } from "../../data/transport";
import type { AlbumLoad } from "./frame-album";
import { offers } from "./logic";

/** What the frame keeps, as far as the strip shows it. An open wish changes no mark, so it is taken out of the places. */
const marksOf = ({ kept }: FrameEntry): string => (kept ? JSON.stringify([kept.most, kept.taken - (kept.coming?.length ?? 0), [...kept.image_ids].sort()]) : "");

/** Reads the album of the open frame and knows when it has to be read again. The page holds the album itself. */
export class AlbumReads {
  private key = "";
  /** The store's `signedAt` the thumbnails were signed with. */
  private signedAt = 0;
  /** The kept pictures as they were when the last read began. */
  private marks = "";
  /** The last read, until it is answered. */
  private running: object | null = null;

  constructor(private readonly env: { store: () => Store; device: () => string; album: () => AlbumLoad; set: (album: AlbumLoad) => void; update: () => void }) {}

  /** After each render of the page. */
  check(entry: FrameEntry): void {
    const { state } = this.env.store();
    const key = `${this.env.device()}|${entry.status?.reported?.object_key ?? ""}|${state.appAuthFailed}`;
    const ready = this.env.album().status === "ready";
    if (key !== this.key) {
      if (!key.startsWith(`${this.key.split("|")[0]}|`)) this.env.set({ status: "loading" });
      this.key = key;
      this.signedAt = state.signedAt;
      void this.read(entry);
    } else if (state.signedAt !== this.signedAt) {
      // The store signed its links anew: the thumbnail links held here expire too.
      this.signedAt = state.signedAt;
      if (ready) void this.read(entry, false);
    } else if (ready && !this.running && marksOf(entry) !== this.marks) {
      // Kept or released elsewhere. During a read this waits: its end renders the page, which checks again.
      void this.read(entry, false);
    }
  }

  /** `quiet`: read the album again behind the strip that is shown (after a delete), no skeleton in between. */
  again(quiet = false, fresh = true): void {
    const entry = this.env.store().frame(this.env.device());
    if (!entry) return;
    if (!quiet) this.env.set({ status: "loading" });
    void this.read(entry, fresh);
  }

  /** `fresh: false` only signs the thumbnails anew and keeps the shown album on a failure. */
  private async read(entry: FrameEntry, fresh = true): Promise<void> {
    const store = this.env.store();
    this.marks = marksOf(entry);
    if (!offers(entry.info, "album_list")) return;
    if (store.state.appAuthFailed) {
      this.env.set({ status: "error", code: "app_auth_failed" });
      return;
    }
    const device = this.env.device();
    const run = (this.running = {});
    try {
      const res = await store.actions.frameAlbum(device, fresh);
      if (device === this.env.device()) this.env.set({ status: "ready", entries: res.entries, capacity: res.capacity, unknown: res.unknown_stored ?? 0, mostKept: res.most_kept });
    } catch (err) {
      if (device === this.env.device() && fresh) this.env.set({ status: "error", code: err instanceof ApiError ? err.code : "unknown" });
    } finally {
      if (this.running === run) {
        this.running = null;
        this.env.update();
      }
    }
  }
}
