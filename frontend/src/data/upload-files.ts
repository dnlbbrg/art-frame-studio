import { t } from "../i18n";
import type { Store } from "./store";
import { uploadErrorText } from "./upload-errors";

/** Files uploaded at the same time. */
const UPLOAD_PARALLEL = 3;

/** Albums that are views, not places to put a picture into. */
const VIEW_ALBUMS = ["all", "imports", "trash", "image"];

/** Failed files a toast names; the rest are counted. */
const NAMED = 3;

/** What a file manager keeps in a folder for itself. */
const SYSTEM_FILES = /^(\.|thumbs\.db$|desktop\.ini$)/i;

const isImage = (file: File): boolean => file.type.startsWith("image/") || /\.(heic|heif)$/i.test(file.name);

/** The files of one dropped entry, a folder walked to its leaves. What cannot be read stays as an empty file, so the upload names it. */
async function filesOf(entry: FileSystemEntry): Promise<File[]> {
  try {
    if (entry.isFile) return [await new Promise<File>((ok, fail) => (entry as FileSystemFileEntry).file(ok, fail))];
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const out: File[] = [];
    // a reader hands out a folder in batches and ends with an empty one
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail));
      if (!batch.length) return out;
      for (const child of batch) if (!SYSTEM_FILES.test(child.name)) out.push(...(await filesOf(child)));
    }
  } catch {
    return [new File([], entry.name)];
  }
}

/** The files of a drop, the content of dropped folders included. Call it inside the drop event: the items are gone after it. */
export async function droppedFiles(data: DataTransfer | null): Promise<File[]> {
  const entries = [...(data?.items ?? [])].filter((i) => i.kind === "file").map((i) => i.webkitGetAsEntry?.() ?? null);
  const files = [...(data?.files ?? [])];
  if (!entries.some((e) => e?.isDirectory)) return files;
  return (await Promise.all(entries.map((e, i) => (e ? filesOf(e) : Promise.resolve(files.slice(i, i + 1)))))).flat();
}

/** "a.pdf (reason), b.jpg (reason) und 2 weitere" */
function namedFailures(failed: readonly string[]): string {
  const named = failed.slice(0, NAMED).join(", ");
  return failed.length > NAMED ? t("toast.notUploadedMore", { files: named, n: failed.length - NAMED }) : named;
}

/** Upload `files` a few at a time (into `album` when it is a real album) and toast the outcome once. */
export async function uploadFiles(store: Store, files: File[], album: string | undefined): Promise<void> {
  if (!files.length) return;
  const albumId = album && !VIEW_ALBUMS.includes(album) ? album : null;
  let done = 0;
  const failed: string[] = [];
  const fail = (file: File, reason: string): number => failed.push(`${file.name} (${reason.replace(/\.$/, "")})`);
  const queue: File[] = [];
  for (const file of files) {
    if (isImage(file)) queue.push(file);
    else fail(file, t("lib.err.type"));
  }
  const worker = async (): Promise<void> => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      try {
        await store.actions.upload(file, { albumId });
        done += 1;
      } catch (err) {
        fail(file, uploadErrorText(err));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(UPLOAD_PARALLEL, queue.length) }, worker));
  if (done) store.toast(t("toast.uploaded", { n: done }), { tone: "green" });
  if (failed.length) store.toast(t("toast.notUploaded", { n: failed.length, files: namedFailures(failed) }), { tone: "red" });
}
