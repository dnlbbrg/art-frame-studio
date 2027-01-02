/**
 * Pure logic of the Frames and Activity screens: ordering, fact lines, capability gates, grouping
 * and filtering of deliveries, phase timings and the automation examples. No DOM in here, so it
 * is covered by unit tests.
 */
import { FINAL_PHASES, type Album, type Capability, type DeliveryEntry, type FrameAlbum, type FrameEntry, type FrameInfo, type Place, type Rotation } from "../../api/contract";
import { allOfflineSince, frameState, offlineSince, type FrameState } from "../../data/frame-state";
import { frameLook, geometryOf, homeLongest, slotScale } from "../../data/frame-specs";
import { dateFormat, dateLocale, formatClock, formatNumber, formatPercent, formatSince, homeDay, t } from "../../i18n";
import { whenPhrase } from "../schedules/describe";
import { withFrom } from "../../return-path";
import { imageHref } from "../library/logic";
import "./strings";
import "./shows-strings";
export * from "./activity-logic";

/* ------------------------------------------------------------------ frames */

/** The library viewer of the protected copy of what the frame shows, opened on the page `from`, or null without a copy. */
export function libraryCopyHref(base: string, entry: FrameEntry, from = ""): string | null {
  return entry.current_image_id ? withFrom(imageHref(base, entry.current_image_id), from) : null;
}

export type Tone = "" | "warning" | "danger";

export interface Headline {
  /** The state sentence that heads the wall ("4 Rahmen, alle zeigen ein Bild."). */
  title: string;
  /** One fact line under it: the next change, or what a problem means. */
  fact: string;
  tone: Tone;
  /** Every frame is offline: the header offers "Erneut prüfen". */
  allOffline: boolean;
  /** Every frame is online and no schedule runs: the header offers "Diashow anlegen" (admins). */
  noSchedule: boolean;
}

/** When a frame went offline, for a sentence: "3:29" today, "Sonntag, 3:29" before that. */
export const offlineTime = (status: NonNullable<FrameEntry["status"]>, nowMs = Date.now()): string => formatSince(offlineSince(status), nowMs);

/**
 * The page headline is a state sentence, not the tab name: the count and
 * whether all frames are reachable, then one fact. Offline wins over a low battery, a low
 * battery wins over the next change.
 */
export function headline(frames: readonly FrameEntry[], nowMs = Date.now(), stateOf: StateOf = restingState(nowMs), nameOf: NameOf = (f) => f.info.name): Headline {
  if (frames.length === 0) return { title: "", fact: "", tone: "", allOffline: false, noSchedule: false };
  const n = frames.length;
  const offline = frames.filter((f) => f.status?.online === false);
  if (offline.length === n) {
    return {
      title: `${t("frames.allOffline.title")}.`,
      fact: t("frames.allOffline.text", { time: formatSince(allOfflineSince(frames), nowMs), count: n }),
      tone: "danger",
      allOffline: true,
      noSchedule: false,
    };
  }
  const first = offline[0];
  if (first) {
    // the item says "Neue Bilder erscheinen, sobald sich der Rahmen meldet." itself; the sentence names the rest
    const online = frames.length - offline.length;
    const others = t(online === 1 ? "frames.head.otherOnline" : "frames.head.othersOnline", { n: online });
    if (offline.length === 1) {
      // one sentence: "{name} ist seit {time} offline." (no loose "Seit …" fragment after it)
      const title = first.status ? t("frames.head.oneOffline", { name: nameOf(first), time: offlineTime(first.status, nowMs) }) : t("frames.head.oneOfflineNow", { name: nameOf(first) });
      return { title, fact: others, tone: "danger", allOffline: false, noSchedule: false };
    }
    return { title: t("frames.head.someOffline", { n: offline.length, total: n }), fact: others, tone: "danger", allOffline: false, noSchedule: false };
  }
  const title = stateSummary(frames, nowMs, stateOf);
  const low = frames.find((f) => showsBattery(f) && batteryLevel(f.status?.battery ?? 100) !== "ok");
  if (low) return { title, fact: t("frames.head.lowBattery", { name: nameOf(low), percent: formatPercent(low.status?.battery ?? 0) }), tone: "warning", allOffline: false, noSchedule: false };
  const next = frames.filter((f) => f.next_change).sort((a, b) => Date.parse(a.next_change!.at) - Date.parse(b.next_change!.at))[0];
  if (next?.next_change)
    return { title, fact: t("frames.head.next", { name: nameOf(next), when: whenPhrase(new Date(next.next_change.at), new Date(nowMs)) }), tone: "", allOffline: false, noSchedule: false };
  // "every picture stays" only holds when no frame may run its own slideshow (Gen 1 reports lag)
  if (frames.some((f) => f.reported_may_lag)) return { title, fact: t("frames.head.noScheduleOnly"), tone: "", allOffline: false, noSchedule: true };
  // the frame spec sentence replaces the count sentence; the action to fix it sits in the same row
  return { title: "", fact: t("frames.head.noSchedule.text", { count: n }), tone: "", allOffline: false, noSchedule: true };
}

