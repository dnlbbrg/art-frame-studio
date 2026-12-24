/**
 * Uploading into the open album: the "Bilder hinzufügen" button of an album,
 * the file drag over the page and onto a rail row, and the notices a finished upload leaves.
 * Importing this module registers its copy in the shared dictionaries.
 */
import { ContextEvent } from "@lit/context";
import { html, nothing, type TemplateResult } from "lit";
import type { Album, FrameEntry, ImageEntry } from "../../api/contract";
import type { MenuItem } from "../../components/af-menu";
import { storeContext, type Store } from "../../data/store";
import { droppedFiles } from "../../data/upload-files";
import { rejectionReason } from "../../data/upload-errors";
import { dictionaries, t } from "../../i18n";
import { rejectionHelp } from "./guide-help";
import { dragCarriesImages, dragHasFiles, formatOf, trueAspect, type Format } from "./logic";
import { searchHit } from "./search-text";
import { finalRejection, type RunOutcome, type UploadJob } from "./uploads";

const STRINGS: Record<string, [de: string, en: string]> = {
  "lib.addTo.button": ["Bilder hinzufügen", "Add images"],
  "lib.addTo.upload": ["Hochladen", "Upload"],
  "lib.addTo.library": ["Aus der Bibliothek", "From the library"],
  "lib.addTo.sheet": ["Zu „{name}“ hinzufügen", "Add to “{name}”"],
  "lib.upload.into": ["In „{name}“ hochladen", "Upload to “{name}”"],
  "lib.upload.knownJoined": ["„{title}“ war schon in der Bibliothek und ist jetzt in „{name}“", "“{title}” was already in the library and is now in “{name}”"],
  "lib.upload.knownInAlbum": ["„{title}“ ist schon in „{name}“", "“{title}” is already in “{name}”"],
  "lib.upload.restored": ["„{title}“ lag im Papierkorb und ist wieder in der Bibliothek", "“{title}” was in the trash and is back in the library"],
  "lib.upload.restoredInto": ["„{title}“ lag im Papierkorb und ist jetzt in „{name}“", "“{title}” was in the trash and is now in “{name}”"],
  "lib.upload.clearFilter": ["Filter aufheben", "Clear filter"],
};
for (const [key, [de, en]] of Object.entries(STRINGS)) {
  dictionaries.de[key] = de;
  dictionaries.en[key] = en;
}

export type AddChoice = "upload" | "library" | "media";

/** The menu of the album header's add button: a user who is not an admin may only add from the library. */
export function addItems(admin: boolean): MenuItem[] {
  return admin
    ? [
        { id: "upload", label: t("lib.addTo.upload"), icon: "upload" },
        { id: "library", label: t("lib.addTo.library"), icon: "library" },
        { id: "media", label: t("lib.import.action"), icon: "media" },
      ]
    : [{ id: "library", label: t("lib.addTo.library"), icon: "library" }];
}

/** The one add button in the header of a filled album; with one choice only (a member) it is that choice. */
export function addButton(admin: boolean, choose: (id: AddChoice) => void): TemplateResult {
  if (!admin) return html`<af-button icon="plus" data-action="add" @click=${() => choose("library")}>${t("lib.addTo.button")}</af-button>`;
  return html`<af-menu data-action="add" .items=${addItems(admin)} label=${t("lib.addTo.button")} @af-select=${(e: CustomEvent<{ id: AddChoice }>) => choose(e.detail.id)}>
    <af-button slot="trigger" icon="plus" trailing-icon="chevron-down">${t("lib.addTo.button")}</af-button>
  </af-menu>`;
}

/** What the upload button, its tooltip and its accessible name say while an album is open. */
export function uploadLabel(album: string | null | undefined): string {
  return album ? t("lib.upload.into", { name: album }) : t("action.upload");
}

/** The notice for a picture the library held already or took out of the trash: where it joined, or that it was in the album. */
export function knownNotice(job: UploadJob, album: string | undefined): string {
  const title = job.image?.title ?? job.title;
  const into = job.albumId && album ? { title, name: album } : null;
  if (job.image?.restored) return into ? t("lib.upload.restoredInto", into) : t("lib.upload.restored", { title });
  if (!into || job.image?.existing === undefined) return t("lib.upload.duplicate", { title });
  return t(job.image.was_in_album ? "lib.upload.knownInAlbum" : "lib.upload.knownJoined", into);
}

