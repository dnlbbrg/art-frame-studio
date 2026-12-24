import type { FrameEntry } from "../../api/contract";

/** The device ids in the order already on screen; a frame found since is added where it stands in the house. */
export function keepOrder(order: string[], frames: readonly FrameEntry[]): string[] {
  const known = new Set(order);
  const added = frames.map((f) => f.info.device_id).filter((id) => !known.has(id));
  return added.length ? [...order, ...added] : order;
}

export function inOrder(frames: readonly FrameEntry[], order: readonly string[]): FrameEntry[] {
  return [...frames].sort((a, b) => order.indexOf(a.info.device_id) - order.indexOf(b.info.device_id));
}
