/** Wire types of the fitting slideshow: what is known about the pictures, the household's own days and the look ahead. Split from contract.ts (re-exported there). */
import type { RotationDraft } from "./contract-rotation";

export type Season = "spring" | "summer" | "autumn" | "winter";
export type DayTime = "morning" | "day" | "evening" | "night";
export type Occasion = "christmas" | "new_year" | "valentine" | "easter" | "halloween" | "birthday" | "wedding";

/** A yearly day of the household; every fitting slideshow shows only its album on that day. */
export interface OwnDay {
  id: string;
  name: string;
  month: number;
  day: number;
  /** The year it began, for "Hochzeitstag, 12 Jahre"; null counts nothing. */
  year: number | null;
  album_id: string;
}

/** Why a picture was picked: `value` is the own day's name or the word of the season, time or occasion. */
export interface FitReason {
  kind: "own_day" | "years_ago" | "occasion" | "season" | "time" | "any";
  value: string;
  years: number | null;
}

export interface InsightsState {
  /** The AI Task entity that looks at the pictures; null for readers and while nobody looks. */
  entity_id: string | null;
  entity_name: string | null;
  state: "off" | "reading" | "done" | "paused" | "limit";
  /** ISO time the reader goes on, for `paused` and `limit`. */
  resumes_at: string | null;
  /** Pictures of the enabled fitting slideshows: how many there are, were read and could not be read. */
  total: number;
  read: number;
  failed: number;
  days: OwnDay[];
  /** AI Task entities that can look at a picture (empty for readers). */
  candidates: { entity_id: string; name: string }[];
}

export interface FittingPreview {
  moment: { season: Season; time: DayTime; occasions: Occasion[]; own_days: OwnDay[] };
  /** Pictures of the source, how many of them fit and how many were read. */
  total: number;
  fitting: number;
  read: number;
  /** At most six, best first. */
  picks: { image_id: string; reason: FitReason }[];
}

export interface InsightsCommands {
  "artframe_studio/insights/get": { req: Record<string, never>; res: InsightsState };
  /** Who looks at the pictures (admin); null stops it at once. */
  "artframe_studio/insights/configure": { req: { entity_id: string | null }; res: InsightsState };
  /** Replaces the household's days (admin). */
  "artframe_studio/insights/set_days": { req: { days: OwnDay[] }; res: InsightsState };
  /** What a draft would show at `at` (a local ISO time, now without it); stores nothing (admin). */
  "artframe_studio/rotation/preview_fitting": { req: { rotation: RotationDraft; device_id?: string; at?: string }; res: FittingPreview };
}
export const INSIGHTS_COMMANDS = [
  "artframe_studio/insights/get",
  "artframe_studio/insights/configure",
  "artframe_studio/insights/set_days",
  "artframe_studio/rotation/preview_fitting",
] as const satisfies readonly (keyof InsightsCommands)[];
