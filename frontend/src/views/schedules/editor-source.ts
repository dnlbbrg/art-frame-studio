import type { Album, Rotation } from "../../api/contract";
import { t } from "../../i18n";
import type { MenuItem } from "../../components/af-menu";
import "../frames/shows-strings";

type Draft = Omit<Rotation, "id">;

/** Where the pictures of a slideshow come from: the whole library first, then every album. */
export function sourceItems(draft: Draft, albums: Album[]): MenuItem[] {
  return [
    { id: "", label: t("shows.source.library"), checked: draft.source === "library" },
    ...albums.map((a) => ({ id: a.id, label: `${a.name} (${a.image_ids.length})`, checked: draft.source !== "library" && a.id === draft.album_id })),
  ];
}

/** What the closed menu says. */
export function sourceName(draft: Draft, album: Album | undefined): string {
  if (draft.source === "library") return t("shows.source.library");
  return album ? album.name : t("sched.ed.albumNone");
}

/** The change a pick makes: the source goes with it, or the backend drops the album of a library slideshow. */
export function sourcePick(id: string): Partial<Draft> {
  return id ? { source: "albums", album_id: id, album_ids: [id] } : { source: "library", album_id: "", album_ids: [] };
}
