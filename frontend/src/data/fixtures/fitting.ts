/**
 * A fitting slideshow in every state, on "Sofa" (AA0000000003, upright) unless named. Its pictures are the demo set, each
 * once, with readings that say what the photograph really shows. Every figure is invented to show the wording.
 *
 * `fitting` an AI is reading (38 of 120). `fittingDone` all read, three of them not readable. `fittingOff` nobody looks yet, two could.
 * `fittingOne` nobody looks yet, one could. `fittingNoEntity` Home Assistant has none. `fittingPaused` and `fittingLimit` it goes on later. `fittingGone` the chosen AI was removed from Home Assistant.
 * `fittingFresh` it looks, but no fitting slideshow is saved yet. `fittingDay` today is one of the household's days.
 * `fittingNothing` nothing fits. `fittingEmpty` the album is empty. `fittingLoading` and `fittingFails` the look ahead waits or fails.
 * `fittingLong` long names. `fittingWide` a frame that hangs sideways. `fittingReader` without admin rights.
 */
import type { Album, FitReason, FrameEntry, ImageEntry, InsightsState, OwnDay, Rotation } from "../../api/contract";
import { type MockData, imageEntry } from "../fixtures";
import { times } from "../fixture-times";
import type { MockFitting } from "../mock-insights";

const SOFA = "AA0000000003";
const FLUR = "AA0000000002";
/** Indexes that give every demo photograph exactly once, upright ones first. */
const PICTURES = [0, 1, 2, 3, 5, 6, 7, 8, 10, 15, 20, 4, 9, 14, 19, 24, 29, 34, 39, 44];
const idOf = (index: number): string => `img-${String(index + 1).padStart(4, "0")}`;
const PICNIC = idOf(5);

const AGENTS = [
  { entity_id: "ai_task.gemini", name: "Gemini" },
  { entity_id: "ai_task.ollama_wohnzimmer", name: "Ollama im Keller" },
];

/** The same day `years` years before `nowMs`, at noon in the local clock. */
const yearsAgo = (nowMs: number, years: number): string => {
  const d = new Date(nowMs);
  return new Date(d.getFullYear() - years, d.getMonth(), d.getDate(), 12).toISOString();
};

const readings = (nowMs: number): MockFitting["readings"] => ({
  [idOf(0)]: { seasons: ["summer"], times: ["day"] },
  [idOf(1)]: { seasons: ["autumn", "winter"], times: ["day"] },
  [idOf(3)]: { seasons: ["summer"], times: ["day"] },
  [PICNIC]: { seasons: ["autumn", "winter"], taken: yearsAgo(nowMs, 4) },
  [idOf(6)]: { times: ["evening", "night"] },
  [idOf(7)]: { seasons: ["spring", "summer"], times: ["day"] },
  [idOf(8)]: { times: ["evening"] },
  [idOf(10)]: { times: ["day"] },
  [idOf(15)]: { seasons: ["autumn"], times: ["day"] },
  [idOf(20)]: { seasons: ["summer"], occasions: ["birthday"] },
  [idOf(9)]: { times: ["day"] },
  [idOf(24)]: { seasons: ["winter"], times: ["evening", "night"], occasions: ["christmas"] },
  [idOf(29)]: { seasons: ["summer"], times: ["evening"] },
  [idOf(34)]: { seasons: ["summer"], times: ["day"] },
  [idOf(39)]: { seasons: ["winter", "spring"], times: ["day"] },
  [idOf(44)]: { seasons: ["spring", "summer"], times: ["day"] },
});

const DAYS: OwnDay[] = [
  { id: "day-wedding", name: "Hochzeitstag", month: 5, day: 12, year: 2014, album_id: "album-familie" },
  { id: "day-ida", name: "Idas Geburtstag", month: 9, day: 3, year: null, album_id: "album-reisen" },
];

const reading = (over: Partial<InsightsState> = {}): InsightsState => ({
  entity_id: "ai_task.gemini",
  entity_name: "Gemini",
  state: "reading",
  resumes_at: null,
  total: 120,
  read: 38,
  failed: 0,
  days: DAYS,
  candidates: AGENTS,
  ...over,
});
const off = (over: Partial<InsightsState> = {}): InsightsState => reading({ entity_id: null, entity_name: null, state: "off", read: 0, ...over });

const slideshow = (over: Partial<Rotation> = {}): Rotation => ({
  id: "own-1",
  target_type: "frame",
  target_id: SOFA,
  album_id: "album-jahr",
  album_ids: ["album-jahr"],
  source: "albums",
  mode: "rotate",
  replaces_place: true,
  interval_minutes: 180,
  ...times(),
  order: "fitting",
  enabled: true,
  ...over,
});

const patchFrame = (data: MockData, id: string, change: (f: FrameEntry) => FrameEntry): MockData => ({
  ...data,
  bootstrap: { ...data.bootstrap, frames: data.bootstrap.frames.map((f) => (f.info.device_id === id ? change(f) : f)) },
});

interface Scene {
  insights?: InsightsState;
  rotation?: Partial<Rotation>;
  reason?: FitReason;
  albumName?: string;
  preview?: MockFitting["preview"];
  /** What the pictures show, for the case where nothing fits. */
  readings?: MockFitting["readings"];
}

