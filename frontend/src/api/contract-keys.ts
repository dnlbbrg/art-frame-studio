/** The wire types' keys as runtime lists, split from contract.ts. */
import type { Bootstrap, DeliveryEntry, FrameEntry, ImageEntry } from "./contract";

/* ---------------------------------------------------------------- runtime key lists */
/* Used by tests to keep the mock fixtures honest: every key of the wire type, no more, no fewer. */

type AllKeys<T, K extends readonly (keyof T)[]> = [Exclude<keyof T, K[number]>] extends [never] ? true : never;

export const FRAME_ENTRY_KEYS = [
  "info",
  "status",
  "current_url",
  "avg_color",
  "current_title",
  "current_image_id",
  "confirm_stats",
  "next_change",
  "temporary",
  "schedule_paused",
  "poll_interval_s",
  "reported_may_lag",
  "shown_reason",
  "kept",
] as const satisfies readonly (keyof FrameEntry)[];
export const IMAGE_ENTRY_KEYS = [
  "id",
  "sha256",
  "title",
  "description",
  "albums",
  "tags",
  "source",
  "protected",
  "width",
  "height",
  "focal",
  "adjustments",
  "created_at",
  "trashed_at",
  "origins",
  "credit",
  "thumb_url",
  "image_url",
  "avg_color",
  "edge_light",
] as const satisfies readonly (keyof ImageEntry)[];
export const DELIVERY_KEYS = [
  "image_title",
  "image_thumb_url",
  "image_avg_color",
  "id",
  "device_id",
  "image_id",
  "variant_key",
  "priority",
  "phase",
  "created_at",
  "updated_at",
  "source",
  "fit",
  "temporary_seconds",
  "error",
  "timings",
  "wait_until",
  "work_started_at",
] as const satisfies readonly (keyof DeliveryEntry)[];
export const BOOTSTRAP_KEYS = [
  "configured",
  "entry_id",
  "is_admin",
  "app_auth_failed",
  "app_connection",
  "frames",
  "places",
  "albums",
  "backgrounds",
  "rotations",
  "deliveries",
  "usage",
  "frame_sync",
  "home",
  "system",
  "sleep",
  "time_zone",
  "rotation_status",
  "insights",
] as const satisfies readonly (keyof Bootstrap)[];

// Compile-time exhaustiveness: adding a field to a wire type without listing it above fails the type check.
export const KEYS_ARE_EXHAUSTIVE: [
  AllKeys<FrameEntry, typeof FRAME_ENTRY_KEYS>,
  AllKeys<ImageEntry, typeof IMAGE_ENTRY_KEYS>,
  AllKeys<DeliveryEntry, typeof DELIVERY_KEYS>,
  AllKeys<Bootstrap, typeof BOOTSTRAP_KEYS>,
] = [true, true, true, true];
