/**
 * Deleting pictures on a frame, one after the other, and the words that say honestly how it went. The backend does
 * the work (verified backup first, never the picture on display); this module only walks a list and keeps count.
 * A reply without `state` (an older backend) is a done delete.
 */
import { dictionaries, formatNumber, t } from "../i18n";
import type { Store } from "./store";
import { errorReason } from "./store-helpers";

/** `which: "oldest"` is the backend's own pick, for a page that has not read the album. */
export type DeleteTarget = { album_id: number } | { image_id: string } | { which: "oldest" };
export interface DeleteJob {
  device_id: string;
  target: DeleteTarget;
  /** A kept picture, and the person was asked. */
  kept?: boolean;
}
/** `left`: pictures still on the frame that no wake will take (the failed one and those after it), `error`: the reason that stopped the run. */
export interface DeleteRun {
  total: number;
  done: number;
  pending: number;
  left: number;
  error: string | null;
  /** The person cancelled: the picture in work was finished, the others stayed. */
  cancelled: boolean;
}

const STRINGS: Record<string, [de: string, en: string]> = {
  "frames.delete.pending": ["Der Rahmen schläft. Das Bild wird beim nächsten Aufwachen entfernt.", "The frame is asleep. The picture is removed when it next wakes up."],
  "frames.delete.doneMany": ["{n} Bilder vom Rahmen gelöscht. Sie bleiben in der Bibliothek.", "{n} pictures deleted from the frame. They stay in the library."],
  "frames.delete.pendingMany.one": ["Ein Bild wird beim nächsten Aufwachen entfernt.", "One picture is removed when the frame next wakes up."],
  "frames.delete.pendingMany.other": ["{n} Bilder werden beim nächsten Aufwachen entfernt.", "{n} pictures are removed when the frame next wakes up."],
  "frames.delete.cancelled.one": ["Abgebrochen. Ein Bild ist noch auf dem Rahmen.", "Cancelled. One picture is still on the frame."],
  "frames.delete.cancelled.other": ["Abgebrochen. {left} Bilder sind noch auf dem Rahmen.", "Cancelled. {left} pictures are still on the frame."],
  "frames.delete.stopped.one": ["Löschen angehalten: {reason}. Ein Bild ist noch auf dem Rahmen.", "Deleting stopped: {reason}. One picture is still on the frame."],
  "frames.delete.stopped.other": ["Löschen angehalten: {reason}. {left} Bilder sind noch auf dem Rahmen.", "Deleting stopped: {reason}. {left} pictures are still on the frame."],
};
for (const [key, [de, en]] of Object.entries(STRINGS)) {
  dictionaries.de[key] = de;
  dictionaries.en[key] = en;
}

/** Delete `jobs` one after the other and stop at the first failure or once `cancelled` says so; `onStep` hears how many are finished. */
export async function deleteEach(store: Store, jobs: readonly DeleteJob[], onStep?: (finished: number) => void, cancelled?: () => boolean): Promise<DeleteRun> {
  const run: DeleteRun = { total: jobs.length, done: 0, pending: 0, left: 0, error: null, cancelled: false };
  for (const [i, job] of jobs.entries()) {
    if (cancelled?.()) {
      run.left = jobs.length - i;
      run.cancelled = true;
      break;
    }
    try {
      const res = await store.actions.deleteOnFrame(job.device_id, job.target, job.kept);
      if (res?.state === "pending") run.pending += 1;
      else run.done += 1;
      onStep?.(i + 1);
    } catch (err) {
      run.error = errorReason(err).replace(/\.$/, "");
      run.left = jobs.length - i;
      break;
    }
  }
  return run;
}

/** The toast of a finished run: green only when every picture is gone, never a claim for one that waits for the frame. */
export function toastRun(store: Store, run: DeleteRun): void {
  const many = run.total > 1;
  if (run.error) {
    const text = many ? t("frames.delete.stopped", { reason: run.error, left: formatNumber(run.left), n: run.left }) : t("frames.delete.failed", { reason: run.error });
    store.toast(text, { tone: "red" });
    return;
  }
  const done = run.done > 1 ? t("frames.delete.doneMany", { n: formatNumber(run.done) }) : run.done ? t("frames.delete.done") : "";
  const wait = run.pending ? (many ? t("frames.delete.pendingMany", { n: run.pending }) : t("frames.delete.pending")) : "";
  const rest = run.cancelled ? t("frames.delete.cancelled", { left: formatNumber(run.left), n: run.left }) : "";
  store.toast([done, wait, rest].filter(Boolean).join(" "), { tone: run.pending || run.cancelled ? "neutral" : "green" });
}
