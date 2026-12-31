/** The store's actions on a slideshow's change, time rules and conditions, split from store.ts (`Store.actions` spreads them in). */
import type { CommandMap, ConditionCandidates, Outside, RotationDraft, RotationSource, TimeRule } from "../api/contract";
import { currentLanguage, dateFormat } from "../i18n";
import type { SleepHost } from "./store-sleep";

/** Home Assistant's local date ("YYYY-MM-DD") at an instant; `timeZone` is the bootstrap's, undefined reads the browser's. */
export function haToday(timeZone: string | undefined, nowMs: number): string {
  return dateFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(nowMs);
}

export function rulesActions(host: SleepHost) {
  // the entities Home Assistant names change rarely: one answer per include list, fetched again only on demand
  const candidates = new Map<string, ConditionCandidates>();
  return {
    /** "Change now": one picture at once on every frame of the slideshow; what changed arrives as live events. */
    changeNow: async (rotationId: string) => (await host.api().call("artframe_studio/rotation/change_now", { rotation_id: rotationId })).frames,
    /** What a draft costs in requests and battery (nothing is stored). */
    previewRotationUsage: (rotation: RotationDraft) => host.api().call("artframe_studio/rotation/preview_usage", { rotation }),
    /** What the rule editor shows for a draft: the next times, each rule's facts and a month grid (nothing is stored). */
    previewRules: (rules: TimeRule[], source: RotationSource, month: string, count?: number, outside?: Outside) =>
      host.api().call("artframe_studio/rotation/preview_rules", { rules, source, month, ...(count === undefined ? {} : { count }), ...(outside === undefined ? {} : { outside }) }),
    /** The people and switches a condition can name; `include` adds entities of other domains (the light a rotation already names). */
    conditionCandidates: async (include: string[] = [], refresh = false): Promise<ConditionCandidates> => {
      const key = [...include].sort().join(",");
      const known = candidates.get(key);
      if (known && !refresh) return known;
      const fresh = await host.api().call("artframe_studio/conditions/candidates", { language: currentLanguage(), ...(include.length > 0 ? { include } : {}) });
      candidates.set(key, fresh);
      return fresh;
    },
    /** Change who counts for "nobody home" (admin): only the lists given are sent, each replaces the stored one. */
    setNobodyHome: async (patch: CommandMap["artframe_studio/sleep/nobody_home"]["req"]) => {
      const nobody = await host.api().call("artframe_studio/sleep/nobody_home", patch);
      host.set({ sleep: { ...host.state().sleep, nobody_home: nobody } });
      return nobody;
    },
  };
}