function scene(
  nowMs: number,
  base: () => MockData,
  { insights = reading(), rotation = {}, reason = { kind: "years_ago", value: "", years: 4 }, albumName = "Unser Jahr", preview, readings: known }: Scene = {},
): MockData {
  const data = base();
  const images: ImageEntry[] = PICTURES.map((i) => imageEntry(i, nowMs, { albums: ["album-jahr", ...(i % 3 === 0 ? ["album-familie"] : []), ...(i % 4 === 1 ? ["album-reisen"] : [])] }));
  const inAlbum = (id: string): string[] => images.filter((i) => i.albums.includes(id)).map((i) => i.id);
  const year: Album = { id: "album-jahr", name: albumName, cover_image_id: PICNIC, image_ids: inAlbum("album-jahr"), created_at: new Date(nowMs - 9 * 86_400_000).toISOString() };
  const albums = [year, ...data.albums.map((a) => ({ ...a, image_ids: inAlbum(a.id), cover_image_id: inAlbum(a.id)[0] ?? null }))];
  const own = slideshow(rotation);
  const picnic = images.find((i) => i.id === PICNIC)!;
  const shown = patchFrame(data, SOFA, (f) => ({
    ...f,
    temporary: null,
    next_change: null,
    current_image_id: PICNIC,
    current_title: picnic.title,
    current_url: picnic.image_url,
    avg_color: picnic.avg_color,
    shown_reason: { image_id: PICNIC, reason },
  }));
  const rotations = [...data.bootstrap.rotations.filter((r) => r.target_id !== own.target_id), own];
  return { ...shown, images, albums, fitting: { readings: known ?? readings(nowMs), preview }, bootstrap: { ...shown.bootstrap, albums, rotations, insights } };
}

export const fitting = (nowMs: number, base: () => MockData): MockData => scene(nowMs, base);
export const fittingDone = (nowMs: number, base: () => MockData): MockData => scene(nowMs, base, { insights: reading({ state: "done", read: 117, failed: 3 }) });
export const fittingOff = (nowMs: number, base: () => MockData): MockData => scene(nowMs, base, { insights: off({ days: [] }) });
export const fittingOne = (nowMs: number, base: () => MockData): MockData => scene(nowMs, base, { insights: off({ candidates: AGENTS.slice(0, 1) }) });
export const fittingNoEntity = (nowMs: number, base: () => MockData): MockData => scene(nowMs, base, { insights: off({ candidates: [], days: [] }) });
export const fittingPaused = (nowMs: number, base: () => MockData): MockData => scene(nowMs, base, { insights: reading({ state: "paused", resumes_at: new Date(nowMs + 40 * 60_000).toISOString() }) });
export const fittingGone = (nowMs: number, base: () => MockData): MockData => scene(nowMs, base, { insights: reading({ entity_name: null, state: "paused", candidates: AGENTS.slice(1) }) });
export const fittingLimit = (nowMs: number, base: () => MockData): MockData => {
  const next = new Date(nowMs);
  next.setHours(24, 0, 0, 0);
  return scene(nowMs, base, { insights: reading({ state: "limit", total: 812, read: 300, resumes_at: next.toISOString() }) });
};
export const fittingFresh = (nowMs: number, base: () => MockData): MockData =>
  scene(nowMs, base, { insights: reading({ state: "done", total: 0, read: 0, days: [] }), rotation: { order: "shuffle" } });
export const fittingDay = (nowMs: number, base: () => MockData): MockData => {
  const now = new Date(nowMs);
  const today: OwnDay = { id: "day-today", name: "Kennenlerntag", month: now.getMonth() + 1, day: now.getDate(), year: now.getFullYear() - 12, album_id: "album-familie" };
  return scene(nowMs, base, { insights: reading({ days: [today, ...DAYS] }), reason: { kind: "own_day", value: today.name, years: 12 } });
};
/** Every picture belongs to an occasion that is not now, so all of them stay in the running. */
export const fittingNothing = (nowMs: number, base: () => MockData): MockData =>
  scene(nowMs, base, { readings: Object.fromEntries(PICTURES.map((i) => [idOf(i), { occasions: ["valentine" as const] }])) });
export const fittingEmpty = (nowMs: number, base: () => MockData): MockData => {
  const data = scene(nowMs, base, { rotation: { album_id: "album-urlaub", album_ids: ["album-urlaub"] } });
  return { ...data, images: data.images.map((i) => ({ ...i, albums: i.albums.filter((a) => a !== "album-urlaub") })) };
};
export const fittingLoading = (nowMs: number, base: () => MockData): MockData => scene(nowMs, base, { preview: "pending" });
export const fittingFails = (nowMs: number, base: () => MockData): MockData => scene(nowMs, base, { preview: "fails" });
export const fittingLong = (nowMs: number, base: () => MockData): MockData => {
  const name = "Donaudampfschifffahrtsgesellschaftskapitänsjubiläum";
  const long = "Bilderverständnis über den selbst gehosteten Vision-Server im Keller";
  const day: OwnDay = { id: "day-long", name, month: new Date(nowMs).getMonth() + 1, day: new Date(nowMs).getDate(), year: 1998, album_id: "album-jahr" };
  return scene(nowMs, base, {
    insights: reading({ entity_id: "ai_task.vision", entity_name: long, days: [day, ...DAYS], candidates: [{ entity_id: "ai_task.vision", name: long }, ...AGENTS] }),
    reason: { kind: "own_day", value: name, years: 28 },
    albumName: "Alle Familienfeiern und Ausflüge seit neunzehnhundertachtundneunzig",
  });
};
export const fittingWide = (nowMs: number, base: () => MockData): MockData => scene(nowMs, base, { rotation: { target_id: FLUR } });
export const fittingReader = (nowMs: number, base: () => MockData): MockData => {
  const data = scene(nowMs, base, { insights: reading({ entity_id: null, candidates: [] }) });
  return { ...data, bootstrap: { ...data.bootstrap, is_admin: false } };
};
