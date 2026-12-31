/** A frame has one slideshow of its own: when a saved draft becomes it, what saving then replaces, and how a copy of it begins. */
import type { Album, Rotation } from "../../api/contract";
import { withoutDeleted } from "../../data/rotation-albums";

type Draft = Omit<Rotation, "id">;
type Target = Pick<Rotation, "target_type" | "target_id">;

const sameTarget = (a: Target, b: Target): boolean => a.target_type === b.target_type && a.target_id === b.target_id;

/** Saved for one frame a slideshow decides alone there: a new one, one that moves to the frame, or one that did before (an old one that stays keeps running beside others). */
export function decidesAlone(draft: Target & Partial<Pick<Rotation, "replaces_place">>, stored: Rotation | null): boolean {
  return draft.target_type === "frame" && (!stored || !!draft.replaces_place || !sameTarget(draft, stored));
}

/** What the editor sends for a draft: without an empty name, and with the id of the slideshow it changes. */
export function toSave({ name, ...rest }: Draft, stored: Rotation | null): Draft & { id?: string } {
  return { ...rest, replaces_place: decidesAlone(rest, stored), ...(name?.trim() ? { name: name.trim() } : {}), ...(stored ? { id: stored.id } : {}) };
}

/** The slideshows that saving the draft removes: the backend keeps one own slideshow per frame. */
export function replacedBy(draft: Target & Partial<Pick<Rotation, "replaces_place">>, rotations: readonly Rotation[], stored: Rotation | null): Rotation[] {
  return decidesAlone(draft, stored) ? rotations.filter((r) => r.id !== stored?.id && sameTarget(r, draft)) : [];
}

/** A stored slideshow as the draft that edits it. */
export const stored = (r: Rotation): Draft => structuredClone({ ...r, id: undefined } as Draft);

/** A copy without the albums deleted since (the backend refuses an unknown one). */
export function copyOf({ id: _id, ...copy }: Rotation, albums: readonly Album[]): Draft {
  return withoutDeleted(copy, albums) as Draft;
}

/** The frame's own slideshow as a new one: on the same frame it would replace the original, so its target is still to be chosen. */
export const copyForAnother = (r: Rotation, albums: readonly Album[]): Draft => ({ ...copyOf(r, albums), target_type: "frame", target_id: "" });

/** An address is the open editor's own: the same slideshow, and for a new one the same original to copy. */
export function sameEditor(href: string, path: string, copied: string | undefined): boolean {
  const [at, query] = href.split(/[?#]/);
  return at === path && (new URLSearchParams(query).get("copy") ?? undefined) === copied;
}

export const isOwn = (r: Rotation): boolean => r.target_type === "frame" && r.replaces_place;

/** The copy an address asks for, taken once: the open editor keeps it when the original changes, goes or is replaced by it. */
export class CopyKeeper {
  private of: string | undefined;
  private kept: { of: string; draft: Draft } | null = null;

  at(of: string | undefined, rotations: readonly Rotation[], albums: readonly Album[]): { of: string; draft: Draft } | null {
    if (of === this.of) return this.kept;
    const source = rotations.find((r) => r.id === of);
    this.of = of;
    this.kept = source ? { of: source.id, draft: copyForAnother(source, albums) } : null;
    return this.kept;
  }
}
