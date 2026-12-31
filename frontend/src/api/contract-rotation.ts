/** A rotation (slideshow) and what a draft of it would cost (`rotation/preview_usage`), split from contract.ts (re-exported there). */
import type { RotationCondition } from "./contract-conditions";
import type { Outside, RotationSpan, TimeRule } from "./contract-rules";
import type { BatteryWhatIf } from "./contract-sleep";

export type RotationSource = "albums" | "library" | "frame";
type RotationMode = "rotate" | "static";

export interface Rotation {
  id: string;
  target_type: "frame" | "place";
  target_id: string;
  /** Mirrors album_ids[0] for an albums source, "" for the library or the frame. */
  album_id: string;
  interval_minutes: number;
  /** The slideshow's repeating times; none means it runs always. */
  rules: TimeRule[];
  /** What it does outside its rules; "hold" with no rules. */
  outside: Outside;
  order: "shuffle" | "sequential" | "fitting";
  /** Gone from the wire: the backend turned quiet hours into sleep plans and no longer sends this. Optional until the views drop their reads. */
  quiet_hours?: [string, string] | null;
  enabled: boolean;
  /** Optional own name; the list falls back to the album name. */
  name?: string;
  /** It runs only while all of them hold; optional only for fixtures that predate it, the backend always sends it. */
  conditions?: RotationCondition[];
  source: RotationSource;
  /** The albums in the user's order (in order mode: this order, then each album's order). */
  album_ids: string[];
  /** "static" is stored but never run. */
  mode: RotationMode;
  /** A frame rotation that replaces the rotations of the frame's walls for this frame. */
  replaces_place: boolean;
  /** Read only, from the backend: where the rules put the slideshow in the next 35 local days (empty without rules). */
  spans?: RotationSpan[];
  /** The local date the spans start on (Home Assistant's zone). */
  spans_from?: string;
  /** The next rule start (ISO instant), null when there is none. */
  next_start?: string | null;
  /** Every rule is over. */
  ended?: boolean;
}

/** What a draft sends: the new fields are optional, the backend fills its defaults (a draft without rules, outside or conditions keeps the stored ones); the read only fields stay out. */
export type RotationDraft = Omit<Rotation, "id" | "source" | "album_ids" | "mode" | "replaces_place" | "rules" | "outside" | "spans" | "spans_from" | "next_start" | "ended"> &
  Partial<Pick<Rotation, "id" | "source" | "album_ids" | "mode" | "replaces_place" | "rules" | "outside">>;

/** The cost of one preset interval for a draft (`rotation/preview_usage`). */
export interface IntervalCost {
  minutes: number;
  changes_per_day: Record<string, number>;
  requests_per_day: number;
  projected: number;
  fits: boolean;
  dwell_minutes: Record<string, number>;
}

export interface RotationPreview {
  projected: number;
  base_load: number;
  limit: number;
  share: number;
  battery: Record<string, BatteryWhatIf[]>;
  calls_per_change: number;
  per_interval: IntervalCost[];
  /** The figures count the conditions as always holding: an upper bound. */
  upper_bound?: boolean;
  /** The busiest local day the figures are counted for. */
  peak_day?: string;
}

/** `restore` (an undo) takes a slideshow back whose albums were deleted meanwhile; a plain save without an album is refused. */
export interface RotationSave {
  rotation: RotationDraft;
  restore?: boolean;
}

/** What "Change now" did for one frame the slideshow drives (`rotation/change_now`). */
export interface RotationFrameResult {
  device_id: string;
  sent: boolean;
  /** Why nothing was sent; null when it was. */
  reason: null | "no_picture" | "busy" | "cannot_step" | "failed";
}
