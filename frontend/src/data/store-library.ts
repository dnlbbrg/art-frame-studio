/** How a live or own upsert changes one cached page set of the library (see `Store.applyLibrary`). */
import type { Album, CommandMap, ImageEntry } from "../api/contract";
import { frameOnly } from "./frame-copies";
import type { Transport } from "./transport";

/** Largest page the backend serves (`websocket.MAX_PAGE`). */
const MAX_PAGE = 200;

export type LibraryView = "all" | "imports" | "trash";

export interface LibraryQuery {
  view?: LibraryView;
  /** Album id, or null for the whole library. */
  album?: string | null;
  query?: string;
  /** Only with the imports view: the pictures found on this frame (device id). */
  frame?: string | null;
}

export interface LibraryCache {
  key: string;
  images: ImageEntry[];
  cursor: string | null;
  total: number | null;
  loading: boolean;
  /** True once the last page has arrived. */
  done: boolean;
  error: string | null;
}

/** A page set before its first page arrives. */
export const emptyCache = (key: string): LibraryCache => ({ key, images: [], cursor: null, total: null, loading: false, done: false, error: null });

interface Scope {
  view: LibraryView;
  album?: string | null;
  frame?: string | null;
  query?: string;
}

/** The backend's order, newest first: created_at, then id (`library_queries.py` `_sort_key`). */
const sortKey = (i: ImageEntry): string => `${i.created_at}|${i.id}`;

/** Whether a picture belongs in the page set of this scope. */
function belongs(i: ImageEntry, { view, album, frame }: Scope): boolean {
  if (view === "imports") return frameOnly(i, frame);
  return view !== "all" || !album || i.albums.includes(album);
}

/**
 * Loaded pictures are replaced, and dropped when they no longer belong (taken out of the album on another
 * device). An unknown picture that belongs joins at its sorted place with the total raised, when the set is
 * complete or the picture sorts before the last loaded one; an older one may be an edit of a picture outside
 * the loaded pages, so the set stays as it is. `ask` is true when such a picture may still be a real addition
 * (an album or the frames' pictures): the caller then loads the set from the server. A search or the trash is
 * replaced only, the server decides what it holds.
 */
export function upsertInto(cache: LibraryCache, images: readonly ImageEntry[], scope: Scope): { cache: LibraryCache; ask: boolean } {
  const byId = new Map(images.map((i) => [i.id, i]));
  let list = cache.images.map((i) => byId.get(i.id) ?? i);
  if (scope.query || scope.view === "trash") return { cache: { ...cache, images: list }, ask: false };
  const kept = list.filter((i) => belongs(i, scope));
  let total = cache.total === null ? null : Math.max(0, cache.total - (list.length - kept.length));
  list = kept;
  const known = new Set(cache.images.map((i) => i.id));
  let ask = false;
  for (const i of images) {
    if (known.has(i.id) || !belongs(i, scope)) continue;
    const last = list.at(-1);
    if (last && !cache.done && sortKey(i) < sortKey(last)) {
      ask ||= scope.view === "imports" || !!scope.album;
      continue;
    }
    const at = list.findIndex((o) => sortKey(o) < sortKey(i));
    list.splice(at < 0 ? list.length : at, 0, i);
    if (total !== null) total++;
  }
  return { cache: { ...cache, images: list, total }, ask };
}

export function libraryKey(q: LibraryQuery): string {
  return `${q.view ?? "all"}|${q.album ?? ""}|${q.frame ?? ""}|${(q.query ?? "").trim().toLowerCase()}`;
}

/** The query a cache key was made from (inverse of `libraryKey`, the search text stays lower case). */
export function queryOfKey(key: string): LibraryQuery {
  const [view, album, frame, ...rest] = key.split("|");
  return { view: (view || "all") as LibraryView, album: album || null, frame: frame || null, query: rest.join("|") };
}

