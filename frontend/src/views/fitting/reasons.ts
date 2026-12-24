/** Why a picture was picked, in words: below a picture of the look ahead and as a sentence on the frame page. No DOM in here. */
import type { FitReason, FrameEntry } from "../../api/contract";
import { t } from "../../i18n";
import "./fitting-strings";

/** The word of a season, time or occasion; the weeks before Christmas Eve are Advent. `isoDay` is the day the picture runs. */
function wordOf(reason: FitReason, isoDay: string): string {
  return reason.value === "christmas" && isoDay.slice(5) < "12-24" ? "advent" : reason.value;
}

function ownDay(reason: FitReason): string {
  if (!reason.years) return reason.value;
  return t(reason.years === 1 ? "fit.why.ownDay.one" : "fit.why.ownDay", { name: reason.value, years: reason.years });
}

/** The caption of a picture of the look ahead, "" when nothing speaks for it (it may even speak against it); `today` false when it looks at another day. */
export function reasonWords(reason: FitReason, isoDay: string, today: boolean): string {
  switch (reason.kind) {
    case "own_day":
      return ownDay(reason);
    case "years_ago":
      return t(`fit.why.yearsAgo.${today ? "now" : "then"}${reason.years === 1 ? ".one" : ""}`, { years: reason.years ?? 0 });
    case "any":
      return "";
    default:
      return t(`fit.word.${wordOf(reason, isoDay)}`);
  }
}

/** The sentence on the frame page, "" when there is nothing to tell: another picture hangs there, or it was picked without a reason. */
export function shownReason(entry: Pick<FrameEntry, "shown_reason" | "current_image_id">, isoDay: string): string {
  const shown = entry.shown_reason;
  if (!shown || shown.image_id !== entry.current_image_id) return "";
  const { reason } = shown;
  switch (reason.kind) {
    case "own_day":
      return t("fit.shown.ownDay", { day: ownDay(reason) });
    case "years_ago":
      return t(reason.years === 1 ? "fit.shown.yearsAgo.one" : "fit.shown.yearsAgo", { years: reason.years ?? 0 });
    case "any":
      return "";
    default:
      return t(`fit.shown.${wordOf(reason, isoDay)}`);
  }
}
