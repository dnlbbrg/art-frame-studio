/** Clock times of the sleep section: what a person types and how the profile's clock writes a stored "HH:MM". */
import { formatMinutes, t, uses12HourClock } from "../../i18n";
import "./strings";

/**
 * "22:30", "22.30", "22,30", "2230", "730", "7" and "10:30 PM" become "HH:MM"; anything else (25, 2460, 13 PM) is null.
 */
export function parseTime(raw: string): string | null {
  const m = /^(\d{1,2})(?:[:.,h]?(\d{2}))?(?:\s*([ap])\.?(?:\s?m\.?)?)?$/i.exec(raw.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3].toLowerCase() === "p" ? 12 : 0);
  }
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** "07:00" as the clock the language writes ("7:00"). */
export function clockOf(text: string): string {
  const [h, m] = text.split(":").map(Number);
  return formatMinutes((h ?? 0) * 60 + (m ?? 0));
}

export const clockMin = formatMinutes;

/** "07:00" as a time field holds it: unchanged on a 24 hour clock, with AM or PM on a 12 hour one. */
export const fieldTime = (text: string): string => (uses12HourClock() ? clockOf(text) : text);

/** The line under the two time fields: how to type a time, or what is wrong, or what a night past midnight means. */
export function timeHelp(invalid: boolean, crossing: boolean): string {
  const time = fieldTime("22:30");
  if (invalid) return t("sched.sleep.invalidTime", { time });
  return crossing ? t("sched.sleep.edCross") : t("sched.sleep.edTimeHelp", { long: time, short: time.replace(":", "") });
}
