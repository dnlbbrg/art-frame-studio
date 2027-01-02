/**
 * "Auch von {frames} löschen" in the dialog that trashes the library's copy of a frame picture: the picture can leave
 * the frame in the same step. Only an admin is offered it, only for frames that can delete (app account, supported
 * model) and only for pictures that still stand in that frame's album.
 */
import { html, nothing, type TemplateResult } from "lit";
import type { ImageEntry } from "../../api/contract";
import { deleteEach, toastRun, type DeleteJob } from "../../data/frame-delete";
import type { Store } from "../../data/store";
import { t } from "../../i18n";
import { deleteGate } from "../frames/logic";
import type { Confirm } from "./confirm-copy";
import "./copies";
import { keeps } from "./kept";
import { joinList } from "./logic";
import "../../components/af-checkbox";

/** The pairs (frame, picture) the checkbox would delete: the picture's album entry on a frame that can let go of it. */
export function frameJobs(store: Store, images: readonly ImageEntry[]): DeleteJob[] {
  if (!store.state.isAdmin) return [];
  const kept = (id: string, image: string): boolean => {
    const frame = store.frame(id);
    return !!frame && keeps(frame, image);
  };
  const can = (id: string): boolean => {
    const info = store.frame(id)?.info;
    return !!info && deleteGate(info, true, store.state.appAuthFailed).available;
  };
  return images.flatMap((i) =>
    (i.origins ?? []).filter((o) => !o.removed_at && o.album_id !== null && can(o.device_id)).map((o) => ({ device_id: o.device_id, target: { image_id: i.id }, kept: kept(o.device_id, i.id) })),
  );
}

/** The unchecked box in the confirm slot, nothing when no frame could delete. `set` stores the new state of the dialog. */
export function alsoOnFrames(store: Store, confirm: Confirm, imagesOf: (ids: readonly string[]) => ImageEntry[], set: (next: Confirm) => void): TemplateResult | typeof nothing {
  if (confirm?.kind !== "trashCopy") return nothing;
  const jobs = frameJobs(store, imagesOf(confirm.ids));
  const devices = [...new Set(jobs.map((j) => j.device_id))];
  if (!devices.length) return nothing;
  // pictures, not pairs: one picture kept on two frames is one
  const kept = new Set(jobs.filter((j) => j.kept).map((j) => (j.target as { image_id: string }).image_id)).size;
  const note = !kept ? "" : confirm.ids.length === 1 ? t("lib.kept.goesToo") : t("lib.kept.goesSome", { n: kept });
  const label = t("lib.confirm.copyAlso", { frames: joinList(devices.map((id) => store.frameName(id))) });
  return html`<af-checkbox label=${label} description=${note} ?checked=${!!confirm.alsoFrames} @af-change=${(e: CustomEvent<boolean>) => set({ ...confirm, alsoFrames: e.detail })}></af-checkbox>`;
}

/** Delete the jobs behind the dialog, one after the other, and say how it went. The copy is in the trash by now, a failure leaves the picture on the frame. */
export async function deleteBehind(store: Store, jobs: readonly DeleteJob[]): Promise<void> {
  if (jobs.length) toastRun(store, await deleteEach(store, jobs));
}
