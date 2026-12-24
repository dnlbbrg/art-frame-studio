/** Stores the suggestion the schedules page shows and says what it created. */
import type { Store } from "../../data/store";
import { t } from "../../i18n";
import { joinNames } from "./describe";
import { suggestedPlan, suggestedRotation } from "./suggestion-logic";
import "./strings";

function createdText(slideshows: number, withNight: boolean): string {
  if (slideshows === 0) return t("sched.toast.adoptedOnlyNight");
  return t(withNight ? "sched.toast.adoptedNight" : "sched.toast.adopted", { n: slideshows });
}

/**
 * Stores one schedule per frame, then the night. Every frame is tried; the night waits until a schedule stands, so a
 * full failure leaves the suggestion on the page. What failed is named, with a retry of just that.
 */
export async function adoptParts(store: Store, albumId: string, deviceIds: string[], withNight: boolean): Promise<void> {
  const failed: string[] = [];
  for (const id of deviceIds) {
    try {
      await store.actions.upsertRotation(suggestedRotation(albumId, id));
    } catch {
      failed.push(id);
    }
  }
  const noneSaved = deviceIds.length > 0 && failed.length === deviceIds.length;
  let nightFailed = withNight && noneSaved;
  if (withNight && !noneSaved) {
    try {
      await store.actions.upsertSleepPlan(suggestedPlan());
    } catch {
      nightFailed = true;
    }
  }
  if (failed.length === 0 && !nightFailed) {
    store.toast(createdText(deviceIds.length, withNight), { tone: "green" });
    return;
  }
  const text = noneSaved
    ? t("sched.toast.adoptFailed")
    : [failed.length ? t("sched.toast.adoptFrames", { frames: joinNames(failed.map((id) => store.frameName(id))) }) : "", nightFailed ? t("sched.toast.adoptNight") : ""].filter(Boolean).join(" ");
  store.toast(text, { tone: "red", action: { label: t("action.retry"), run: () => void adoptParts(store, albumId, failed, nightFailed) } });
}
