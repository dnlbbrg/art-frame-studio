import type { ImageEntry } from "../../api/contract";
import type { Store } from "../../data/store";
import { uploadErrorText } from "../../data/upload-errors";
import { droppedFiles } from "../../data/upload-files";
import { t } from "../../i18n";
import "./strings";

/** Images and HEIC photos; anything else dropped on the picker is left alone. */
export function uploadable(files: readonly File[]): File[] {
  return files.filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
}

/**
 * Takes a file drop for a target of its own: nothing outside takes the files too, and a drop without any file (an empty
 * folder) is said. Call it inside the drop event: the items are gone after it.
 */
export function takeDrop(e: DragEvent, from: Element, store: Store, upload: (files: File[]) => unknown): void {
  e.preventDefault();
  e.stopPropagation();
  void droppedFiles(e.dataTransfer).then((files) => (files.length ? upload(files) : store.toast(t("toast.folderEmpty"))));
  // shortcut: the shell also tracks a file drag over the whole panel; an empty drop event (no files)
  // ends that without a second upload. Upgrade to a shared drop owner once the shell offers one.
  from.dispatchEvent(new Event("drop", { bubbles: true, composed: true }));
}

/** Failed files the toast names; the rest are counted (as in the shell's report, `data/upload-files.ts`). */
const NAMED = 3;

/** "a.pdf (reason), b.jpg (reason) und 2 weitere" */
function namedFailures(failed: readonly string[]): string {
  const named = failed.slice(0, NAMED).join(", ");
  return failed.length > NAMED ? t("toast.notUploadedMore", { files: named, n: failed.length - NAMED }) : named;
}

/**
 * The one upload loop of the pickers and the library tray: sends the images, toasts the outcome (every file that did not
 * arrive is counted and named), returns what arrived. `onProgress` hears the share of all images that is through (0 to 1),
 * for the bar of the button that started it.
 */
export async function uploadAll(store: Store, files: readonly File[], albumId: string | null, onProgress?: (share: number) => void): Promise<ImageEntry[]> {
  const done: ImageEntry[] = [];
  const images = uploadable(files);
  const failed: string[] = [];
  const fail = (file: File, reason: string): number => failed.push(`${file.name} (${reason.replace(/\.$/, "")})`);
  for (const file of files) if (!images.includes(file)) fail(file, t("lib.err.type"));
  for (const [i, file] of images.entries()) {
    try {
      done.push(await store.actions.upload(file, { albumId, onProgress: (f) => onProgress?.((i + f) / images.length) }));
    } catch (err) {
      fail(file, uploadErrorText(err));
    }
  }
  if (done.length) store.toast(t("toast.uploaded", { n: done.length }), { tone: "green" });
  if (failed.length) store.toast(t("toast.notUploaded", { n: failed.length, files: namedFailures(failed) }), { tone: "red" });
  return done;
}

/** One drop target's uploads: files that arrive while a batch runs wait and go next, into the album they were dropped on. */
export class UploadLine {
  private readonly waiting: { files: readonly File[]; albumId: string | null }[] = [];
  private busy = false;

  /** `progress` hears the running batch's share, then null once nothing waits any more. */
  constructor(private readonly progress: (share: number | null) => void) {}

  /** Returns everything that arrived, to the call that started the line; a call that only queued gets nothing. */
  async add(store: Store, files: readonly File[], albumId: string | null): Promise<ImageEntry[]> {
    const done: ImageEntry[] = [];
    if (!files.length) return done;
    this.waiting.push({ files, albumId });
    if (this.busy) return done;
    this.busy = true;
    for (let batch = this.waiting.shift(); batch; batch = this.waiting.shift()) {
      this.progress(0);
      done.push(...(await uploadAll(store, batch.files, batch.albumId, this.progress)));
    }
    this.busy = false;
    this.progress(null);
    return done;
  }
}
