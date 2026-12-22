/**
 * Pure logic of "what a frame shows": which setting decides for a frame, the one summary sentence,
 * the meta line, the cost sentence, the preset rows and the notices of the section. No DOM in here.
 * One setting decides, and that setting is a Rotation: an own one (replaces_place) beats the walls' ones.
 */
import type { Album, FrameEntry, FrameSleep, ImageEntry, IntervalCost, Place, BatteryWhatIf, Rotation, RotationDraft, RotationPreview, RotationSource } from "../../api/contract";
import { span } from "../../data/battery-span";
import type { Orientation } from "../../data/frame-specs";
import { currentLanguage, formatNumber, formatPercent, t } from "../../i18n";
import { intervalLabel, joinNames, whenPhrase } from "../schedules/describe";
import { MIN_INTERVAL } from "../schedules/logic";
import { slideshowSentence } from "../schedules/slideshow-sentence";
import { preferredPool } from "../schedules/suggestion-logic";
import { placesOf } from "./logic";
import "./shows-strings";
import { NO_NAMES, whenWords, type WhenWords } from "./shows-when";

/** The intervals the editor offers as rows (minutes), like the backend's PRESET_INTERVALS. */
export const PRESET_INTERVALS = [15, 30, 60, 180, 360, 720, 1440] as const;
/** The longest interval of a slideshow: 7 days, as the number entity and the websocket allow. */
export const MAX_INTERVAL = 10080;
/** Requests one step with the frame's next command costs (the command and one status poll). */
const CALLS_PER_STEP = 2;
/** Pictures a frame's own album holds at most (`FRAME_ALBUM_LIMIT` in const.py). */
export const FRAME_ALBUM_LIMIT = 10;

type Normalized<T extends RotationDraft> = Omit<T, "source" | "album_ids" | "mode" | "replaces_place" | "album_id"> & Pick<Rotation, "source" | "album_ids" | "mode" | "replaces_place" | "album_id">;

/** Fill the new fields and make them consistent, like `normalized` in models.py. */
export function normalizeRotation<T extends RotationDraft>(draft: T): Normalized<T> {
  const source: RotationSource = draft.source ?? "albums";
  let ids = [...new Set(draft.album_ids ?? [])];
  if (source !== "albums") ids = [];
  else if (ids.length === 0 && draft.album_id) ids = [draft.album_id];
  return {
    ...draft,
    source,
    mode: draft.mode ?? "rotate",
    album_ids: ids,
    album_id: ids[0] ?? "",
    replaces_place: draft.target_type === "place" ? false : (draft.replaces_place ?? false),
  };
}

/* ---------------------------------------------------------------- which setting decides */

export type Shows =
  { kind: "none" } | { kind: "own"; rotation: Rotation; replacesWalls: Place[] } | { kind: "wall"; rotations: Rotation[]; places: Place[] } | { kind: "several"; rotations: Rotation[] };

/** The wall rotations (enabled, aimed at a place the frame hangs on) that reach a frame without an own setting. */
function wallRotations(deviceId: string, places: readonly Place[], rotations: readonly Rotation[]): { rotations: Rotation[]; places: Place[] } {
  const hung = placesOf(deviceId, places);
  const ids = new Set(hung.map((p) => p.id));
  const mine = rotations.filter((r) => r.target_type === "place" && r.enabled && ids.has(r.target_id));
  return { rotations: mine, places: hung.filter((p) => mine.some((r) => r.target_id === p.id)) };
}

/** What decides for a frame: its own setting, its walls' settings, several schedules side by side, or nothing. */
export function showsFor(deviceId: string, state: { places: readonly Place[]; rotations: readonly Rotation[] }): Shows {
  const mine = state.rotations.filter((r) => r.target_type === "frame" && r.target_id === deviceId);
  const walls = wallRotations(deviceId, state.places, state.rotations);
  const own = mine.find((r) => r.replaces_place);
  if (own) return { kind: "own", rotation: own, replacesWalls: walls.places };
  if (mine.length + walls.rotations.length >= 2 && mine.length > 0) return { kind: "several", rotations: [...mine, ...walls.rotations] };
  const only = mine[0];
  if (only) return { kind: "own", rotation: only, replacesWalls: [] };
  if (walls.rotations.length > 0) return { kind: "wall", rotations: walls.rotations, places: walls.places };
  return { kind: "none" };
}

