// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dial, dialScale, type DialOptions, type Env } from "../../src/editor/controls";

const signed = { min: -100, max: 100, ppu: () => 5, ticks: { minor: 5, mid: 10, major: 50 } };
const floor = { min: 0, max: 100, ppu: () => 3, ticks: { minor: 5, mid: 25, major: 50 } };
const zoom = { min: 100, max: 400, ppu: () => 2, ticks: { minor: 10, mid: 50, major: 100 } };

describe("dial scale", () => {
  it("lays a scale with a floor fixed across the full width, the needle travelling along it", () => {
    const at0 = dialScale(floor, 628, 0);
    const at50 = dialScale(floor, 628, 50);
    const at100 = dialScale(floor, 628, 100);
    expect(at0.fixed).toBe(true);
    expect(at0.ppu).toBe(6);
    expect([at0.cx, at50.cx, at100.cx]).toEqual([14, 314, 614]);
    expect([at50.from, at50.to]).toEqual([0, 100]);
  });

  it("starts a zoom scale at 100 %", () => {
    const s = dialScale(zoom, 328, 100);
    expect(s.fixed).toBe(true);
    expect(s.cx).toBe(14);
    expect(dialScale(zoom, 328, 400).cx).toBe(314);
  });

  it("keeps the needle on the scale for values outside it", () => {
    expect(dialScale(floor, 628, -5).cx).toBe(14);
    expect(dialScale(floor, 628, 120).cx).toBe(614);
  });

  it("slides a signed scale under a centred needle", () => {
    const s = dialScale(signed, 680, 20);
    expect(s.fixed).toBe(false);
    expect(s.cx).toBe(340);
    expect(s.ppu).toBe(5);
    expect(s.from).toBe(-50);
    expect(s.to).toBe(88);
  });

  it("shrinks a signed scale on a narrow dial so a major tick stays in sight on each side", () => {
    const s = dialScale(signed, 300, 0);
    expect(s.ppu).toBeCloseTo((150 - 56) / 50);
    expect(s.cx).toBe(150);
  });
});

/** The figures a dial writes under its ruler, as [left, right, text], with 6 px per character. */
function figures(width: number, o: Pick<DialOptions, "min" | "max" | "ticks">): [number, number, string][] {
  const out: [number, number, string][] = [];
  const ctx = new Proxy(
    {
      measureText: (s: string) => ({ width: s.length * 6 }),
      fillText: (s: string, x: number) => out.push([x - s.length * 3, x + s.length * 3, s]),
      createLinearGradient: () => ({ addColorStop: () => undefined }),
    } as Record<string, unknown>,
    { get: (t, k: string) => t[k] ?? (() => undefined), set: () => true },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  const el = document.createElement("div");
  Object.defineProperties(el, { clientWidth: { value: width }, clientHeight: { value: 48 } });
  new Dial(el, { ...o, label: "Zoom", step: 1, ppu: () => 2, fig: (u) => `${u} %`, get: () => o.min, set: () => undefined }, {} as Env);
  return out;
}

describe("dial figures", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const stub = (): void => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(): void {}
      },
    );
  };

  it.each([268, 304, 536])("never run into one another on a long zoom ruler %i px wide", (width) => {
    stub();
    const drawn = figures(width, { min: 100, max: 1000, ticks: zoom.ticks });
    expect(drawn.length).toBeGreaterThan(2);
    expect(drawn[0]![2]).toBe("100 %");
    drawn.slice(1).forEach(([left], i) => expect(left - drawn[i]![1]).toBeGreaterThanOrEqual(6));
  });

  it("numbers every major tick where there is room", () => {
    stub();
    expect(figures(304, zoom).map((f) => f[2])).toEqual(["100 %", "200 %", "300 %", "400 %"]);
  });
});