export function removeFrom(cache: LibraryCache, ids: Set<string>): LibraryCache {
  const images = cache.images.filter((i) => !ids.has(i.id));
  const removed = cache.images.length - images.length;
  return { ...cache, images, total: cache.total === null ? null : Math.max(0, cache.total - removed) };
}

/** The ids a command reports back, in the shape the caches are changed by. */
export const goneOf = (ids: readonly string[]): { id: string }[] => ids.map((id) => ({ id }));

/**
 * One cached page set after a change of pictures. `cache` is null when it is dropped (the trash is reloaded on the
 * next visit); `search` is true when the server is asked again (an upsert that may add or remove a hit).
 */
export function changeCache(
  change: "upsert" | "trashed" | "restored" | "deleted",
  cache: LibraryCache,
  { view = "all", album, frame, query }: LibraryQuery,
  images: readonly ImageEntry[],
  ids: Set<string>,
): { cache: LibraryCache | null; search: boolean } {
  if (change === "upsert") {
    const next = upsertInto(cache, images, { view, album, frame, query });
    return { cache: next.cache, search: !!query || next.ask };
  }
  if (change === "trashed") return { cache: view === "trash" ? null : removeFrom(cache, ids), search: false };
  // restored: other views reload lazily, so their cache is dropped
  if (change === "restored") return { cache: view === "trash" ? removeFrom(cache, ids) : null, search: false };
  return { cache: removeFrom(cache, ids), search: false };
}

/** The last pictures an upsert brought (newest last), so `image()` finds an edited one that no page set holds. */
export class RecentImages {
  private static readonly KEEP = 50;
  private readonly byId = new Map<string, ImageEntry>();

  /** Forget the pictures in `gone`, remember `brought`. */
  apply(brought: readonly ImageEntry[], gone: Iterable<string>): void {
    for (const id of gone) this.byId.delete(id);
    for (const i of brought) this.byId.set(i.id, i);
    while (this.byId.size > RecentImages.KEEP) this.byId.delete(this.byId.keys().next().value!);
  }

  get(id: string): ImageEntry | undefined {
    return this.byId.get(id);
  }
}

/** The `library/list` request for one page of a query. */
export function listRequest(q: LibraryQuery, cursor: string | null, limit: number): CommandMap["artframe_studio/library/list"]["req"] {
  return { cursor, limit, album: q.album ?? null, query: q.query || null, view: q.view ?? "all", ...(q.frame ? { frame: q.frame } : {}) };
}

/** Fetch a cached page set again up to the length it had; null when the server could not answer. */
export async function fetchLoaded(api: Transport, cache: LibraryCache): Promise<{ images: ImageEntry[]; cursor: string | null; total: LibraryCache["total"] } | null> {
  const q = queryOfKey(cache.key);
  const want = cache.images.length;
  const images: ImageEntry[] = [];
  let cursor: string | null = null;
  let total: LibraryCache["total"];
  try {
    do {
      const page: CommandMap["artframe_studio/library/list"]["res"] = await api.call("artframe_studio/library/list", listRequest(q, cursor, Math.min(MAX_PAGE, want - images.length)));
      const have = new Set(images.map((i) => i.id));
      images.push(...page.images.filter((i) => !have.has(i.id)));
      cursor = page.next_cursor;
      total = page.total;
      if (page.images.length === 0) break;
    } while (cursor !== null && images.length < want);
  } catch {
    return null;
  }
  return { images, cursor, total };
}

/**
 * The albums after a refused rename: only that name goes back, and only while nobody else has renamed the album. `before`
 * as a whole would undo what arrived from elsewhere meanwhile.
 */
export function renameUndone(albums: Album[], before: readonly Album[], id: string, tried: string | undefined): Album[] {
  const old = before.find((a) => a.id === id)?.name;
  if (tried === undefined || old === undefined) return albums;
  return albums.map((a) => (a.id === id && a.name === tried ? { ...a, name: old } : a));
}
