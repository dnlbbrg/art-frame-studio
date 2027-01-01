import { html, nothing, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from "lit";
import type { FrameAlbum } from "../../api/contract";
import { deleteEach, toastRun } from "../../data/frame-delete";
import type { Store } from "../../data/store";
import { renderDoomed } from "./frame-doomed";
import { formatNumber, t } from "../../i18n";
import "../../components/af-confirm";
import "../../components/af-progress-line";

type Entry = FrameAlbum["entries"][number];

/** The picture on display. `on_frame` only says that the frame has fetched it: it decides on an older backend alone. */
export const showing = (e: Entry): boolean => (e.deletable ? e.deletable === "on_display" : e.on_frame);

/** The picture the menu or the button may take off the frame: not the one on display, not one that already waits for the frame. */
export const goes = (e: Entry): boolean => !showing(e) && !e.pending;

/**
 * The question and the run of "Vom Rahmen löschen" in the album: one picture from its menu, or every picture whose
 * library copy is in the trash. The pictures go one after the other by `album_id`; a picture the frame still holds
 * (pending) is an answer of its own, never reported as gone. `changed(first)` tells the owner to read the album again.
 */
export class AlbumDelete implements ReactiveController {
  ask: Entry[] | null = null;
  /** What the question was about last, so the dialog keeps its words while it closes. */
  private shown: Entry[] = [];
  busy = false;
  /** Pictures finished of the run in progress. */
  finished = 0;
  private stop = false;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly env: { store: () => Store; device: () => string; changed: (first: Entry) => void },
  ) {
    host.addController(this);
  }

  hostConnected(): void {}

  open(entries: Entry[]): void {
    if (entries.length && !this.busy) this.ask = this.shown = entries;
    this.host.requestUpdate();
  }

  /** Closes the question. During a run the picture in work is finished and said in the toast, the others stay. */
  cancel(): void {
    this.stop = this.busy;
    this.ask = null;
    this.host.requestUpdate();
  }

  async confirm(): Promise<void> {
    const entries = this.ask;
    if (!entries || this.busy) return;
    const store = this.env.store();
    this.busy = true;
    this.finished = 0;
    this.stop = false;
    this.host.requestUpdate();
    const run = await deleteEach(
      store,
      entries.map((e) => ({ device_id: this.env.device(), target: { album_id: e.album_id }, kept: e.kept })),
      (n) => {
        this.finished = n;
        this.host.requestUpdate();
      },
      () => this.stop,
    );
    this.busy = false;
    this.ask = null;
    toastRun(store, run);
    this.host.requestUpdate();
    this.env.changed(entries[0]!);
  }

  render(frame: string): TemplateResult {
    const entries = this.shown;
    const n = entries.length;
    const keeps = entries.filter((e) => e.kept).length;
    const kept = n === 1 && !!keeps;
    const some = n > 1 && keeps ? ` ${t("frames.album.deleteSomeKept", { k: formatNumber(keeps), n: keeps })}` : "";
    return html`<af-confirm
      ?open=${!!this.ask}
      ?busy=${this.busy}
      heading=${kept ? t("frames.album.deleteKept") : n > 1 ? t("frames.album.deleteMany", { n: formatNumber(n), frame }) : t("frames.album.deleteOne", { frame })}
      text=${kept ? t("frames.album.deleteKeptText", { frame }) : t(n > 1 ? "frames.album.deleteTextMany" : "frames.album.deleteText") + some}
      confirm-label=${t("frames.delete.confirm")}
      irreversible
      @af-cancel=${() => this.cancel()}
      @af-confirm=${() => void this.confirm()}
    >
      ${n === 1 ? renderDoomed(entries[0]!.proxied_thumb_url, entries[0]!.title, false) : nothing} ${this.busy ? this.progress(n) : nothing}
    </af-confirm>`;
  }

  private progress(n: number): TemplateResult {
    if (n < 2) return html`<af-progress-line text=${t("frames.album.deletingOne")}></af-progress-line>`;
    return html`<af-progress-line text=${t("frames.album.deleting", { done: formatNumber(this.finished), n: formatNumber(n) })} value=${this.finished / n}></af-progress-line>`;
  }
}