/**
 * The groups of the page summary: one per state line a card can show, so the summary never names a
 * state the cards do not. A running job is counted as "im Wechsel" because its
 * card shows the job's step ("Hochladen", "Rahmen holt ab"); a stuck job keeps the card's own words.
 */
export type StateGroup = "shown" | "reported" | "changing" | "stuck" | "temporary" | "external" | "stale" | "none" | "loading" | "offline";
const GROUP_ORDER: StateGroup[] = ["shown", "reported", "changing", "stuck", "temporary", "external", "stale", "none", "loading", "offline"];

/** Resolves the card's state of a frame; the page passes one that knows the running jobs. */
export type StateOf = (entry: FrameEntry) => FrameState;

const restingState =
  (nowMs: number): StateOf =>
  (entry) =>
    frameState({ entry, nowMs });

/** The summary group of a card state: exactly the state the card's line shows. */
export function groupOf(state: FrameState): StateGroup {
  switch (state.kind) {
    case "delivering":
      return state.stuck ? "stuck" : "changing";
    case "unreported":
      return "none";
    case "unknown":
      return "loading";
    default:
      return state.kind;
  }
}

/** Which word of the vocabulary a frame gets in the summary, read from its card state. */
export function stateGroup(entry: FrameEntry, nowMs: number, stateOf: StateOf = restingState(nowMs)): StateGroup {
  return groupOf(stateOf(entry));
}

/**
 * The page summary in the rows' words: "4 Rahmen, alle zeigen ein Bild." or "4 Rahmen: 3 zeigen ein Bild und 1 im
 * Wechsel." It never says "online" while the rows say something else.
 */
export function stateSummary(frames: readonly FrameEntry[], nowMs: number, stateOf: StateOf = restingState(nowMs)): string {
  return summarise(frames, stateOf, t("count.frames", { n: frames.length }), "frames.head.single");
}

/** The summary's groups: a frame that simply shows its picture is one group, confirmed or only reported by the cloud,
 * because the rows show no word for either (stateWord) and "2 angezeigt und 2 gemeldet" read as a riddle. */
type SummaryGroup = Exclude<StateGroup, "shown" | "reported"> | "settled";
const SUMMARY_ORDER: SummaryGroup[] = ["settled", ...GROUP_ORDER.filter((g): g is Exclude<StateGroup, "shown" | "reported"> => g !== "shown" && g !== "reported")];

