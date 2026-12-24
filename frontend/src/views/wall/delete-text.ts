/** What stands beside a held delete on the wall: the schedules and sleep times that go with a wall, the walls that lose their own photo. */
import type { BackgroundEntry, Place, Rotation, SleepPlan } from "../../api/contract";
import { dateLocale, listFormat, localName, t } from "../../i18n";
import "./strings";

/** The wall the server moves places to when their own photo is deleted (places.DEFAULT_BACKGROUND). */
export const FALLBACK_BACKGROUND = "wand-sideboard";

interface Walls {
  places: readonly Place[];
  backgrounds: readonly BackgroundEntry[];
}

/** The slideshows and sleep times aimed at the wall: the server deletes them together with it. */
function placeTargets(rotations: readonly Rotation[], plans: readonly SleepPlan[], placeId: string): { shows: number; sleeps: number } {
  const aims = (x: { target_type: string; target_id: string | null }): boolean => x.target_type === "place" && x.target_id === placeId;
  return { shows: rotations.filter(aims).length, sleeps: plans.filter(aims).length };
}

export function deleteText(rotations: readonly Rotation[], plans: readonly SleepPlan[], placeId: string): string {
  const { shows, sleeps } = placeTargets(rotations, plans, placeId);
  if (!shows && !sleeps) return t("wall.deleteText");
  const a = shows ? t("wall.deleteShows", { n: shows }) : t("wall.deleteSleeps", { n: sleeps });
  const what = shows && sleeps ? t("wall.deleteBoth", { a, b: t("wall.deleteSleeps", { n: sleeps }) }) : a;
  return t("wall.deleteTextWith", { what });
}

/** Place names as one phrase ("Flur und Bad"). */
export function nameList(names: string[]): string {
  return listFormat(dateLocale(), { type: "conjunction" }).format(names);
}

/** The places on a photo, by name. */
export function placesOn({ places }: Walls, id: string): string[] {
  return places.filter((p) => p.background_id === id).map((p) => p.name);
}

export function fallbackName({ backgrounds }: Walls): string {
  const fallback = backgrounds.find((b) => b.id === FALLBACK_BACKGROUND);
  return fallback ? localName(fallback.name) : "";
}

/** What deleting an own photo does to the walls that show it. */
export function photoDeleteText(walls: Walls, id: string): string {
  const names = placesOn(walls, id);
  if (names.length === 0) return t("wall.photo.deleteUnused");
  return t(names.length === 1 ? "wall.photo.deleteUsedOne" : "wall.photo.deleteUsedMany", { places: nameList(names), fallback: fallbackName(walls) });
}
