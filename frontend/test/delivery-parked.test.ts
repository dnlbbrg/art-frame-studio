import { beforeAll, describe, expect, it } from "vitest";
import type { ConfirmStats, DeliveryEntry } from "../src/api/contract";
import { elapsedSeconds, isStuck, phaseText, waitsForWake } from "../src/data/delivery";
import { buildFixture } from "../src/data/fixtures";
import { formatClock, setLanguage } from "../src/i18n";

const NOW = Date.parse("2026-12-13T16:49:38Z");
const baseDelivery = buildFixture("default", NOW).bootstrap.deliveries[0]!;
const iso = (agoS: number): string => new Date(NOW - agoS * 1000).toISOString();
const WAKE = { last_at: iso(46), every_s: 900, cap_s: 7200 };
const sleeping: ConfirmStats = { median_s: 30, p90_s: 52, wake: WAKE };

const confirming = (patch: Partial<DeliveryEntry> = {}): DeliveryEntry => ({
  ...baseDelivery,
  phase: "confirming",
  error: null,
  created_at: iso(4000),
  updated_at: iso(3000),
  ...patch,
});

beforeAll(() => setLanguage("de", "24"));

describe("the backend's frozen wait end", () => {
  it("a parked delivery with wait_until ahead is never stuck, even past the live rhythm's end", () => {
    // the live cap alone (1000 s after the start) would have ended long ago for this job
    const capped: ConfirmStats = { ...sleeping, wake: { ...WAKE, cap_s: 1000 } };
    const d = confirming({ wait_until: new Date(NOW + 600_000).toISOString(), updated_at: iso(5000), created_at: iso(5000) });
    expect(waitsForWake(d, capped, NOW)).toBe(true);
    expect(isStuck(d, capped, NOW)).toBe(false);
  });

  it("one whose wait_until has passed is stuck", () => {
    const d = confirming({ wait_until: iso(10) });
    expect(waitsForWake(d, sleeping, NOW)).toBe(false);
    expect(isStuck(d, sleeping, NOW)).toBe(true);
  });

  it("without wait_until the live rhythm still decides", () => {
    expect(isStuck(confirming({ updated_at: iso(91), created_at: iso(93) }), sleeping, NOW)).toBe(false);
  });
});

describe("time in the queue is no work", () => {
  it("a job that waited 10 minutes and started 5 s ago is neither stuck nor timed from creation", () => {
    const d = confirming({ phase: "preparing", created_at: iso(600), work_started_at: iso(5), updated_at: iso(5) });
    expect(elapsedSeconds(d, NOW)).toBe(5);
    expect(isStuck(d, null, NOW)).toBe(false);
  });

  it("without work_started_at the creation time counts", () => {
    const d = confirming({ phase: "preparing", created_at: iso(600), updated_at: iso(5) });
    expect(isStuck(d, null, NOW)).toBe(true);
  });

  it("a final delivery totals from work start to updated_at", () => {
    const d = confirming({ phase: "shown", created_at: iso(600), work_started_at: iso(100), updated_at: iso(60) });
    expect(elapsedSeconds(d, NOW)).toBe(40);
  });
});

describe("unconfirmed landed text by frame generation", () => {
  const unconfirmed = confirming({ phase: "unconfirmed", error: "landed" });
  const ctx = (stats: ConfirmStats | null) => ({ frameName: "Flur", frameOnline: true, stats, nowMs: NOW, clock: formatClock });

  it("Gen 1 is told to pick the picture in the app", () => {
    expect(phaseText(unconfirmed, ctx(sleeping))).toContain("Wähle es in der SwitchBot-App aus");
  });

  it("Gen 2 hears that it was sent and updates when the frame reports it, in both languages", () => {
    const gen2: ConfirmStats = { median_s: 30, p90_s: 52, wake: null };
    expect(phaseText(unconfirmed, ctx(gen2))).toBe("Dein Bild wurde an Flur gesendet, die Anzeige ist aber noch nicht bestätigt. Es erscheint, sobald Flur es meldet.");
    setLanguage("en", "24");
    expect(phaseText(unconfirmed, ctx(gen2))).toBe("Your image was sent to Flur, but its display is not confirmed yet. It updates as soon as Flur reports it.");
    setLanguage("de", "24");
  });
});

describe("a picture the frame was never seen to hold", () => {
  const ctx = { frameName: "Flur", frameOnline: true, stats: sleeping, nowMs: NOW, clock: formatClock };
  const text = (error: string): string => phaseText(confirming({ phase: "unconfirmed", error }), ctx);

  it.each([
    ["waiting", "noch nicht abgeholt", "has not fetched it yet"],
    ["memory_full", "der Speicher von Flur ist voll", "the memory of Flur is full"],
    ["cloud_only", "ohne App-Konto nicht prüfen", "Without the app account"],
  ])("%s says what is known and what helps, never that it is shown", (error, de, en) => {
    expect(text(error)).toContain(de);
    setLanguage("en", "24");
    expect(text(error)).toContain(en);
    setLanguage("de", "24");
  });
});
