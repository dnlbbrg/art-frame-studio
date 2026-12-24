// @vitest-environment happy-dom
// The delivery transition in af-frame: the incoming picture is painted over the current one by a band that
// follows the real phase; shown finishes and settles, failed retracts, reduced motion has no moving band.
import { ContextProvider } from "@lit/context";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeliveryEntry } from "../src/api/contract";
import type { AfFrame } from "../src/components/af-frame";
import "../src/components/af-frame";
import { arrivalFor, bandProgress, type Arrival } from "../src/data/delivery";
import { sizeContext } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { AfFrameUnit } from "../src/views/frames/frame-unit";
import "../src/views/frames/frame-unit";

const NOW = Date.parse("2026-12-12T12:00:00Z");

function job(phase: DeliveryEntry["phase"], over: Partial<DeliveryEntry> = {}): DeliveryEntry {
  return {
    id: "d1",
    device_id: "AA0000000001",
    image_id: "img-0001",
    variant_key: "v",
    priority: 10,
    phase,
    created_at: new Date(NOW - 20_000).toISOString(),
    updated_at: new Date(NOW).toISOString(),
    source: "panel",
    fit: "cover",
    temporary_seconds: null,
    error: null,
    timings: {},
    image_title: "Neu",
    image_thumb_url: "/thumb/new.webp",
    image_avg_color: "#445566",
    ...over,
  };
}

const arrival = (phase: DeliveryEntry["phase"], progress = 0.3, id = "d1", src = "/thumb/new.webp"): Arrival => ({ id, phase, src, avgColor: "", progress });

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

async function frame(a: Arrival | null = null): Promise<AfFrame> {
  const el = document.createElement("af-frame") as AfFrame;
  el.src = "/thumb/old.webp";
  el.arrival = a;
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const band = (el: AfFrame): HTMLElement | null => el.shadowRoot!.querySelector<HTMLElement>(".arrival");
const pos = (el: AfFrame): number => Number(band(el)!.style.getPropertyValue("--_p"));
const baseSrc = (el: AfFrame): string | null => el.shadowRoot!.querySelector(".mat > .layer af-image")!.getAttribute("src");
const tick = (ms = 60): Promise<void> => new Promise((r) => setTimeout(r, ms));

function reduceMotion(): void {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), addEventListener: () => undefined, removeEventListener: () => undefined }));
}

describe("phase to band progress", () => {
  it.each([
    ["queued", 0.05],
    ["preparing", 0.15],
    ["backing_up", 0.15],
    ["evicting", 0.15],
    ["shown", 1],
    ["replaced", 1],
    ["failed", 0],
    ["cancelled", 0],
  ] as const)("%s sits at %s", (phase, want) => {
    expect(bandProgress(job(phase), null, NOW)).toBe(want);
  });

  it("uploading runs from 15 % up to 55 % with the reported progress", () => {
    expect(bandProgress(job("uploading", { timings: { progress: 0 } }), null, NOW)).toBeCloseTo(0.15);
    expect(bandProgress(job("uploading", { timings: { progress: 1 } }), null, NOW)).toBeCloseTo(0.55);
  });

  it("confirming creeps from 55 % toward 90 % and never reaches it", () => {
    const at = (s: number): number => bandProgress(job("confirming", { updated_at: new Date(NOW - s * 1000).toISOString() }), null, NOW);
    expect(at(0)).toBeCloseTo(0.55);
    expect(at(10)).toBeGreaterThan(at(1));
    expect(at(30)).toBeGreaterThan(at(10));
    expect(at(3600)).toBeLessThanOrEqual(0.9);
    expect(at(3600)).toBeGreaterThan(0.89);
  });

  it("a delivery without a thumb has no arrival", () => {
    expect(arrivalFor(job("uploading", { image_thumb_url: null }), null, NOW)).toBeNull();
    expect(arrivalFor(undefined, null, NOW)).toBeNull();
    expect(arrivalFor(job("uploading"), null, NOW)?.src).toBe("/thumb/new.webp");
  });
});

