/** The record the frame's shows editor works on: an empty one, a stored one as the draft holds it, and what of it can still be saved. */
import type { Rotation } from "../../api/contract";
import { normalizeRotation } from "./shows-logic";

/** What this editor works on: the draft fields, in the shape the backend stores. */
export type Draft = Omit<Rotation, "id"> & { id?: string };

export function blank(): Draft {
  return {
    target_type: "frame",
    target_id: "",
    album_id: "",
    album_ids: [],
    source: "albums",
    mode: "rotate",
    replaces_place: true,
    interval_minutes: 180,
    rules: [],
    outside: "hold",
    order: "shuffle",
    enabled: true,
  };
}

/** The stored record `id` is this frame's own setting: not deleted and not aimed somewhere else meanwhile. */
export function aimedAt(rotations: readonly Rotation[], id: string | undefined, deviceId: string): boolean {
  return rotations.some((r) => r.id === id && r.target_type === "frame" && r.target_id === deviceId);
}

/** It is still stored but aims somewhere else now: a save must not pull it back. */
export function movedAway(rotations: readonly Rotation[], id: string | undefined, deviceId: string): boolean {
  return rotations.some((r) => r.id === id) && !aimedAt(rotations, id, deviceId);
}

/** A stored record as this frame's own setting. */
export function ownDraft(record: Draft, deviceId: string): Draft {
  const draft = structuredClone({ ...record, id: undefined }) as Draft;
  return { ...draft, ...normalizeRotation(draft), target_type: "frame", target_id: deviceId, replaces_place: true, enabled: true } as Draft;
}