function summarise(frames: readonly FrameEntry[], stateOf: StateOf, count: string, singleKey: string): string {
  const counts = new Map<SummaryGroup, number>();
  for (const f of frames) {
    const raw = groupOf(stateOf(f));
    const g: SummaryGroup = raw === "shown" || raw === "reported" ? "settled" : raw;
    counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  const groups = SUMMARY_ORDER.filter((g) => counts.has(g));
  if (groups.length === 1) {
    const state = t(`frames.state.${groups[0]}`, { n: frames.length });
    return frames.length === 1 ? t(singleKey, { count, state }) : t("frames.head.all", { count, state });
  }
  const parts = groups.map((g) => {
    const n = counts.get(g) ?? 0;
    return t("frames.head.part", { n, state: t(`frames.state.${g}`, { n }) });
  });
  const last = parts.pop() ?? "";
  return t("frames.head.mixed", { count, parts: `${parts.join(", ")} ${t("frames.and")} ${last}` });
}

/** Hyphenated compounds never break at their hyphen ("SwitchBot-" over "App"): a non-breaking hyphen joins them. */
export function keepCompounds(text: string): string {
  return text.replace(/(\p{L})-(?=\p{L})/gu, "$1\u2011");
}

/* ------------------------------------------------------------------ the wall of rooms */

/**
 * A slot is SLOT_UNITS wide and tall: the longest outer side among the home's frames. Every frame is
 * drawn at its real outer width on the same scale, so a 13.3 in Gen 1
 * (410 mm) and a 13.3 in Gen 2 (335 mm) keep 410 : 335 on the page.
 */
export const SLOT_UNITS = 33.5;

/** Width of a frame in wall units: its outer width as it hangs over the home's longest side, times the slot,
 * never under the readable minimum of a list card (slotScale). */
export function frameUnits(entry: FrameEntry, frames: readonly FrameEntry[]): number {
  const look = frameLook(entry.info);
  return geometryOf(look).w * slotScale(look, SLOT_UNITS, homeLongest(frames));
}
/**
 * The page headline's frame name: the same name the page's items show (rule 4.4.6), so "Links, Büro"
 * and "Links, Küche" are never both "Links" in one sentence.
 */
export type NameOf = (entry: FrameEntry) => string;

/** At or below this battery level the item's one fact warns. */
export const BATTERY_FACT_AT = 20;

/** The one fact line of a frame item, by priority: offline, low battery, next change, else stays. */
export type Fact = { kind: "waiting"; text: string } | { kind: "battery"; text: string } | { kind: "next"; when: string; schedule: string } | { kind: "stays"; text: string };

/**
 * `phrase` is what the frame's setting does in a few words ("zufällig aus „Natur“", `showsPhrase`).
 */
export function factOf(entry: FrameEntry, nowMs: number, phrase: string | null = null): Fact {
  if (entry.status?.online === false) return { kind: "waiting", text: t("frames.head.waiting") };
  const battery = entry.status?.battery;
  // S rule 1.6: no battery figure on a frame that has not reported an image yet
  if (entry.status?.reported && showsBattery(entry) && typeof battery === "number" && battery <= BATTERY_FACT_AT) {
    return { kind: "battery", text: t("frames.fact.battery", { percent: formatPercent(battery) }) };
  }
  const next = entry.next_change;
  if (next) return { kind: "next", when: whenText(next.at, nowMs), schedule: phrase ?? (next.title ? t("frames.next.schedule", { name: next.title }) : "") };
  return { kind: "stays", text: t(entry.reported_may_lag ? "frames.label.ownSlideshow" : "frames.label.stays") };
}

/**
 * The state word on an item's name line: none while the frame simply shows its picture
 * (also a Gen 1 report from the cloud, whose lag the detail explains), a word only when something is going on.
 */
export function stateWord(state: FrameState, lastFailed: boolean): FrameState | null {
  const settled = state.kind === "shown" || state.kind === "reported" || state.kind === "unreported";
  if (settled && lastFailed) return { ...state, kind: "stale", swatch: "var(--af-danger)", color: "var(--af-danger-text)", text: t("phase.failed.label") };
  return state.kind === "shown" || state.kind === "reported" ? null : state;
}

/** "alle 2 Std.", "alle 30 Min." for a rotation interval. */
export function everyText(minutes: number): string {
  return minutes % 60 === 0 ? t("frames.every.hours", { n: minutes / 60 }) : t("frames.every.minutes", { n: minutes });
}

/** "Diashow Natur, alle 2 Std." by its own name or its album (paused: "Diashow Natur, pausiert"). */
export function scheduleText(rotation: Rotation, albums: readonly Album[]): string {
  const album = rotation.name || albums.find((a) => a.id === rotation.album_id)?.name || "";
  const how = rotation.enabled ? everyText(rotation.interval_minutes) : t("frames.every.paused");
  return album ? t("frames.schedule", { album, how }) : t("frames.scheduleNoAlbum", { how });
}

/** "Heute um 18:00", "Morgen um 7:00", "Samstag um 7:00" within the week, "15. Januar um 7:00" later. */
export function whenText(at: string, nowMs: number): string {
  const days = homeDay(Date.parse(at)) - homeDay(nowMs);
  const time = formatClock(at);
  if (days === 0) return t("frames.when.today", { time });
  if (days === 1) return t("frames.when.tomorrow", { time });
  const day = dateFormat(dateLocale(), days > 1 && days < 7 ? { weekday: "long" } : { day: "numeric", month: "long" }).format(Date.parse(at));
  return t("frames.when.day", { day, time });
}

/**
 * Rows of the detail's "Verlauf": a delivery still running has its ticket above and is not
 * repeated; a finished one stays in the history even while its ticket is shown, so a failed job
 * never leaves the history claiming that nothing was sent.
 */
export function historyFor(deliveries: readonly DeliveryEntry[], deviceId: string, limit: number): DeliveryEntry[] {
  return deliveries.filter((d) => d.device_id === deviceId && FINAL_PHASES.has(d.phase)).slice(0, limit);
}

/** The picture on display. `on_frame` only says that the frame has fetched it: it decides on an older backend alone. */
export const showing = (e: Pick<FrameAlbum["entries"][number], "on_frame" | "deletable">): boolean => (e.deletable ? e.deletable === "on_display" : e.on_frame);

/** Position of the shown picture in the frame's own album: "Bild 2 von 7", or null when unknown. */
export function albumPosition(entries: readonly Pick<FrameAlbum["entries"][number], "image_index" | "on_frame" | "deletable">[]): { n: number; of: number } | null {
  const sorted = [...entries].sort((a, b) => a.image_index - b.image_index);
  const i = sorted.findIndex(showing);
  return i < 0 ? null : { n: i + 1, of: sorted.length };
}

/** A capability that is `unsupported` hides its control; `unverified` still shows it. */
export function offers(info: FrameInfo, capability: Capability): boolean {
  const support = info.capabilities[capability];
  return support === "supported" || support === "unverified";
}

export function placesOf(deviceId: string, places: readonly Place[]): Place[] {
  return places.filter((p) => p.placements.some((pl) => pl.device_id === deviceId)).sort((a, b) => a.order - b.order);
}

/**
 * The places a frame hangs on that the user named. The overview ("Übersicht") holds every frame,
 * it is not an Ort the frame belongs to: "an der Wand Übersicht" reads as broken German.
 */
export function namedPlacesOf(deviceId: string, places: readonly Place[]): Place[] {
  return placesOf(deviceId, places).filter((p) => !p.default_name);
}

/** The rotation that drives a frame: one aimed at the frame itself, else one aimed at a place it hangs in. */
export function rotationFor(deviceId: string, places: readonly Place[], rotations: readonly Rotation[]): Rotation | undefined {
  const own = rotations.find((r) => r.target_type === "frame" && r.target_id === deviceId);
  if (own) return own;
  const ids = new Set(placesOf(deviceId, places).map((p) => p.id));
  return rotations.find((r) => r.target_type === "place" && ids.has(r.target_id));
}

export type Level = "ok" | "warn" | "low";

/** Below 15 % red, below 30 % yellow. */
export function batteryLevel(percent: number): Level {
  return percent < 15 ? "low" : percent < 30 ? "warn" : "ok";
}

export function showsBattery(entry: FrameEntry): boolean {
  return offers(entry.info, "battery") && typeof entry.status?.battery === "number";
}

/** The vendor slideshow can overwrite our images (Gen 2: display mode 1). */
export function slideshowConflict(entry: FrameEntry): boolean {
  return offers(entry.info, "display_mode") && entry.status?.display_mode === 1;
}

export type AlbumFill = "ok" | "almost" | "full";

export function albumFill(count: number, capacity: number): AlbumFill {
  if (count >= capacity) return "full";
  return count >= capacity - 1 ? "almost" : "ok";
}

export interface DeleteGate {
  /** The menu entry exists. */
  available: boolean;
}

/** Deleting on the frame needs admin, a supported DELETE and a working SwitchBot app login (for the backup). */
export function deleteGate(info: FrameInfo, isAdmin: boolean, appAuthFailed: boolean): DeleteGate {
  return { available: isAdmin && !appAuthFailed && info.capabilities.delete === "supported" && info.capabilities.album_list === "supported" };
}

/** The oldest picture of an album: the lowest `album_id` (an `image_index` is a random number and says nothing about age). */
export function oldestEntry<E extends { album_id: number }>(entries: readonly E[]): E | undefined {
  return entries.reduce<E | undefined>((a, e) => (!a || e.album_id < a.album_id ? e : a), undefined);
}

/** Portrait frames are 1200 x 1600, landscape ones 1600 x 1200 (see const.py). */
export function resolutionFor(mounting: number): string {
  const [w, h] = mounting % 180 === 0 ? [1200, 1600] : [1600, 1200];
  return `${formatNumber(w, { useGrouping: false })} × ${formatNumber(h, { useGrouping: false })}`;
}

/** Slug used in entity ids: lower case, umlauts transliterated like Home Assistant does. */
export function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, "a")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/* ------------------------------------------------------------------ automation examples */

