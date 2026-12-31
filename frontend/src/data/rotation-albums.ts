/** The albums a slideshow names, what is left of it once some of them are deleted and what a saved one replaces: no view code, the store uses it too. */
import type { Album, Rotation, RotationDraft } from "../api/contract";

type Draft = Omit<Rotation, "id"> & { id?: string };

/** Album ids a rotation names, in the owner's order (the legacy `album_id` when `album_ids` is missing). */
export function albumIdsOf(r: Pick<RotationDraft, "album_id" | "album_ids" | "source">): string[] {
  if ((r.source ?? "albums") !== "albums") return [];
  const ids = r.album_ids?.length ? r.album_ids : r.album_id ? [r.album_id] : [];
  return [...new Set(ids)];
}

/**
 * The times as they can be saved: they are edited elsewhere and go back as they are, but a frame's own pictures cannot be
 * swapped for an album, and an album deleted meanwhile leaves its rule (the backend does the same to the stored one).
 */
export function savableTimes(draft: Draft, known: ReadonlySet<string>): Pick<Draft, "rules" | "outside"> {
  const rules = draft.rules.map((r) => ({ ...r, album_id: draft.source !== "frame" && known.has(r.album_id) ? r.album_id : "" }));
  const lost = draft.source !== "frame" && draft.rules.some((r) => r.album_id !== "" && !known.has(r.album_id));
  return { rules, outside: lost && !rules.some((r) => r.album_id !== "") ? "hold" : draft.outside };
}

/** The chosen albums that still exist, in the owner's order. */
export function chosenAlbums(r: Pick<RotationDraft, "source" | "album_id" | "album_ids">, albums: readonly Album[]): Album[] {
  return albumIdsOf(r).flatMap((id) => albums.filter((a) => a.id === id));
}

/** The draft without the albums deleted meanwhile, as the frame's sheet saves it: the backend refuses an unknown album. */
export function withoutDeleted(draft: Draft, albums: readonly Album[]): Draft {
  const ids = chosenAlbums(draft, albums).map((a) => a.id);
  return { ...draft, album_ids: ids, album_id: ids[0] ?? "", ...savableTimes(draft, new Set(albums.map((a) => a.id))) };
}

/** The rotations with a saved one: a frame's own setting replaces every other rotation of that frame, as in the backend. */
export function withSaved(rotations: readonly Rotation[], saved: Rotation): Rotation[] {
  const left = rotations.filter((r) => r.id === saved.id || !(saved.replaces_place && r.target_type === "frame" && r.target_id === saved.target_id));
  return left.some((r) => r.id === saved.id) ? left.map((r) => (r.id === saved.id ? saved : r)) : [...left, saved];
}
