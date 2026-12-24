/**
 * Bildstudio geometry: pure functions over the working
 * image size and the recipe. Spaces: src (the decoded image), O (after flips and quarter turns),
 * P (O after the keystone correction) and model px (the screen rectangle of the picture area).
 */
import type { Aspect, Recipe } from "./recipe";

/** Affine map [a, b, c, d, e, f]: x' = a x + b y + c, y' = d x + e y + f. */
export type Affine = [number, number, number, number, number, number];
export type Vec = [number, number];
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const rad = (d: number): number => (d * Math.PI) / 180;

export const A = {
  id: (): Affine => [1, 0, 0, 0, 1, 0],
  mul: (m: Affine, n: Affine): Affine => [
    m[0] * n[0] + m[1] * n[3],
    m[0] * n[1] + m[1] * n[4],
    m[0] * n[2] + m[1] * n[5] + m[2],
    m[3] * n[0] + m[4] * n[3],
    m[3] * n[1] + m[4] * n[4],
    m[3] * n[2] + m[4] * n[5] + m[5],
  ],
  inv: (m: Affine): Affine => {
    const det = m[0] * m[4] - m[1] * m[3];
    const a = m[4] / det;
    const b = -m[1] / det;
    const d = -m[3] / det;
    const e = m[0] / det;
    return [a, b, -(a * m[2] + b * m[5]), d, e, -(d * m[2] + e * m[5])];
  },
  ap: (m: Affine, x: number, y: number): Vec => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]],
  tr: (x: number, y: number): Affine => [1, 0, x, 0, 1, y],
  sc: (sx: number, sy = sx): Affine => [sx, 0, 0, 0, sy, 0],
  rot: (th: number): Affine => {
    const c = Math.cos(th);
    const s = Math.sin(th);
    return [c, -s, 0, s, c, 0];
  },
  /** Column-major 3x3 for WebGL uniforms. */
  mat3: (m: Affine): Float32Array => new Float32Array([m[0], m[3], 0, m[1], m[4], 0, m[2], m[5], 1]),
};

/** The working image and the recipe the math runs on. */
export interface Geo {
  w: number;
  h: number;
  rec: Recipe;
}

export const FRAME_LONG = 1600;
/** Visible screen of a 13.3" Spectra 6 frame in centimetres, per aspect. */
export const CM: Record<Aspect, Vec> = { "3:4": [20.3, 27.0], "4:3": [27.0, 20.3] };
/** Output pixels of the frame, per aspect. */
export const FRAME_PX: Record<Aspect, Vec> = { "3:4": [1200, 1600], "4:3": [1600, 1200] };

/** Size of O: the photo after flips and quarter turns. */
export function dimsO(g: Geo): Vec {
  return g.rec.q % 2 ? [g.h, g.w] : [g.w, g.h];
}

/** src -> flip -> q quarter turns clockwise -> O (the order is fixed). */
export function srcToO(g: Geo): Affine {
  const { rec } = g;
  let W = g.w;
  let H = g.h;
  let m = A.mul([rec.fh ? -1 : 1, 0, rec.fh ? W : 0, 0, rec.fv ? -1 : 1, rec.fv ? H : 0], A.id());
  for (let i = 0; i < rec.q; i += 1) {
    m = A.mul([0, -1, H, 1, 0, 0], m);
    [W, H] = [H, W];
  }
  return m;
}

/** Keystone coefficients from the perspective controls (-100..100 each). */
export function keyK(rec: Recipe): Vec {
  return [(rec.ph / 100) * 0.45, (rec.pv / 100) * 0.45];
}

/** P (straightened, keystone corrected) to O. */
export function PtoO(g: Geo, px: number, py: number): Vec {
  const [Wo, Ho] = dimsO(g);
  const L = Math.max(Wo, Ho);
  const [a, b] = keyK(g.rec);
  if (!a && !b) return [px, py];
  const ux = (px - Wo / 2) / L;
  const uy = (py - Ho / 2) / L;
  const d = 1 - a * ux - b * uy;
  return [Wo / 2 + (ux / d) * L, Ho / 2 + (uy / d) * L];
}

