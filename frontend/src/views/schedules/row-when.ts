/**
 * What a slideshow waits for and when it goes on, in the words of the Diashows list: the right column of a row and the
 * state line of the frame page both ask here, so the two never say different things. No DOM in here.
 */
import type { Rotation, RotationCondition, RotationStatus } from "../../api/contract";
import type { Store } from "../../data/store";
import { t } from "../../i18n";
import { entityParts, type ConditionNames } from "./conditions-logic";
import { whenPhrase } from "./describe";
import { targetFrameIds } from "./logic";
import { awayHold, reaches, returnDate, sleepMode } from "./sleep-logic";
import { nextChangeFor } from "./sleep-next";
import "../frames/shows-strings";
import "./rules-strings";
import "./sleep-strings";
import "./strings";

/** What the words need: the store, the clock and the names behind the conditions. */
export interface WhenContext {
  store: Store;
  now: Date;
  names: ConditionNames;
}

/** Why the slideshow does not change the picture now, or "next" when it does and the next change is known. */
export type WhenKind = "static" | "off" | "ended" | "never" | "spent" | "away" | "hold" | "nobody" | "broken" | "waits" | "next" | "none";

const paused = (kind: WhenKind, text: string): { text: string; cls: string; kind: WhenKind } => ({ text, cls: "paused", kind });

/** "Wartet, bis jemand heimkommt", "Wartet, bis Gästemodus an ist": what the first condition that does not hold waits for. */
function waitText(c: RotationCondition | undefined, names: ConditionNames): string {
  if (c?.kind === "presence") return t(c.state === "away" ? "row.waitAway" : "row.waitHome");
  return c ? t("row.waitEntity", entityParts(c, names)) : "";
}

/** The conditions whose entity Home Assistant has lost, by the stored condition. */
export function brokenConditions(status: RotationStatus | undefined, r: Pick<Rotation, "conditions">): RotationCondition[] {
  return (r.conditions ?? []).filter((_c, index) => status?.conditions.some((s) => s.index === index && s.broken));
}

/**
 * The right column of a row, never blank, first match wins: "Aus" (no slideshow), paused, over, "Nie" for a slideshow the sleep plans leave no
 * minute, a used up budget (until midnight), away, an open hold, nobody home, a missing condition, a condition that does
 * not hold yet, the next change, else that none is planned (no picture to show, fewer than two on the frame). A used-up
 * budget pauses every active slideshow until midnight. `onlyFrame` asks for one frame of a wall (the frame page), else
 * for every frame the slideshow reaches (the list).
 */
export function rowWhen(ctx: WhenContext, r: Rotation, onlyFrame?: string): { text: string; cls: string; kind: WhenKind } {
  const s = ctx.store;
  const { now } = ctx;
  // a slideshow that is off never runs, whatever its switch says
  if (r.mode === "static") return paused("static", t("shows.mode.static"));
  if (!r.enabled) return paused("off", t("sched.row.off"));
  if (r.ended) return paused("ended", t("row.ended"));
  const sleep = s.state.sleep;
  const ids = onlyFrame ? [onlyFrame] : targetFrameIds(r, s.state.places, s.state.rotations);
  if (sleep.frames.some((f) => f.dead_rotation_ids.includes(r.id) && (!onlyFrame || f.device_id === onlyFrame))) return paused("never", t("sched.sleep.never"));
  if (s.budgetExhausted()) return { text: t("sched.row.spent"), cls: "spent", kind: "spent" };
  const away = awayHold(sleep, now);
  if (sleepMode(sleep, now) === "away" && away && ids.some((id) => reaches(away, id, s.state.places))) {
    return paused("away", t("sched.sleep.planFrom", { time: returnDate(away) }));
  }
  if (sleep.holds.some((h) => h.source !== "away" && (h.until === null || Date.parse(h.until) > now.getTime()) && ids.some((id) => reaches(h, id, s.state.places)))) {
    return paused("hold", t("sched.sleep.afterWake"));
  }
  if (ids.length > 0 && ids.every((id) => sleep.frames.find((f) => f.device_id === id)?.reasons.includes("nobody_home"))) return paused("nobody", t("nobody.until"));
  const status = s.state.rotationStatus[r.id];
  if (brokenConditions(status, r).length > 0) return { text: t("row.broken"), cls: "broken", kind: "broken" };
  const waiting = status?.conditions.find((c) => !c.holds);
  if (waiting) return paused("waits", waitText(r.conditions?.[waiting.index], ctx.names));
  const next = ids
    .map((id) => nextChangeFor(r, id, now, s.state))
    .filter((n) => n !== null)
    .sort((a, b) => a.at.getTime() - b.at.getTime())[0];
  return next ? { text: t("row.next", { when: whenPhrase(next.at, now) }), cls: "", kind: "next" } : paused("none", t("row.none"));
}