describe("af-frame arrival band", () => {
  it("shows the incoming picture and the phase, and lets the current one stay underneath", async () => {
    const el = await frame(arrival("uploading", 0.4));
    await el.updateComplete;
    expect(el.dataset.incoming).toBe("uploading");
    expect(band(el)!.querySelector("af-image")!.getAttribute("src")).toBe("/thumb/new.webp");
    expect(baseSrc(el)).toBe("/thumb/old.webp");
    expect(getComputedStyle(band(el)!).pointerEvents).toBe("none");
  });

  it("moves down with the phase and never back up", async () => {
    const el = await frame(arrival("uploading", 0.4));
    await tick();
    expect(pos(el)).toBe(0.4);
    el.arrival = arrival("confirming", 0.7);
    await el.updateComplete;
    expect(pos(el)).toBe(0.7);
    expect(el.dataset.incoming).toBe("confirming");
    el.arrival = arrival("confirming", 0.6);
    await el.updateComplete;
    expect(pos(el)).toBe(0.7);
  });

  it("shown finishes the band, then the new picture is the current one and the band is gone", async () => {
    const el = await frame(arrival("confirming", 0.8));
    await tick();
    el.arrival = arrival("shown", 1);
    await el.updateComplete;
    expect(el.dataset.incoming).toBe("shown");
    expect(pos(el)).toBe(1);
    await vi.waitFor(() => expect(band(el)).toBeNull(), { timeout: 1500 });
    await el.updateComplete;
    expect(baseSrc(el)).toBe("/thumb/new.webp");
    expect(el.dataset.incoming).toBeUndefined();
  });

  it("the frame's own new picture arriving meanwhile is the one that stays", async () => {
    const el = await frame(arrival("confirming", 0.8));
    await tick();
    el.src = "/thumb/real.webp";
    el.arrival = arrival("shown", 1);
    await vi.waitFor(() => expect(band(el)).toBeNull(), { timeout: 1500 });
    await vi.waitFor(() => expect(baseSrc(el)).toBe("/thumb/real.webp"), { timeout: 2000 });
  });

  it("failed retracts the band and the current picture stays", async () => {
    const el = await frame(arrival("uploading", 0.4));
    await tick();
    el.arrival = arrival("failed", 0);
    await el.updateComplete;
    expect(el.dataset.incoming).toBe("failed");
    expect(pos(el)).toBe(0);
    await vi.waitFor(() => expect(band(el)).toBeNull(), { timeout: 1500 });
    expect(baseSrc(el)).toBe("/thumb/old.webp");
  });

  it("a newer send restarts the band with the newer picture", async () => {
    const el = await frame(arrival("uploading", 0.5));
    await tick();
    el.arrival = arrival("cancelled", 0);
    el.arrival = arrival("queued", 0.05, "d2", "/thumb/newer.webp");
    await el.updateComplete;
    expect(band(el)!.querySelector("af-image")!.getAttribute("src")).toBe("/thumb/newer.webp");
    expect(pos(el)).toBe(0);
    await tick();
    expect(pos(el)).toBe(0.05);
  });

  it("an old finished delivery on mount does nothing", async () => {
    const el = await frame(arrival("shown", 1));
    expect(band(el)).toBeNull();
    expect(el.dataset.incoming).toBeUndefined();
  });

  it("reduced motion: no moving band, the picture rests dimmed with the line under the frame, then the band ends", async () => {
    reduceMotion();
    const el = await frame(arrival("uploading", 0.4));
    await el.updateComplete;
    expect(band(el)!.classList.contains("still")).toBe(true);
    expect(el.shadowRoot!.querySelector(".hairline")).not.toBeNull();
    el.arrival = arrival("shown", 1);
    await vi.waitFor(() => expect(band(el)).toBeNull(), { timeout: 1500 });
    await el.updateComplete;
    expect(baseSrc(el)).toBe("/thumb/new.webp");
    expect(el.shadowRoot!.querySelector(".hairline")).toBeNull();
  });

  it("the hairline follows the band's progress and does not fall back when the phase changes", async () => {
    const el = document.createElement("af-frame") as AfFrame;
    el.src = "/thumb/old.webp";
    el.hairline = "var(--af-text-2)";
    el.hairlineFill = 0.1;
    el.arrival = arrival("uploading", 0.4);
    document.body.append(el);
    await el.updateComplete;
    await tick();
    const fill = (): string => el.shadowRoot!.querySelector<HTMLElement>(".hairline")!.style.getPropertyValue("--hairline-fill");
    expect(fill()).toBe("0.4");
    el.hairlineFill = 0;
    el.arrival = arrival("confirming", 0.6);
    await el.updateComplete;
    expect(fill()).toBe("0.6");
  });

  it("the hairline and the band animate transforms only, never a colour", () => {
    const css = readFileSync(join(__dirname, "../src/components/af-frame-mat-styles.ts"), "utf8");
    const rule = css.slice(css.indexOf("--hairline-fill, 1"), css.indexOf(".arrival {"));
    expect(rule).toMatch(/transition: transform/);
    expect(rule).not.toMatch(/background-color/);
  });

  it("the band is drawn with transforms and opacity only", () => {
    const css = readFileSync(join(__dirname, "../src/components/af-frame-mat-styles.ts"), "utf8");
    const block = css.slice(css.indexOf(".arrival {"), css.indexOf(".sweep {"));
    expect(block).not.toMatch(/\b(top|left|height|width|clip-path)\s*:\s*calc\(var\(--_p/);
    expect(block).toMatch(/transition: transform/);
  });
});

describe("every view hands its in-flight delivery to af-frame", () => {
  it.each([
    ["views/wall/wall-stage.ts"],
    ["views/wall/wall-card-frame.ts"],
    ["views/wall/wall-panels.ts"],
    ["views/frames/frame-unit.ts"],
    ["views/frames/frame-detail.ts"],
    ["views/frames/activity-view.ts"],
    ["views/onboarding/ob-journey.ts"],
    ["views/library/library-objects.ts"],
    ["views/schedules/settings-view.ts"],
    ["views/onboarding/onboarding-view.ts"],
  ])("%s passes .arrival=${arrivalFor(", (file) => {
    expect(readFileSync(join(__dirname, "../src", file), "utf8")).toContain(".arrival=${");
  });

  // Left out on purpose: frames-tray (its mini frame is a badge without a picture), frame-picker (preview of the
  // chosen picture, not the current one) and the app-shell boot failure (no delivery data at boot).
  it("frame-detail passes the arrival to both its stage frame and its switcher thumbs", () => {
    const src = readFileSync(join(__dirname, "../src/views/frames/frame-detail.ts"), "utf8");
    expect(src.match(/\.arrival=\$\{arrivalFor\(/g)?.length).toBe(2);
  });

  it("frame-unit (the frames page, the kit) draws the band for an uploading delivery", async () => {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0 }));
    store.state.deliveries = [job("uploading", { created_at: new Date().toISOString(), updated_at: new Date().toISOString() })];
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
    document.body.append(host);
    const unit = document.createElement("af-frame-unit") as AfFrameUnit;
    unit.deviceId = "AA0000000001";
    host.append(unit);
    await unit.updateComplete;
    const f = unit.shadowRoot!.querySelector("af-frame") as AfFrame;
    expect(f.dataset.incoming).toBe("uploading");
  });
});
