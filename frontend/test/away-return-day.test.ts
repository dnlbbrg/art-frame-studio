// @vitest-environment happy-dom
/** The return day of the away sheet is a day of Home Assistant's calendar, wherever the browser is. */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { SleepState } from "../src/api/contract";
import { setLanguage, setTimeZone } from "../src/i18n";
import type { AfSleepAway } from "../src/views/schedules/sleep-away";
import "../src/views/schedules/sleep-away";
import { holdDate, returnDate } from "../src/views/schedules/sleep-logic";

const zone = process.env.TZ;

beforeAll(() => setLanguage("de", "24"));
afterEach(() => document.body.replaceChildren());
afterAll(() => {
  setTimeZone(undefined);
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

describe.each(["Pacific/Auckland", "Europe/Istanbul", "America/Los_Angeles", "Europe/Berlin"])("Home Assistant in Berlin, the browser in %s", (browser) => {
  beforeAll(() => {
    process.env.TZ = browser;
    setTimeZone("Europe/Berlin");
  });

  async function sheet(now: string) {
    const el = document.createElement("af-sleep-away") as AfSleepAway;
    const saved: string[] = [];
    el.now = new Date(now);
    el.save = async (until) => void saved.push(until);
    el.open = true;
    document.body.append(el);
    await el.updateComplete;
    const field = () => el.shadowRoot!.querySelector("af-field") as unknown as { value: string; helper: string };
    const pick = async (day: string): Promise<string> => {
      el.shadowRoot!.querySelector("af-field")!.dispatchEvent(new CustomEvent("af-input", { detail: day }));
      await el.updateComplete;
      return field().helper;
    };
    const turnOn = () => (el.shadowRoot!.querySelector("af-button[variant=primary]") as unknown as { action: () => Promise<unknown> }).action();
    return { el, field, pick, turnOn, saved };
  }

  it("reads the chosen day back everywhere and wakes the frames at its midnight in Berlin", async () => {
    const { el, pick, turnOn, saved } = await sheet("2027-01-12T12:00:00Z");
    expect(await pick("2027-01-20")).toBe("Mittwoch, 20. Januar");
    expect(el.shadowRoot!.querySelector(".result")!.textContent).toContain("20. Januar");
    await turnOn();
    expect(saved).toEqual(["2027-01-19T23:00:00.000Z"]);
    // the banner and the summary read the saved instant
    expect(holdDate(new Date(saved[0]!))).toBe("Mittwoch, 20. Januar");
    expect(returnDate({ until: saved[0] } as SleepState["holds"][number])).toBe("20. Januar");
  });

  it("offers tomorrow to one year ahead and starts a week ahead, counted in Berlin", async () => {
    // 23:30 on 12 January in Berlin, already the 13th in Istanbul and Auckland
    const { field, pick } = await sheet("2027-01-12T22:30:00Z");
    const range = "Wähle einen Tag ab morgen und höchstens ein Jahr voraus.";
    expect(field().value).toBe("2027-01-19");
    expect(await pick("2027-01-12")).toBe(range);
    expect(await pick("2027-01-13")).toBe("Mittwoch, 13. Januar");
    expect(await pick("2028-01-12")).toBe("Mittwoch, 12. Januar 2028");
    expect(await pick("2028-01-13")).toBe(range);
    expect(await pick("")).toBe(range);
  });
});