/** The rotation whose sentence the section tells: the own one or the first of the walls, null for none or several. */
export function effectiveRotation(shows: Shows): Rotation | null {
  return shows.kind === "own" ? shows.rotation : shows.kind === "wall" ? (shows.rotations[0] ?? null) : null;
}

/* ---------------------------------------------------------------- the pool of a source */

/** Album ids a rotation names, in the owner's order (the legacy `album_id` when `album_ids` is missing). */
export function albumIdsOf(r: Pick<RotationDraft, "album_id" | "album_ids" | "source">): string[] {
  if ((r.source ?? "albums") !== "albums") return [];
  const ids = r.album_ids?.length ? r.album_ids : r.album_id ? [r.album_id] : [];
  return [...new Set(ids)];
}

/** Ids of the chosen albums that no longer exist. */
export function missingAlbumIds(r: Pick<RotationDraft, "album_id" | "album_ids" | "source">, albums: readonly Album[]): string[] {
  const known = new Set(albums.map((a) => a.id));
  return albumIdsOf(r).filter((id) => !known.has(id));
}

export interface Pool {
  source: RotationSource;
  /** Pictures the source holds, null while unknown. */
  total: number | null;
  /** Of them the ones that hang the frame's way, null when it is unknown or no better than the whole pool. */
  fit: number | null;
}

/**
 * The pictures a source offers: the union of the chosen albums (each picture once), the whole library, or the
 * frame's own album. `fit` follows the shuffle's orientation rule when every picture is known.
 */
export function sourcePool(
  r: Pick<RotationDraft, "album_id" | "album_ids" | "source">,
  albums: readonly Album[],
  images: readonly Pick<ImageEntry, "id" | "width" | "height">[],
  libraryTotal: number | null,
  frameAlbumCount: number | null,
  orientation?: Orientation,
): Pool {
  const source = r.source ?? "albums";
  if (source === "library") return { source, total: libraryTotal, fit: null };
  if (source === "frame") return { source, total: frameAlbumCount, fit: null };
  const byId = new Map(albums.map((a) => [a.id, a] as const));
  const union = [...new Set(albumIdsOf(r).flatMap((id) => byId.get(id)?.image_ids ?? []))];
  let fit: number | null = null;
  if (orientation && union.length > 0) {
    const known = new Map(images.map((i) => [i.id, i] as const));
    const found = union.map((id) => known.get(id)).filter((i): i is NonNullable<typeof i> => !!i);
    if (found.length === union.length) {
      const chosen = preferredPool(found, orientation).length;
      fit = chosen < union.length ? chosen : null;
    }
  }
  return { source, total: union.length, fit };
}

/* ---------------------------------------------------------------- sentences */

/** "15 Min.", "3 Std.", "1 Tag", "2 Tage": the interval as a row label. */
function presetLabel(minutes: number): string {
  return minutes === 1440 ? t("sched.ed.batteryDay") : intervalLabel(minutes);
}

export const quote = (name: string): string => t("shows.quote", { name });

/** The names of the existing chosen albums, in the owner's order. */
function albumNames(r: Pick<RotationDraft, "album_id" | "album_ids" | "source">, albums: readonly Album[]): string[] {
  const byId = new Map(albums.map((a) => [a.id, a] as const));
  return albumIdsOf(r).flatMap((id) => (byId.has(id) ? [byId.get(id)!.name] : []));
}

export function sourceWords(r: Pick<RotationDraft, "album_id" | "album_ids" | "source">, albums: readonly Album[]): string {
  if ((r.source ?? "albums") === "library") return t("shows.src.library");
  const names = albumNames(r, albums);
  if (names.length === 0) return t("shows.src.none");
  if (names.length === 1) return t("shows.src.single", { name: quote(names[0]!) });
  if (names.length <= 3) return t("shows.src.list", { names: joinNames(names.map(quote)) });
  return t("shows.src.many", { n: names.length });
}

type Sentenced = Pick<RotationDraft, "interval_minutes" | "order" | "album_id" | "album_ids" | "source" | "mode"> & Partial<Pick<RotationDraft, "rules" | "outside" | "conditions">>;

/** Home Assistant's date from the browser's clock for callers that have no store at hand. */
const browserWords = (): WhenWords => whenWords(undefined, Date.now(), NO_NAMES);