/** O to P, the inverse of PtoO. */
export function OtoP(g: Geo, ox: number, oy: number): Vec {
  const [Wo, Ho] = dimsO(g);
  const L = Math.max(Wo, Ho);
  const [a, b] = keyK(g.rec);
  if (!a && !b) return [ox, oy];
  const ux = (ox - Wo / 2) / L;
  const uy = (oy - Ho / 2) / L;
  const d = 1 + a * ux + b * uy;
  return [Wo / 2 + (ux / d) * L, Ho / 2 + (uy / d) * L];
}

/** Corners in O of a crop of w x h model px at scale s, turned by th degrees about centre c. */
export function cropCornersO(g: Geo, c: Vec, s: number, th: number, w: number, h: number): Vec[] {
  const r = A.rot(-rad(th));
  const out: Vec[] = [];
  for (const [dx, dy] of [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ] as Vec[]) {
    const [rx, ry] = A.ap(r, dx / s, dy / s);
    out.push(PtoO(g, c[0] + rx, c[1] + ry));
  }
  return out;
}

/** Clamp to cover: move the centre until the crop lies on the photo; ok is false when it cannot. */
export function clampCenter(g: Geo, c: Vec, s: number, th: number, w: number, h: number): { c: Vec; ok: boolean } {
  const [Wo, Ho] = dimsO(g);
  let cx = c[0];
  let cy = c[1];
  const eps = 0.01;
  for (let it = 0; it < 12; it += 1) {
    const pts = cropCornersO(g, [cx, cy], s, th, w, h);
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const [x, y] of pts) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    if (x1 - x0 > Wo + eps || y1 - y0 > Ho + eps) return { c: [cx, cy], ok: false };
    const dx = x0 < 0 ? -x0 : x1 > Wo ? Wo - x1 : 0;
    const dy = y0 < 0 ? -y0 : y1 > Ho ? Ho - y1 : 0;
    if (Math.abs(dx) < eps && Math.abs(dy) < eps) return { c: [cx, cy], ok: true };
    cx += dx * 1.02;
    cy += dy * 1.02;
  }
  const pts = cropCornersO(g, [cx, cy], s, th, w, h);
  const ok = pts.every(([x, y]) => x > -0.5 && y > -0.5 && x < Wo + 0.5 && y < Ho + 0.5);
  return { c: [cx, cy], ok };
}

/**
 * True when a move on the stage is more than clamping noise: over half a stage pixel, or over half of a
 * smaller step that was `asked` for (Alt+arrow or 1 % on the dial are under a pixel on a small stage).
 */
export const took = (got: number, asked = Infinity): boolean => got > Math.min(0.5, asked / 2);

/** `took` for a centre in O px that went from `from` to `to` at scale s, when `want` was asked for. */
export const shifted = (to: Vec, from: Vec, s: number, want?: Vec): boolean => {
  const far = (a: Vec): number => Math.hypot(a[0] - from[0], a[1] - from[1]) * s;
  return took(far(to), want && far(want));
};

/** Smallest scale at which a w x h crop turned by th covers only photo (binary search, cached). */
export function sCover(g: Geo, th: number, w: number, h: number, cHint: Vec, cache?: Map<string, number>): number {
  const r = g.rec;
  const key = [g.w, g.h, r.q, th.toFixed(3), r.pv, r.ph, w.toFixed(1), h.toFixed(1), (cHint[0] / 8) | 0, (cHint[1] / 8) | 0].join("|");
  const hit = cache?.get(key);
  if (hit !== undefined) return hit;
  const [Wo, Ho] = dimsO(g);
  const s0 = Math.max(w / Wo, h / Ho);
  let lo = s0 * 0.5;
  let hi = s0 * 40;
  if (clampCenter(g, cHint, s0, th, w, h).ok && !r.pv && !r.ph && !th) hi = s0;
  for (let i = 0; i < 30; i += 1) {
    const m = (lo + hi) / 2;
    if (clampCenter(g, cHint, m, th, w, h).ok) hi = m;
    else lo = m;
  }
  if (cache) {
    if (cache.size > 3000) cache.clear();
    cache.set(key, hi);
  }
  return hi;
}

