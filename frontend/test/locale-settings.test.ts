// @vitest-environment happy-dom
/**
 * The panel follows Home Assistant's locale settings (hass.locale): the region of the language, the number format,
 * the 12 or 24 hour clock and the first day of the week. Each setting reaches the figure, the clock time and the
 * calendar a person reads, never only the words.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { BatteryRuntime } from "../src/api/contract";
import { AfMonth } from "../src/components/af-month";
import "../src/components/af-month";
import "../src/components/af-weekdays";
import { dateLocale, firstWeekday, formatClock, formatHour, formatNumber, setLanguage, t, uses12HourClock } from "../src/i18n";
import { headline } from "../src/views/frames/battery";
import { addedLine } from "../src/views/frames/tray-logic";
import { dateWords } from "../src/views/schedules/rules-logic";
import { hourText } from "../src/views/schedules/chart-readout";
import "../src/views/schedules/strings";
import "../src/views/library/strings";

afterEach(() => {
  document.body.innerHTML = "";
  setLanguage("de", "24");
});

const NB = "\u00a0";
const at = (hour: number, minute = 0): Date => new Date(2026, 11, 9, hour, minute);

describe("the hour marks of the request chart", () => {
  it("never wrap onto a second line when AM or PM is written", async () => {
    const { dayCurveStyles } = await import("../src/views/schedules/usage-chart-styles");
    const css = [dayCurveStyles]
      .flat(4)
      .map((x) => (x as { cssText?: string }).cssText ?? "")
      .join(" ")
      .replace(/\s+/g, " ");
    expect(css).toMatch(/\.axis span \{[^}]*white-space: nowrap/);
  });
});

describe("number_format", () => {
  it("writes the figure the way the profile asks, the language when it asks nothing", () => {
    setLanguage("de", "24");
    expect(formatNumber(1234567.5, { maximumFractionDigits: 1 })).toBe(`1${NB}234${NB}567,5`);
    setLanguage("de", "24", { number_format: "comma_decimal" });
    expect(formatNumber(1234567.5, { maximumFractionDigits: 1 })).toBe("1,234,567.5");
    setLanguage("en", "12", { number_format: "decimal_comma" });
    expect(formatNumber(1234567.5, { maximumFractionDigits: 1 })).toBe("1.234.567,5");
    setLanguage("en", "12", { number_format: "space_comma" });
    expect(formatNumber(1234567.5, { maximumFractionDigits: 1 })).toBe(`1${NB}234${NB}567,5`);
    setLanguage("en", "12", { number_format: "none" });
    expect(formatNumber(1234567.5, { maximumFractionDigits: 1 })).toBe("1234567.5");
    setLanguage("en", "12", { number_format: "nonsense" });
    expect(formatNumber(1234567.5, { maximumFractionDigits: 1 })).toBe("1,234,567.5");
  });

  it("groups a count passed to a sentence, never a year or an hour", () => {
    setLanguage("de", "24");
    expect(t("lib.albumCount", { n: 1840 })).toBe(`1${NB}840 Alben`);
    expect(t("lib.albumCount", { n: 1 })).toBe("1 Album");
    setLanguage("en", "12");
    expect(t("lib.albumCount", { n: 1840 })).toBe("1,840 albums");
    setLanguage("en", "12", { number_format: "decimal_comma" });
    expect(t("lib.albumCount", { n: 1840 })).toBe("1.840 albums");
    expect(t("ob.auto.at", { hour: 2026 })).not.toContain("2.026");
  });
});

describe("time_format", () => {
  it("writes 12 or 24 hours as set, else as the language does", () => {
    setLanguage("en", "12");
    expect(formatClock(at(19, 30))).toBe("7:30 PM");
    expect(formatHour(18)).toBe("6 PM");
    setLanguage("en", "24");
    expect(formatClock(at(19, 30))).toBe("19:30");
    expect(formatHour(18)).toBe("18");
    setLanguage("de", "12");
    expect(uses12HourClock()).toBe(true);
    setLanguage("de", "language");
    expect(formatClock(at(19, 30))).toBe("19:30");
    setLanguage("en", "language");
    expect(formatClock(at(19, 30))).toBe("7:30 PM");
    setLanguage("en-GB", "language");
    expect(formatClock(at(19, 30))).toBe("19:30");
  });

  it("follows the browser for the system setting", () => {
    const before = Object.getOwnPropertyDescriptor(globalThis.navigator, "language");
    Object.defineProperty(globalThis.navigator, "language", { value: "en-US", configurable: true });
    setLanguage("de", "system");
    expect(uses12HourClock()).toBe(true);
    Object.defineProperty(globalThis.navigator, "language", { value: "de-DE", configurable: true });
    setLanguage("de", "language");
    setLanguage("de", "system");
    expect(uses12HourClock()).toBe(false);
    if (before) Object.defineProperty(globalThis.navigator, "language", before);
  });

  it("reaches the gap fix of the sleep editor", async () => {
    const { clock } = await import("../src/views/schedules/sleep-editor-result");
    setLanguage("en", "12");
    expect(clock(450)).toBe("7:30 AM");
    setLanguage("de", "24");
    expect(clock(450)).toBe("7:30");
  });

  it("reaches the hour marks of the day line", async () => {
    await import("../src/views/schedules/day-line");
    const marks = async (): Promise<string[]> => {
      const line = document.createElement("af-sleep-day-line") as HTMLElement & { now: Date; rows: unknown[]; updateComplete: Promise<unknown> };
      line.now = new Date(2026, 11, 10, 12, 0);
      line.rows = [{ deviceId: "d", name: "Bett", rests: [], names: [], runs: [{ start: 600, end: 900 }], ticks: [], figure: { kind: "none" } }];
      document.body.append(line);
      await line.updateComplete;
      return [...line.shadowRoot!.querySelectorAll(".axis span[data-h]")].map((m) => m.textContent!.trim());
    };
    setLanguage("en", "12");
    expect(await marks()).toEqual(["12 AM", "6 AM", "12 PM", "6 PM", "12 AM"]);
    setLanguage("en", "24");
    expect(await marks()).toEqual(["00:00", "06:00", "12:00", "18:00", "24:00"]);
    setLanguage("de", "24");
    expect(await marks()).toEqual(["0:00", "6:00", "12:00", "18:00", "24:00"]);
  });

  it("reaches the day curve readout and the battery sentence", () => {
    const hourly = Array.from({ length: 24 }, (_, h) => (h === 14 ? 70 : 0));
    setLanguage("en", "12");
    expect(hourText(hourly, null, 15, 5000)).toBe("Busiest so far: 2:00 PM with 70");
    setLanguage("en", "24");
    expect(hourText(hourly, null, 15, 5000)).toBe("Busiest so far: 14:00 with 70");
    const rising = { status: "rising", level: 46, rising_from: null, rising_since: new Date(2026, 11, 9, 20, 15).toISOString() } as unknown as BatteryRuntime;
    setLanguage("en", "12");
    expect(String(headline(rising, 1, Date.now()))).toContain("since 8:15 PM");
  });
});

describe("the region of the language", () => {
  it("orders a date the way the region does and keeps one English for a bare en", () => {
    setLanguage("en", "12");
    expect(dateLocale()).toBe("en-GB");
    expect(dateWords("2026-12-19", true)).toBe("19 December 2026");
    setLanguage("en-US", "12");
    expect(dateWords("2026-12-19", true)).toBe("December 19, 2026");
    expect(addedLine("2025-03-04T10:00:00Z", Date.UTC(2026, 11, 9))).toBe("Added Mar 4, 2025");
    setLanguage("de-AT", "24");
    expect(dateLocale()).toBe("de-AT");
    expect(dateWords("2026-12-19", true)).toBe("19. Dezember 2026");
    setLanguage("fr-FR", "24");
    expect(dateLocale()).toBe("en-GB");
  });
});

describe("first_weekday", () => {
  it("is the profile's day, else the language's calendar", () => {
    setLanguage("de", "24");
    expect(firstWeekday()).toBe(0);
    setLanguage("en-US", "12");
    expect(firstWeekday()).toBe(6);
    setLanguage("en-US", "12", { first_weekday: "saturday" });
    expect(firstWeekday()).toBe(5);
    setLanguage("de", "24", { first_weekday: "sunday" });
    expect(firstWeekday()).toBe(6);
    setLanguage("de", "24", { first_weekday: "someday" });
    expect(firstWeekday()).toBe(0);
  });

  it("starts the weekday row and the month grid on that day, and keeps the days it sends as Monday based numbers", async () => {
    setLanguage("de", "24", { first_weekday: "sunday" });
    const days = document.createElement("af-weekdays") as HTMLElement & { days: number[]; updateComplete: Promise<unknown> };
    days.days = [6];
    document.body.append(days);
    await days.updateComplete;
    const buttons = [...days.shadowRoot!.querySelectorAll("button")];
    expect(buttons.map((b) => b.textContent!.trim())).toEqual(["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"]);
    expect(buttons[0]!.getAttribute("aria-pressed")).toBe("true");
    const got: number[][] = [];
    days.addEventListener("af-change", (e) => got.push((e as CustomEvent<number[]>).detail));
    buttons[1]!.click();
    expect(got).toEqual([[0, 6]]);

    const month = document.createElement("af-month") as AfMonth;
    Object.assign(month, { month: "2026-12", today: "2026-12-16" });
    document.body.append(month);
    await month.updateComplete;
    const heads = [...month.shadowRoot!.querySelectorAll(".colhead")].map((h) => h.textContent);
    expect(heads).toEqual(["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"]);
    const cells = [...month.shadowRoot!.querySelectorAll<HTMLButtonElement>("button.day")].map((b) => b.dataset.date);
    // 1 December 2026 is a Tuesday: a Sunday first week starts on 29 November
    expect(cells[0]).toBe("2026-11-29");
    expect(cells).toHaveLength(42);
  });
});
