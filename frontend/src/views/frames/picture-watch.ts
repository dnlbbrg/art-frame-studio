/** Watches the one picture a person has in hand on a frames view: chosen in the picker, armed on the page. */
import { ApiError } from "../../data/transport";
import type { Store } from "../../data/store";

export class PictureWatch {
  private signedAt = 0;

  /**
   * Call on every update. `drop` runs when the picture was trashed or deleted elsewhere. A live event says so;
   * one missed while the connection was down does not, so after the records were fetched anew (`signedAt`)
   * the picture is asked for by id. Any other failure keeps it: the next fetch asks again.
   */
  check(store: Store, id: string, drop: (id: string) => void): void {
    const { fates, signedAt } = store.state;
    const again = signedAt !== this.signedAt;
    this.signedAt = signedAt;
    if (!id) return;
    if (fates[id] === "trashed" || fates[id] === "deleted") return drop(id);
    if (!again) return;
    void store.fetchImage(id).then(
      (image) => {
        if (image.trashed_at) drop(id);
      },
      (err: unknown) => {
        if (err instanceof ApiError && err.code === "not_found") drop(id);
      },
    );
  }
}
