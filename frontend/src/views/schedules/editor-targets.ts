/** The target choice of the slideshow editor: the walls, then the frames grouped by room, and the line that says another slideshow changes the same frames. */
import { html, nothing, type TemplateResult } from "lit";
import type { Album, FrameEntry, Home, Place, Rotation } from "../../api/contract";
import "../../components/af-list-item";
import { frameRef, houseOf } from "../../data/house";
import { currentLanguage, t } from "../../i18n";
import { joinNames } from "./describe";
import { slideshowTitle } from "./editor-source";
import { sharedWith } from "./logic";
import { decidesAlone, replacedBy } from "./own-slideshow";
import "./strings";

export interface TargetsView {
  draft: Omit<Rotation, "id">;
  places: Place[];
  frames: FrameEntry[];
  home: Home;
  rotations: Rotation[];
  albums: Album[];
  /** The rotation being edited, null for a new one. */
  editing: Rotation | null;
  pick: (type: Rotation["target_type"], id: string) => void;
}

type Pick = (type: Rotation["target_type"], id: string, name: string, meta: string) => TemplateResult;

const nameOf = (r: Rotation, albums: readonly Album[]): string => t("sched.ed.sharedName", { name: slideshowTitle(r, albums) || t("sched.row.noAlbum") });

/** What saving does to other slideshows of the frames: the ones it replaces, else one quiet line when another active one changes a frame in the same hours. */
function renderShared(v: TargetsView): TemplateResult | typeof nothing {
  if (decidesAlone(v.draft, v.editing)) {
    // one that is off and has no source has no name either: nothing of it is lost
    const gone = replacedBy(v.draft, v.rotations, v.editing).filter((r) => r.mode !== "static" || slideshowTitle(r, v.albums));
    const frame = v.frames.find((f) => f.info.device_id === v.draft.target_id)?.info.name ?? "";
    return gone.length
      ? html`<div class="helper warn shared" role="status">${t("sched.ed.replaces", { n: gone.length, frame, names: joinNames(gone.map((r) => nameOf(r, v.albums))) })}</div>`
      : nothing;
  }
  const shared = sharedWith(v.draft, v.rotations, v.places, v.editing?.id ?? null);
  if (!shared.length) return nothing;
  const ids = [...new Set(shared.flatMap((s) => s.deviceIds))];
  const frames = joinNames(ids.map((id) => v.frames.find((f) => f.info.device_id === id)?.info.name ?? id));
  const names = joinNames(shared.map((s) => nameOf(s.rotation, v.albums)));
  return html`<div class="helper shared">${t("sched.ed.shared", { n: ids.length, frames, names })}</div>`;
}

/** The frames grouped by room; one "Rahmen" group when no frame is in a room. */
function renderFrameTargets(v: TargetsView, pick: Pick): TemplateResult | typeof nothing {
  if (!v.frames.length) return nothing;
  const lang = currentLanguage();
  const house = houseOf(v.frames, v.home, lang);
  const row = (f: FrameEntry, scope?: "room"): TemplateResult => pick("frame", f.info.device_id, frameRef(f, v.frames, v.home, lang, scope), "");
  if (!house.hasRooms)
    return html`<div class="group">${t("sched.ed.frames")} <span>${v.frames.length}</span></div>
      ${house.flat.map((f) => row(f))}`;
  return html`${house.sections.map((sec) =>
    sec.kind === "noroom"
      ? html`<div class="group room">${t("sched.ed.noRoom")}</div>
          ${sec.frames.map((f) => row(f))}`
      : sec.rooms.map(
          (r) =>
            html`<div class="group room">${r.area.name}${house.floorHeadings && sec.floor ? html`<span>${sec.floor.name}</span>` : nothing}</div>
              ${r.frames.map((f) => row(f, "room"))}`,
        ),
  )}`;
}

export function renderTargets(v: TargetsView): TemplateResult {
  const d = v.draft;
  const pick: Pick = (type, id, name, meta) =>
    html`<af-list-item density="compact" radio ?selected=${d.target_type === type && d.target_id === id} @af-activate=${() => v.pick(type, id)}>
      ${name}${meta ? html`<span slot="meta">${meta}</span>` : nothing}
    </af-list-item>`;
  return html`<fieldset>
    <legend>${t("sched.ed.target")}</legend>
    <div class="picks" role="radiogroup" aria-label=${t("sched.ed.target")}>
      ${v.places.length ? html`<div class="group">${t("sched.ed.places")} <span>${v.places.length}</span></div>` : nothing}
      ${v.places.map((p) => pick("place", p.id, p.name, [...new Set(p.placements.map((pl) => v.frames.find((f) => f.info.device_id === pl.device_id)?.info.name ?? pl.device_id))].join(", ")))}
      ${renderFrameTargets(v, pick)}
    </div>
    ${renderShared(v)}
  </fieldset>`;
}
