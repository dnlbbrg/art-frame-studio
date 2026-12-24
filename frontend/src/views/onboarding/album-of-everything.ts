import type { Album } from "../../api/contract";
import type { Store } from "../../data/store";
import { PanelError } from "../../data/transport";

/** Pictures per page once the first few are there. */
const PAGE = 200;

/** One album with every picture of the library (the trash left out). Throws when the library cannot be read to its end. */
export async function albumOfEverything(store: Store, name: string): Promise<Album> {
  const all = { view: "all" } as const;
  let cache = await store.loadLibrary(all, false, 24);
  while (!cache.done && !cache.error) cache = await store.loadLibrary(all, true, PAGE);
  if (cache.error) throw new PanelError(cache.error);
  return store.actions.createAlbum(
    name,
    cache.images.filter((i) => !i.trashed_at).map((i) => i.id),
  );
}