/**
 * Width over height of the crop of an aspect: the frame's under Füllen and for Rahmen,
 * the photo's for Original, the stored ratio for Frei.
 */
export function cropRatio(g: Geo, key: Aspect): number {
  const [fw, fh] = FRAME_PX[key];
  const c = g.rec.fit === "contain" ? g.rec.crops[key] : null;
  if (c?.ar === "original") {
    const [Wo, Ho] = dimsO(g);
    return Wo / Ho;
  }
  if (c?.ar === "free" && c.ratio) return c.ratio;
  return fw / fh;
}

/** The largest rectangle of a ratio inside r, centred (where Einpassen places the crop). */
export function boxIn(r: Rect, ratio: number): Rect {
  const w = Math.min(r.w, r.h * ratio);
  const h = w / ratio;
  return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
}

/** The crop of one aspect: centre in O px and zoom over "fill" (1 = the photo just fills the frame). */
export function getCrop(g: Geo, key: Aspect): { c: Vec; z: number; auto: boolean } {
  const [Wo, Ho] = dimsO(g);
  const c = g.rec.crops[key];
  if (c) return { c: [c.cx * Wo, c.cy * Ho], z: c.z, auto: false };
  return { c: [g.rec.focal[0] * Wo, g.rec.focal[1] * Ho], z: 1, auto: true };
}

/** Store an explicit crop, keeping its shape; the focal point follows it. */
export function setCrop(g: Geo, c: Vec, z: number, key: Aspect): void {
  const [Wo, Ho] = dimsO(g);
  g.rec.crops[key] = { ...g.rec.crops[key], cx: c[0] / Wo, cy: c[1] / Ho, z };
  g.rec.focal = [c[0] / Wo, c[1] / Ho];
}

export interface Solution {
  c: Vec;
  s: number;
  sFill0: number;
  sCov: number;
  sMax: number;
  rect: Rect;
  auto: boolean;
  fLimit: number;
}

/**
 * Resolve the crop of an aspect inside a picture rectangle: the scale (model px per O px), the clamped
 * centre and the limits. `ratio` is original pixels per working pixel (for the upscale limit).
 */
export function solve(g: Geo, key: Aspect, rect: Rect, ratio = 1, cache?: Map<string, number>): Solution {
  const [Wo, Ho] = dimsO(g);
  const cr = getCrop(g, key);
  const th = g.rec.angle;
  const sFill0 = Math.max(rect.w / Wo, rect.h / Ho);
  const sCov = sCover(g, th, rect.w, rect.h, cr.c, cache);
  const longPx = Math.max(rect.w, rect.h);
  const fMax = FRAME_LONG / ((longPx / sFill0) * ratio);
  const fLimit = Math.max(4, fMax);
  const sMax = Math.max(sCov, (longPx * ratio) / (FRAME_LONG / fLimit));
  const s = clamp(Math.max(cr.z * sFill0, sCov), sCov, sMax);
  const c = clampCenter(g, cr.c, s, th, rect.w, rect.h).c;
  return { c, s, sFill0, sCov, sMax, rect, auto: cr.auto, fLimit };
}

/** How much the original is enlarged on the frame (1 = full resolution). */
export function upscale(sol: Solution, ratio = 1): number {
  const longSrc = (Math.max(sol.rect.w, sol.rect.h) / sol.s) * ratio;
  return FRAME_LONG / longSrc;
}

