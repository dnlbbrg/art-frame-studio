import type { ImageEntry } from "../../api/contract";

/**
 * Whether a picture left the library (with `trashPage`: left the trash) elsewhere. Without a fate it did not. The
 * store keeps the fate "trashed" when the same file brought the picture back, which arrives as an upsert only, so
 * the entry it holds now wins over the fate: a trash or restore drops the old ones.
 */
export function leftPage(id: string, fates: Readonly<Record<string, string>>, held: ImageEntry | undefined, trashPage = false): boolean {
  const fate = fates[id];
  if (!fate || fate === "deleted") return fate === "deleted";
  return trashPage !== (held ? !!held.trashed_at : fate === "trashed");
}

/**
 * A selected picture that left the page on screen elsewhere (another tab or person) leaves the selection too.
 * Returns `ids` itself while nothing left.
 */
export function stillHere(ids: ReadonlySet<string>, fates: Readonly<Record<string, string>>, find: (id: string) => ImageEntry | undefined, trashPage: boolean): ReadonlySet<string> {
  const stay = [...ids].filter((id) => !leftPage(id, fates, find(id), trashPage));
  return stay.length === ids.size ? ids : new Set(stay);
}

/**
 * The entry of every selected picture, so a selection that outlives the page or search it was made on still
 * resolves: the store drops a search's pictures when another search loads. `fresh` finds a picture in what is loaded
 * now; one that is not there keeps the entry it had, and one that left the selection is dropped.
 */
export function keepEntries(prev: ReadonlyMap<string, ImageEntry>, ids: ReadonlySet<string>, fresh: (id: string) => ImageEntry | undefined): Map<string, ImageEntry> {
  const next = new Map<string, ImageEntry>();
  for (const id of ids) {
    const entry = fresh(id) ?? prev.get(id);
    if (entry) next.set(id, entry);
  }
  return next;
}
