import { beforeEach, describe, expect, it } from "vitest";
import type { FrameEntry } from "../src/api/contract";
import { allOfflineSince, frameState } from "../src/data/frame-state";
import { formatSince, setLanguage } from "../src/i18n";
import { headline } from "../src/views/frames/logic";

// local times on purpose: the day changes at the reader's midnight
const NOW = new Date(2026, 11, 22, 19, 45).getTime();
const SUNDAY = new Date(2026, 11, 20, 3, 29);
const POLL = new Date(2026, 11, 22, 19, 31);

const offline = (since: Date | null, name = "Bett"): FrameEntry =>
  ({
    info: { device_id: name, name },
    poll_interval_s: 300,
    status: { online: false, battery: 80, observed_at: POLL.toISOString(), offline_since: since?.toISOString() ?? null },
  }) as unknown as FrameEntry;

beforeEach(() => setLanguage("de", "24"));

describe("the start of an outage", () => {
  it("is a time today, a weekday within the week, a date before that", () => {
    expect(formatSince(new Date(2026, 11, 22, 0, 5), NOW)).toBe("0:05");
    expect(formatSince(new Date(2026, 11, 21, 23, 55), NOW)).toBe("Montag, 23:55");
    expect(formatSince(new Date(2026, 11, 16, 8, 0), NOW)).toBe("Mittwoch, 8:00");
    expect(formatSince(new Date(2026, 11, 15, 8, 0), NOW)).toBe("15. Dezember");
    setLanguage("en", "12");
    expect(formatSince(SUNDAY, NOW)).toMatch(/^Sunday, 3:29\sAM$/);
    expect(formatSince(new Date(2026, 11, 15, 8, 0), NOW)).toMatch(/^(15 December|December 15)$/);
  });

  it("fits a label one line high", () => {
    expect(formatSince(new Date(2026, 11, 22, 0, 5), NOW, true)).toBe("0:05");
    expect(formatSince(SUNDAY, NOW, true)).toBe("So");
    expect(formatSince(new Date(2026, 11, 15, 8, 0), NOW, true)).toBe("15.12.");
  });

  it("counts days, not 24 hours, across a clock change", () => {
    // Europe/Berlin sets the clock forward on 29 March 2026, elsewhere this is a plain week
    expect(formatSince(new Date(2026, 2, 28, 12, 0), new Date(2026, 2, 30, 0, 10).getTime())).toBe("Samstag, 12:00");
  });

  it("is what the headline and the state line name, not the latest poll", () => {
    const online = { ...offline(null, "Flur"), status: { ...offline(null).status!, online: true } } as FrameEntry;
    expect(headline([offline(SUNDAY), online], NOW).title).toBe("Bett ist seit Sonntag, 3:29 offline.");
    expect(frameState({ entry: offline(SUNDAY), nowMs: NOW }).text).toBe("Offline seit So");
  });

  it("counts from the last frame that dropped out when none answers", () => {
    const later = new Date(2026, 11, 21, 9, 0);
    expect(allOfflineSince([offline(later, "Flur"), offline(SUNDAY)])).toBe(later.getTime());
    expect(headline([offline(later, "Flur"), offline(SUNDAY)], NOW).fact).toContain("Seit Montag, 9:00 ");
  });
});
