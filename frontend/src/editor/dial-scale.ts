import type { DialOptions } from "./controls";
import { clamp } from "./geometry";

/** Inset of a fixed scale's ends from the dial's edges, room for the end figures. */
const FIXED_INSET = 14;
/** The least room between two figures under the ruler. */
const FIGURE_GAP = 6;

/**
 * Where a dial draws: a scale with a floor (min >= 0: Stärke, Schärfe, Zoom, Passepartout) lies fixed
 * across the whole width and the needle travels along it; a signed scale (min < 0) moves under a
 * centred needle. Pure, so the geometry is tested without a canvas.
 */
export function dialScale(o: Pick<DialOptions, "min" | "max" | "ppu" | "ticks">, W: number, v: number): { fixed: boolean; ppu: number; cx: number; from: number; to: number; inset: number } {
  const fixed = o.min >= 0;
  if (fixed) {
    const ppu = (W - 2 * FIXED_INSET) / (o.max - o.min);
    return { fixed, ppu, cx: FIXED_INSET + (clamp(v, o.min, o.max) - o.min) * ppu, from: o.min, to: o.max, inset: FIXED_INSET };
  }
  const half = W / 2;
  /* a narrow dial shrinks the scale so a major tick with its figure stays in sight on each side */
  const fit = (half - 56) / o.ticks.major;
  const ppu = fit > 0 ? Math.min(o.ppu(), fit) : o.ppu();
  return { fixed, ppu, cx: half, from: Math.max(o.min, Math.floor((v - half / ppu) / o.ticks.minor) * o.ticks.minor), to: Math.min(o.max, v + half / ppu), inset: 0 };
}

/**
 * A long scale on a narrow dial numbers only every nth major tick. `spacing` is the distance between two
 * major ticks; the room a figure needs includes the push an end figure gets inwards.
 */
export function figureEvery(widest: number, spacing: number, inset: number): number {
  return Math.ceil((widest + FIGURE_GAP + Math.max(0, widest / 2 + 1 - inset)) / spacing);
}