/** The note for a picture the server reduced because it was over 80 megapixels (the 2400 px of a stored photo is the norm and says nothing). */
export function scaledToast(store: Pick<Store, "toast">, job: UploadJob): void {
  const scaled = job.state === "done" || job.state === "duplicate" ? job.image?.scaled : undefined;
  if (scaled) store.toast(t("lib.note.scaled", { title: job.image?.title || job.title, w: scaled[0], h: scaled[1] }), { tone: "blue" });
}

/** A search or format filter that keeps this picture off the list: the same words and fields the list is searched with. */
export function hiddenByFilter(image: ImageEntry, q: string, format: Format | "all", albums: readonly Album[], frames: readonly FrameEntry[]): boolean {
  return (!!q.trim() && !searchHit(image, q, albums, frames)) || (format !== "all" && formatOf(trueAspect(image)) !== format);
}

export interface RunNoticeContext {
  /** The name of an album, undefined once it is gone. */
  albumName: (id: string) => string | undefined;
  hidden: (image: ImageEntry) => boolean;
  clearFilter: () => void;
}

/**
 * What a finished run says, one toast each: for each album that took new pictures "{n} Bilder zu „{name}“ hinzugefügt" (also
 * after the user left it, so counted for the album the files went to) with an offer to clear a filter that hides them; for the
 * library more than one picture and no failure, the plain summary.
 */
export function runToasts(store: Pick<Store, "toast">, run: RunOutcome, arrived: readonly ImageEntry[], ctx: RunNoticeContext): void {
  let inAlbums = 0;
  for (const [id, n] of Object.entries(run.albums)) {
    inAlbums += n;
    const name = ctx.albumName(id);
    if (name === undefined) continue;
    const hidden = arrived.some((i) => i.albums.includes(id) && ctx.hidden(i));
    store.toast(t("lib.album.added", { n, name }), { tone: "green", ...(hidden ? { action: { label: t("lib.upload.clearFilter"), run: ctx.clearFilter } } : {}) });
  }
  if (!run.failed && run.uploaded - inAlbums > 1) store.toast(t("lib.upload.summary", { n: run.uploaded - inAlbums }), { tone: "green" });
}

/**
 * What became of the files of the last upload run, kept by job: a dismissed tile still counts. A file held already
 * on the first try is left out of the count, one held on a later try stays in it without being missing.
 */
export class RunTally {
  private readonly files = new Map<number, "pending" | "missing" | "arrived" | "held">();

  /** Before files are queued: they start a new count (true) unless others of the last one are still under way. */
  open(): boolean {
    if ([...this.files.values()].includes("pending")) return false;
    this.files.clear();
    return true;
  }

  add(jobs: readonly UploadJob[]): void {
    for (const j of jobs) this.files.set(j.id, j.state === "error" ? "missing" : "pending");
  }

  /** A job is over. One of no counted run joins when the notice has to name it. */
  note(job: UploadJob): void {
    const was = this.files.get(job.id);
    if (was === undefined && !(job.state === "error" && finalRejection(job))) return;
    if (job.state === "done") this.files.set(job.id, "arrived");
    else if (job.state === "error") this.files.set(job.id, "missing");
    else if (was !== "missing") this.files.delete(job.id);
    else if (job.state === "duplicate") this.files.set(job.id, "held");
  }

  counts(): RunCounts {
    const fates = [...this.files.values()];
    return { total: fates.length, failed: fates.filter((f) => f === "missing").length, arrived: fates.filter((f) => f === "arrived").length };
  }
}

export interface RunCounts {
  total: number;
  failed: number;
  arrived: number;
}

/**
 * The rejected files of the last run, under a danger rule, each with its own reason; of its `total` files `arrived` got through.
 * The heading counts every file that has not arrived; the list names only rejections without a tile: a failure that can be
 * tried again keeps its tile and is not listed twice. A phone lists that one too: its tile is too small for the whole
 * reason, and there is no hover to read the rest.
 */