/**
 * The one sentence that says what the frame does: "Wechselt alle 45 Minuten zu einem zufälligen Bild aus den Alben
 * „Natur“ und „Reisen“, jeden Mittwoch von 14:00 bis 18:00, solange jemand zu Hause ist." The times and conditions
 * read as in the slideshow editor (`slideshowSentence`). `ownSlideshowMayChange` is a Gen 1 frame (or a running vendor
 * slideshow), whose static picture may still be replaced by the frame itself.
 */
export function showsSentence(r: Sentenced, albums: readonly Album[], ownSlideshowMayChange = false, when: WhenWords = browserWords()): string {
  if (r.mode === "static") return t(ownSlideshowMayChange ? "shows.sum.staticOwn" : "shows.sum.static");
  const own = (ids: string[]): string => sourceWords({ source: "albums", album_id: ids[0] ?? "", album_ids: ids }, albums);
  return slideshowSentence({ ...r, rules: r.rules ?? [], outside: r.outside ?? "hold", source: r.source ?? "albums" }, { ...when, source: sourceWords(r, albums), albumsOf: own });
}

/** The short phrase of a frame's setting for the list and the wall, null when none decides alone or it is static. */
export function showsPhrase(deviceId: string, state: { places: readonly Place[]; rotations: readonly Rotation[]; albums: readonly Album[] }): string | null {
  return showsFact(effectiveRotation(showsFor(deviceId, state)), state.albums);
}

/** The icon of the section row: still, shuffle, ordered or the frame mark of the frame's own pictures (never a chevron, the row's trailing chevron is the only one). */
export function showsIcon(r: Pick<RotationDraft, "mode" | "source" | "order"> | null): "still" | "shuffle" | "ordered" | "fitting" | "frames" {
  if (!r || r.mode === "static") return "still";
  if (r.source === "frame") return "frames";
  return r.order === "sequential" ? "ordered" : r.order;
}

/** "Etwa 18 Bilder am Tag" from the week's planned changes, or null. */
function perDayText(sleep: Pick<FrameSleep, "planned_7d" | "planned_7d_without_sleep">): string {
  // no plan known (nothing planned even without sleep) or every minute asleep: the other lines tell, a count would contradict them
  if (sleep.planned_7d_without_sleep === 0 || sleep.planned_7d === 0) return "";
  const perDay = sleep.planned_7d / 7;
  if (perDay < 0.5) return t("shows.meta.rare");
  return t("shows.meta.perDay", { n: Math.max(1, Math.round(perDay)) });
}

/** The meta line under the sentence: pictures a day, next change. Empty while nothing is planned. */
export function showsMeta(sleep: Pick<FrameSleep, "planned_7d" | "planned_7d_without_sleep"> | undefined, nextAt: string | null, now: Date): string {
  const parts: string[] = [];
  const perDay = sleep ? perDayText(sleep) : "";
  if (perDay) parts.push(perDay);
  if (nextAt) parts.push(t("shows.meta.next", { when: whenPhrase(new Date(nextAt), now) }));
  return parts.join(", ");
}

/** The origin line of the section: "Einstellung der Wand Wohnzimmer", "Eigene Einstellung statt der Wand Wohnzimmer". */
export function originText(shows: Shows): string {
  if (shows.kind === "wall") {
    const names = shows.places.map((p) => p.name);
    return names.length > 1 ? t("shows.from.walls", { walls: joinNames(names) }) : t("shows.from.wall", { wall: names[0] ?? "" });
  }
  if (shows.kind === "own") {
    return shows.replacesWalls.length > 0 ? t("shows.from.own", { wall: joinNames(shows.replacesWalls.map((p) => p.name)) }) : t("shows.from.ownPlain");
  }
  return "";
}

/** The sentence of the section for whatever decides: one setting, several side by side, or none (the frame stays). */
export function sectionSentence(shows: Shows, albums: readonly Album[], entry: FrameEntry, when?: WhenWords): string {
  if (shows.kind === "several") return t("shows.several", { n: shows.rotations.length });
  const r = effectiveRotation(shows);
  if (shows.kind === "wall" && shows.rotations.length > 1) return t("shows.several", { n: shows.rotations.length });
  return showsSentence(r ?? { mode: "static", source: "albums", order: "shuffle", interval_minutes: 0, album_id: "", album_ids: [] }, albums, entry.reported_may_lag, when);
}

/**
 * The short phrase on the frames list and the wall: "zufällig aus „Natur“", "der Reihe nach aus 3 Alben", "vom Rahmen".
 * Null when no single setting runs or when none of its albums exists any more (the row's notice says so once).
 */
