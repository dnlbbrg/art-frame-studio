/** Pure helpers of the mock transport, split from mock.ts. */
import type { FrameEntry, ImageEntry, Place, Rotation, SleepEntityIds, SleepState } from "../api/contract";
import { isRunning, plannedChanges, targetFrameIds, WEEK } from "../views/schedules/logic";
import { planSpansOn, reaches, rotationRuns } from "../views/schedules/sleep-logic";

/**
 * Like the backend after a rotation or plan change: the week's planned, skipped and never-running figures follow the
 * schedules and plans. Holds, asleep state and battery stay as the fixture set them.
 * shortcut: counts each schedule's changes on its own and ignores daylight saving, upgrade when a lab state needs
 * the backend's exact figures for shared frames.
 */
export function refigureSleep(sleep: SleepState, rotations: Rotation[], places: Place[]): SleepState {
  const live = rotations.filter(isRunning);
  return {
    ...sleep,
    frames: sleep.frames.map((f) => {
      const id = f.device_id;
      const mine = live.filter((r) => targetFrameIds(r, places, rotations).includes(id));
      let without = 0;
      let kept = 0;
      for (const r of mine) {
        for (const d of WEEK) {
          without += plannedChanges(r, d).length;
          kept += plannedChanges(r, d, planSpansOn(sleep.plans, id, places, d)).length;
        }
      }
      return {
        ...f,
        plan_ids: sleep.plans.filter((p) => p.enabled && reaches(p, id, places)).map((p) => p.id),
        planned_7d_without_sleep: without,
        planned_7d: kept,
        skipped_7d: without - kept,
        dead_rotation_ids: mine.filter((r) => !rotationRuns(r, id, sleep.plans, places)).map((r) => r.id),
      };
    }),
  };
}

export function imageEntryFromFile(file: File, index: number, createdAt: string): ImageEntry {
  return {
    id: `img-up-${index}-${Math.random().toString(36).slice(2, 8)}`,
    sha256: "0".repeat(64),
    title: file.name.replace(/\.[^.]+$/, "") || null,
    description: null,
    albums: [],
    tags: [],
    source: "upload",
    protected: false,
    width: 3024,
    height: 4032,
    focal: [0.5, 0.5],
    adjustments: {},
    created_at: createdAt,
    trashed_at: null,
    origins: [],
    thumb_url: "",
    image_url: "",
    avg_color: "#8a8a8a",
    edge_light: false,
  };
}

/** A server in English: Home Assistant names the ids in its own language, the registry is what the panel reads. */
export function sleepEntityIds(sleep: SleepState, frames: FrameEntry[]): SleepEntityIds {
  return {
    home: "switch.art_frame_studio_sleep_mode",
    plans: Object.fromEntries(sleep.plans.map((p) => [p.id, `switch.art_frame_studio_sleep_time_${p.id.replace(/\W+/g, "_")}`])),
    frames: Object.fromEntries(
      frames.map((f) => {
        const base = f.info.device_id.toLowerCase();
        return [f.info.device_id, { sleep: `switch.${base}_sleep_mode`, asleep: `binary_sensor.${base}_asleep` }];
      }),
    ),
  };
}
