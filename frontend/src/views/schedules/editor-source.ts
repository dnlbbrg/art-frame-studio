/**
 * Where the pictures of a slideshow come from (the whole library, the frame's own pictures or albums): the picker of the
 * slideshow editor, the change a pick makes and the name a slideshow goes by.
 */
import { html, nothing, type TemplateResult } from "lit";
import type { Album, FrameEntry, ImageEntry, Place, Rotation, RotationDraft } from "../../api/contract";
import "../../components/af-button";
import "../../components/af-icon";
import "../../components/af-image";
import "../../components/af-list-item";
import "../../components/af-menu";
import type { MenuItem } from "../../components/af-menu";
import { formatNumber, t } from "../../i18n";
import { albumIdsOf } from "../frames/shows-logic";
import { chosenAlbums } from "../../data/rotation-albums";
export { withoutDeleted } from "../../data/rotation-albums";
import "../frames/shows-strings";
import { joinNames } from "./describe";
import "./strings";

type Draft = Omit<Rotation, "id">;
type Sourced = Pick<RotationDraft, "source" | "album_id" | "album_ids">;

/** The menu ids of the two sources that are no album: none can read like one, and none is empty (af-menu takes "" for "nothing tapped"). */
export const LIBRARY_SOURCE = "@library";
export const FRAME_SOURCE = "@frame";

/** The name a slideshow goes by: its own, else its source's (several albums are all named, many are counted). "" when its albums are gone. */
export function slideshowTitle(r: Sourced & { name?: string }, albums: readonly Album[]): string {
  if (r.name) return r.name;
  if (r.source === "library") return t("shows.source.library");
  if (r.source === "frame") return t("shows.source.frame");
  const names = chosenAlbums(r, albums).map((a) => a.name);
  return names.length > 3 ? t("shows.fact.albums", { n: names.length }) : joinNames(names);
}

/** Only one frame that steps through its own pictures can be the source of them (the backend refuses any other target). */
function frameSteps(type: Rotation["target_type"], id: string, frames: readonly FrameEntry[]): boolean {
  return type === "frame" && frames.some((f) => f.info.device_id === id && f.info.capabilities.next_previous === "supported");
}

/** The whole library first, then the frame's own pictures where the target has them, then every album. */
export function sourceItems(draft: Draft, albums: Album[], frameOffered = false): MenuItem[] {
  const chosen = albumIdsOf(draft);
  return [
    { id: LIBRARY_SOURCE, label: t("shows.source.library"), checked: draft.source === "library" },
    ...(frameOffered || draft.source === "frame" ? [{ id: FRAME_SOURCE, label: t("shows.source.frame"), checked: draft.source === "frame" }] : []),
    ...albums.map((a) => ({ id: a.id, label: `${a.name} (${a.image_ids.length})`, checked: chosen.includes(a.id) })),
  ];
}

/** What the closed menu says. */
export function sourceName(draft: Draft, albums: readonly Album[]): string {
  return slideshowTitle({ ...draft, name: "" }, albums) || t("sched.ed.albumNone");
}

/**
 * The change a pick makes: the source goes with it, or the backend drops the album of a library slideshow. Picking one of
 * the chosen albums changes nothing, so the others stay (a deleted one among them goes: the pick replaces the list).
 */
export function sourcePick(id: string, draft: Draft, albums: readonly Album[]): Partial<Draft> {
  if (id === LIBRARY_SOURCE) return { source: "library", album_id: "", album_ids: [] };
  if (id === FRAME_SOURCE) return { source: "frame", album_id: "", album_ids: [], order: "sequential" };
  const chosen = albumIdsOf(draft);
  if (chosen.includes(id) && chosenAlbums(draft, albums).length === chosen.length) return {};
  return { source: "albums", album_id: id, album_ids: [id] };
}

/** The draft's frame or wall is still there: one deleted while the editor is open is refused by the backend. */
export function targetExists(draft: Draft, places: readonly Place[], frames: readonly FrameEntry[]): boolean {
  return draft.target_type === "place" ? places.some((p) => p.id === draft.target_id) : frames.some((f) => f.info.device_id === draft.target_id);
}

/** A new target; the frame's own pictures do not travel to a wall or to a frame without them: the first album (or the library) takes their place. */
export function targetPick(draft: Draft, type: Rotation["target_type"], id: string, frames: readonly FrameEntry[], albums: readonly Album[]): Partial<Draft> {
  const source = draft.source === "frame" && !frameSteps(type, id, frames) ? sourcePick(albums[0]?.id ?? LIBRARY_SOURCE, draft, albums) : {};
  return { target_type: type, target_id: id, ...source };
}

export interface SourceView {
  draft: Draft;
  albums: Album[];
  frames: FrameEntry[];
  /** Pictures in the library, for the offer to make an album of them. */
  libraryTotal: number;
  cover: (album: Album) => ImageEntry | undefined;
  pick: (change: Partial<Draft>) => void;
  albumFromAll: (() => Promise<boolean | void>) | null;
}

function renderLead(draft: Draft, album: Album | undefined, cover: SourceView["cover"]): TemplateResult {
  if (draft.source !== "albums") return html`<af-icon slot="leading" name=${draft.source === "frame" ? "frames" : "library"} size="20"></af-icon>`;
  const img = album ? cover(album) : undefined;
  return img ? html`<af-image class="cover" slot="leading" thumb=${img.thumb_url} avg-color=${img.avg_color} eager></af-image>` : html`<span class="cover" slot="leading"></span>`;
}

/** The menu of the sources; without any album an albums slideshow offers one made of every library image instead. */
export function renderSource(v: SourceView): TemplateResult | typeof nothing {
  if (v.albums.length === 0 && v.draft.source === "albums") {
    return v.libraryTotal > 0 && v.albumFromAll ? html`<af-button icon="plus" .action=${v.albumFromAll}>${t("sched.ed.albumFromAll", { n: formatNumber(v.libraryTotal) })}</af-button>` : nothing;
  }
  const chosen = chosenAlbums(v.draft, v.albums);
  const pictures = new Set(chosen.flatMap((a) => a.image_ids)).size;
  const items = sourceItems(v.draft, v.albums, frameSteps(v.draft.target_type, v.draft.target_id, v.frames));
  return html`<af-menu label=${t("sched.ed.album")} .items=${items} @af-select=${(e: CustomEvent<{ id: string }>) => v.pick(sourcePick(e.detail.id, v.draft, v.albums))}>
    <af-list-item slot="trigger" class="albumbtn">
      ${renderLead(v.draft, chosen[0], v.cover)} ${sourceName(v.draft, v.albums)} ${chosen.length > 0 ? html`<span slot="meta">${t("count.images", { n: pictures })}</span>` : nothing}
      <af-icon slot="trailing" name="chevron-down"></af-icon>
    </af-list-item>
  </af-menu>`;
}
