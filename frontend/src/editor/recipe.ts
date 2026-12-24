/**
 * Bildstudio recipe: the working model of the editor, its wire form (recipe v2), the
 * migration of the old adjustments and the tone LUT both renderers share.
 */
import { clamp, cropSize, zoomForSize, type Geo } from "./geometry";

export type Aspect = "3:4" | "4:3";
export const ASPECTS: readonly Aspect[] = ["3:4", "4:3"];
export const TONE_KEYS = ["exposure", "contrast", "highlights", "shadows", "saturation", "warmth", "sharpness"] as const;
export type ToneKey = (typeof TONE_KEYS)[number];
export type Tone = Record<ToneKey, number>;
export type HelperKind = "balance" | "punch";
export const MAT_COLORS = ["white", "black", "red", "yellow", "blue", "green"] as const;
export type MatColor = (typeof MAT_COLORS)[number];
/** Einpassung: Füllen crops to the frame, Einpassen places the crop on a background. */
export type Fit = "cover" | "contain";
/** Background of Einpassen: the blurred photo or one of the mat board colours. */
export type Background = "blur" | MatColor;
/** Aspect of a crop under Einpassen; under Füllen every crop has the frame's aspect. */
export type CropShape = "frame" | "original" | "free";
export interface Crop {
  cx: number;
  cy: number;
  z: number;
  /** Absent means the frame's aspect. */
  ar?: "original" | "free";
  /** Width over height of a free crop. */
  ratio?: number;
}

/** Helper levels, computed once from the photo and stored. */
export interface Levels {
  black: number;
  white: number;
  gamma: number;
}

/** Working recipe: geometry in source terms, crops as centre plus zoom over fill per aspect. */
export interface Recipe {
  q: number;
  fh: boolean;
  fv: boolean;
  angle: number;
  pv: number;
  ph: number;
  crops: Record<Aspect, Crop | null>;
  focal: [number, number];
  tone: Tone;
  helper: HelperKind | null;
  amount: number;
  levels: Levels | null;
  mat: { pct: number; color: MatColor } | null;
  fit: Fit;
  bg: Background;
}

/** "Kräftig für E-Ink" offsets, scaled by the helper amount. */
export const PUNCH = { contrast: 18, saturation: 28, shadows: 12, sharpness: 35 } as const;

export function defaultRecipe(): Recipe {
  return {
    q: 0,
    fh: false,
    fv: false,
    angle: 0,
    pv: 0,
    ph: 0,
    crops: { "3:4": null, "4:3": null },
    focal: [0.5, 0.5],
    tone: { exposure: 0, contrast: 0, highlights: 0, shadows: 0, saturation: 0, warmth: 0, sharpness: 0 },
    helper: null,
    amount: 80,
    levels: null,
    mat: null,
    fit: "cover",
    bg: "blur",
  };
}

export const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T;
export const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/* ------------------------------------------------------------------ wire form (recipe v2) */

export interface CropV2 {
  cx: number;
  cy: number;
  size: number;
  ar: CropShape;
  /** Width over height, only with `ar` free. */
  ratio?: number;
  made_for: "portrait" | "landscape";
}

export interface RecipeV2 {
  v: 2;
  rev?: number;
  updated?: string;
  geometry: { rot90: number; flip_h: boolean; flip_v: boolean; straighten: number; perspective: { v: number; h: number } };
  tone: Tone & { helper: ({ kind: HelperKind; amount: number } & Levels) | null };
  focal_o: [number, number];
  crops: Partial<Record<Aspect, CropV2>>;
  finish: { fit: Fit; background?: Background; mat: { percent: number; color: MatColor } | null };
}

/** Narrowest free crop (width over height) and its inverse, the range the server accepts for a stored ratio. */
const FREE_MIN = 0.2;
export const freeRatio = (v: number): number => clamp(v, FREE_MIN, 1 / FREE_MIN);

const r5 = (v: number): number => Math.round(v * 1e5) / 1e5;
const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;

/**
 * Working recipe to wire form. Flips are stored after the quarter turns, the working model
 * keeps them before, so an odd number of turns swaps the axes.
 */
