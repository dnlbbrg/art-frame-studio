import { html, nothing, type TemplateResult } from "lit";
import type { FrameSleep, Place, Rotation, SleepHold, SleepPlan } from "../../api/contract";
import "../../components/af-button";
import "../../components/af-icon";
import { dateLocale, listFormat, t } from "../../i18n";
import { clockText } from "./logic";
import type { WindowDraft } from "./sleep-draft";
import { gapBefore, neverWarning, planSentence, type Names } from "./sleep-logic";
import { clockOf, fieldTime } from "./sleep-time";
import "./strings";

export interface ResultInput {
  /** The plan as typed. */
  plan: SleepPlan;
  /** Every plan in the store. */
  plans: SleepPlan[];
  frameIds: string[];
  /** The figures with the plan stored, null while unknown. */
  previewFrames: FrameSleep[] | null;
  /** The changes the plan alone skips, null while unknown. */
  share: number | null;
  rotations: Rotation[];
  places: Place[];
  names: Names;
  setWindow(i: number, change: Partial<WindowDraft>): void;
}

export const clock = (minutes: number): string => clockOf(clockText(minutes));

/** The result under the form: the plan as a sentence and either its own share, the warning or the short gap. */
export function renderResult({ plan, plans, frameIds, previewFrames, share, rotations, places, names, setWindow }: ResultInput): TemplateResult {
  const all = plans.some((p) => p.id === plan.id) ? plans.map((p) => (p.id === plan.id ? plan : p)) : [...plans, plan];
  const hypothetical = { plans: all, holds: [] as SleepHold[], frames: previewFrames ?? [] };
  const warn = neverWarning(hypothetical, rotations, places);
  const mine = warn?.planId === plan.id ? warn : null;
  const rotation = mine ? rotations.find((r) => r.id === mine.rotationId) : undefined;
  const gaps = plan.windows.flatMap((_, i) => {
    const gap = gapBefore(plan, i, all, rotations, places, frameIds);
    return gap ? [{ i, gap }] : [];
  });
  const joined = (ids: string[]): string => listFormat(dateLocale(), { style: "long", type: "conjunction" }).format(ids.map((id) => names.frame(id)));
  return html`<div class="result">
    <p class="sentence">${planSentence(plan, names)}</p>
    ${
      mine
        ? html`<div class="warn" role="alert"><af-icon name="alert"></af-icon><span>${t("sched.sleep.edNever", { name: rotation?.name || names.rotation(mine.rotationId) })}</span></div>
            <p>${t("sched.sleep.edNeverHelp")}</p>
            ${
              mine.fix
                ? html`<af-button variant="quiet" size="sm" @click=${() => setWindow(mine.fix!.windowIndex, { end: mine.fix!.end, rawEnd: fieldTime(mine.fix!.end) })}
                    >${t("sched.sleep.edNeverFix", { time: clockOf(mine.fix.end) })}</af-button
                  >`
                : nothing
            }`
        : share === null
          ? nothing
          : html`<p>${share === 0 ? t("sched.sleep.edMarginalNone") : t("sched.sleep.edMarginal", { n: share })}</p>`
    }
    ${gaps.map(
      ({ i, gap }) =>
        html`<p>${t("sched.sleep.gapMany", { from: clock(gap.from), to: clock(gap.to), frames: joined(gap.deviceIds) })} ${t("sched.sleep.gapCost", { n: gap.cost })}</p>
          <af-button variant="quiet" size="sm" @click=${() => setWindow(i, { start: clockText(gap.from), rawStart: fieldTime(clockText(gap.from)) })}
            >${t("sched.sleep.gapFix", { time: clock(gap.from) })}</af-button
          >`,
    )}
  </div>`;
}