export function rejectedNotice(jobs: readonly UploadJob[], run: RunCounts | null, narrow: boolean, again: () => void): TemplateResult | typeof nothing {
  const bad = jobs.filter((j) => j.state === "error" && j.problem && j.problem.code !== "aborted" && (narrow || finalRejection(j)));
  if (!run || !bad.length) return nothing;
  const { total, failed, arrived } = run;
  // other files and the guide answer a refusal, not a failure that can be tried again on its tile
  const refused = bad.filter(finalRejection);
  const action = refused.length ? html`<af-button size="sm" icon="upload" @click=${again}>${t("lib.upload.rejectedAction")}</af-button>` : nothing;
  const text = t("lib.upload.rejected", { failed, total, n: total });
  const detail = arrived > 0 ? t("lib.upload.rejectedText", { n: arrived }) : "";
  // one guide mark for the whole list, after the heading sentence: the reason of every file if they share one, else the formats
  const topics = new Set(refused.map((j) => rejectionHelp(j.problem?.code)));
  const help = topics.size > 1 ? "help.library.formats" : ([...topics][0] ?? "");
  // a phone puts the action under the sentence: beside it the sentence would be squeezed to a few words
  return html`<div class="rejected" style="overflow-wrap:anywhere">
    ${
      narrow
        ? html`<af-notice rule tone="danger" text=${text} detail=${detail} help=${help}></af-notice> ${refused.length ? html`<div class="act">${action}</div>` : nothing}`
        : html`<af-notice rule tone="danger" text=${text} detail=${detail} help=${help}>${action}</af-notice>`
    }
    ${bad.map((j) => html`<af-notice tone="danger" text=${j.fileName ?? j.title} detail=${rejectionReason(j.problem as Parameters<typeof rejectionReason>[0], j.fileName ?? "")}></af-notice>`)}
  </div>`;
}

/** The album row of a rail under a file drag: found by the event's path, marked while the files hover it. */
export interface FileDropRail {
  fileTarget(path: readonly EventTarget[]): string | null;
  endDrop(): void;
}

export interface FileDragHost {
  /** The page takes files now: an admin on the list of the library. */
  open(): boolean;
  rail(): FileDropRail | undefined;
  /** The files that were dropped, and the album of the rail row they landed on (null: the page). */
  take(files: File[], album: string | null): void;
  changed(): void;
}

/** Files dragged over the library page or onto an album of the rail (a dragged tile carries no files and is ignored). */
export class FileDrag {
  over = false;
  /** Every dragged item is known not to be an image. */
  invalid = false;
  /** The album of the rail row under the pointer. */
  album: string | null = null;
  private depth = 0;

  constructor(private readonly host: FileDragHost) {}

  listen(on: boolean): void {
    const act = on ? window.addEventListener.bind(window) : window.removeEventListener.bind(window);
    act("dragenter", this.enter as EventListener);
    act("dragleave", this.leave);
    act("dragover", this.hover as EventListener);
    act("drop", this.drop as EventListener);
    if (!on) this.reset();
  }

  reset(): void {
    this.depth = 0;
    this.over = this.invalid = false;
    this.album = null;
    this.host.rail()?.endDrop();
  }

  private mark(e: DragEvent): void {
    const album = this.host.rail()?.fileTarget(e.composedPath()) ?? null;
    if (album === this.album) return;
    this.album = album;
    this.host.changed();
  }

  private enter = (e: DragEvent): void => {
    if (!this.host.open() || !dragHasFiles([...(e.dataTransfer?.types ?? [])])) return;
    this.depth += 1;
    this.over = true;
    this.invalid = !dragCarriesImages([...(e.dataTransfer?.items ?? [])].filter((i) => i.kind === "file").map((i) => i.type));
    this.mark(e);
    this.host.changed();
  };

  private leave = (): void => {
    this.depth = Math.max(0, this.depth - 1);
    if (this.depth > 0) return;
    this.reset();
    this.host.changed();
  };

  private hover = (e: DragEvent): void => {
    if (!this.over) return;
    e.preventDefault();
    this.mark(e);
  };

  private drop = (e: DragEvent): void => {
    if (!this.over || !this.host.open()) return;
    e.preventDefault();
    const album = this.host.rail()?.fileTarget(e.composedPath()) ?? null;
    // the panel's store, asked for from where the files landed (only while the event is on its way)
    const target = e.composedPath()[0] as Element;
    let store: Store | undefined;
    target.dispatchEvent(new ContextEvent(storeContext, target, (s) => (store = s)));
    this.reset();
    this.host.changed();
    void droppedFiles(e.dataTransfer).then((files) => (files.length ? this.host.take(files, album) : void store?.toast(t("toast.folderEmpty"))));
  };
}