export function toV2(g: Geo, cache?: Map<string, number>, matOf: (key: Aspect) => number = () => g.rec.mat?.pct ?? 0): RecipeV2 {
  const r = g.rec;
  const odd = r.q % 2 === 1;
  const crops: Partial<Record<Aspect, CropV2>> = {};
  for (const key of ASPECTS) {
    if (!r.crops[key]) continue;
    const c = cropSize(g, key, cache, matOf(key));
    const own = r.fit === "contain" ? r.crops[key]!.ar : undefined;
    crops[key] = { cx: r5(c.cx), cy: r5(c.cy), size: r5(c.size), ar: own ?? "frame", made_for: key === "3:4" ? "portrait" : "landscape" };
    if (own === "free") crops[key]!.ratio = r4(freeRatio(r.crops[key]!.ratio ?? 1));
  }
  return {
    v: 2,
    geometry: {
      rot90: r.q,
      flip_h: odd ? r.fv : r.fh,
      flip_v: odd ? r.fh : r.fv,
      straighten: Math.round(r.angle * 100) / 100,
      perspective: { v: Math.round(r.pv), h: Math.round(r.ph) },
    },
    tone: {
      ...r.tone,
      helper: r.helper && r.levels ? { kind: r.helper, amount: Math.round(r.amount), black: r4(r.levels.black), white: r4(r.levels.white), gamma: r4(r.levels.gamma) } : null,
    },
    focal_o: [r5(r.focal[0]), r5(r.focal[1])],
    crops,
    finish: { fit: r.fit, background: r.bg, mat: r.mat ? { percent: r.mat.pct, color: r.mat.color } : null },
  };
}

/** Wire form to working recipe for a working image of w x h pixels. Unknown or missing fields take defaults. */
export function fromV2(v2: RecipeV2 | null | undefined, w: number, h: number): Recipe {
  const rec = defaultRecipe();
  if (!v2 || v2.v !== 2) return rec;
  const gm = v2.geometry;
  rec.q = (((gm?.rot90 ?? 0) % 4) + 4) % 4;
  const odd = rec.q % 2 === 1;
  rec.fh = odd ? !!gm?.flip_v : !!gm?.flip_h;
  rec.fv = odd ? !!gm?.flip_h : !!gm?.flip_v;
  rec.angle = gm?.straighten ?? 0;
  rec.pv = gm?.perspective?.v ?? 0;
  rec.ph = gm?.perspective?.h ?? 0;
  for (const k of TONE_KEYS) rec.tone[k] = v2.tone?.[k] ?? 0;
  const helper = v2.tone?.helper;
  if (helper) {
    rec.helper = helper.kind;
    rec.amount = helper.amount;
    rec.levels = { black: helper.black, white: helper.white, gamma: helper.gamma };
  }
  if (v2.focal_o) rec.focal = [v2.focal_o[0], v2.focal_o[1]];
  const mat = v2.finish?.mat;
  rec.mat = mat ? { pct: mat.percent, color: mat.color } : null;
  rec.fit = v2.finish?.fit === "contain" ? "contain" : "cover";
  const bg = v2.finish?.background;
  rec.bg = bg === "blur" || (MAT_COLORS as readonly string[]).includes(bg ?? "") ? (bg as Background) : "blur";
  const g: Geo = { w, h, rec };
  for (const key of ASPECTS) {
    const c = v2.crops?.[key];
    if (!c) continue;
    const crop: Crop = { cx: c.cx, cy: c.cy, z: 1 };
    if (rec.fit === "contain" && c.ar === "original") crop.ar = "original";
    if (rec.fit === "contain" && c.ar === "free" && c.ratio) Object.assign(crop, { ar: "free", ratio: c.ratio });
    rec.crops[key] = crop;
    crop.z = zoomForSize(g, key, c.size);
  }
  return rec;
}

/** True when the saved recipe changes the picture: then discarding goes back to it, not to the plain original. */
export const hasSavedEdit = (saved: Recipe): boolean => !same({ ...saved, focal: [0.5, 0.5] }, defaultRecipe());