/** Remap every stored centre and the focal point when the photo turns or mirrors. */
export function mapCrops(g: Geo, fn: (x: number, y: number, dims: Vec) => Vec): (after: Vec) => void {
  const before = dimsO(g);
  return (after) => {
    for (const k of Object.keys(g.rec.crops) as Aspect[]) {
      const c = g.rec.crops[k];
      if (!c) continue;
      const [x, y] = fn(c.cx * before[0], c.cy * before[1], before);
      c.cx = x / after[0];
      c.cy = y / after[1];
    }
    const [fx, fy] = fn(g.rec.focal[0] * before[0], g.rec.focal[1] * before[1], before);
    g.rec.focal = [fx / after[0], fy / after[1]];
  };
}

/** Turn the photo a quarter clockwise (dir 1) or counter-clockwise (-1); crops and perspective follow. */
export function rotateQuarter(g: Geo, dir: 1 | -1): void {
  const remap = mapCrops(g, (x, y, [Wo, Ho]) => (dir > 0 ? [Ho - y, x] : [y, Wo - x]));
  const r = g.rec;
  r.q = (r.q + (dir > 0 ? 1 : 3)) % 4;
  [r.ph, r.pv] = dir > 0 ? [-r.pv, r.ph] : [r.pv, -r.ph];
  remap(dimsO(g));
}

/** Mirror the oriented photo; in source terms the axis depends on the quarter turns. */
export function flipPhoto(g: Geo, vertical: boolean): void {
  const [Wo, Ho] = dimsO(g);
  const remap = mapCrops(g, (x, y) => (vertical ? [x, Ho - y] : [Wo - x, y]));
  const r = g.rec;
  const srcVertical = vertical !== (r.q % 2 === 1);
  if (srcVertical) r.fv = !r.fv;
  else r.fh = !r.fh;
  r.angle = -r.angle;
  if (vertical) r.pv = -r.pv;
  else r.ph = -r.ph;
  remap(dimsO(g));
}

/**
 * Crop size as the server stores it: width of the crop as a fraction of O's width, for
 * the frame's own pixel rectangle. Scale invariant, so any rectangle of the aspect gives the same value.
 * A crop of the frame's shape is solved inside the mat (`matPct`, percent of the shorter side), as the
 * stage solves it, and stored as the same zoom over fill, which is how the server reads it.
 */
export function cropSize(g: Geo, key: Aspect, cache?: Map<string, number>, matPct = 0): { cx: number; cy: number; size: number } {
  const [fw, fh] = FRAME_PX[key];
  const frame = { x: 0, y: 0, w: fw, h: fh };
  const own = g.rec.fit === "contain" && !!g.rec.crops[key]?.ar;
  const m = (matPct / 100) * Math.min(fw, fh);
  const shown = own ? boxIn(frame, cropRatio(g, key)) : { x: m, y: m, w: fw - 2 * m, h: fh - 2 * m };
  const sol = solve(g, key, shown, 1, cache);
  const [Wo, Ho] = dimsO(g);
  const stored = own ? shown : boxIn(frame, cropRatio(g, key));
  const fill = Math.max(stored.w / Wo, stored.h / Ho);
  return { cx: sol.c[0] / Wo, cy: sol.c[1] / Ho, size: stored.w / (fill * (sol.s / sol.sFill0) * Wo) };
}

/** Zoom over fill for a stored crop size (inverse of cropSize). */
export function zoomForSize(g: Geo, key: Aspect, size: number): number {
  const [fw, fh] = FRAME_PX[key];
  const box = boxIn({ x: 0, y: 0, w: fw, h: fh }, cropRatio(g, key));
  const [Wo, Ho] = dimsO(g);
  const s = box.w / (Math.max(size, 1e-6) * Wo);
  return Math.max(1, s / Math.max(box.w / Wo, box.h / Ho));
}
