import type { Store } from "../../data/store";
import { ApiError } from "../../data/transport";

/**
 * Finds the picture of a direct link that no loaded page holds. The backend answers by id: only `not_found` makes it
 * missing (deleted for good or an old link), any other failure can be tried again. Nothing is missing while it is asked.
 */
export class PictureLookup {
  /** Ids the library said it does not have. */
  readonly missing = new Set<string>();
  /** Ids the library could not answer for. */
  readonly failed = new Set<string>();
  private readonly asked = new Set<string>();

  constructor(private readonly changed: () => void) {}

  /** Ask once per id; the picture itself arrives in the store. */
  ask(store: Store, id: string): void {
    if (store.image(id) || this.asked.has(id)) return;
    this.asked.add(id);
    store
      .fetchImage(id)
      .then(
        // answered: should it leave the store later (deleted for good elsewhere), it is asked about again
        () => void this.asked.delete(id),
        (err: unknown) => (err instanceof ApiError && err.code === "not_found" ? this.missing : this.failed).add(id),
      )
      .finally(this.changed);
  }

  retry(id: string): void {
    this.failed.delete(id);
    this.asked.delete(id);
    this.changed();
  }
}