/** Old focal point and enhancement factors (brightness, contrast, saturation; 1 = unchanged) to a recipe. */
export function migrateV1(focal: readonly [number, number] | undefined, adjustments: Record<string, number> | undefined): Recipe {
  const rec = defaultRecipe();
  if (focal) rec.focal = [focal[0], focal[1]];
  const a = adjustments ?? {};
  const clamp100 = (v: number): number => Math.max(-100, Math.min(100, v));
  if (a.brightness && a.brightness > 0 && a.brightness !== 1) rec.tone.exposure = clamp100(Math.round((Math.log2(a.brightness) / 2) * 100));
  if (a.contrast !== undefined && a.contrast !== 1) rec.tone.contrast = clamp100(Math.round((a.contrast - 1) * 125));
  if (a.saturation !== undefined && a.saturation !== 1) rec.tone.saturation = clamp100(Math.round((a.saturation - 1) * 100));
  return rec;
}

/* ------------------------------------------------------------------ tone */

/** Tone after the helper offsets, with one control left out for the hold-to-compare. */
export function effectiveTone(rec: Recipe, solo: ToneKey | null = null): { tone: Tone; levels: Levels | null; amount: number } {
  const tone = { ...rec.tone };
  if (solo) tone[solo] = 0;
  const amount = rec.helper && rec.levels ? rec.amount / 100 : 0;
  if (rec.helper === "punch" && amount) {
    tone.contrast += PUNCH.contrast * amount;
    tone.saturation += PUNCH.saturation * amount;
    tone.shadows += PUNCH.shadows * amount;
    tone.sharpness += PUNCH.sharpness * amount;
  }
  return { tone, levels: amount ? rec.levels : null, amount };
}

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const toLinear = (x: number): number => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const toSrgb = (l: number): number => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);

/**
 * Per channel tone LUT, 256 entries each for red, green and blue. `tone` already
 * carries the helper offsets (effectiveTone); levels blend in by `amount` (0..1).
 */
export function buildLut(tone: Tone, levels: Levels | null = null, amount = 0): Uint8Array {
  const out = new Uint8Array(768);
  const warm = tone.warmth / 100;
  const gains = [1 + 0.1 * warm, 1, 1 - 0.1 * warm];
  const expo = 2 ** (2 * (tone.exposure / 100));
  const k = tone.contrast / 100;
  const s = tone.shadows / 100;
  const hl = tone.highlights / 100;
  for (let ch = 0; ch < 3; ch += 1) {
    for (let i = 0; i < 256; i += 1) {
      let y = toSrgb(Math.min(toLinear(i / 255) * gains[ch]! * expo, 1));
      if (levels && amount) {
        const t = Math.min(1, Math.max(0, (y - levels.black) / Math.max(levels.white - levels.black, 1e-6)));
        y += amount * (t ** levels.gamma - y);
      }
      y = k >= 0 ? y + k * (smoothstep(0, 1, y) - y) : y + -k * (0.5 + (y - 0.5) * 0.5 - y);
      y += 0.35 * s * (1 - y) * (1 - smoothstep(0, 0.6, y));
      y += 0.25 * hl * y * smoothstep(0.4, 1, y);
      y = Math.min(1, Math.max(0, y));
      out[ch * 256 + i] = Math.floor(y * 255 + 0.5);
    }
  }
  return out;
}

/**
 * The recipe's tone on RGBA pixels, as the server tones the picture it blurs for Einpassen: the LUT, then saturation
 * with the ITU-R 601 luma (as Pillow). Sharpness is left out, the blur removes it.
 */
export function toneRgba(px: Uint8ClampedArray, rec: Recipe): void {
  const { tone, levels, amount } = effectiveTone(rec);
  const lut = buildLut(tone, levels, amount);
  const sat = Math.max(0, 1 + tone.saturation / 100);
  for (let i = 0; i < px.length; i += 4) {
    const r = lut[px[i]!]!;
    const g = lut[256 + px[i + 1]!]!;
    const b = lut[512 + px[i + 2]!]!;
    const l = (r * 299 + g * 587 + b * 114) / 1000;
    px[i] = l + (r - l) * sat;
    px[i + 1] = l + (g - l) * sat;
    px[i + 2] = l + (b - l) * sat;
  }
}
