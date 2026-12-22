/** The store's actions on the fitting slideshow (who looks at the pictures, the household's days, the look ahead), split from store.ts. */
import type { InsightsState, OwnDay, RotationDraft } from "../api/contract";
import type { SleepHost } from "./store-sleep";

/** An older backend sends nothing: nobody looks at the pictures and there are no days. */
export const NO_INSIGHTS: InsightsState = { entity_id: null, entity_name: null, state: "off", resumes_at: null, total: 0, read: 0, failed: 0, days: [], candidates: [] };

export function insightsActions(host: SleepHost) {
  const put = (insights: InsightsState): InsightsState => {
    host.set({ insights });
    return insights;
  };
  return {
    /** Who looks at the pictures (admin); null stops it at once. */
    configureInsights: async (entityId: string | null) => put(await host.api().call("artframe_studio/insights/configure", { entity_id: entityId })),
    /** The whole list of the household's days (admin). */
    setOwnDays: async (days: OwnDay[]) => put(await host.api().call("artframe_studio/insights/set_days", { days })),
    /** What a draft would show, now or at a local ISO time (admin); nothing is stored. */
    previewFitting: (rotation: RotationDraft, deviceId: string, at: string) =>
      host.api().call("artframe_studio/rotation/preview_fitting", { rotation, ...(deviceId ? { device_id: deviceId } : {}), ...(at ? { at } : {}) }),
  };
}
