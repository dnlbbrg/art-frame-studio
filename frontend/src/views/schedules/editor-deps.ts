/** What the slideshow editor takes from the page: the calls it makes, the clock and what Home Assistant knows about the draft's surroundings. */
import type { Album, ConditionCandidates, ImageEntry, Outside, Place, Rotation, RotationPreview, RotationSource, RotationStatus, RulesPreview, SleepState, TimeRule } from "../../api/contract";
import type { Store } from "../../data/store";
import { t } from "../../i18n";
import { planName, planNameIsPlural, reaches, type Names } from "./sleep-logic";
import { listWords } from "./rules-logic";
import { slideshowTitle } from "./editor-source";

/** The cost of a draft as `rotation/preview_usage` answers it; the battery and the per interval figures are there only when the frame has a forecast. */
export type Preview = Pick<RotationPreview, "projected" | "share"> & Partial<Pick<RotationPreview, "battery" | "per_interval" | "upper_bound" | "peak_day" | "limit" | "calls_per_change">>;

type Draft = Omit<Rotation, "id"> & { id?: string };

export interface EditorDeps {
  preview: (rotation: Draft) => Promise<Preview>;
  save: (rotation: Draft) => Promise<Rotation>;
  cover: (album: Album) => ImageEntry | undefined;
  /** Images in the whole library, or null while unknown (the one step default of a household without albums). */
  libraryTotal?: () => number | null;
  /** Create the album "Alle Bilder" from every library image. */
  albumFromAll?: () => Promise<Album>;
  /** The next times, facts and month grid of a draft's rules (nothing is stored); without it the editor shows no preview. */
  previewRules?: (rules: TimeRule[], source: RotationSource, month: string, count?: number, outside?: Outside) => Promise<RulesPreview>;
  /** The people and switches a condition can name; `refresh` asks Home Assistant again. */
  candidates?: (include: string[], refresh?: boolean) => Promise<ConditionCandidates>;
  /** The panel's clock (a fixed time in tests). */
  now?: () => number;
  /** Home Assistant's time zone, undefined reads the browser's. */
  timeZone?: string;
  /** Which conditions of the stored slideshow hold or are broken. */
  status?: RotationStatus;
  /** The sleep plans, holds and nobody home frames: the editor says when they come before its times. */
  sleep?: SleepState;
  names?: Names;
}

/** The page's part of the deps: everything but the cover and the album from all, which the view owns. */
export function editorServices(s: Store, rotationId: string | null): Omit<EditorDeps, "cover" | "albumFromAll"> {
  const names: Names = {
    frame: (id) => s.frameName(id),
    place: (id) => s.place(id)?.name ?? "",
    rotation: (id) => {
      const r = s.state.rotations.find((x) => x.id === id);
      return r ? slideshowTitle(r, s.state.albums) : "";
    },
  };
  return {
    preview: (r) => s.actions.previewRotationUsage(r),
    save: (r) => s.actions.upsertRotation(r),
    libraryTotal: () => s.library({})?.total ?? null,
    previewRules: (rules, source, month, count, outside) => s.actions.previewRules(rules, source, month, count, outside),
    candidates: (include, refresh) => s.actions.conditionCandidates(include, refresh),
    now: s.now,
    timeZone: s.state.timeZone,
    ...(rotationId && s.state.rotationStatus[rotationId] ? { status: s.state.rotationStatus[rotationId] } : {}),
    sleep: s.state.sleep,
    names,
  };
}

/** "Ruhezeiten gehen vor: Nachtruhe hält Rahmen 1 an.": the sleep plans, the away hold and nobody home that reach a frame of the draft, or "" when none does. */
export function sleepFirstNote(deps: EditorDeps, places: Place[], frameIds: readonly string[], now: number): { text: string; frames: string[] } | null {
  const { sleep, names } = deps;
  if (!sleep || !names || frameIds.length === 0) return null;
  const reach = (target: Parameters<typeof reaches>[0], id: string): boolean => reaches(target, id, places);
  const sources: { name: string; plural?: boolean; frames: string[] }[] = [
    ...sleep.plans.filter((p) => p.enabled).map((p) => ({ name: planName(p, names, places), plural: planNameIsPlural(p, places), frames: frameIds.filter((id) => reach(p, id)) })),
    ...sleep.holds.filter((h) => h.source === "away" && (h.until === null || Date.parse(h.until) > now)).map((h) => ({ name: t("sched.sleep.away"), frames: frameIds.filter((id) => reach(h, id)) })),
    { name: t("nobody.reason"), frames: frameIds.filter((id) => sleep.nobody_home?.device_ids.includes(id)) },
  ].filter((s) => s.frames.length > 0);
  if (sources.length === 0) return null;
  const frames = [...new Set(sources.flatMap((s) => s.frames))].map((id) => names.frame(id));
  const named = [...new Set(sources.map((s) => s.name))];
  // the verb is plural for several names, and for a single name that is one itself ("Alle Rahmen halten")
  const n = named.length > 1 || sources.some((s) => s.plural) ? 2 : 1;
  return { text: t("cond.sleepFirst", { n, names: listWords(named), frames: listWords(frames) }), frames };
}