export interface AutomationExample {
  id: "temporary" | "random" | "event";
  yaml: string;
}

/** YAML prefilled with the user's own frame and album. */
export function automationExamples(frame: FrameEntry | undefined, album: Album | undefined, imageId: string | undefined): AutomationExample[] {
  const entity = `image.${slug(frame?.info.name ?? "frame")}`;
  const deviceId = frame?.info.device_id ?? "AA0000000001";
  return [
    {
      id: "temporary",
      yaml: ["action: artframe_studio.show_temporarily", "target:", `  entity_id: ${entity}`, "data:", `  image: ${imageId ?? "<image id>"}`, '  duration: "00:30:00"'].join("\n"),
    },
    {
      id: "random",
      yaml: ["action: artframe_studio.show_random", "target:", `  entity_id: ${entity}`, "data:", `  album: ${album?.id ?? "<album id>"}`].join("\n"),
    },
    {
      id: "event",
      yaml: ["triggers:", "  - trigger: event", "    event_type: artframe_studio_image_shown", "    event_data:", `      device_id: ${deviceId}`].join("\n"),
    },
  ];
}

/** The library image a frame shows now: its newest delivery that reached the screen (newest first list). */
export function shownImageId(deliveries: readonly DeliveryEntry[], deviceId: string): string | null {
  return deliveries.find((d) => d.device_id === deviceId && d.phase === "shown")?.image_id ?? null;
}
