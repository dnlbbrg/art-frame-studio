/** What the entries of a slideshow row's menu do (Edit, Change now, Duplicate, Delete), split from schedules-view.ts. */
import type { Rotation, RotationFrameResult } from "../../api/contract";
import { errorReason, type Store } from "../../data/store";
import { t } from "../../i18n";
import { animate, DUR, EASE, SHIFT } from "../../styles/motion";
import { joinNames } from "./describe";
import { copyOf, isOwn } from "./own-slideshow";
import "./strings";

/** What the menu needs from the page. */
export interface RowMenuPage {
  store: () => Store;
  go: (path: string) => void;
  row: (id: string) => HTMLElement | null;
  deleted: (id: string) => void;
  requestUpdate: () => void;
}

/** A refused action says what did not work and why (for the request budget, with the way out). */
export function refused(store: Store, key: string, err: unknown): void {
  store.toast(`${t(key)} ${errorReason(err)}`, { tone: "red" });
}

/** What "Change now" did, in words. A sent picture is on its way: an offline frame gets it later. */
function changed(store: Store, frames: RotationFrameResult[]): void {
  if (frames.length === 0) return void store.toast(t("sched.change.nobody"));
  const sent = frames.filter((f) => f.sent);
  const left = frames.filter((f) => !f.sent).map((f) => `${store.frameName(f.device_id)} (${t(`sched.change.why.${f.reason ?? "failed"}`)})`);
  const words: string[] = [];
  if (sent.length === 1) words.push(t("sched.change.one", { frame: store.frameName(sent[0]!.device_id) }));
  else if (sent.length > 1) words.push(t("sched.change.other", { n: sent.length }));
  if (left.length) words.push(t("sched.change.without", { frames: joinNames(left) }));
  store.toast(words.join(" "), { tone: left.length ? "yellow" : "green" });
}

export class RowMenu {
  /** The slideshows whose change is on its way: no second call meanwhile. */
  private readonly running = new Set<string>();

  constructor(private readonly page: RowMenuPage) {}

  changing(id: string): boolean {
    return this.running.has(id);
  }

  choose(r: Rotation, id: string): void {
    if (id === "edit") this.page.go(`/schedules/${r.id}`);
    else if (id === "change") void this.change(r);
    else if (id === "duplicate") void this.duplicate(r);
    else if (id === "delete") void this.delete(r);
  }

  private async change(r: Rotation): Promise<void> {
    if (this.running.has(r.id)) return;
    const store = this.page.store();
    this.running.add(r.id);
    this.page.requestUpdate();
    try {
      changed(store, await store.actions.changeNow(r.id));
    } catch (err) {
      refused(store, "sched.toast.changeFailed", err);
    } finally {
      this.running.delete(r.id);
      this.page.requestUpdate();
    }
  }

  /** A copy of a frame's own slideshow opens in the editor: stored for the same frame it would replace the original. */
  private async duplicate(r: Rotation): Promise<void> {
    if (isOwn(r)) return this.page.go(`/schedules/new?copy=${encodeURIComponent(r.id)}`);
    const store = this.page.store();
    try {
      await store.actions.upsertRotation(copyOf(r, store.state.albums));
      store.toast(t("sched.toast.duplicated"));
    } catch (err) {
      refused(store, "sched.toast.saveFailed", err);
    }
  }

  private async delete(r: Rotation): Promise<void> {
    const store = this.page.store();
    const row = this.page.row(r.id);
    if (row)
      await animate(
        row,
        [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: `translateX(-${SHIFT.sibling}px)` },
        ],
        { duration: Math.round(DUR.base * 0.75), easing: EASE.in },
      );
    try {
      await store.actions.deleteRotation(r.id);
    } catch (err) {
      row?.getAnimations().forEach((a) => a.cancel());
      refused(store, "sched.toast.deleteFailed", err);
      return;
    }
    this.page.deleted(r.id);
    store.toast(t("sched.toast.deleted"), {
      action: {
        label: t("action.undo"),
        run: () => {
          void store.actions.restoreRotations([r]).catch((err: unknown) => refused(store, "sched.toast.saveFailed", err));
        },
      },
    });
  }
}