export function showsFact(r: Pick<Rotation, "mode" | "source" | "order" | "album_id" | "album_ids"> | null, albums: readonly Album[]): string | null {
  if (!r || r.mode === "static") return null;
  if (r.source === "frame") return t("shows.fact.frame");
  let source: string;
  if (r.source === "library") source = t("shows.fact.library");
  else {
    const names = albumNames(r, albums);
    if (names.length === 0) return null;
    source = names.length === 1 ? quote(names[0]!) : t("shows.fact.albums", { n: names.length });
  }
  return t(`shows.fact.${r.order}`, { source });
}

/* ---------------------------------------------------------------- cost */

/** The battery range for one interval from the forecast rows of `preview_usage`, or null. */
export function batteryRangeFor(rows: readonly BatteryWhatIf[] | undefined, minutes: number): string | null {
  const row = rows?.find((w) => Math.round(1440 / w.per_day) === minutes);
  return row ? span(row.days_low, row.days_high, currentLanguage()) : null;
}

function percentOfShare(requests: number, share: number): string {
  if (share <= 0) return formatPercent(0);
  const p = (requests / share) * 100;
  return p < 1 ? t("shows.cost.lessThanOne") : formatPercent(p);
}

export interface CostInput {
  mode: RotationDraft["mode"];
  source: RotationSource;
  deviceId: string;
  cost: IntervalCost | null;
  callsPerChange: number;
  share: number;
  batteryRange: string | null;
}

/** The footer sentence: pictures a day, requests and their share, the battery, and the frame source's saving. */
export function costSentence(c: CostInput): string {
  if (c.mode === "static") return t("shows.cost.static");
  if (!c.cost) return "";
  const pictures = c.cost.changes_per_day[c.deviceId] ?? 0;
  const parts = [
    t("shows.cost.sentence", {
      n: pictures > 0 ? Math.max(1, Math.round(pictures)) : 0,
      requests: formatNumber(c.cost.requests_per_day),
      percent: percentOfShare(c.cost.requests_per_day, c.share),
    }),
    c.batteryRange ? t("shows.cost.battery", { range: c.batteryRange }) : t("shows.cost.batteryUnknown"),
  ];
  if (c.source === "frame") parts.push(t("shows.cost.frameSource", { calls: c.callsPerChange || CALLS_PER_STEP }));
  return parts.join(" ");
}

export interface PresetRow {
  minutes: number;
  label: string;
  /** "Etwa 21 Bilder am Tag, bis zu 231 Abrufe", the reason when disabled, null while the preview loads. */
  meta: string | null;
  range: string | null;
  disabled: boolean;
}

/** Why an interval cannot be saved: "min" below 15 minutes (an empty field too), "max" above 7 days, null in range. */
export function intervalProblem(minutes: number): "min" | "max" | null {
  if (!(minutes >= MIN_INTERVAL)) return "min";
  return minutes > MAX_INTERVAL ? "max" : null;
}

/** One row of the interval group for a preset: its figures from the preview, or the reason it is off. */
export function presetRow(minutes: number, preview: RotationPreview | null, deviceId: string, battery: number | null, floor: number): PresetRow {
  const label = presetLabel(minutes);
  const cost = preview?.per_interval.find((c) => c.minutes === minutes) ?? null;
  const range = batteryRangeFor(preview?.battery[deviceId], minutes);
  if (minutes < floor) return { minutes, label, meta: t("sched.ed.block.interval"), range: null, disabled: true };
  if (!cost) return { minutes, label, meta: null, range: null, disabled: false };
  const dwell = cost.dwell_minutes[deviceId] ?? 0;
  if (dwell > minutes) {
    const low = battery !== null && battery < 30;
    return { minutes, label, meta: low ? t("shows.preset.dwell", { percent: formatPercent(battery), min: dwell }) : t("shows.preset.dwellPlain", { min: dwell }), range: null, disabled: true };
  }
  if (!cost.fits) return { minutes, label, meta: t("shows.preset.over"), range: null, disabled: true };
  const pictures = cost.changes_per_day[deviceId] ?? 0;
  return {
    minutes,
    label,
    meta: t("shows.preset.meta", { n: pictures > 0 ? Math.max(1, Math.round(pictures)) : 0, requests: formatNumber(cost.requests_per_day) }),
    range,
    disabled: false,
  };
}

// the notices live in their own module; re-exported for the existing importers
export { showsNotices, type NoticeInput, type ShowsNotice } from "./shows-notices";
