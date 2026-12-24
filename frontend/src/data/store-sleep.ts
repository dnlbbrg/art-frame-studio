/** The store's actions on sleep plans, split from store.ts (`Store.actions` spreads them in). */
import type { CommandMap, SleepState } from "../api/contract";
import type { WallHost } from "./store-walls";

/** What the sleep plan actions need from the store: its transport, its state and the way to change it. */
export type SleepHost = Pick<WallHost, "api" | "state" | "set">;

export const EMPTY_SLEEP: SleepState = { plans: [], holds: [], frames: [] };

export function sleepPlanActions(host: SleepHost) {
  let reads = 0;
  return {
    /**
     * Read every frame's next change again. Sleep and conditions move it, but the backend sends no frame for them until
     * the next poll (up to 30 minutes), and only it knows when a frame last changed. The bootstrap costs no SwitchBot request.
     */
    rereadNextChanges: async (): Promise<void> => {
      if (host.state().status !== "ready") return; // the bootstrap under way brings it
      const read = ++reads;
      const asked = host.state().frames;
      const answer = await host
        .api()
        .call("artframe_studio/bootstrap", {})
        .catch(() => null); // the link is down or the integration reloads: both load everything again
      if (!answer?.configured || read !== reads) return; // a later event asked again
      const planned = new Map(answer.frames.map((f) => [f.info.device_id, f.next_change]));
      // a frame that was sent meanwhile is as new as the answer
      host.set({ frames: host.state().frames.map((f) => (asked.includes(f) && planned.has(f.info.device_id) ? { ...f, next_change: planned.get(f.info.device_id)! } : f)) });
    },
    /** Create or replace a sleep plan (admin); the answer names the rotations the plans leave no minute to run. */
    upsertSleepPlan: async (plan: CommandMap["artframe_studio/sleep/plan_upsert"]["req"]["plan"]) => {
      const saved = await host.api().call("artframe_studio/sleep/plan_upsert", { plan });
      const sleep = host.state().sleep;
      host.set({ sleep: { ...sleep, plans: sleep.plans.some((p) => p.id === saved.plan.id) ? sleep.plans.map((p) => (p.id === saved.plan.id ? saved.plan : p)) : [...sleep.plans, saved.plan] } });
      return saved;
    },
    /** The sleep figures as if the plan were stored (admin); nothing is stored. */
    previewSleepPlan: (plan: CommandMap["artframe_studio/sleep/plan_preview"]["req"]["plan"]) => host.api().call("artframe_studio/sleep/plan_preview", { plan }),
    deleteSleepPlan: async (planId: string) => {
      await host.api().call("artframe_studio/sleep/plan_delete", { plan_id: planId });
      const sleep = host.state().sleep;
      host.set({ sleep: { ...sleep, plans: sleep.plans.filter((p) => p.id !== planId) } });
    },
    setSleepPlanEnabled: async (planId: string, enabled: boolean) => {
      await host.api().call("artframe_studio/sleep/plan_enable", { plan_id: planId, enabled });
      const sleep = host.state().sleep;
      host.set({ sleep: { ...sleep, plans: sleep.plans.map((p) => (p.id === planId ? { ...p, enabled } : p)) } });
    },
    /** The whole home away until `until` (an ISO time), or null to end it; the live event brings the new figures. */
    setAway: (until: string | null) => host.api().call("artframe_studio/sleep/away", { until }),
    /** End every hold that reaches the frame or place, the whole home with neither; plans stay. */
    wake: (target: { device_id?: string; place_id?: string } = {}) => host.api().call("artframe_studio/sleep/wake", target),
    /** The entity ids Home Assistant registered for the sleep switches and sensors. */
    sleepEntityIds: () => host.api().call("artframe_studio/sleep/entity_ids", {}),
  };
}
