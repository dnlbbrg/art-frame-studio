/**
 * Bildstudio engine: the one-console editor.
 * It owns the stage (WebGL photo, bezel, mat,
 * handles, overlays, proof) and the console, all inside the shadow root of `af-studio`.
 */
import { dateFormat, dateLocale, formatClock, formatNumber, t } from "../i18n";
import { analyseLevels, analyseTilt, Renderer, type DrawParams } from "./gl";
import { boxDownsample, dither } from "./proof-pixels";
import {
  A,
  boxIn,
  clamp,
  clampCenter,
  CM,
  cropCornersO,
  cropRatio,
  dimsO as dimsOf,
  flipPhoto,
  FRAME_PX,
  getCrop as getCropOf,
  keyK,
  lerp,
  OtoP as OtoPOf,
  rad,
  rotateQuarter,
  setCrop as setCropOf,
  shifted,
  took,
  solve as solveOf,
  srcToO,
  upscale as upscaleOf,
  type Affine,
  type Geo,
  type Rect,
  type Solution,
  type Vec,
} from "./geometry";
import {
  ASPECTS,
  buildLut,
  clone,
  defaultRecipe,
  effectiveTone,
  freeRatio,
  hasSavedEdit,
  MAT_COLORS,
  same,
  TONE_KEYS,
  toneRgba,
  toV2,
  type Aspect,
  type Background,
  type HelperKind,
  type MatColor,
  type Recipe,
  type RecipeV2,
  type ToneKey,
  type CropShape,
  type Fit,
} from "./recipe";
import { matCss } from "./mat-boards";
import { studioMarkup } from "./markup";
export { studioMarkup };
import { pick, type Resume } from "./resume";
import { scrollCue } from "./scroll-cue";
import { bezelStyle, bezelVars, hasBoard, stageFrame, stageLook, type StudioTarget } from "./targets";
import type { AfFrame } from "../components/af-frame";
import type { AfNotice } from "../components/af-notice";
import "../components/af-frame";
import "../components/af-empty";
import "../components/af-notice";
import "../components/af-button";
import "../components/af-icon";
import "../components/af-list-item";
import "../components/af-fields";
import "../components/af-icon-button";
import "../components/af-send-button";
import { deepActiveElement } from "../styles/focus";
import "../components/af-segmented-nav";
import "../components/af-tool-item";
import type { AfToolItem } from "../components/af-tool-item";
import "../components/af-thumb";
import type { AfListItem } from "../components/af-list-item";
import type { AfSendButton } from "../components/af-send-button";
import type { AfField } from "../components/af-fields";
import type { AfSegmentedNav } from "../components/af-segmented-nav";
import { EASE as EASE_CSS } from "../styles/motion";
import { coarse, Dial, DUR, EASE, esc, focusIn, MINUS, UNIT_GAP, parseNum, Popups, setPressed, modeSegmented, type DialOptions, type Env, type MenuEntry, type SegEl, type Tween } from "./controls";
import { icon } from "./icons";
import type { Compare, Drawn, Gest, Guide, Layout, Pinch, Size, Step, Tool, View } from "./types";
export type { Tool } from "./types";
import { ITEM_HELP, KEY_GROUPS, TOOLS, hintPhrases, keyRowKeys, type KeyRow } from "./tables";
export { KEY_GROUPS, hintPhrases, keyRowKeys, type KeyRow } from "./tables";
import { matGridHtml, revealScroll, rulerHtml, tileWidths } from "./stage-mat";
export { MAT_FADE, matGridHtml, matLineAlpha, rulerHtml, tileWidths } from "./stage-mat";
import { comboHtml, keyOs, type KeyId } from "../components/keycaps";
import { clearDraft, historyTail, pruneDrafts, readDraft, writeDraft } from "./drafts";
import { DraftOffer } from "./draft-offer";
import { helpPage } from "../data/help";
import { afterTyped, fieldKeys, numField } from "./typed-fields";
import { errorReason } from "../data/store-helpers";

export interface StudioHost {
  root: ShadowRoot;
  /** Library image id, the key of the local draft. */
  id: string;
  title: string;
  src: string;
  origW: number;
  origH: number;
  targets: StudioTarget[];
  target: string;
  /** Opened from that one frame's detail: saving also shows the picture on it. */
  showing?: boolean;
  /** Area to open with; Zuschnitt when absent. */
  tool?: Tool | null;
  /** Recipe at the last save and the draft to start from (a restored discard), if any. */
  recipe: Recipe;
  draft: Recipe | null;
  rev: number;
  /** The state an engine handed over before it was mounted anew (a live language switch). */
  resume?: Resume | undefined;
  /** Store the recipe; resolves to the new revision, rejects with code `edit_conflict`. */
  save(v2: RecipeV2, baseRev: number | null): Promise<number>;
  /** The stored recipe now, with the name of whoever saved it when the server knows it. */
  latest(): Promise<{ recipe: Recipe; rev: number; by: string | null }>;
  send(deviceIds: string[]): Promise<void>;
  close(): void;
  /** Called after a discard; the host offers to bring the draft back. */
  discarded(draft: Recipe): void;
  openFrame(id: string): void;
  /** Leave for another image (the state when the file cannot be opened). */
  chooseImage?(): void;
}

export interface StudioApi {
  destroy(): void;
  requestLeave(): Promise<boolean>;
  isDirty(): boolean;
  /** What a fresh mount needs to go on from here; "busy" while a gesture, a dialog, a save or a send runs, null before the picture is there. */
  handoff(): Resume | "busy" | null;
  /** Einpassung of the current recipe, the send option. */
  fit(): Fit;
  /** Test and lab hooks. */
  debug: Record<string, unknown>;
}

const L = (key: string, params?: Record<string, string | number>): string => t(`studio.${key}`, params);

const VIEWS: View[] = ["photo", "proof", "split"];
const GUIDES: Guide[] = ["thirds", "golden", "diag", "off"];
const TONE_ICON: Record<ToneKey, string> = {
  exposure: "aperture",
  contrast: "contrast",
  highlights: "sun",
  shadows: "moon",
  saturation: "droplet",
  warmth: "thermometer",
  sharpness: "scan-line",
};
/** The ten tools that have a chosen form in af-icon: the open one is drawn filled. */
const FILLED_TOOL: Record<string, string> = {
  helper: "help",
  amount: "strength",
  exposure: "exposure",
  contrast: "contrast",
  highlights: "highlights",
  shadows: "shadows",
  saturation: "saturation",
  warmth: "warmth",
  sharpness: "sharpness",
};
/** The glyph of a level 2 tool: its chosen af-icon form (filled while open), else the line icon; both at the 22 px stroke of 1.5. */
export const toolGlyph = (id: string, lucide: string, open: boolean): string => {
  const own = FILLED_TOOL[id];
  return own ? `<af-icon name="${own}" size="22" stroke-width="1.5"${open ? " filled" : ""}></af-icon>` : icon(lucide, "s22");
};

/**
 * The stage ground: the cutting mat (the judging grey with its cm grid) in every mode, so a mode
 * switch never flashes the surround; only the views Rahmen and Geteilt cross-fade to the presentation black.
 */
export const stageGround = (view: View): "cut" | "present" => (view === "photo" ? "cut" : "present");

/** A tooltip that names its key the way the caps print it: "Zuschnitt (C)", never a middle dot. */
export const tipWithKey = (label: string, key: string): string => `${label} (${key.length === 1 ? key.toUpperCase() : key})`;

/** Short layout: a phone whose panel is under 680 px tall, e.g. with Safari's bars. Upright widths only.
 *  The full narrow chrome (top bar, three levels, foot) is about 340 px, so 680 is where the stage drops under half. */
export const SHORT_BELOW = 680;

export function isShort(width: number, height: number): boolean {
  return width < 600 && height > 0 && height < SHORT_BELOW;
}

/** Side layout: a phone held sideways. Under 500 px the stacked console leaves no picture, so it stands beside the
 *  stage as a phone-wide column and wears the short narrow chrome. */
export const SIDE_BELOW = 500;

/** From 568 (the smallest phone held sideways): the view plate keeps its width, the column gives up the rest
 *  (studio-fit.css). Narrower panels have no room for both and stay stacked. */
export function isSide(width: number, height: number): boolean {
  return width >= 568 && height > 0 && height < SIDE_BELOW;
}

/**
 * What the save slot and the main action show. With frames ticked: quiet Speichern, or the status
 * "Gespeichert" once nothing is left to save, beside the split send. Without: quiet "Rahmen wählen" beside a primary Speichern.
 * Opened from a frame (`showing`): one primary "Speichern und zeigen" that saves and sends to that frame.
 */
export function slotView(
  save: "clean" | "dirty" | "saving" | "saved" | "error",
  targets: number,
  showing = false,
): { save: boolean; pick: boolean; status: boolean; main: "send" | "save" | "show"; busy: boolean } {
  const busy = save === "saving";
  const settled = save === "clean" || save === "saved";
  const withFrames = targets > 0;
  /* opened from a frame: saving is showing, so the one primary action sends and nothing saves quietly */
  if (showing && withFrames) return { save: false, pick: false, status: false, main: "show", busy };
  return { save: withFrames && (!settled || busy), pick: !withFrames, status: withFrames && settled, main: withFrames ? "send" : "save", busy };
}

export function mountStudio(H: StudioHost): StudioApi {
  const root = H.root;
  const $ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = root): T => r.querySelector<T>(s)!;
  const $$ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = root): T[] => [...r.querySelectorAll<T>(s)];
  const app = $("#app");
  const RM = matchMedia("(prefers-reduced-motion: reduce)");
  const reduced = (): boolean => RM.matches;
  /* shortcuts exist with a fine pointer or once a hardware key was pressed; a bare touch screen has none */
  let sawKeys = false;
  const hasKeys = (): boolean => sawKeys || !coarse();
  const fmt1 = { format: (v: number): string => formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) };
  const fmt0 = { format: (v: number): string => formatNumber(v, { maximumFractionDigits: 0 }) };
  const signed = (v: number, digits = 0): string => {
    const r = digits ? Math.round(v * 10) / 10 : Math.round(v);
    if (r === 0) return digits ? fmt1.format(0) : "0";
    const s = digits ? fmt1.format(Math.abs(r)) : fmt0.format(Math.abs(r));
    return (r > 0 ? "+" : MINUS) + s;
  };
  const deg = (v: number): string => `${signed(v, 1)}°`;
  const TARGETS = H.targets;
  const disposers: (() => void)[] = [];
  const listen = <K extends keyof WindowEventMap>(target: Window | Document, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions | boolean): void => {
    target.addEventListener(type, fn as EventListener, opts);
    disposers.push(() => target.removeEventListener(type, fn as EventListener, opts));
  };

  /* ---------------------------------------------------------------- state */
  const S = {
    img: null as null | { el: HTMLImageElement; w: number; h: number; title: string; origW: number; origH: number },
    rec: clone(H.draft ?? H.recipe),
    saved: clone(H.recipe),
    sessionStart: clone(H.draft ?? H.recipe),
    rev: H.rev,
    auto: { on: false, prev: 0 },
    hist: [] as Step[],
    hi: 0,
    tool: (H.tool ?? "crop") as Tool,
    target: H.target,
    view: "photo" as View,
    overview: false,
    compare: null as Compare,
    divider: 0.5,
    guide: "off" as Guide,
    safe: false,
    singleKeys: true,
    clean: false,
    nItem: { crop: "straighten", light: "exposure", finish: "mat" } as Record<Tool, string>,
    perspAxis: "pv" as "pv" | "ph",
    seenProof: false,
    tipShown: false,
    solo: null as ToneKey | null,
    size: "wide" as Size,
    short: false,
    tiny: false,
    lay: null as Layout | null,
    g: {} as {
      resize?: { rect: Rect; s: number; a: Vec } | null;
      cDisp?: Vec | null;
      cRaw?: Vec | null;
      zRaw?: number | null;
      pan?: boolean;
      glide?: { v: Vec; t: number; t0: number } | null;
      alt?: boolean;
      limitSaid?: boolean;
    },
    interacting: false,
    dialMoving: false,
    snap: null as null | { x: boolean; y: boolean },
    zoomSnapped: false,
    v: { k: 1, ox: 0, oy: 0 },
    dispRect: null as Rect | null,
    save: "clean" as "clean" | "dirty" | "saving" | "saved" | "error",
    destroyed: false,
  };
  const coverCache = new Map<string, number>();
  const resume = H.resume;
  if (resume) {
    Object.assign(S, pick(resume));
    for (const x of TARGETS) x.send = resume.sends.includes(x.id);
  }

  const env: Env = {
    app,
    root,
    reduced,
    tween: (dur, ease, fn, done) => tween(dur, ease, fn, done),
    tick: () => tick(),
    box: () => app.getBoundingClientRect(),
  };
  const ui = new Popups(env);
  const announce = (text: string, assertive = false): void => ui.announce(text, assertive);
  let lastTick = 0;
  function tick(): void {
    const now = performance.now();
    if (now - lastTick < 120 || reduced()) return;
    lastTick = now;
    try {
      navigator.vibrate?.(8);
    } catch {
      /* no haptics */
    }
  }

  /* ---------------------------------------------------------------- model helpers */
  const geo = (): Geo => ({ w: S.img!.w, h: S.img!.h, rec: S.rec });
  const ratio = (): number => S.img!.origW / S.img!.w;
  const activeTarget = (): StudioTarget => TARGETS.find((x) => x.id === S.target) ?? TARGETS[0]!;
  const aspectOf = (x: StudioTarget): Aspect => (x.orient === "portrait" ? "3:4" : "4:3");
  const asp = (): Aspect => aspectOf(activeTarget());
  const orientWord = (x: StudioTarget): string => L(x.orient === "portrait" ? "portrait" : "landscape");
  const dimsO = (): Vec => dimsOf(geo());
  const OtoP = (x: number, y: number): Vec => OtoPOf(geo(), x, y);
  const matPct = (): number => (S.rec.mat ? S.rec.mat.pct : activeTarget().mat);
  /* the mat a crop is saved under: the edit's own, else the open target's, else that of a frame of the aspect */
  const savedMat = (key: Aspect): number =>
    S.rec.mat?.pct ?? (key === asp() ? activeTarget() : (TARGETS.find((x) => x.send && aspectOf(x) === key) ?? TARGETS.find((x) => x.frame && aspectOf(x) === key)))?.mat ?? 0;
  const matColor = (): string => matCss(S.rec.mat?.color ?? "white");
  const getCrop = (key = asp()): ReturnType<typeof getCropOf> => getCropOf(geo(), key);
  const setCrop = (c: Vec, z: number, key = asp()): void => setCropOf(geo(), c, z, key);
  function rectFor(key = asp(), pct = matPct()): Rect & { mat: number } {
    const sc = S.lay![key].screen;
    const m = (pct / 100) * Math.min(sc.w, sc.h);
    return { x: sc.x + m, y: sc.y + m, w: sc.w - 2 * m, h: sc.h - 2 * m, mat: m };
  }
  const shapeOf = (key = asp()): CropShape => (S.rec.fit === "contain" ? (S.rec.crops[key]?.ar ?? "frame") : "frame");
  /** The crop box: the picture area under Füllen, the crop's aspect centred in it under Einpassen. */
  const boxFor = (key = asp(), pic: Rect = rectFor(key)): Rect => (shapeOf(key) === "frame" ? pic : boxIn(pic, cropRatio(geo(), key)));
  const solve = (key = asp(), rect: Rect = boxFor(key)): Solution => solveOf(geo(), key, rect, ratio(), coverCache);
  const upscale = (sol = solve()): number => upscaleOf(sol, ratio());
  const zoomPct = (): number => {
    const sol = solve();
    return Math.round((sol.s / sol.sFill0) * 100);
  };
  function normalizeActive(): void {
    const c = S.rec.crops[asp()];
    if (!c || !S.img || !S.lay) return;
    const sol = solve();
    if (shifted(getCrop().c, sol.c, sol.s)) setCrop(sol.c, c.z);
  }
  function computeLayout(): void {
    const area = $("#bezelArea");
    const AW = area.clientWidth;
    const AH = area.clientHeight;
    const margin = S.size === "narrow" ? 16 : S.size === "medium" ? 32 : 48;
    /* the view plate has its own row under the bezel area, so it never covers the crop or a handle */
    const ah = AH;
    const out = {} as Layout;
    for (const key of ["3:4", "4:3"] as Aspect[]) {
      const [sw, sh] = CM[key];
      // room for the largest frame any target of this aspect is drawn in, so switching targets never moves the crop
      let ex = 1;
      let ey = 1;
      for (const x of TARGETS) {
        if (aspectOf(x) !== key) continue;
        const f = stageFrame(stageLook(x), sw, sh);
        ex = Math.max(ex, f.w / sw);
        ey = Math.max(ey, f.h / sh);
      }
      const ppc = Math.max(1, Math.min((AW - 2 * margin) / (sw * ex), (ah - 2 * margin) / (sh * ey)));
      const w = sw * ppc;
      const h = sh * ppc;
      out[key] = { ppc, screen: { x: (AW - w) / 2, y: (ah - h) / 2, w, h } };
    }
    S.lay = { ...out, AW, AH };
  }

  /* ---------------------------------------------------------------- frame loop */
  const tweens = new Set<Tween>();
  function tween(dur: number, ease: (t: number) => number, fn: (e: number) => void, done?: () => void): Tween {
    const tw: Tween = { t0: performance.now(), dur: reduced() ? 0 : dur, ease, fn, done };
    tweens.add(tw);
    requestRender();
    return tw;
  }
  const cancelTween = (tw: Tween | null): void => {
    if (tw) tweens.delete(tw);
  };
  let rafId = 0;
  function requestRender(): void {
    if (!rafId && !S.destroyed) rafId = requestAnimationFrame(frame);
  }
  /** Work for the next frame; an editor closed in between has no elements left to measure. */
  const onNextFrame = (work: () => void): number => requestAnimationFrame(() => S.destroyed || work());
  const relayout = (): void => {
    computeLayout();
    requestRender();
  };
  let cur: Drawn | null = null;
  let curAnim: Tween | null = null;
  let viewBlend = 0;
  let viewAnim: Tween | null = null;
  const afterFrame: (() => void)[] = [];

  function modelTarget(): Drawn {
    const key = asp();
    const pic = rectFor(key);
    if (S.g.resize) return { ...S.g.resize, pic, th: S.rec.angle, extra: 0, mat: pic.mat, key };
    const rect = boxFor(key, pic);
    const sol = solve(key, rect);
    return { rect, pic, s: sol.s, a: S.g.cDisp || sol.c, th: S.rec.angle, extra: 0, mat: pic.mat, key };
  }
  const lerpRect = (a: Rect, b: Rect, k: number): Rect => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: lerp(a.w, b.w, k), h: lerp(a.h, b.h, k) });
  const lerpState = (a: Drawn, b: Drawn, k: number): Drawn => ({
    rect: lerpRect(a.rect, b.rect, k),
    pic: lerpRect(a.pic, b.pic, k),
    s: Math.exp(lerp(Math.log(a.s), Math.log(b.s), k)),
    a: [lerp(a.a[0], b.a[0], k), lerp(a.a[1], b.a[1], k)],
    th: lerp(a.th, b.th, k),
    extra: lerp(a.extra || 0, b.extra || 0, k),
    mat: lerp(a.mat, b.mat, k),
    key: b.key,
  });
  function animateFrom(from: Drawn, dur = DUR.slow, ease = EASE.out, { crossfade = false } = {}): void {
    cancelTween(curAnim);
    if (reduced()) {
      if (crossfade) ghostFade();
      curAnim = null;
      requestRender();
      return;
    }
    curAnim = tween(
      dur,
      ease,
      (e) => {
        cur = lerpState(from, modelTarget(), e);
      },
      () => {
        curAnim = null;
      },
    );
  }
  function stopAnim(): void {
    cancelTween(curAnim);
    curAnim = null;
  }

  /* overview "Gesamtes Foto": zoom the stage view, not the crop */
  function overviewTarget(d: Drawn): { k: number; ox: number; oy: number } {
    const [Wo, Ho] = dimsO();
    const rc = [d.rect.x + d.rect.w / 2, d.rect.y + d.rect.h / 2] as Vec;
    const r = A.rot(rad(d.th + (d.extra || 0)));
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const [x, y] of [
      [0, 0],
      [Wo, 0],
      [Wo, Ho],
      [0, Ho],
    ] as Vec[]) {
      const [px, py] = OtoP(x, y);
      const [qx, qy] = A.ap(r, (px - d.a[0]) * d.s, (py - d.a[1]) * d.s);
      x0 = Math.min(x0, rc[0] + qx);
      x1 = Math.max(x1, rc[0] + qx);
      y0 = Math.min(y0, rc[1] + qy);
      y1 = Math.max(y1, rc[1] + qy);
    }
    const { AW, AH } = S.lay!;
    const m = S.size === "narrow" ? 20 : 40;
    const k = Math.min(1, (AW - 2 * m) / (x1 - x0), (AH - 2 * m) / (y1 - y0));
    return { k, ox: AW / 2 - (k * (x0 + x1)) / 2, oy: AH / 2 - (k * (y0 + y1)) / 2 };
  }
  function setOverview(on: boolean): void {
    if (S.overview === on) return;
    S.overview = on;
    $("#stage").dataset.overview = on ? "on" : "off";
    $$("[data-ov-btn]").forEach((b) => setPressed(b, on));
    const from = viewBlend;
    cancelTween(viewAnim);
    if (reduced()) {
      ghostFade();
      viewBlend = on ? 1 : 0;
      requestRender();
    } else
      viewAnim = tween(DUR.slow, EASE.out, (e) => {
        viewBlend = lerp(from, on ? 1 : 0, e);
      });
    announce(on ? L("overview") : L("frameView"));
    updateChrome();
  }

  /* cross-fade the previous frame over the new one (flip, reduced-motion jumps) */
  function ghostFade(): void {
    const g = $<HTMLCanvasElement>("#ghost");
    const glc = $<HTMLCanvasElement>("#gl");
    g.width = glc.width;
    g.height = glc.height;
    g.style.width = glc.style.width;
    g.style.height = glc.style.height;
    const ctx = g.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, g.width, g.height);
    ctx.drawImage(glc, 0, 0);
    g.getAnimations().forEach((a) => a.cancel());
    g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduced() ? DUR.fast : DUR.base, easing: EASE_CSS.std });
  }

  let gridTimer = 0;
  let gridOn = false;
  let strGridOn = false;
  function showGrid(kind?: "straighten"): void {
    if (kind === "straighten") strGridOn = true;
    else gridOn = true;
    clearTimeout(gridTimer);
    requestRender();
  }
  function fadeGridLater(): void {
    clearTimeout(gridTimer);
    gridTimer = window.setTimeout(() => {
      gridOn = false;
      strGridOn = false;
      requestRender();
    }, DUR.grid);
  }

  /* ---------------------------------------------------------------- renderer */
  const R = new Renderer($<HTMLCanvasElement>("#gl"));
  let lutKey = "";
  /* the browser may take the graphics context away (a phone in the background, a driver reset): rebuild, no data is lost */
  R.onContextLost = (lost) => {
    if (lost) {
      showNotice("glLost", L("previewRebuilding"));
      return;
    }
    hideNotice("glLost");
    lutKey = "";
    proofState.key = "";
    requestRender();
  };
  function syncTone(): void {
    const { tone, levels, amount } = effectiveTone(S.rec, S.solo);
    const key = JSON.stringify([tone, levels, amount]);
    if (key === lutKey) return;
    lutKey = key;
    R.setTone(buildLut(tone, levels, amount), 1 + tone.saturation / 100, tone.sharpness / 100);
  }
  /* model px -> P for the drawn state d */
  const m2p = (d: Drawn): Affine => {
    const rc = [d.rect.x + d.rect.w / 2, d.rect.y + d.rect.h / 2] as Vec;
    return A.mul(A.tr(d.a[0], d.a[1]), A.mul(A.sc(1 / d.s), A.mul(A.rot(-rad(d.th)), A.tr(-rc[0], -rc[1]))));
  };
  function params(d: Drawn, f2m: Affine, { toneOn = true, original = false, outA = 0.28 } = {}): DrawParams {
    const { w, h } = S.img!;
    let M2P: Affine;
    let O2U: Affine;
    let k: [number, number, number, number] = [0, 0, 1, 0];
    let oc: Vec = [0, 0];
    if (original) {
      /* the full original, contained in the picture area */
      const sc = Math.min(d.rect.w / w, d.rect.h / h);
      M2P = A.mul(A.tr(w / 2, h / 2), A.mul(A.sc(1 / sc), A.tr(-(d.rect.x + d.rect.w / 2), -(d.rect.y + d.rect.h / 2))));
      O2U = A.sc(1 / w, 1 / h);
    } else {
      M2P = m2p(d);
      O2U = A.mul(A.sc(1 / w, 1 / h), A.inv(srcToO(geo())));
      const [Wo, Ho] = dimsO();
      const [ka, kb] = keyK(S.rec);
      if (ka || kb) {
        k = [ka, kb, Math.max(Wo, Ho), 1];
        oc = [Wo / 2, Ho / 2];
      }
    }
    const step = Math.max(1, 1 / (d.s || 1));
    syncTone();
    return { f2m, m2p: M2P, o2u: O2U, k, oc, rect: d.rect, outA: original ? 0 : outA, inA: 1, toneOn, texel: [step / w, step / h] };
  }
  function drawScreen(d: Drawn, v: { k: number; ox: number; oy: number }, opt: { toneOn: boolean; original: boolean; outA: number }): void {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const { AW, AH } = S.lay!;
    const Hd = Math.round(AH * dpr);
    const toCss: Affine = [1 / dpr, 0, 0, 0, -1 / dpr, Hd / dpr];
    const toModel = A.mul(A.sc(1 / v.k), A.tr(-v.ox, -v.oy));
    R.drawScreen(params(d, A.mul(toModel, toCss), opt), AW, AH, dpr);
  }
  /* the picture area at frame resolution, rows top to bottom */
  function renderPixels(d: Drawn, FW: number, FH: number): Uint8Array | null {
    const r = d.rect;
    const p = params({ ...d, s: (d.s * FW) / r.w }, [r.w / FW, 0, r.x, 0, r.h / FH, r.y], { outA: 0 });
    p.m2p = m2p(d);
    return R.renderPixels(p, FW, FH);
  }

  /* full: the dithered frame-resolution proof, kept so the screen copy can be rebuilt without dithering again */
  const proofState = { key: "", timer: 0, shown: "", full: null as { px: Uint8ClampedArray; W: number; H: number } | null };
  function proofSize(d: Drawn, fast: boolean): Vec {
    const sc = S.lay![asp()].screen;
    const [FWs, FHs] = FRAME_PX[asp()];
    const f = fast ? 0.25 : 1;
    return [Math.max(8, Math.round(((FWs * d.rect.w) / sc.w) * f)), Math.max(8, Math.round(((FHs * d.rect.h) / sc.h) * f))];
  }
  function paintProof(px: Uint8ClampedArray, W: number, H: number, inspect: boolean): void {
    const cv = $<HTMLCanvasElement>("#proof");
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    cv.getContext("2d")?.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, W, H), 0, 0);
    cv.classList.toggle("inspect", inspect);
  }
  /* the full proof at the size it has on screen: area-averaged when smaller than the frame (the dots blend like on
     the panel), 1:1 and pixelated above 100 % so the dither stays inspectable */
  function showProof(): void {
    const f = proofState.full;
    const r = S.dispRect;
    if (!f || !r) return;
    const dpr = devicePixelRatio || 1;
    const w = Math.round(r.w * dpr);
    const h = Math.round(r.h * dpr);
    const key = `${w}x${h}`;
    if (key === proofState.shown) return;
    proofState.shown = key;
    if (w >= f.W || h >= f.H) paintProof(f.px, f.W, f.H, true);
    else paintProof(boxDownsample(f.px, f.W, f.H, Math.max(1, w), Math.max(1, h)), Math.max(1, w), Math.max(1, h), false);
  }
  function updateProof(d: Drawn, fast: boolean): void {
    const cv = $<HTMLCanvasElement>("#proof");
    const [FW, FH] = proofSize(d, fast);
    const px = renderPixels(d, FW, FH);
    if (!px) return;
    const out = dither(px, FW, FH);
    cv.classList.toggle("computing", fast && !reduced());
    if (fast) {
      proofState.full = null;
      proofState.shown = "";
      paintProof(out, FW, FH, true);
      return;
    }
    proofState.full = { px: out, W: FW, H: FH };
    proofState.shown = "";
    showProof();
  }
  function updateProofFull(): void {
    if (!cur || S.view === "photo" || S.compare || S.destroyed) return;
    const busy = S.interacting || S.g.pan || S.g.resize || S.dialMoving || curAnim || (viewAnim && tweens.has(viewAnim));
    if (busy) {
      proofState.timer = window.setTimeout(updateProofFull, 180);
      return;
    }
    updateProof({ ...cur, th: cur.th + (cur.extra || 0) }, false);
  }

  function frame(now: number): void {
    rafId = 0;
    for (const tw of [...tweens]) {
      const p = tw.dur ? Math.min(1, (now - tw.t0) / tw.dur) : 1;
      tw.fn(tw.ease(p));
      if (p >= 1) {
        tweens.delete(tw);
        tw.done?.();
      }
    }
    if (S.g.glide) stepGlide(now);
    if (!S.img || !S.lay || !R.ready) return;
    if (!curAnim || !cur) cur = modelTarget();
    const d = cur;
    const ov = viewBlend > 0 ? overviewTarget(d) : { k: 1, ox: 0, oy: 0 };
    const v = { k: lerp(1, ov.k, viewBlend), ox: lerp(0, ov.ox, viewBlend), oy: lerp(0, ov.oy, viewBlend) };
    S.v = v;
    const dd = { ...d, th: d.th + (d.extra || 0) };
    // the photo beyond the crop: clearly dimmed context while the crop moves and in the overview, hidden at rest,
    // so it never reads as grey and blue strips around the frame
    const outA = S.overview ? 0.55 : S.interacting || S.g.pan || S.g.resize ? 0.44 : 0;
    const compare = S.compare;
    drawScreen(dd, v, { toneOn: compare !== "original" && compare !== "crop", original: compare === "original", outA });
    placeStage(d, v);
    const wantProof = S.view !== "photo" && !compare;
    const pc = $("#proof");
    pc.classList.toggle("on", wantProof);
    if (wantProof) {
      const key = JSON.stringify([S.rec, dd.rect, dd.s, dd.a, dd.th, S.size, S.target]);
      if (key !== proofState.key) {
        proofState.key = key;
        updateProof(dd, true);
        clearTimeout(proofState.timer);
        proofState.timer = window.setTimeout(updateProofFull, 180);
      }
    }
    if (wantProof) showProof();
    for (const f of afterFrame) f();
    if (tweens.size || S.g.glide) requestRender();
  }

  /* place bezel, mat, handles, overlays, chips, rulers and grid for the drawn state */
  let rulerKey = "";
  let gridKey = "";
  function placeStage(d: Drawn, v: { k: number; ox: number; oy: number }): void {
    const k = v.k;
    const r = { x: v.ox + d.rect.x * k, y: v.oy + d.rect.y * k, w: d.rect.w * k, h: d.rect.h * k };
    const pr = { x: v.ox + d.pic.x * k, y: v.oy + d.pic.y * k, w: d.pic.w * k, h: d.pic.h * k };
    S.dispRect = r;
    const m = d.mat * k;
    const scr = { x: pr.x - m, y: pr.y - m, w: pr.w + 2 * m, h: pr.h + 2 * m };
    placeBackground(pr, r, d.key);
    $("#frameBox").style.opacity = S.overview ? "0" : "1";
    /* the target's frame in true proportions around the screen; its window is masked open (studio.css .bezel),
       the padding keeps the rim outside the face */
    const look = stageLook(activeTarget());
    const fr = stageFrame(look, scr.w, scr.h);
    const bz = $("#bezel") as AfFrame;
    /* a frame of unknown colour is an outline exactly on the screen: af-frame would draw it around its own window,
       whose aspect is not quite the screen's, so it would stand off the picture on two sides */
    const outlineOnly = look.color === "other";
    bz.style.visibility = outlineOnly ? "hidden" : "";
    const ol = $("#outline");
    Object.assign(ol.style, { left: `${scr.x}px`, top: `${scr.y}px`, width: `${scr.w}px`, height: `${scr.h}px`, display: outlineOnly ? "block" : "none" });
    if (bz.scale !== fr.scale) bz.scale = fr.scale;
    const pad = 2;
    Object.assign(bz.style, { left: `${scr.x + scr.w / 2 - fr.w / 2 - pad}px`, top: `${scr.y + scr.h / 2 - fr.h / 2 - pad}px`, padding: `${pad}px` });
    bz.style.setProperty("--_hole-w", `${fr.holeW}px`);
    bz.style.setProperty("--_hole-h", `${fr.holeH}px`);
    const mt = $("#matte");
    Object.assign(mt.style, { left: `${scr.x}px`, top: `${scr.y}px`, width: `${scr.w}px`, height: `${scr.h}px`, padding: `${m}px`, display: m > 0.5 ? "block" : "none" });
    mt.style.setProperty("--mat-w", `${m}px`);
    mt.style.setProperty("--mat-color", matColor());
    const pos = (el: HTMLElement | SVGElement, rr: Rect): void => {
      Object.assign(el.style, { left: `${rr.x}px`, top: `${rr.y}px`, width: `${rr.w}px`, height: `${rr.h}px` });
    };
    pos($("#handles"), r);
    pos($("#proof"), r);
    const ovl = root.querySelector<SVGSVGElement>("#overlay")!;
    pos(ovl, r);
    drawOverlay(ovl, r);
    /* rulers and mat true to the frame: 1 cm = ppc */
    const [sw, sh] = CM[d.key];
    const ppc = (scr.w + scr.h) / (sw + sh);
    /* the cutting mat at the rulers' scale and origin, also on a phone where the rulers give way; rebuilt only
       when the scale, the origin or the ground's size changes, so dragging the crop never repaints it */
    const gc = $("#groundCut");
    const gw = gc.clientWidth;
    const gh = gc.clientHeight;
    const gk = [scr.x, scr.y, ppc, gw, gh].map((n) => n.toFixed(1)).join("|");
    if (gk !== gridKey) {
      gridKey = gk;
      gc.innerHTML = matGridHtml(scr, ppc, gw, gh);
      gc.dataset.scale = "true";
    }
    const cO = $("#chipOriginal");
    const cF = $("#chipFoto");
    const cP = $("#chipProof");
    cO.textContent = S.compare === "crop" ? L("originalInCrop") : L("original");
    cO.classList.toggle("on", !!S.compare);
    cF.classList.toggle("on", S.view === "split" && !S.compare);
    cP.classList.toggle("on", S.view !== "photo" && !S.compare);
    const inset = 10;
    Object.assign(cO.style, { left: `${r.x + inset}px`, top: `${r.y + inset}px` });
    Object.assign(cF.style, { left: `${r.x + inset}px`, top: `${r.y + inset}px` });
    cP.style.top = `${r.y + inset}px`;
    cP.style.left = `${r.x + r.w - inset - cP.offsetWidth}px`;
    /* a narrow picture has no room for both side by side: "Foto" moves to the foot of its half, clear of the grip */
    if (S.view === "split" && cF.offsetWidth + cP.offsetWidth + 3 * inset > r.w) cF.style.top = `${r.y + r.h - inset - cF.offsetHeight}px`;
    const dv = $("#divider");
    Object.assign(dv.style, { left: `${r.x + r.w * S.divider}px`, top: `${r.y}px`, height: `${r.h}px` });
    $("#proof").style.clipPath = S.view === "split" ? `inset(0 0 0 ${S.divider * 100}%)` : "none";
    const el = $("#rulers");
    if (S.size === "narrow") {
      el.innerHTML = "";
      rulerKey = "";
      return;
    }
    /* a true frame is thicker on one axis than on the other, so each axis has its own rim */
    const rim = { x: (fr.w - scr.w) / 2, y: (fr.h - scr.h) / 2 };
    const key = [scr.x, scr.y, ppc, rim.x, rim.y].map((n) => n.toFixed(1)).join("|");
    if (key === rulerKey) return;
    rulerKey = key;
    el.innerHTML = rulerHtml(scr, rim, ppc, sw, sh);
  }
  /* Einpassen: the background fills the picture area around the crop */
  let blurKey = "";
  function placeBackground(pr: Rect, r: Rect, key: Aspect): void {
    const el = $("#fitBg");
    const on = S.rec.fit === "contain" && !S.overview && !S.compare;
    el.hidden = !on;
    if (!on) return;
    Object.assign(el.style, {
      left: `${pr.x}px`,
      top: `${pr.y}px`,
      width: `${pr.w}px`,
      height: `${pr.h}px`,
      padding: `${Math.max(0, r.y - pr.y)}px ${Math.max(0, pr.x + pr.w - r.x - r.w)}px ${Math.max(0, pr.y + pr.h - r.y - r.h)}px ${Math.max(0, r.x - pr.x)}px`,
    });
    const blur = S.rec.bg === "blur";
    el.dataset.bg = S.rec.bg;
    el.style.setProperty("--bg", blur ? "transparent" : matCss(S.rec.bg as MatColor));
    const cv = $<HTMLCanvasElement>("#fitBlur");
    cv.hidden = !blur;
    if (!blur || !S.img) return;
    /* the frame blurs with radius 24 at its own pixel size; on screen that scales with the picture area */
    cv.style.setProperty("--blur", ((24 * pr.w) / FRAME_PX[key][0]).toFixed(1));
    const cw = Math.max(8, Math.round(pr.w / 4));
    const ch = Math.max(8, Math.round(pr.h / 4));
    /* the server blurs the toned photo, so the tone is part of what the small copy shows (sharpness is not) */
    const { tone, levels, amount } = effectiveTone(S.rec);
    const bk = [cw, ch, S.rec.q, S.rec.fh, S.rec.fv, tone.exposure, tone.contrast, tone.highlights, tone.shadows, tone.saturation, tone.warmth, amount, JSON.stringify(levels)].join("|");
    if (bk === blurKey) return;
    blurKey = bk;
    cv.width = cw;
    cv.height = ch;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const [Wo, Ho] = dimsO();
    const kk = Math.max(cw / Wo, ch / Ho);
    const m = A.mul([kk, 0, (cw - Wo * kk) / 2, 0, kk, (ch - Ho * kk) / 2], srcToO(geo()));
    ctx.setTransform(m[0], m[3], m[1], m[4], m[2], m[5]);
    ctx.drawImage(S.img.el, 0, 0, S.img.w, S.img.h);
    try {
      const px = ctx.getImageData(0, 0, cw, ch);
      toneRgba(px.data, S.rec);
      ctx.putImageData(px, 0, 0);
    } catch {
      /* shortcut: a canvas the browser marks as cross-origin cannot be read, so the blur stays untoned; none today, the display copy is same-origin */
    }
  }
  function drawOverlay(svg: SVGSVGElement, r: Rect): void {
    const { w, h } = r;
    let s = "";
    const two = (x1: number, y1: number, x2: number, y2: number): string =>
      `<line class="l2" x1="${x1 + 1}" y1="${y1 + 1}" x2="${x2 + 1}" y2="${y2 + 1}"/><line class="l1" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    const lines = (fs: number[]): string => fs.map((f) => two(Math.round(w * f), 0, Math.round(w * f), h) + two(0, Math.round(h * f), w, Math.round(h * f))).join("");
    const thirds = gridOn && !S.compare;
    s += `<g class="g" style="opacity:${thirds ? 1 : 0}">${lines([1 / 3, 2 / 3])}</g>`;
    s += `<g class="g" style="opacity:${strGridOn && !S.compare ? 0.35 : 0}">${lines([1, 2, 3, 4, 5, 6, 7].map((i) => i / 8))}</g>`;
    if (S.guide !== "off" && !S.compare) {
      if (S.guide === "thirds" && !thirds) s += lines([1 / 3, 2 / 3]);
      if (S.guide === "golden") s += lines([0.382, 0.618]);
      if (S.guide === "diag") s += two(0, 0, w, h) + two(w, 0, 0, h);
    }
    if (S.safe && !S.compare) {
      const i = Math.round(0.03 * Math.min(w, h));
      s += `<rect class="safe2" x="${i + 1}" y="${i + 1}" width="${w - 2 * i}" height="${h - 2 * i}"/><rect class="safe1" x="${i}" y="${i}" width="${w - 2 * i}" height="${h - 2 * i}"/>`;
    }
    if (S.snap && !S.compare) {
      if (S.snap.x)
        s += `<line class="snap2" x1="${w / 2}" y1="0" x2="${w / 2}" y2="${h}"/><line class="snap1" x1="${w / 2}" y1="0" x2="${w / 2}" y2="${h}"/><rect class="snapmark" x="${w / 2 - 1.5}" y="${h / 2 - 6}" width="3" height="12"/>`;
      if (S.snap.y)
        s += `<line class="snap2" x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}"/><line class="snap1" x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}"/><rect class="snapmark" x="${w / 2 - 6}" y="${h / 2 - 1.5}" width="12" height="3"/>`;
    }
    svg.setAttribute("viewBox", `0 0 ${Math.max(1, w)} ${Math.max(1, h)}`);
    svg.setAttribute("width", String(w));
    svg.setAttribute("height", String(h));
    svg.innerHTML = s;
  }
  let msgT = 0;
  function stageMsg(text: string, ms = 3000): void {
    const el = $("#stageMsg");
    el.textContent = text;
    el.classList.add("on");
    clearTimeout(msgT);
    msgT = window.setTimeout(() => el.classList.remove("on"), ms);
  }
  /** A lasting notice in the tool column (af-notice, neutral); `dismissible` adds a close button, else it clears with its condition. */
  function showNotice(key: string, text: string, dismissible = false): void {
    const box = $("#cNotices");
    if (box.querySelector(`[data-key="${key}"]`)) return;
    const n = document.createElement("af-notice") as AfNotice;
    n.dataset.key = key;
    n.tone = "neutral";
    n.text = text;
    if (dismissible) {
      const x = document.createElement("af-icon-button");
      x.setAttribute("icon", "close");
      x.setAttribute("size", "sm");
      x.setAttribute("label", L("dismissNotice"));
      x.addEventListener("click", () => n.remove());
      n.append(x);
    }
    box.append(n);
  }
  function hideNotice(key: string): void {
    root.querySelector(`#cNotices [data-key="${key}"]`)?.remove();
  }

  /* ---------------------------------------------------------------- history */
  function histInit(): void {
    S.hist = [{ rec: clone(S.rec), label: L("start"), tool: S.tool, target: S.target }];
    S.hi = 0;
    updateChrome();
  }
  /** `raw`: the recipe is one that was stored or kept as it is, so the active crop is not re-centred into it first. */
  function commit(label: string, ctl?: string, { raw = false } = {}): void {
    if (!S.img) return;
    flushPending(ctl);
    if (!raw) normalizeActive();
    record(clone(S.rec), label, ctl);
  }
  /** One history step for `rec`, unless it equals the current one. */
  function record(rec: Recipe, label: string, ctl?: string): void {
    const top = S.hist[S.hi]!;
    if (same(top.rec, rec)) {
      updateChrome();
      return;
    }
    S.hist = S.hist.slice(0, S.hi + 1);
    S.hist.push({ rec, label, tool: S.tool, target: S.target, ctl });
    if (S.hist.length > 200) S.hist.shift();
    S.hi = S.hist.length - 1;
    setSave(isDirty() ? "dirty" : "clean");
    updateChrome();
    refreshPanel();
  }
  /* a key change waits to be committed so a run of presses is one step; it keeps the recipe it was made on */
  let coalesceT = 0;
  let pending: { rec: Recipe; label: string; ctl?: string } | null = null;
  function commitLater(label: string, ms: number, ctl?: string): void {
    if (pending && pending.ctl !== ctl) flushPending(ctl);
    clearTimeout(coalesceT);
    pending = { rec: clone(S.rec), label, ctl };
    coalesceT = window.setTimeout(() => {
      pending = null;
      commit(label, ctl);
    }, ms);
  }
  /** Record the waiting key change as its own step; one of the same control is dropped, the next commit holds it. */
  function flushPending(next?: string): void {
    const p = pending;
    if (!p) return;
    pending = null;
    clearTimeout(coalesceT);
    if (p.ctl !== next) record(p.rec, p.label, p.ctl);
  }
  /** End what still runs on a timer (a glide, a wheel zoom, a key change) and commit it, before anything reads the history. */
  function settle(): void {
    flushPending();
    if (wheelT) {
      clearTimeout(wheelT);
      wheelEnd();
    }
    if (S.g.glide) {
      S.g.glide = null;
      endPanState();
      S.g.cRaw = null;
      commit(L("move"), "pos");
    }
  }
  function applyRec(rec: Recipe, { animate = true } = {}): void {
    const from = cur ? { ...cur } : null;
    const q0 = S.rec.q;
    S.rec = clone(rec);
    S.g.cRaw = null;
    coverCache.clear();
    if (from && animate) animateFrom(from, DUR.base, EASE.out, { crossfade: q0 !== S.rec.q });
    requestRender();
    refreshPanel();
    updateChrome();
  }
  function undo(): void {
    settle();
    if (S.hi <= 0) return;
    const step = S.hist[S.hi]!;
    S.hi -= 1;
    switchContext(step);
    applyRec(S.hist[S.hi]!.rec);
    flashCtl(step.ctl);
    announce(L("undone", { label: step.label }));
    setSave(isDirty() ? "dirty" : "clean");
  }
  function redo(): void {
    settle();
    if (S.hi >= S.hist.length - 1) return;
    S.hi += 1;
    const step = S.hist[S.hi]!;
    switchContext(step);
    applyRec(step.rec);
    flashCtl(step.ctl);
    announce(L("redone", { label: step.label }));
    setSave(isDirty() ? "dirty" : "clean");
  }
  function switchContext(step: Step): void {
    const tg = TARGETS.find((x) => x.id === step.target);
    if (tg && step.target !== S.target && aspectOf(tg) !== asp()) setTarget(step.target, { silent: true });
    if (step.tool !== S.tool) setTool(step.tool);
  }
  function flashCtl(ctl?: string): void {
    if (!ctl) return;
    onNextFrame(() => {
      const el = root.querySelector(`af-tool-item[data-id="${ctl}"]`);
      if (!el) return;
      el.animate([{ background: "var(--af-pressed)" }, { background: "transparent" }], { duration: DUR.slow });
    });
  }

  /* ---------------------------------------------------------------- crop operations */
  const freeShape = (): boolean => S.rec.fit === "contain" && S.rec.crops[asp()]?.ar === "free";
  function explicit(): void {
    const cr = getCrop();
    if (cr.auto) setCrop(cr.c, cr.z);
  }
  /* pan by a screen delta (model px), soft clamp while the gesture runs */
  function panBy(dx: number, dy: number, { soft = false, snap = true } = {}): void {
    const sol = solve();
    const th = S.rec.angle;
    const raw = S.g.cRaw || sol.c;
    const [rx, ry] = A.ap(A.rot(-rad(th)), -dx / sol.s, -dy / sol.s);
    let c: Vec = [raw[0] + rx, raw[1] + ry];
    S.g.cRaw = c;
    /* centre snaps: crop centre onto photo centre, weak */
    const [Wo, Ho] = dimsO();
    let snapX = false;
    let snapY = false;
    if (snap && !S.g.alt && !th) {
      const was = S.snap || { x: false, y: false };
      const thx = (was.x ? 12 : 6) / sol.s;
      const thy = (was.y ? 12 : 6) / sol.s;
      if (Math.abs(c[0] - Wo / 2) < thx) {
        c = [Wo / 2, c[1]];
        snapX = true;
      }
      if (Math.abs(c[1] - Ho / 2) < thy) {
        c = [c[0], Ho / 2];
        snapY = true;
      }
      if ((snapX && !was.x) || (snapY && !was.y)) tick();
    }
    const cl = clampCenter(geo(), c, sol.s, th, sol.rect.w, sol.rect.h).c;
    if (snapX && Math.abs(cl[0] - c[0]) > 0.5) snapX = false;
    if (snapY && Math.abs(cl[1] - c[1]) > 0.5) snapY = false;
    S.snap = snapX || snapY ? { x: snapX, y: snapY } : null;
    /* a photo with no room that way stays as it was, an automatic crop included */
    if (shifted(cl, sol.c, sol.s, c)) setCrop(cl, getCrop().z);
    S.g.cDisp = soft && !reduced() ? [cl[0] + (c[0] - cl[0]) * 0.25, cl[1] + (c[1] - cl[1]) * 0.25] : null;
    requestRender();
  }
  function endPan(): void {
    const disp = S.g.cDisp;
    S.g.cRaw = null;
    S.g.cDisp = null;
    if (disp && cur) animateFrom({ ...cur }, DUR.base, EASE.out);
    window.setTimeout(() => {
      S.snap = null;
      requestRender();
    }, DUR.fast);
  }
  /* zoom by factor about a model point, snaps at 100 % */
  function zoomAt(factor: number, px: number, py: number, { snap = true, anim = 0 } = {}): void {
    const from = cur ? { ...cur } : null;
    const sol = solve();
    const th = S.rec.angle;
    const rect = sol.rect;
    const rc = [rect.x + rect.w / 2, rect.y + rect.h / 2] as Vec;
    S.g.zRaw = (S.g.zRaw || sol.s / sol.sFill0) * factor;
    let z = S.g.zRaw;
    if (snap && !S.g.alt) {
      const held = S.zoomSnapped;
      if (Math.abs(z - 1) < (held ? 0.06 : 0.03)) {
        if (!held) tick();
        z = 1;
        S.zoomSnapped = true;
      } else S.zoomSnapped = false;
    }
    const s1 = clamp(z * sol.sFill0, sol.sCov, sol.sMax);
    if (z * sol.sFill0 > sol.sMax + 1e-9) {
      showNotice("zoom", L("zoomLimit"));
      if (!S.g.limitSaid) {
        S.g.limitSaid = true;
        announce(L("zoomLimit"));
        tick();
      }
    } else hideNotice("zoom");
    const [ox, oy] = A.ap(A.rot(-rad(th)), (px - rc[0]) / sol.s, (py - rc[1]) / sol.s);
    const P: Vec = [sol.c[0] + ox, sol.c[1] + oy];
    const [nx, ny] = A.ap(A.rot(-rad(th)), (px - rc[0]) / s1, (py - rc[1]) / s1);
    const want: Vec = [P[0] - nx, P[1] - ny];
    const c = clampCenter(geo(), want, s1, th, rect.w, rect.h).c;
    const zUser = s1 <= sol.sCov * 1.0001 ? 1 : s1 / sol.sFill0;
    /* how far the box edge moves on the stage, for the scale reached and for the one asked for */
    const grown = (next: number): number => Math.abs(next / sol.s - 1) * Math.max(rect.w, rect.h);
    /* under straighten the cover zoom hides a smaller stored one: zooming out to it clears that */
    const hidden = factor < 1 && zUser === 1 && getCrop().z > 1;
    if (hidden || took(grown(s1), grown(z * sol.sFill0)) || shifted(c, sol.c, s1, want)) setCrop(c, Math.max(1, zUser));
    /* a pan in the same gesture goes on from the zoomed centre, not from the one before the zoom */
    if (S.g.cRaw) S.g.cRaw = c;
    root.querySelector("#zoomFig")?.classList.toggle("snapped", S.zoomSnapped);
    if (anim && from) animateFrom(from, anim, EASE.out);
    requestRender();
  }
  function zoomTo(z: number, px: number, py: number, anim = DUR.slow): void {
    const sol = solve();
    S.g.zRaw = sol.s / sol.sFill0;
    zoomAt(z / (sol.s / sol.sFill0), px, py, { snap: false, anim });
    S.g.zRaw = null;
  }
  function stageCenter(): Vec {
    const r = rectFor();
    return [r.x + r.w / 2, r.y + r.h / 2];
  }

  /* ---------------------------------------------------------------- straighten */
  function setAngle(v: number, { auto = false } = {}): void {
    S.rec.angle = clamp(Math.round(v * 10) / 10, -45, 45);
    if (!auto && S.auto.on) S.auto.on = false;
    if (coverCache.size > 2000) coverCache.clear();
    requestRender();
    syncDials();
  }
  function animateAngle(to: number, label: string, cb?: () => void): void {
    const from = S.rec.angle;
    if (from === to) {
      cb?.();
      return;
    }
    showGrid("straighten");
    tween(
      DUR.slow,
      EASE.out,
      (e) => {
        S.rec.angle = Math.round(lerp(from, to, e) * 100) / 100;
        requestRender();
        syncDials();
      },
      () => {
        S.rec.angle = to;
        fadeGridLater();
        cb?.();
        commit(label, "straighten");
      },
    );
  }
  function autoStraighten(): void {
    const a = S.auto;
    if (a.on) {
      a.on = false;
      animateAngle(a.prev, L("autoOff"));
      updateChrome();
      return;
    }
    const res = analyseTilt(S.img!.el, S.img!.w, S.img!.h);
    const sign = S.rec.fh !== S.rec.fv ? -1 : 1;
    if (!res.found) {
      ui.toast(L("noTilt"));
      announce(L("noTilt"));
      return;
    }
    const angle = res.angle * sign;
    if (Math.abs(angle) < 0.2) {
      consoleMessage(L("alreadyStraight"));
      announce(L("alreadyStraight"));
      return;
    }
    a.prev = S.rec.angle;
    animateAngle(angle, L("auto"), () => {
      S.auto.on = true;
      updateChrome();
      refreshPanel();
    });
    announce(L("autoSaid", { angle: `${angle < 0 ? MINUS : ""}${fmt1.format(Math.abs(angle))}` }));
  }

  /* ---------------------------------------------------------------- rotate 90 and flip */
  function rotate90(dir: 1 | -1): void {
    const from = cur ? { ...cur } : null;
    rotateQuarter(geo(), dir);
    coverCache.clear();
    if (from && !reduced()) {
      from.extra = (from.extra || 0) - (dir > 0 ? 90 : -90);
      const tg = modelTarget();
      from.a = tg.a;
      from.th = tg.th;
      animateFrom(from, DUR.slow, EASE.out);
    } else ghostFade();
    commit(dir > 0 ? L("rotRight") : L("rotLeft"), "rotate");
    announce(dir > 0 ? L("rotatedRight") : L("rotatedLeft"));
  }
  function flip(vertical: boolean): void {
    ghostFade();
    flipPhoto(geo(), vertical);
    coverCache.clear();
    requestRender();
    syncDials();
    commit(vertical ? L("flipV") : L("flipH"), "flip");
    announce(vertical ? L("flippedV") : L("flippedH"));
  }

  /* ---------------------------------------------------------------- target and aspect */
  function setTarget(id: string, { silent = false } = {}): void {
    if (id === S.target) return;
    settle();
    S.g.cRaw = null;
    const from = cur ? { ...cur } : null;
    const oldKey = asp();
    const oldC = solve().c;
    const [Wo, Ho] = dimsO();
    S.target = id;
    if (asp() !== oldKey && !S.rec.crops[asp()]) S.rec.focal = [oldC[0] / Wo, oldC[1] / Ho];
    if (from) {
      if (reduced()) ghostFade();
      else animateFrom(from, asp() !== oldKey ? DUR.slow : DUR.base, EASE.out);
    }
    const tg = activeTarget();
    if (!silent) announce(L("editingFor", { orient: orientWord(tg), name: tg.name }));
    renderTargets();
    updateChrome();
    if (S.tool === "finish") buildPanel();
    else refreshPanel();
    requestRender();
  }
  function flipAspect(): void {
    const other = asp() === "3:4" ? "4:3" : "3:4";
    const tg = TARGETS.find((x) => aspectOf(x) === other);
    if (tg) setTarget(tg.id);
  }

  /* ---------------------------------------------------------------- helpers */
  function setHelper(kind: HelperKind): void {
    if (S.rec.helper === kind) {
      S.rec.helper = null;
      commit(kind === "punch" ? L("punchOff") : L("balanceOff"), "helper");
      requestRender();
      return;
    }
    const lv = analyseLevels(S.img!.el, S.img!.w, S.img!.h);
    if (kind === "balance" && lv.full) {
      consoleMessage(L("balanced"));
      announce(L("balanced"));
      return;
    }
    S.rec.helper = kind;
    S.rec.levels = { black: lv.black, white: lv.white, gamma: lv.gamma };
    S.rec.amount = kind === "punch" ? 80 : 100;
    ghostFade();
    requestRender();
    commit(kind === "punch" ? L("punch") : L("balance"), "helper");
  }

  /* ---------------------------------------------------------------- resets */
  function resetSection(sec: string): void {
    const d = defaultRecipe();
    if (sec === "crop-frame") S.rec.crops[asp()] = null;
    if (sec === "crop") {
      S.rec = { ...d, tone: S.rec.tone, helper: S.rec.helper, amount: S.rec.amount, levels: S.rec.levels, mat: S.rec.mat, fit: S.rec.fit, bg: S.rec.bg };
      S.auto = { on: false, prev: 0 };
      ghostFade();
    }
    if (sec === "light") {
      S.rec.tone = d.tone;
      S.rec.helper = null;
    }
    if (sec === "finish") {
      S.rec.mat = null;
      S.rec.bg = d.bg;
      if (S.rec.fit === "contain") toCover();
    }
    coverCache.clear();
    requestRender();
    syncDials();
    commit(L("reset"));
  }
  function resetAll(): void {
    applyRec(S.sessionStart);
    commit(L("resetAll"), undefined, { raw: true });
  }
  function restoreOriginal(): void {
    applyRec(defaultRecipe());
    commit(L("restoreOriginal"));
  }

  /* ---------------------------------------------------------------- mat */
  function setMat(pct: number | null, color: MatColor | null, phase?: string): void {
    const from = cur ? { ...cur } : null;
    const cr = getCrop();
    if (pct === null) S.rec.mat = null;
    else S.rec.mat = { pct: clamp(Math.round(pct), 0, 20), color: color || S.rec.mat?.color || "white" };
    if (!cr.auto) setCrop(cr.c, cr.z);
    if (from && phase !== "move") animateFrom(from, DUR.base, EASE.out);
    requestRender();
  }

  /* ---------------------------------------------------------------- Einpassung, aspect, background */
  function setFit(fit: Fit): void {
    if (S.rec.fit === fit || !S.img || !S.lay) return;
    const from = cur ? { ...cur } : null;
    if (fit === "contain") {
      /* Einpassen opens on the whole photo: its own aspect, centred, at the largest size */
      S.rec.fit = "contain";
      for (const key of ASPECTS) S.rec.crops[key] = { cx: 0.5, cy: 0.5, z: 1, ar: "original" };
    } else toCover();
    coverCache.clear();
    if (from) animateFrom(from, DUR.base, EASE.out);
    requestRender();
    commit(L("fitStep"), "fit");
    buildBlock();
  }
  /* back to Füllen: each crop becomes the largest frame-aspect box inside it, same centre */
  function toCover(): void {
    const [Wo, Ho] = dimsO();
    const next: Partial<Record<Aspect, Recipe["crops"][Aspect]>> = {};
    for (const key of ASPECTS) {
      if (!S.rec.crops[key]) continue;
      const sol = solve(key);
      const pic = rectFor(key);
      const wf = Math.min(sol.rect.w / sol.s, (sol.rect.h / sol.s) * (pic.w / pic.h));
      next[key] = { cx: sol.c[0] / Wo, cy: sol.c[1] / Ho, z: Math.max(1, pic.w / wf / Math.max(pic.w / Wo, pic.h / Ho)) };
    }
    S.rec.fit = "cover";
    for (const key of ASPECTS) if (next[key]) S.rec.crops[key] = next[key]!;
  }
  function setShape(shape: CropShape): void {
    if (S.rec.fit !== "contain" || shapeOf() === shape || !S.img || !S.lay) return;
    const from = cur ? { ...cur } : null;
    explicit();
    const c = S.rec.crops[asp()]!;
    const shown = cropRatio(geo(), asp());
    const { ar: _ar, ratio: _ratio, ...rest } = c;
    S.rec.crops[asp()] = shape === "frame" ? { ...rest, z: 1 } : shape === "original" ? { ...rest, z: 1, ar: "original" } : { ...rest, ar: "free", ratio: freeRatio(shown) };
    coverCache.clear();
    if (from) animateFrom(from, DUR.base, EASE.out);
    requestRender();
    commit(L("aspectStep"), "aspect");
    buildBlock();
  }
  /* Breite and Höhe of a free crop in pixels of the oriented original, around the current centre */
  function setFreeSize(axis: 0 | 1, px: number): void {
    if (!freeShape() || isNaN(px)) {
      updateReadouts();
      return;
    }
    const sol = solve();
    const [Wo, Ho] = dimsO();
    const size: Vec = [sol.rect.w / sol.s, sol.rect.h / sol.s];
    size[axis] = clamp(px / ratio(), 8, axis ? Ho : Wo);
    const from = cur ? { ...cur } : null;
    S.rec.crops[asp()] = { ...S.rec.crops[asp()]!, ratio: freeRatio(size[0] / size[1]) };
    const box = boxFor();
    setCrop(sol.c, Math.max(1, box.w / size[0] / Math.max(box.w / Wo, box.h / Ho)));
    coverCache.clear();
    if (from) animateFrom(from, DUR.base);
    requestRender();
    commit(L("aspectStep"), "aspect");
    updateReadouts();
  }
  function setBackground(bg: Background): void {
    if (S.rec.bg === bg) return;
    S.rec.bg = bg;
    requestRender();
    commit(L("bgStep"), "bg");
    refreshPanel();
  }

  /* ---------------------------------------------------------------- save, send, cancel */
  /** The save slot is the state: Speichern while there is something to save, "Gespeichert" once there is not. */
  function setSave(st: "clean" | "dirty" | "saving" | "saved" | "error"): void {
    S.save = st;
    updateSlot();
    /* the local draft follows the dirty state; saved or clean means nothing to keep */
    clearTimeout(draftT);
    if (st === "dirty") draftT = window.setTimeout(() => isDirty() && keepDraft(), 500);
    else if (st === "saved") {
      // a saved edit makes an offered older draft moot
      clearDraft(H.id);
      offer.close();
    } else if (st === "clean" && !offer.offered) clearDraft(H.id);
  }
  let draftT = 0;
  /* the recipe, its base revision and the last undo steps, so a reload resumes the edit */
  function keepDraft(): void {
    writeDraft(H.id, { rec: clone(S.rec), baseRev: S.rev, at: Date.now(), ...historyTail(S.hist, S.hi) });
  }
  const offer = new DraftOffer({
    id: H.id,
    banner: $("#draftBanner"),
    text: $("#draftText"),
    state: S,
    settle: () => settle(),
    applyRec: (rec) => applyRec(rec),
    step: (label) => commit(label, undefined, { raw: true }),
    synced: () => {
      setSave(isDirty() ? "dirty" : "clean");
      updateChrome();
    },
    isDirty: () => isDirty(),
    keepDraft,
  });
  /* an unsaved edit from an earlier visit: a banner at the top of the stage offers it */
  function offerDraft(): void {
    pruneDrafts();
    const d = resume ? resume.offered : readDraft(H.id);
    if (!d || (!resume && (H.draft || same(d.rec, S.saved)))) return;
    const when = `${dateFormat(dateLocale(), { day: "numeric", month: "short" }).format(d.at)}, ${formatClock(d.at)}`;
    offer.show(d, L("draftFound", { when }));
  }
  /* reload or tab close with unsaved changes asks the browser's question */
  const onBeforeUnload = (e: BeforeUnloadEvent): void => {
    if (!isDirty() || closing) return;
    keepDraft();
    e.preventDefault();
  };
  window.addEventListener("beforeunload", onBeforeUnload);
  disposers.push(() => window.removeEventListener("beforeunload", onBeforeUnload));
  const isDirty = (): boolean => !!S.img && !same(S.rec, S.saved);
  /** The H.save request in flight (it ends before any conflict dialog); resolves to whether the recipe is stored. */
  let request: Promise<boolean> | null = null;
  /** Persist the recipe; resolves to false when it failed or the user kept editing after a conflict. A save during another waits for it. */
  async function save(force = false): Promise<boolean> {
    while (request) if (!(await request)) return false;
    settle();
    if (!isDirty() || !S.img) return true;
    setSave("saving");
    const snapshot = clone(S.rec);
    let release = (_ok: boolean): void => undefined;
    request = new Promise<boolean>((ok) => {
      release = (v) => {
        request = null;
        ok(v);
      };
    });
    try {
      /* crops are fractions and the zoom is relative to fill: measured on the original, as the upscale limit is */
      S.rev = await H.save(toV2({ w: S.img.origW, h: S.img.origH, rec: snapshot }, undefined, savedMat), force ? null : S.rev);
      S.saved = snapshot;
      setSave(isDirty() ? "dirty" : "saved");
      announce(L("saved"));
      release(true);
      return true;
    } catch (err) {
      setSave("error");
      release(false);
      const code = (err as { code?: string }).code;
      if (code === "edit_conflict") {
        const theirs = await H.latest().catch(() => null);
        const by = theirs?.by;
        return new Promise<boolean>((resolve) => {
          ui.dialog({
            title: by ? L("conflictBy", { name: by }) : L("conflictTitle"),
            body: by ? L("conflictTextBy", { name: by }) : L("conflictText"),
            actions: [
              theirs
                ? {
                    label: L("takeTheirs"),
                    kind: "secondary",
                    run: () => {
                      takeTheirs(theirs.recipe, theirs.rev);
                      resolve(false);
                    },
                  }
                : { label: L("keepEditing"), kind: "quiet", run: () => resolve(false) },
              { label: L("overwrite"), kind: "primary", focus: true, run: () => void save(true).then(resolve) },
            ],
            onClose: () => resolve(false),
          });
        });
      }
      ui.toast(L("saveFailed", { reason: errorReason(err).replace(/\.$/, "") }), { tone: "error", action: L("retry"), onAction: () => void save() });
      return false;
    }
  }
  /* the other version becomes the saved state; one undo step brings mine back */
  function takeTheirs(recipe: Recipe, rev: number): void {
    S.saved = clone(recipe);
    S.rev = rev;
    applyRec(recipe);
    commit(L("takeTheirs"), undefined, { raw: true });
    setSave(isDirty() ? "dirty" : "clean");
    announce(L("tookTheirs"));
  }
  let closing = false;
  function closeEditor(): void {
    closing = true;
    ui.closeMenu();
    H.close();
  }
  /** The leave question; resolves true when the editor may close. */
  async function askLeave(): Promise<boolean> {
    /* a save on its way decides first whether anything is left to ask about */
    if (request) await request;
    settle();
    if (!isDirty()) return true;
    return new Promise((resolve) => {
      ui.dialog({
        title: L("discardTitle"),
        body: L(hasSavedEdit(S.saved) ? "discardTextSaved" : "discardText", { title: S.img?.title ?? "" }),
        actions: [
          { label: L("keepEditing"), kind: "quiet", focus: true, run: () => resolve(false) },
          {
            label: L("discard"),
            kind: "destructive-quiet",
            run: () => {
              const draft = clone(S.rec);
              S.rec = clone(S.saved);
              clearTimeout(draftT);
              clearDraft(H.id);
              H.discarded(draft);
              resolve(true);
            },
          },
          { label: L("saveAndClose"), kind: "primary", run: () => void save().then(resolve) },
        ],
        onClose: () => resolve(false),
      });
    });
  }
  function cancel(): void {
    void askLeave().then((ok) => ok && closeEditor());
  }
  const sendTargets = (): StudioTarget[] => TARGETS.filter((x) => x.send && x.frame);
  async function send(): Promise<void> {
    const ts = sendTargets();
    if (!ts.length || !S.img) return;
    const btn = $("#btnSend") as AfSendButton;
    if (btn.busy) return;
    if (!S.seenProof && !S.tipShown) {
      S.tipShown = true;
      proofTip(btn.hidden ? $("#btnSaveMain") : btn);
      return;
    }
    btn.busy = true;
    announce(L("sending"));
    try {
      if (!(await save())) return;
      await H.send(ts.map((x) => x.id));
      const text = ts.length === 1 ? L("sent", { name: ts[0]!.name }) : L("sentMany", { n: ts.length });
      ui.toast(text, { tone: "success" });
      announce(text);
    } catch (err) {
      // the raw message goes to the log only; the toast names the cause in a sentence and offers the send again
      console.warn("[artframe-studio] send failed", err);
      const code = (err as { code?: string } | null)?.code;
      // a used up budget cannot succeed again today (no resend); only a timeout names the cloud as the cause
      if (code === "budget_exhausted") ui.toast(L("sendBudget"), { tone: "warning" });
      else ui.toast(L(code === "timeout" ? "sendFailed" : "sendFailedOther"), { tone: "error", action: L("sendAgain"), onAction: () => void send() });
    } finally {
      btn.busy = false;
      updateChrome();
    }
  }
  /** The primary action: from a frame, saving is showing (save, then send to it); otherwise a plain save. */
  const primary = (): Promise<unknown> => (H.showing && sendTargets().length ? send() : save());
  function placePop(p: HTMLElement, anchor: HTMLElement): void {
    const box = app.getBoundingClientRect();
    const r = anchor.getBoundingClientRect();
    const w = p.offsetWidth;
    const h = p.offsetHeight;
    const x = clamp(r.left + r.width / 2 - w / 2, box.left + 8, box.right - w - 8);
    const y = r.top - h - 8 >= box.top + 8 ? r.top - h - 8 : Math.min(r.bottom + 8, box.bottom - h - 8);
    ui.at(p, x, y);
  }
  /** A popover closes on a press outside it; returns the closer. */
  function outsideCloses(p: HTMLElement, anchor: HTMLElement | null, onClose?: () => void, back = anchor): () => void {
    const close = (): void => {
      const held = p.contains(root.activeElement);
      p.remove();
      if (held && back?.isConnected) focusIn(back);
      root.removeEventListener("pointerdown", outside, true);
      onClose?.();
    };
    const outside = (e: Event): void => {
      const path = e.composedPath();
      if (!path.includes(p) && !(anchor && path.includes(anchor))) close();
    };
    window.setTimeout(() => root.addEventListener("pointerdown", outside, true));
    (p as HTMLElement & { close?: () => void }).close = close;
    return close;
  }
  function closePopovers(): boolean {
    const ps = $$(".popover");
    for (const p of ps) ((p as HTMLElement & { close?: () => void }).close ?? (() => p.remove()))();
    $$(".sheet-scrim").forEach((x) => x.remove());
    return ps.length > 0;
  }
  function proofTip(anchor: HTMLElement): void {
    ui.closeMenu();
    closePopovers();
    const p = document.createElement("div");
    p.className = "popover";
    p.setAttribute("role", "dialog");
    p.setAttribute("aria-label", L("tip"));
    p.innerHTML = `<p>${esc(L("proofTip"))}</p><div class="acts"><af-button variant="quiet" data-a="look">${esc(L("look"))}</af-button><af-button variant="primary" data-a="send">${esc(L("sendAnyway"))}</af-button></div>`;
    app.appendChild(p);
    placePop(p, anchor);
    /* never back to a control that sends: Escape and Enter would send the picture */
    const close = outsideCloses(p, anchor, undefined, anchor.shadowRoot?.querySelector<HTMLElement>(".door") ?? $("#btnMore"));
    $('[data-a="look"]', p).onclick = () => {
      close();
      setView("proof");
    };
    $('[data-a="send"]', p).onclick = () => {
      close();
      void send();
    };
    focusIn($("af-button", p));
  }

  /* ---------------------------------------------------------------- console: areas and items */
  interface Item {
    id: string;
    label: string;
    head?: string;
    icon: () => string;
    value: () => string;
  }
  const toolLabel = (id: Tool): string => L(`tool.${id}`);
  const matName = (c: MatColor): string => L(`mat.${c}`);
  let lastInk: MatColor = "red";
  const bgName = (b: Background): string => (b === "blur" ? L("bgBlur") : matName(b));
  /* modes and tools: every function has one home; the "Formate" tool is not built (no recipe
     overrides yet) */
  const ITEMS: Record<Tool, Item[]> = {
    crop: [
      { id: "straighten", label: L("straighten"), icon: () => "ruler", value: () => (S.rec.angle ? deg(S.rec.angle) : "") },
      {
        id: "persp",
        label: L("persp"),
        icon: () => "scan",
        value: () => [S.rec.pv ? `${L("vertical")} ${signed(S.rec.pv)}` : "", S.rec.ph ? `${L("horizontal")} ${signed(S.rec.ph)}` : ""].filter(Boolean).join(", "),
      },
      { id: "rotate", label: L("rotate"), icon: () => "rotate-cw", value: () => (S.rec.q ? `${S.rec.q * 90}°` : "") },
      { id: "flip", label: L("flip"), icon: () => "mirror-tb", value: () => (S.rec.fh || S.rec.fv ? L("on") : "") },
      {
        id: "zoom",
        label: L("zoom"),
        icon: () => "zoom-in",
        value: () => {
          const z = zoomPct();
          return z > 100 ? `${z}${UNIT_GAP}%` : "";
        },
      },
      { id: "pos", label: L("position"), icon: () => "move", value: () => (S.rec.crops[asp()] ? L("own") : "") },
      { id: "guides", label: L("guides"), icon: () => "grid-3x3", value: () => "" },
    ],
    light: [
      { id: "helper", label: L("helper"), icon: () => "wand-sparkles", value: () => (S.rec.helper === "balance" ? L("balanceShort") : S.rec.helper === "punch" ? L("punchShort") : "") },
      { id: "amount", label: L("amount"), icon: () => "sparkles", value: () => (S.rec.helper && S.rec.amount !== (S.rec.helper === "punch" ? 80 : 100) ? String(S.rec.amount) : "") },
      ...TONE_KEYS.map((k) => ({ id: k, label: L(`tone.${k}`), icon: () => TONE_ICON[k], value: () => (S.rec.tone[k] ? signed(S.rec.tone[k]) : "") })),
    ],
    finish: [
      { id: "fit", label: L("fit"), icon: () => "fullscreen", value: () => (S.rec.fit === "contain" ? L("fitContain") : "") },
      { id: "aspect", label: L("aspectHead"), icon: () => "proportions", value: () => (S.rec.fit === "contain" && shapeOf() !== "frame" ? L(`shape.${shapeOf()}`) : "") },
      { id: "bg", label: L("bg"), icon: () => "paint-bucket", value: () => (S.rec.fit === "contain" && S.rec.bg !== "blur" ? bgName(S.rec.bg) : "") },
      { id: "mat", label: L("matWidth"), head: L("matWidthHead"), icon: () => "frame", value: () => (S.rec.mat ? `${S.rec.mat.pct}${UNIT_GAP}%` : "") },
      { id: "matcolor", label: L("matColor"), head: L("matColorHead"), icon: () => "palette", value: () => (S.rec.mat && S.rec.mat.color !== "white" ? matName(S.rec.mat.color) : "") },
      { id: "mount", label: L("mount"), icon: () => (activeTarget().orient === "portrait" ? "rectangle-vertical" : "rectangle-horizontal"), value: () => "" },
    ],
  };
  const isTone = (id: string): id is ToneKey => (TONE_KEYS as readonly string[]).includes(id);
  function toolChanged(id: Tool): boolean {
    const r = S.rec;
    const d = defaultRecipe();
    if (id === "crop") return !!(r.q || r.fh || r.fv || r.angle || r.pv || r.ph || r.crops["3:4"] || r.crops["4:3"]);
    if (id === "light") return !same(r.tone, d.tone) || !!r.helper;
    return !!r.mat || r.fit !== "cover";
  }
  function setTool(id: Tool): void {
    if (S.tool === id) return;
    settle();
    S.tool = id;
    updateGround();
    buildTabs();
    buildPanel();
    onNextFrame(relayout);
  }
  function updateGround(): void {
    const st = $("#stage");
    st.dataset.ground = stageGround(S.view);
    st.dataset.tool = S.tool;
    st.dataset.view = S.view;
  }
  function setView(v: View): void {
    S.view = v;
    if (v !== "photo") S.seenProof = true;
    $("#stage").dataset.view = v;
    updateGround();
    ($("#viewSeg") as SegEl).sync?.();
    proofState.key = "";
    announce(L(`viewSaid.${v}`));
    requestRender();
  }
  const cycleView = (dir: number): void => setView(VIEWS[(VIEWS.indexOf(S.view) + dir + 3) % 3]!);

  /** The three areas are the shared tabs; the open one carries the ink mark, a changed one a dot. */
  function buildTabs(): void {
    const tb = $("#cTools");
    let nav = tb.querySelector<AfSegmentedNav>("af-segmented-nav");
    if (!nav) {
      nav = document.createElement("af-segmented-nav") as AfSegmentedNav;
      nav.id = "cTabs";
      nav.mode = "tabs";
      nav.label = L("areas");
      nav.setAttribute("changed-label", L("changedSuffix"));
      nav.addEventListener("af-change", (e) => setTool((e as CustomEvent<string>).detail as Tool));
      tb.replaceChildren(nav);
    }
    nav.items = TOOLS.map((x) => ({ id: x.id, label: toolLabel(x.id), href: "", tip: tipWithKey(toolLabel(x.id), x.key), changed: !!S.img && toolChanged(x.id) }));
    nav.value = S.tool;
  }

  function buildPanel(): void {
    hideNotice("zoom");
    buildItems();
    buildBlock();
  }
  let itemsWired = false;
  /** Level 2: one row of tools that never wraps; it scrolls sideways with a fade where more wait. */
  function buildItems(): void {
    const row = $("#cItems");
    const items = ITEMS[S.tool];
    const sel = S.nItem[S.tool];
    row.innerHTML = items
      .map(
        (it) =>
          `<af-tool-item data-id="${it.id}" label="${esc(it.label)}" ${it.id === sel ? "selected" : ""} tabindex="${it.id === sel ? 0 : -1}" aria-controls="lv3"><span slot="icon">${toolGlyph(it.id, it.icon(), it.id === sel)}</span></af-tool-item>`,
      )
      .join("");
    $$("af-tool-item", row).forEach((b) => (b.onclick = () => pickItem(b.dataset.id!)));
    row.onkeydown = (e) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      const ids = items.map((i) => i.id);
      const i = ids.indexOf(S.nItem[S.tool]);
      pickItem(e.key === "Home" ? ids[0]! : e.key === "End" ? ids[ids.length - 1]! : ids[(i + (e.key === "ArrowRight" ? 1 : ids.length - 1)) % ids.length]!, false);
      $(`[data-id="${S.nItem[S.tool]}"]`, row).focus();
      e.preventDefault();
    };
    setFolded(false);
    updateItemValues();
    if (!itemsWired) {
      itemsWired = true;
      row.addEventListener("scroll", () => edgeFade(), { passive: true });
      const itemsRo = new ResizeObserver(() => {
        fitTiles();
        edgeFade();
        showSelected(false);
      });
      itemsRo.observe($("#cItemsBar"));
      disposers.push(() => itemsRo.disconnect());
    }
    onNextFrame(() => {
      fitTiles();
      showSelected(false);
      edgeFade();
    });
  }
  /** Where the tools overflow, the tiles widen evenly until whole tiles plus half of the next fill the row. */
  function fitTiles(): void {
    const row = $("#cItems");
    const tiles = $$<HTMLElement>("af-tool-item", row);
    for (const t of tiles) t.style.width = "";
    const cs = getComputedStyle(row);
    const ws = tileWidths(
      row.clientWidth - parseFloat(cs.paddingLeft),
      tiles.map((t) => t.getBoundingClientRect().width),
      parseFloat(cs.columnGap) || 0,
    );
    if (ws) tiles.forEach((t, i) => (t.style.width = `${ws[i]}px`));
  }
  /** Open a tool; the open tool again folds level 3 away so the picture gets the room. */
  function pickItem(id: string, mayFold = true): void {
    if (mayFold && id === S.nItem[S.tool]) {
      setFolded(!app.classList.contains("folded"));
      if (app.classList.contains("folded")) announce(L("foldSaid", { name: ITEMS[S.tool].find((i) => i.id === id)!.label }));
      return;
    }
    S.nItem[S.tool] = id;
    setFolded(false);
    syncItemSel();
    buildBlock();
  }
  function setFolded(on: boolean): void {
    if (app.classList.contains("folded") === on) return;
    app.classList.toggle("folded", on);
    onNextFrame(relayout);
  }
  /* a 32 px fade on the side where more tools wait */
  function edgeFade(): void {
    const row = $("#cItems");
    const max = row.scrollWidth - row.clientWidth;
    row.classList.toggle("more-l", max > 1 && row.scrollLeft > 1);
    row.classList.toggle("more-r", max > 1 && row.scrollLeft < max - 1);
  }
  /** The open tool keeps 56 px clear of an edge, so it is never under the fade; the target is a snap point of the row. */
  function showSelected(smooth: boolean): void {
    const row = $("#cItems");
    const b = row.querySelector<HTMLElement>("[selected]");
    if (!b || row.scrollWidth <= row.clientWidth + 1) return;
    const pad = parseFloat(getComputedStyle(row).scrollPaddingInlineStart) || 0;
    const at = (el: HTMLElement): number => el.offsetLeft - row.offsetLeft;
    const snaps = $$<HTMLElement>("af-tool-item", row).map((t) => at(t) - pad);
    const to = revealScroll({ left: at(b), right: at(b) + b.offsetWidth }, row.scrollLeft, row.clientWidth, row.scrollWidth - row.clientWidth, snaps, 56);
    if (to !== null && Math.abs(to - row.scrollLeft) > 1) row.scrollTo({ left: to, behavior: smooth && !reduced() ? "smooth" : "auto" });
  }
  function syncItemSel(): void {
    $$<AfToolItem>("#cItems af-tool-item").forEach((b) => {
      const on = b.dataset.id === S.nItem[S.tool];
      b.selected = on;
      b.tabIndex = on ? 0 : -1;
      b.querySelector("af-icon")?.toggleAttribute("filled", on);
    });
    showSelected(true);
  }
  /** The tile carries only the "changed" dot; its accessible name carries the value. */
  function updateItemValues(): void {
    if (!S.img || !S.lay) return;
    const items = ITEMS[S.tool];
    for (const b of $$<AfToolItem>("#cItems af-tool-item")) {
      const it = items.find((i) => i.id === b.dataset.id);
      if (!it) continue;
      const v = it.value();
      b.changed = !!v;
      b.setAttribute("aria-label", it.label + (v ? `, ${v}` : ""));
      if (it.id === "zoom") b.warn = upscale() > 1.5;
    }
  }

  /* ---------------------------------------------------------------- value line and control */
  let msgConsoleT = 0;
  function consoleMessage(text: string): void {
    const h = $("#cVl");
    const m = h.querySelector(".msg");
    if (!m) return;
    m.textContent = text;
    h.classList.add("saying");
    clearTimeout(msgConsoleT);
    msgConsoleT = window.setTimeout(() => {
      h.classList.remove("saying");
      m.textContent = "";
    }, 3000);
  }
  /** One colour of a swatch row: a radio tile of the shared af-thumb, the colour drawn by the slotted chip. */
  const swatch = (attr: "data-c" | "data-bg", c: MatColor): string =>
    `<af-thumb radio class="swatch" ratio="1" ${attr}="${c}" label="${esc(matName(c))}" data-tip="${esc(matName(c))}" style="--sw:${matCss(c)}"><span slot="media" class="sw"></span></af-thumb>`;
  /* ---- level 3 choices as picture tiles: each choice shows the photo the way that choice leaves it */
  let minis: { el: HTMLImageElement; urls: Map<string, string> } | null = null;
  /** The photo, small, turned q quarters clockwise, then mirrored on screen: a data URL for the choice tiles. */
  function miniUrl(q: number, fh = false, fv = false): string {
    if (!S.img) return "";
    if (minis?.el !== S.img.el) minis = { el: S.img.el, urls: new Map() };
    const key = `${q}${+fh}${+fv}`;
    const hit = minis.urls.get(key);
    if (hit !== undefined) return hit;
    const { el, w, h } = S.img;
    const k = Math.min(1, 192 / Math.max(w, h));
    const sw = Math.max(1, Math.round(w * k));
    const sh = Math.max(1, Math.round(h * k));
    const c = document.createElement("canvas");
    c.width = q % 2 ? sh : sw;
    c.height = q % 2 ? sw : sh;
    const ctx = c.getContext("2d");
    let url = "";
    if (ctx) {
      ctx.translate(c.width / 2, c.height / 2);
      ctx.scale(fh ? -1 : 1, fv ? -1 : 1);
      ctx.rotate((q * Math.PI) / 2);
      ctx.drawImage(el, -sw / 2, -sh / 2, sw, sh);
      url = c.toDataURL("image/jpeg", 0.82);
    }
    minis.urls.set(key, url);
    return url;
  }
  const frameRatio = (a: Aspect = asp()): number => (a === "3:4" ? 3 / 4 : 4 / 3);
  const GUIDE_LINES: Record<Guide, string> = {
    thirds: "M33.3 0V100M66.7 0V100M0 33.3H100M0 66.7H100",
    golden: "M38.2 0V100M61.8 0V100M0 38.2H100M0 61.8H100",
    diag: "M0 0L100 100M100 0L0 100",
    off: "",
  };
  type Preview = { box?: number; fit?: Fit; q?: number; fh?: boolean; fv?: boolean; filter?: string; bg?: Background; guide?: Guide; dashed?: boolean };
  /** A tile's picture: the photo in a box of the frame's (or its own) shape, under the choice the tile stands for. */
  function preview(o: Preview): string {
    const q = o.q ?? S.rec.q;
    const src = miniUrl(q, o.fh, o.fv);
    const [w, h] = S.img ? (q % 2 ? [S.img.h, S.img.w] : [S.img.w, S.img.h]) : [4, 3];
    const ratio = (o.box ?? w / h).toFixed(4);
    const ground = o.bg && o.bg !== "blur" ? `background:${matCss(o.bg)};` : "";
    const back = o.bg === "blur" ? `<img class="bgb" src="${src}" alt="">` : "";
    const lines = o.guide && GUIDE_LINES[o.guide] ? `<svg class="gl" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${GUIDE_LINES[o.guide]}"/></svg>` : "";
    return `<span slot="media" class="pv"><span class="pf${o.dashed ? " dashed" : ""}" style="aspect-ratio:${ratio};${ground}">${back}<img src="${src}" alt="" style="object-fit:${o.fit ?? "cover"};${o.filter ? `filter:${o.filter}` : ""}">${lines}</span></span>`;
  }
  type TileOpt = { v: string; label: string; media: string; tip?: string; disabled?: boolean };
  /* 2:1 tiles; the short phone layout makes them flatter through --c-tile-ratio so preview and name fit its 48 px row */
  const tileRatio = (): string => "var(--c-tile-ratio, 2)";
  const tileHtml = (o: TileOpt, kind: "radio" | "pressed"): string =>
    `<af-thumb ${kind} class="tile" ratio="${tileRatio()}" data-v="${esc(o.v)}" label="${esc(o.label)}" ${o.tip ? `data-tip="${esc(o.tip)}"` : ""} ${o.disabled ? "disabled" : ""}>${o.media}<span slot="caption" class="cap">${esc(o.label)}</span></af-thumb>`;
  /** One choice of several as a row of picture tiles (a radiogroup of the shared af-thumb); `sync` and `focusOption` as on a segmented. */
  function tileChoice(el: SegEl, opts: TileOpt[], get: () => string, set: (v: string) => void, label: string): SegEl {
    el.classList.add("tiles");
    el.setAttribute("role", "radiogroup");
    el.setAttribute("aria-label", label);
    el.innerHTML = opts.map((o) => tileHtml(o, "radio")).join("");
    const all = $$<HTMLElement & { selected: boolean }>("af-thumb", el);
    el.sync = () => {
      const v = get();
      for (const t of all) t.selected = t.dataset.v === v;
    };
    el.focusOption = (v) => el.querySelector<HTMLElement>(`af-thumb[data-v="${v}"]`)?.focus({ preventScroll: true });
    for (const t of all)
      t.addEventListener("af-activate", () => {
        if (t.dataset.v !== get()) set(t.dataset.v!);
        el.sync?.();
      });
    el.sync();
    return el;
  }
  /** A short explanation in the value's place (tools whose control is a row of tiles have no figure). */
  function headNote(vl: HTMLElement, id: string, text: string): void {
    vl.querySelector("#cVal")?.remove();
    vl.insertAdjacentHTML("afterbegin", `<p class="c-note" id="${id}">${esc(text)}</p>`);
  }
  function headBtn(label: string, iconName: string | null, o: { pressed?: boolean; cls?: string; tip?: string; iconOnlyNarrow?: boolean; iconOnly?: boolean; ovBtn?: boolean } = {}): HTMLElement {
    const b = document.createElement("af-button");
    b.setAttribute("variant", "secondary");
    b.className = `c-abtn ${o.iconOnlyNarrow ? "io" : ""} ${o.iconOnly ? "ioa" : ""} ${o.cls ?? ""}`;
    b.innerHTML = `<span class="bl">${iconName ? icon(iconName) : ""}<span class="lbl">${esc(label)}</span></span>`;
    if (o.pressed !== undefined) {
      b.toggleAttribute("toggle", true);
      setPressed(b, o.pressed);
    }
    if (o.tip) b.dataset.tip = o.tip;
    if (o.ovBtn) b.dataset.ovBtn = "";
    return b;
  }
  function headSwitch(label: string, on: boolean, onClick: () => void, id: string): HTMLElement {
    const b = document.createElement("af-switch");
    b.className = "c-switch";
    b.id = id;
    b.setAttribute("label", label);
    b.toggleAttribute("checked", on);
    b.addEventListener("af-change", onClick);
    return b;
  }
  let dial: Dial | null = null;
  /** Level 3: head line with name and value left, actions right; the control under it. */
  function buildBlock(): void {
    const h = $("#cHl");
    const vl = $("#cVl");
    const act = $("#cAct");
    const ctl = $("#cCtl");
    const id = S.nItem[S.tool];
    dial?.dispose();
    dial = null;
    const it = ITEMS[S.tool].find((i) => i.id === id)!;
    h.className = "c-hl";
    h.dataset.item = id;
    vl.className = "c-vl";
    $("#lv3").classList.remove("frei");
    clearTimeout(msgConsoleT);
    const headTxt = S.size === "narrow" ? it.label : it.head || it.label;
    h.innerHTML = `<span class="k">${esc(headTxt)}</span> <af-help topic="${ITEM_HELP[id] ?? "help.editor.tone"}" about="${esc(it.label)}"></af-help>`;
    /* the value is the shared value field: a figure of fixed width with its unit, typed in place */
    vl.innerHTML = `<af-field variant="value" type="decimal" class="v" id="cVal"></af-field><span class="fine" id="fineTag" aria-hidden="true">${esc(L("fine"))}</span><span class="msg" role="status"></span>`;
    act.innerHTML = "";
    const val = $<AfField>("#cVal", vl);
    let typed = false;
    /* a tool that cannot act now says why in the value's place and offers the way out on the right */
    const why = (note: string, label: string, run: () => void): void => {
      typed = true;
      val.remove();
      vl.insertAdjacentHTML("afterbegin", `<p class="c-note">${esc(note)}</p>`);
      const b = headBtn(label, null, { cls: "way" });
      b.onclick = run;
      act.appendChild(b);
    };
    ctl.innerHTML = "";
    ctl.className = "c-ctl";
    ctl.dataset.item = id;
    const reset = (onClick: () => void, show: boolean): void => {
      const b = headBtn(L("reset"), "eraser", { iconOnly: true, cls: "rst", tip: L("resetTip") });
      b.onclick = onClick;
      b.hidden = !show;
      b.dataset.rst = "";
      act.appendChild(b);
    };
    const mkDial = (o: DialOptions): void => {
      ctl.innerHTML = '<div class="dial" id="cDial"></div>';
      dial = new Dial($("#cDial"), o, env);
      if (typed) return;
      /* the field sets the dial: a typed figure on Enter or blur, the arrow keys by one step (Shift ten) */
      val.classList.add("typable");
      val.accessibleName = L("typeValue", { name: it.head || it.label });
      val.setAttribute("aria-controls", "cDial");
      const put = (n: number): void => {
        const v = clamp(n, o.min, o.max);
        if (Math.round(v * 10) === Math.round(o.get() * 10)) return updateValue();
        o.set(v, "key");
        o.end?.(true);
        dial?.sync();
        updateValue();
      };
      val.addEventListener("af-input", (e) => {
        const d = (e as CustomEvent<string>).detail;
        if (d !== "" && Number.isFinite(Number(d))) put(Number(d));
        else updateValue();
      });
      fieldKeys(val, (dir, e) => put(o.get() + dir * o.step * (e.shiftKey ? 10 : 1)));
      afterTyped(val, () => updateValue(true));
    };
    const linOpts = (key: string, label: string, get: () => number, set: (v: number) => void, min = -100, max = 100, def = 0, extra: Partial<DialOptions> = {}): DialOptions => ({
      label,
      min,
      max,
      step: 1,
      def,
      detent: true,
      detentZone: 1.5,
      ppu: () => (coarse() ? 4 : 5),
      ticks: { minor: 5, mid: 10, major: 50 },
      fig: (u) => (u > 0 ? "+" : u < 0 ? MINUS : "") + Math.abs(u),
      get,
      set: (v) => {
        set(v);
        updateValue();
      },
      valuetext: (v) => L(v < 0 ? "minusN" : v > 0 ? "plusN" : "n", { n: Math.abs(v) }),
      start: () => {
        S.interacting = true;
      },
      end: (ch) => {
        S.interacting = false;
        requestRender();
        if (ch) commit(label, key);
        refreshPanel();
      },
      keyCommit: () => commitLater(label, 800, key),
      ...extra,
    });

    if (S.tool === "crop") {
      if (id === "straighten") {
        const a = headBtn(L("auto"), null, { pressed: S.auto.on, tip: L("autoTip") });
        a.id = "btnAuto";
        a.onclick = autoStraighten;
        act.appendChild(a);
        reset(() => animateAngle(0, L("straighten")), !!S.rec.angle);
        mkDial(straightenOpts());
      }
      if (id === "persp") {
        /* one tool, the axis segmented in the name's place, one ruler for the chosen axis */
        const ax = S.perspAxis;
        const label = L(ax === "pv" ? "perspV" : "perspH");
        h.innerHTML = '<div class="c-seg axis" id="axisSeg"></div>';
        modeSegmented(
          $("#axisSeg"),
          [
            { v: "pv", label: L("vertical") },
            { v: "ph", label: L("horizontal") },
          ],
          () => S.perspAxis,
          (v) => {
            S.perspAxis = v as "pv" | "ph";
            buildBlock();
            (root.querySelector("#axisSeg") as SegEl).focusOption?.(v);
          },
          L("perspAxis"),
        );
        reset(() => {
          const from = S.rec[ax];
          tween(
            DUR.base,
            EASE.out,
            (e) => {
              S.rec[ax] = Math.round(lerp(from, 0, e));
              coverCache.clear();
              requestRender();
              syncDials();
            },
            () => {
              S.rec[ax] = 0;
              commit(label, ax);
              refreshPanel();
            },
          );
        }, !!S.rec[ax]);
        mkDial(
          linOpts(
            ax,
            label,
            () => S.rec[ax],
            (v) => {
              S.rec[ax] = v;
              coverCache.clear();
              S.dialMoving = true;
              showGrid("straighten");
              fadeGridLater();
              requestRender();
            },
            -100,
            100,
            0,
            {
              end: (ch) => {
                S.dialMoving = false;
                S.interacting = false;
                fadeGridLater();
                requestRender();
                if (ch) commit(label, ax);
                refreshPanel();
              },
            },
          ),
        );
      }
      if (id === "rotate") {
        /* four tiles, the photo turned as each leaves it; "Original" is the way back, so no reset */
        ctl.innerHTML = '<div id="rotSeg"></div>';
        const tip = ["", L("rotRightTip"), "", L("rotLeftTip")];
        tileChoice(
          $("#rotSeg"),
          [0, 1, 2, 3].map((q) => ({ v: String(q), label: L(`rot.${q}`), media: preview({ q, fh: false, fv: false }), ...(tip[q] ? { tip: tip[q] } : {}) })),
          () => String(S.rec.q),
          (v) => {
            const d = (Number(v) - S.rec.q + 4) % 4;
            if (d === 3) rotate90(-1);
            else for (let i = 0; i < d; i++) rotate90(1);
            refreshPanel();
          },
          L("rotate"),
        );
      }
      if (id === "flip") {
        /* two toggles, each tile shows the photo mirrored that way */
        ctl.innerHTML = `<div class="tiles" id="flipSeg" role="group" aria-label="${esc(L("flip"))}">${tileHtml({ v: "h", label: L("horizontal"), tip: L("flipHTip"), media: preview({ fh: true }) }, "pressed")}${tileHtml({ v: "v", label: L("vertical"), tip: L("flipVTip"), media: preview({ fv: true }) }, "pressed")}</div>`;
        $$<HTMLElement>("#flipSeg af-thumb").forEach((t) => {
          t.dataset.a = t.dataset.v;
          t.addEventListener("af-activate", () => {
            flip(t.dataset.v === "v");
            refreshPanel();
          });
        });
      }
      if ((id === "zoom" || id === "pos") && S.rec.fit === "contain") {
        why(L("containNote"), L("fitCover"), () => setFit("cover"));
      } else if (id === "zoom") {
        /* the zoom figure types like every value; its levels open from the chevron inside the same box */
        val.menu = true;
        val.menuLabel = L("zoomLevels");
        val.classList.add("menu-v");
        val.id = "zoomFig";
        val.dataset.tip = L("zoomLevels");
        val.addEventListener("af-menu", () => zoomMenu(val));
        const ov = headBtn(L("overview"), "maximize-2", { pressed: S.overview, iconOnlyNarrow: true, ovBtn: true, tip: L("overviewTip") });
        ov.onclick = () => setOverview(!S.overview);
        const info = document.createElement("af-icon-button");
        info.className = "c-info";
        info.id = "resFig";
        info.setAttribute("icon", "info");
        info.setAttribute("label", L("resolution"));
        info.onclick = () => resPopover(info);
        act.append(ov, info);
        reset(() => {
          const [x, y] = stageCenter();
          if (S.overview) setOverview(false);
          zoomTo(1, x, y);
          commit(L("zoom"), "zoom");
        }, zoomPct() > 100);
        mkDial({
          label: L("zoom"),
          min: 100,
          /* what key 1, "Pixelgenau" and the wheel reach: a small original goes past 400 % */
          get max() {
            const s = solve();
            return Math.max(400, Math.round((s.sMax / s.sFill0) * 100));
          },
          step: 1,
          def: 100,
          detent: true,
          detentZone: 2,
          ppu: () => 2,
          ticks: { minor: 10, mid: 50, major: 100 },
          fig: (u) => `${u}${UNIT_GAP}%`,
          get: () => zoomPct(),
          set: (v, phase) => {
            const [x, y] = stageCenter();
            S.g.zRaw = null;
            zoomTo(v / 100, x, y, 0);
            if (phase === "move") {
              S.interacting = true;
              showGrid();
            }
            updateValue();
          },
          valuetext: (v) => L("percent", { n: Math.round(v) }),
          start: () => {
            S.interacting = true;
          },
          end: (ch) => {
            S.interacting = false;
            fadeGridLater();
            requestRender();
            if (ch) commit(L("zoom"), "zoom");
            refreshPanel();
          },
          keyCommit: () => commitLater(L("zoom"), 800, "zoom"),
        });
      } else if (id === "pos") {
        ctl.innerHTML = `<div class="opts fields">${numField("posX", L("left"), L("posX"), "%", "decimal")}${numField("posY", L("top"), L("posY"), "%", "decimal")}</div>`;
        const posIn = (el: AfField, axis: 0 | 1): void => {
          fieldKeys(el, (dir, e) => setPos(axis, parseNum(el.value) + (e.shiftKey ? 10 : e.altKey ? 0.1 : 1) * dir));
          el.addEventListener("af-input", () => setPos(axis, el.value === "" ? NaN : Number(el.value)));
          afterTyped(el, () => updateReadouts(true));
        };
        posIn($<AfField>("#posX"), 0);
        posIn($<AfField>("#posY"), 1);
        reset(() => resetSection("crop-frame"), !!S.rec.crops[asp()]);
      }
      if (id === "guides") {
        act.appendChild(
          headSwitch(
            L("safeArea"),
            S.safe,
            () => {
              S.safe = !S.safe;
              requestRender();
              refreshPanel();
            },
            "safeSw",
          ),
        );
        ctl.innerHTML = '<div id="guideSeg"></div>';
        tileChoice(
          $("#guideSeg"),
          GUIDES.map((g) => ({ v: g, label: L(`guide.${g}`), tip: L("guidesTip"), media: preview({ box: frameRatio(), guide: g }) })),
          () => S.guide,
          (v) => {
            S.guide = v as Guide;
            requestRender();
            refreshPanel();
          },
          L("guides"),
        );
      }
    }
    if (S.tool === "light") {
      if (id === "helper") {
        typed = true;
        headNote(vl, "helperNote", "");
        ctl.innerHTML = '<div id="helperSeg"></div>';
        tileChoice(
          $("#helperSeg"),
          [
            { v: "off", label: L("off"), media: preview({}) },
            { v: "balance", label: L("balanceShort"), media: preview({ filter: "contrast(1.1) brightness(1.04)" }) },
            { v: "punch", label: L("punchShort"), tip: L("punch"), media: preview({ filter: "contrast(1.35) saturate(1.4)" }) },
          ],
          () => S.rec.helper || "off",
          (v) => {
            if (v === "off") {
              if (S.rec.helper) setHelper(S.rec.helper);
            } else if (S.rec.helper !== v) setHelper(v as HelperKind);
            refreshPanel();
          },
          L("helper"),
        );
      } else if (id === "amount") {
        if (S.rec.helper)
          mkDial(
            linOpts(
              "amount",
              L("amount"),
              () => S.rec.amount,
              (v) => {
                S.rec.amount = clamp(v, 0, 100);
                requestRender();
              },
              0,
              100,
              S.rec.helper === "punch" ? 80 : 100,
              { ppu: () => 3, ticks: { minor: 5, mid: 25, major: 50 }, fig: (u) => String(u) },
            ),
          );
        else {
          /* empty state: Stärke needs a helper first, and offers the way there */
          why(L("amountEmpty"), L("pickHelper"), () => {
            pickItem("helper");
            (root.querySelector("#helperSeg") as SegEl).focusOption?.("punch");
          });
          act.lastElementChild!.id = "pickHelper";
        }
      } else if (isTone(id)) {
        const label = L(`tone.${id}`);
        const min = id === "sharpness" ? 0 : -100;
        reset(() => {
          const from = S.rec.tone[id];
          tween(
            DUR.base,
            EASE.out,
            (e) => {
              S.rec.tone[id] = Math.round(lerp(from, 0, e));
              requestRender();
              syncDials();
            },
            () => {
              S.rec.tone[id] = 0;
              requestRender();
              commit(label, id);
              refreshPanel();
            },
          );
        }, !!S.rec.tone[id]);
        mkDial(
          linOpts(
            id,
            label,
            () => S.rec.tone[id],
            (v) => {
              S.rec.tone[id] = clamp(v, min, 100);
              requestRender();
            },
            min,
            100,
            0,
            min === 0 ? { ticks: { minor: 5, mid: 25, major: 50 }, ppu: () => 6, fig: (u) => String(u) } : {},
          ),
        );
        const k = $(".k", h);
        k.dataset.tip = L("toneHoldTip", { tip: L(`toneTip.${id}`) });
        let holdT = 0;
        k.addEventListener("pointerdown", () => {
          holdT = window.setTimeout(() => {
            S.solo = id;
            requestRender();
          }, 300);
        });
        const off = (): void => {
          clearTimeout(holdT);
          if (S.solo) {
            S.solo = null;
            requestRender();
          }
        };
        k.addEventListener("pointerup", off);
        k.addEventListener("pointerleave", off);
      }
    }
    if (S.tool === "finish") {
      const tg = activeTarget();
      if (id === "fit") {
        typed = true;
        headNote(vl, "fitNote", "");
        ctl.innerHTML = '<div id="fitSeg"></div>';
        tileChoice(
          $("#fitSeg"),
          [
            { v: "cover", label: L("fitCover"), media: preview({ box: frameRatio(), fit: "cover" }) },
            { v: "contain", label: L("fitContain"), media: preview({ box: frameRatio(), fit: "contain", bg: S.rec.bg }) },
          ],
          () => S.rec.fit,
          (v) => setFit(v as Fit),
          L("fit"),
        );
      }
      if (id === "aspect") {
        {
          /* with Füllen the tiles still choose: a choice switches to Einpassen, the note says so */
          if (S.rec.fit !== "contain") {
            typed = true;
            headNote(vl, "aspectNote", L("aspectLocked"));
          }
          const free = S.rec.fit === "contain" && shapeOf() === "free";
          ctl.innerHTML = '<div id="shapeSeg"></div>';
          /* Frei: the two pixel fields sit in the action slot (on a phone they take the whole head line) */
          if (free) {
            $("#lv3").classList.add("frei");
            act.innerHTML = `<div class="opts fields px">${numField("arW", L("width"), L("widthPx"), "px", "number")}<span class="fx" aria-hidden="true">×</span>${numField("arH", L("height"), L("heightPx"), "px", "number")}</div>`;
          }
          const shapeMedia: Record<CropShape, string> = {
            frame: preview({ box: frameRatio(), fit: "contain", bg: S.rec.bg }),
            original: preview({ fit: "contain" }),
            free: preview({ fit: "contain", dashed: true }),
          };
          tileChoice(
            $("#shapeSeg"),
            (["frame", "original", "free"] as CropShape[]).map((v) => ({ v, label: L(`shape.${v}`), media: shapeMedia[v] })),
            () => (S.rec.fit === "contain" ? shapeOf() : ""),
            (v) => {
              if (S.rec.fit !== "contain") setFit("contain");
              setShape(v as CropShape);
              buildBlock();
            },
            L("aspectHead"),
          );
          const sizeIn = (el: AfField, axis: 0 | 1): void => {
            fieldKeys(el, (dir, e) => {
              const v = parseNum(el.value);
              setFreeSize(axis, v + dir * v * (e.shiftKey ? 0.1 : 0.01));
            });
            el.addEventListener("af-input", () => setFreeSize(axis, el.value === "" ? NaN : Number(el.value)));
            afterTyped(el, () => updateReadouts(true));
          };
          if (free) {
            sizeIn($<AfField>("#arW"), 0);
            sizeIn($<AfField>("#arH"), 1);
          }
        }
      }
      if (id === "bg") {
        {
          const cover = S.rec.fit !== "contain";
          if (cover) {
            typed = true;
            headNote(vl, "bgNote", L("bgOnlyContain"));
          }
          const inks: MatColor[] = MAT_COLORS.filter((c) => c !== "white" && c !== "black");
          /* under Füllen nothing is chosen: the background does not show until a tile switches to Einpassen */
          const kind = (): string => (S.rec.fit !== "contain" ? "" : S.rec.bg === "blur" || S.rec.bg === "black" || S.rec.bg === "white" ? S.rec.bg : "color");
          ctl.innerHTML = '<div id="bgSeg"></div>';
          /* Farbe: the inks sit in the action slot, on the head line's right edge */
          if (kind() === "color") act.innerHTML = `<div class="swatches" id="bgInks" role="radiogroup" aria-label="${esc(L("bgColor"))}">${inks.map((c) => `${swatch("data-bg", c)}`).join("")}</div>`;
          const ink: MatColor = S.rec.bg !== "blur" && inks.includes(S.rec.bg) ? S.rec.bg : inks.includes(lastInk) ? lastInk : inks[0]!;
          const onBg = (bg: Background): string => preview({ box: frameRatio(), fit: "contain", bg });
          tileChoice(
            $("#bgSeg"),
            [
              { v: "blur", label: L("bgBlur"), media: onBg("blur") },
              { v: "black", label: L("mat.black"), media: onBg("black") },
              { v: "white", label: L("mat.white"), media: onBg("white") },
              { v: "color", label: L("bgColor"), media: onBg(ink) },
            ],
            kind,
            (v) => {
              const was = kind();
              if (cover) setFit("contain");
              setBackground(v === "color" ? (inks.includes(lastInk) ? lastInk : inks[0]!) : (v as Background));
              if (cover || (was === "color") !== (v === "color")) {
                buildBlock();
                (root.querySelector("#bgSeg") as SegEl).focusOption?.(v);
              }
            },
            L("bg"),
          );
          $$("[data-bg]", act).forEach((sw) => (sw.onclick = () => setBackground((lastInk = sw.dataset.bg as MatColor))));
        }
      }
      if (id === "mat") {
        act.appendChild(
          headSwitch(
            L("likeFrame"),
            !S.rec.mat,
            () => {
              setMat(S.rec.mat ? null : matPct(), null);
              commit(L("mat"), "mat");
              refreshPanel();
            },
            "likeSw",
          ),
        );
        mkDial({
          label: L("mat"),
          min: 0,
          max: 20,
          step: 1,
          def: tg.mat,
          detent: true,
          detentZone: 0.6,
          ppu: () => 16,
          ticks: { minor: 1, mid: 5, major: 5 },
          fig: (u) => `${u}${UNIT_GAP}%`,
          get: () => matPct(),
          set: (v) => {
            setMat(v, null, "move");
            updateValue();
          },
          valuetext: (v) => L("percent", { n: v }),
          end: (ch) => {
            if (ch) commit(L("mat"), "mat");
            refreshPanel();
          },
          keyCommit: () => commitLater(L("mat"), 800, "mat"),
        });
      }
      if (id === "matcolor") {
        /* "Wie der Rahmen" is a choice of its own, in the same place and form as in Breite */
        act.appendChild(
          headSwitch(
            L("likeFrame"),
            !S.rec.mat,
            () => {
              setMat(S.rec.mat ? null : matPct() || 6, null);
              commit(L("matColorStep"), "matcolor");
              refreshPanel();
            },
            "likeColorSw",
          ),
        );
        ctl.innerHTML = `<div class="swatches" role="radiogroup" aria-label="${esc(L("matColorHead"))}">${MAT_COLORS.map((c) => `${swatch("data-c", c)}`).join("")}</div>`;
        $$(".swatch", ctl).forEach(
          (sw) =>
            (sw.onclick = () => {
              setMat(matPct() || 6, sw.dataset.c as MatColor);
              commit(L("matColorStep"), "matcolor");
              refreshPanel();
            }),
        );
      }
      if (id === "mount") {
        /* which crop the stage edits: portrait and landscape each keep their own; a named frame says how it hangs
           and offers the way to its settings */
        typed = true;
        headNote(vl, "mountNote", L(tg.frame ? "hangs" : "mountNote", { name: tg.name, orient: orientWord(tg) }));
        ctl.innerHTML = '<div id="mountSeg"></div>';
        tileChoice(
          $("#mountSeg"),
          (["3:4", "4:3"] as Aspect[]).map((a) => ({
            v: a,
            label: L(a === "3:4" ? "mount.portrait" : "mount.landscape"),
            tip: L(a === "3:4" ? "groupPortrait" : "groupLandscape", { r: ratioWord(a) }),
            media: preview({ box: frameRatio(a) }),
            disabled: !TARGETS.some((x) => aspectOf(x) === a),
          })),
          () => asp(),
          () => {
            flipAspect();
            buildPanel();
            (root.querySelector("#mountSeg") as SegEl | null)?.focusOption?.(asp());
          },
          L("mount"),
        );
        if (tg.frame) {
          const ml = headBtn(L("change"), null, { cls: "way" });
          ml.id = "mountLink";
          ml.onclick = () => H.openFrame(tg.id);
          act.appendChild(ml);
        }
      }
    }
    if (!dial && !val.classList.contains("menu-v")) {
      const sp = document.createElement("span");
      sp.className = "v static";
      sp.id = "cVal";
      val.replaceWith(sp);
    }
    updateValue();
    refreshPanel();
    /* the new item's control cross-fades in (opacity only, so it also runs under reduced motion) */
    for (const el of [h, vl, ctl, act]) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduced() ? 100 : DUR.fast, easing: EASE_CSS.std });
  }
  function setPos(axis: 0 | 1, pct: number): void {
    if (isNaN(pct)) {
      updateReadouts();
      return;
    }
    const [Wo, Ho] = dimsO();
    const sol = solve();
    const c: Vec = [...sol.c];
    c[axis] = (clamp(pct, 0, 100) / 100) * (axis ? Ho : Wo);
    const from = cur && { ...cur };
    const cl = clampCenter(geo(), c, sol.s, S.rec.angle, sol.rect.w, sol.rect.h).c;
    if (shifted(cl, sol.c, sol.s, c)) setCrop(cl, getCrop().z);
    if (from) animateFrom(from, DUR.base);
    commit(L("position"), "pos");
    updateReadouts();
  }

  /** `typed`: a committed entry is written over even while its field still has the focus. */
  function updateValue(typed = false): void {
    const v = root.querySelector<HTMLElement>("#cVal, #zoomFig");
    if (!v || !S.img || !S.lay) return;
    const id = S.nItem[S.tool];
    if (v.localName === "af-field") {
      /* a value field: the number, how it reads, its unit and its fixed width; never rewritten while it is typed in
         (only the input counts: the field's own menu chevron keeps the focus after a level was chosen) */
      const f = v as AfField;
      let n: number | null = null;
      let format = (x: number): string => fmt0.format(x);
      let unit = "";
      let chars = 4;
      if (id === "straighten") [n, format, unit, chars] = [S.rec.angle, (x: number) => signed(x, 1), "°", 5];
      else if (id === "persp") [n, format] = [S.rec[S.perspAxis], (x: number) => signed(x)];
      else if (id === "zoom") [n, unit, chars] = [zoomPct(), "%", 3];
      else if (isTone(id)) [n, format] = [S.rec.tone[id], (x: number) => signed(x)];
      else if (id === "amount") [n, chars] = [S.rec.helper ? S.rec.amount : null, 3];
      else if (id === "mat") [n, unit, chars] = [matPct(), "%", 3];
      Object.assign(f, { format, unit, chars });
      if (typed || f.shadowRoot?.activeElement?.localName !== "input") f.value = n === null ? "" : String(Math.round(n * 10) / 10);
      f.hidden = n === null;
    } else {
      /* one panel grammar: the head line names a value only where the control does not show it. Segmented
         choices (Einpassung, Seitenverhältnis, Hintergrund) and pressed buttons (Spiegeln) show their own;
         a swatch shows its colour but not its name, and "Wie der Rahmen" is its own switch. */
      let txt = "";
      if (id === "matcolor") txt = S.rec.mat ? matName(S.rec.mat.color) : "";
      else if (id === "rotate") txt = S.rec.q ? `${S.rec.q * 90}°` : "";
      else if (id === "mount") txt = orientWord(activeTarget());
      v.textContent = txt;
      v.hidden = !txt;
    }
    if (id === "zoom") {
      const f = upscale();
      v.classList.toggle("warn", f > 1.5);
      const rf = root.querySelector<HTMLElement>("#resFig");
      if (rf) {
        rf.classList.toggle("warn", f > 1.5);
        rf.dataset.tip = hintFor(f) || L("fullRes");
      }
    }
    dial?.sync();
    updateItemValues();
  }
  function hintFor(f: number): string {
    if (f <= 1.0) return "";
    if (f <= 1.5) return L("upLight");
    if (f <= 2.5) return L("upSoft", { f: fmt1.format(f) });
    return L("upStrong", { f: fmt1.format(f) });
  }
  function resPopover(anchor: HTMLElement): void {
    const old = root.querySelector<HTMLElement & { anchor?: HTMLElement }>(".popover");
    if (old) {
      closePopovers();
      if (old.anchor === anchor) return;
    }
    const sol = solve();
    const f = upscale(sol);
    const cw = Math.round((sol.rect.w / sol.s) * ratio());
    const ch = Math.round((sol.rect.h / sol.s) * ratio());
    const [fw, fh] = FRAME_PX[asp()];
    const p = document.createElement("div") as HTMLElement & { anchor?: HTMLElement };
    p.className = "popover";
    p.anchor = anchor;
    p.setAttribute("role", "dialog");
    p.setAttribute("aria-label", L("resolution"));
    p.innerHTML = `<p><strong>${esc(L("resolution"))}</strong><br>${esc(L("resLine", { cw, ch, fw, fh }))}</p><p class="meta ${f > 1.5 ? "warn" : ""}">${esc(hintFor(f) || L("fullResLong"))}</p><p class="meta">${esc(L("previewNote", { w: S.img ? formatNumber(S.img.w, { useGrouping: false }) : "", h: S.img ? formatNumber(S.img.h, { useGrouping: false }) : "" }))}</p><div class="acts">${f > 1.5 ? `<af-button variant="quiet" data-a="look">${esc(L("lookInFrame"))}</af-button>` : ""}<af-button variant="secondary" data-a="ok">${esc(L("close"))}</af-button></div>`;
    app.appendChild(p);
    placePop(p, anchor);
    const close = outsideCloses(p, anchor);
    const lk = p.querySelector<HTMLElement>('[data-a="look"]');
    if (lk)
      lk.onclick = () => {
        close();
        setView("proof");
      };
    $('[data-a="ok"]', p).onclick = close;
    focusIn($('[data-a="ok"]', p));
  }
  function straightenOpts(): DialOptions {
    return {
      label: L("straighten"),
      min: -45,
      max: 45,
      step: 0.1,
      def: 0,
      detent: true,
      fineMode: true,
      bigStep: 1,
      pageStep: 5,
      ppu: () => (coarse() ? 10 : 12),
      ticks: { minor: 1, mid: 5, major: 10 },
      accent: "--af-accent-text",
      fig: (u) => (u < 0 ? MINUS : "") + Math.abs(u),
      get: () => S.rec.angle,
      set: (v) => setAngle(v),
      valuetext: (v) => L(v < 0 ? "degMinus" : "deg", { n: fmt1.format(Math.abs(v)) }),
      start: () => {
        S.dialMoving = true;
        showGrid("straighten");
      },
      end: (ch) => {
        S.dialMoving = false;
        fadeGridLater();
        requestRender();
        if (ch) commit(L("straighten"), "straighten");
        refreshPanel();
      },
      keyCommit: () => {
        showGrid("straighten");
        fadeGridLater();
        commitLater(L("straighten"), 800, "straighten");
      },
      onFine: (f) => root.querySelector("#fineTag")?.classList.toggle("on", f),
    };
  }
  function syncDials(): void {
    dial?.sync();
    updateValue();
  }

  /* ---------------------------------------------------------------- target button and picker */
  const ratioWord = (key: Aspect): string => (key === "3:4" ? `3${UNIT_GAP}:${UNIT_GAP}4` : `4${UNIT_GAP}:${UNIT_GAP}3`);
  let miniDirty = true;
  let miniT = 0;
  function renderTargets(): void {
    const tg = activeTarget();
    // on #app, so the frame on the stage and the loading skeleton both wear the target's colour
    for (const [k, v] of Object.entries(bezelVars(tg.bezel, hasBoard(tg)))) $("#app").style.setProperty(k, v);
    const look = stageLook(tg);
    const bz = $("#bezel");
    for (const [k, v] of Object.entries({ gen: String(look.gen), size: look.size, color: look.color, orientation: look.orientation })) bz.setAttribute(k, v);
    $("#fmt").textContent = L(tg.orient === "portrait" ? "groupPortrait" : "groupLandscape", { r: ratioWord(asp()) });
    miniDirty = true;
  }
  /** The chevron of whatever opens the list turns while it is open. */
  function markOpen(btn: HTMLElement, on: boolean): void {
    if (btn.localName === "af-send-button") (btn as AfSendButton).expanded = on;
    else btn.setAttribute("expanded", String(on));
  }
  /** The list "Rahmen wählen": one group per format, a ticked frame gets the picture; the group whose crop the stage
      edits says so, the other offers to edit its crop. No generic rows, no selection rule: ticking is the one choice. */
  function targetPicker(btn: HTMLElement): void {
    const old = root.querySelector(".tpick");
    if (old) {
      closePopovers();
      markOpen(btn, false);
      return;
    }
    closePopovers();
    const p = document.createElement("div");
    p.className = "popover tpick";
    p.setAttribute("role", "dialog");
    p.setAttribute("aria-label", L("pickFrames"));
    let h = `<div class="tp-h"><h2>${esc(L("pickFrames"))}</h2><p class="meta">${esc(L("pickIntro"))}</p></div><div class="tp-all">`;
    for (const key of ["3:4", "4:3"] as Aspect[]) {
      const ts = TARGETS.filter((x) => aspectOf(x) === key);
      if (!ts.length) continue;
      const frames = ts.filter((x) => x.frame);
      h += `<div class="tp-g" data-key="${key}"><div class="tp-gl"><span class="tp-gn">${esc(L(key === "3:4" ? "groupPortrait" : "groupLandscape", { r: ratioWord(key) }))}</span><span class="tp-ge meta"></span><af-button variant="quiet" size="sm" class="tp-edit">${esc(L("editCrop"))}</af-button></div>`;
      for (const x of frames) {
        const w = x.orient === "portrait" ? 21 : 28;
        const hh = x.orient === "portrait" ? 28 : 21;
        const mini = `<span slot="leading" class="mini" style="${bezelStyle(x.bezel, hasBoard(x))}"><canvas width="${w * 2}" height="${hh * 2}" style="width:${w}px;height:${hh}px" data-sheet="${esc(x.id)}" ${aspectOf(x) === asp() ? `data-mini="${esc(x.id)}"` : ""}></canvas></span>`;
        h += `<af-list-item class="tp-row" density="compact" data-id="${esc(x.id)}" checkable ${x.send ? "checked" : ""}>${mini}${esc(x.name)}</af-list-item>`;
      }
      if (!frames.length) h += `<p class="meta tp-none">${esc(L("noFrameIn", { orient: L(key === "3:4" ? "portrait" : "landscape") }))}</p>`;
      h += "</div>";
    }
    h += `</div><p class="meta tp-foot" id="tpFoot"></p>`;
    p.innerHTML = h;
    app.appendChild(p);
    scrollCue($(".tp-all", p));
    let scrim: HTMLElement | null = null;
    if (S.size === "narrow") {
      p.classList.add("sheet");
      scrim = document.createElement("div");
      scrim.className = "sheet-scrim";
      p.before(scrim);
    } else {
      // a long list ends at the editor's edge on the button's roomier side and scrolls, the button stays in view
      const place = (): void => {
        const a = app.getBoundingClientRect();
        const r = btn.getBoundingClientRect();
        p.style.maxHeight = `calc(${Math.max(r.top - a.top, a.bottom - r.bottom)}px - var(--af-space-4))`;
        placePop(p, btn);
      };
      place();
      // the rows are Lit elements that draw themselves a microtask later: place again once the list has its height
      void Promise.all($$<AfListItem>(".tp-row", p).map((row) => row.updateComplete)).then(() => {
        if (p.isConnected) place();
      });
    }
    markOpen(btn, true);
    /* the live crop is copied right after a frame is drawn: ask for one so the minis are not empty */
    miniDirty = true;
    requestRender();
    for (const c of $$<HTMLCanvasElement>("canvas[data-sheet]:not([data-mini])", p)) {
      const ctx = c.getContext("2d");
      if (!ctx || !S.img) continue;
      const { el, w, h: ih } = S.img;
      const k = Math.max(c.width / w, c.height / ih);
      ctx.drawImage(el, (w - c.width / k) / 2, (ih - c.height / k) / 2, c.width / k, c.height / k, 0, 0, c.width, c.height);
    }
    /* the group whose crop the stage edits says so, the other offers its crop; the foot says what Speichern does */
    const notes = (): void => {
      for (const g of $$<HTMLElement>(".tp-g", p)) {
        const on = g.dataset.key === asp();
        $(".tp-ge", g).textContent = on ? L("editingCrop") : "";
        $(".tp-edit", g).hidden = on;
      }
      const n = sendTargets().length;
      $("#tpFoot", p).textContent = n ? L(n === 1 ? "pickOne" : "pickMany", { n }) : L("pickReason");
    };
    notes();
    // never back to the send button itself: its first control sends, so Escape and Enter would send the picture
    const door = btn.shadowRoot?.querySelector<HTMLElement>(".door");
    const close = outsideCloses(
      p,
      btn,
      () => {
        scrim?.remove();
        markOpen(btn, false);
      },
      door ?? btn,
    );
    for (const row of $$<HTMLElement>(".tp-row", p)) {
      const id = row.dataset.id!;
      const x = TARGETS.find((y) => y.id === id)!;
      row.addEventListener("af-toggle", (e) => {
        const on = (e as CustomEvent<{ checked: boolean }>).detail.checked;
        x.send = on;
        /* ticking a frame brings its own crop onto the stage (a landscape frame ticked alone shows 4:3) */
        if (on) setTarget(id);
        updateChrome();
        notes();
      });
    }
    for (const g of $$<HTMLElement>(".tp-g", p)) {
      $(".tp-edit", g).addEventListener("click", () => {
        const key = g.dataset.key as Aspect;
        const ts = TARGETS.filter((x) => aspectOf(x) === key);
        const tg = ts.find((x) => x.frame && x.send) ?? ts.find((x) => !x.frame) ?? ts[0];
        if (tg) setTarget(tg.id);
        notes();
        updateChrome();
      });
    }
    p.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    });
    // the focus moves into the list once its first row has drawn its button
    const first = p.querySelector<AfListItem>(".tp-row");
    void first?.updateComplete.then(() => first.shadowRoot?.querySelector("button")?.focus());
  }
  afterFrame.push(() => {
    if (S.compare || S.view !== "photo") return;
    const now = performance.now();
    if (now - miniT < 180 && !miniDirty) return;
    miniT = now;
    miniDirty = false;
    const glc = $<HTMLCanvasElement>("#gl");
    const r = S.dispRect;
    if (!r || !r.w || !glc.width || !glc.height) return;
    const dpr = glc.width / S.lay!.AW;
    for (const c of $$<HTMLCanvasElement>("canvas[data-mini]")) c.getContext("2d")?.drawImage(glc, r.x * dpr, r.y * dpr, r.w * dpr, r.h * dpr, 0, 0, c.width, c.height);
  });

  /* ---------------------------------------------------------------- chrome, readouts */
  /**
   * The save slot and the one main action. Frames ticked: quiet Speichern (or the status "Gespeichert"
   * once nothing is left to save) and the split send. No frame ticked: quiet "Rahmen wählen" and a primary Speichern.
   * Both slots keep their place, so the bar never jumps.
   */
  function updateSlot(): void {
    const sendB = $("#btnSend") as AfSendButton;
    const saveB = $("#btnSave") as HTMLElement & { loading: boolean };
    const mainB = $("#btnSaveMain") as HTMLElement & { loading: boolean };
    const sts = sendTargets();
    const v = slotView(S.save, sts.length, !!H.showing);
    const show = v.main === "show";
    mainB.textContent = L(show ? "saveShow" : "save");
    mainB.setAttribute("data-tip", L(show ? "saveShowTip" : "saveTip"));
    sendB.targets = sts.map((x) => ({ id: x.id, name: x.name, orientation: x.orient }));
    sendB.narrow = S.size === "narrow";
    sendB.compact = S.size === "narrow" && S.short;
    sendB.hidden = v.main !== "send";
    mainB.hidden = v.main === "send";
    $("#btnPick").hidden = !v.pick;
    saveB.hidden = !v.save;
    saveB.loading = v.busy;
    mainB.loading = v.busy;
    $("#saveState").hidden = !v.status;
    $(".txt", $("#saveState")).textContent = L("saved");
  }
  function updateChrome(): void {
    const u = $("#btnUndo");
    const r = $("#btnRedo");
    const canU = S.hi > 0;
    const canR = S.hi < S.hist.length - 1;
    u.toggleAttribute("disabled", !canU);
    r.toggleAttribute("disabled", !canR);
    /* the name and the tooltip are one text: what it would undo (the button stays focusable, only aria-disabled) */
    u.setAttribute("label", canU ? L("undoTip", { label: S.hist[S.hi]!.label }) : L("nothingUndo"));
    r.setAttribute("label", canR ? L("redoTip", { label: S.hist[S.hi + 1]!.label }) : L("nothingRedo"));
    updateSlot();
    setPressed(root.querySelector("#btnAuto"), S.auto.on);
    buildTabs();
    updateReadouts();
  }
  function refreshPanel(): void {
    if (!S.img || !S.lay) return;
    const id = S.nItem[S.tool];
    const rst = root.querySelector<HTMLElement>("#cAct [data-rst]");
    if (rst) {
      const r = S.rec;
      let on = false;
      if (id === "straighten") on = !!r.angle;
      else if (id === "persp") on = !!r[S.perspAxis];
      else if (id === "rotate") on = !!r.q;
      else if (id === "zoom") on = zoomPct() > 100 || S.overview;
      else if (id === "pos") on = !!r.crops[asp()];
      else if (isTone(id)) on = !!r.tone[id];
      rst.hidden = !on;
    }
    const setSwitch = (sel: string, on: boolean): void => {
      const el = root.querySelector<HTMLElement & { checked: boolean }>(sel);
      if (el) el.checked = on;
    };
    setSwitch("#safeSw", S.safe);
    for (const sw of ["#likeSw", "#likeColorSw"]) setSwitch(sw, !S.rec.mat);
    /* "Wie der Rahmen": the ruler rests and shows the frame's own width */
    const rest = id === "mat" && S.tool === "finish" && !S.rec.mat;
    root.querySelector("#cDial")?.classList.toggle("rest", rest);
    $("#cVl").classList.toggle("rest", rest);
    (root.querySelector("#helperSeg") as SegEl | null)?.sync?.();
    const hn = root.querySelector("#helperNote");
    if (hn) hn.textContent = L(S.rec.helper === "punch" ? "punchNote" : S.rec.helper === "balance" ? "balanceNote" : "helperNote");
    $$(".swatch[data-c]").forEach((s) => s.toggleAttribute("selected", !!S.rec.mat && S.rec.mat.color === s.dataset.c));
    setPressed(root.querySelector("#btnAuto"), S.auto.on);
    $$('#cCtl [data-a="h"]').forEach((b) => b.toggleAttribute("selected", !!(S.rec.q % 2 ? S.rec.fv : S.rec.fh)));
    $$('#cCtl [data-a="v"]').forEach((b) => b.toggleAttribute("selected", !!(S.rec.q % 2 ? S.rec.fh : S.rec.fv)));
    (root.querySelector("#rotSeg") as SegEl | null)?.sync?.();
    $$("[data-ov-btn]").forEach((b) => setPressed(b, S.overview));
    (root.querySelector("#guideSeg") as SegEl | null)?.sync?.();
    for (const id of ["#fitSeg", "#shapeSeg", "#bgSeg"]) (root.querySelector(id) as SegEl | null)?.sync?.();
    const fn = root.querySelector("#fitNote");
    if (fn) fn.textContent = L(S.rec.fit === "contain" ? "fitContainNote" : "fitCoverNote");
    $$(".swatch[data-bg]").forEach((sw) => sw.toggleAttribute("selected", S.rec.bg === sw.dataset.bg));
    buildTabs();
    updateReadouts();
  }
  let descT = 0;
  function updateReadouts(typed = false): void {
    if (!S.img || !S.lay) return;
    const sol = solve();
    const z = Math.round((sol.s / sol.sFill0) * 100);
    const [Wo, Ho] = dimsO();
    const px = root.querySelector<AfField>("#posX");
    const py = root.querySelector<AfField>("#posY");
    /* a field's value is the plain number; the field writes it the way the language does */
    if (px && (typed || root.activeElement !== px)) px.value = String(Math.round((sol.c[0] / Wo) * 1000) / 10);
    if (py && (typed || root.activeElement !== py)) py.value = String(Math.round((sol.c[1] / Ho) * 1000) / 10);
    const aw = root.querySelector<AfField>("#arW");
    const ah = root.querySelector<AfField>("#arH");
    for (const [el, len] of [
      [aw, sol.rect.w],
      [ah, sol.rect.h],
    ] as const) {
      if (!el) continue;
      const v = Math.round((len / sol.s) * ratio());
      if (typed || root.activeElement !== el) el.value = String(v);
    }
    clearTimeout(descT);
    descT = window.setTimeout(() => {
      const tg = activeTarget();
      $("#cropDesc").textContent = L("cropDesc", {
        name: tg.name,
        orient: orientWord(tg),
        x: fmt0.format((sol.c[0] / Wo) * 100),
        y: fmt0.format((sol.c[1] / Ho) * 100),
        z,
        angle: `${S.rec.angle < 0 ? MINUS : ""}${fmt1.format(Math.abs(S.rec.angle))}`,
      });
    }, 500);
    updateValue();
  }

  /* ---------------------------------------------------------------- gestures on the stage */
  const ptrs = new Map<number, { x: number; y: number }>();
  let gest: Gest | null = null;
  let lastTap = { t: 0, x: 0, y: 0 };
  let touchToggleAt = -Infinity;
  const area = $("#bezelArea");
  function toModel(cx: number, cy: number): Vec {
    const r = area.getBoundingClientRect();
    const v = S.v;
    return [(cx - r.left - v.ox) / v.k, (cy - r.top - v.oy) / v.k];
  }
  function nearCornerOutside(cx: number, cy: number): boolean {
    const r = area.getBoundingClientRect();
    const d = S.dispRect;
    if (!d) return false;
    const x = cx - r.left;
    const y = cy - r.top;
    const inside = x > d.x && x < d.x + d.w && y > d.y && y < d.y + d.h;
    return (
      !inside &&
      (
        [
          [d.x, d.y],
          [d.x + d.w, d.y],
          [d.x, d.y + d.h],
          [d.x + d.w, d.y + d.h],
        ] as Vec[]
      ).some(([px, py]) => Math.hypot(x - px, y - py) < 34)
    );
  }
  function onDown(e: PointerEvent): void {
    if (!S.img || e.button > 0) return;
    ui.closeMenu();
    /* a third finger or a palm during a pinch is ignored: it would replace the pinch and strand its commit */
    if (gest?.kind === "pinch") return;
    area.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    settle();
    stopAnim();
    const h = (e.target as HTMLElement).closest<HTMLElement>(".h");
    if (ptrs.size === 2) {
      startPinch();
      return;
    }
    if (h && S.view !== "proof") {
      startResize(h.dataset.h!, e);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && nearCornerOutside(e.clientX, e.clientY)) {
      startRotate(e);
      return;
    }
    const now = performance.now();
    const g: Gest = { kind: "press", x: e.clientX, y: e.clientY, t: now, holdT: 0, vel: [0, 0], lt: now };
    gest = g;
    if (e.pointerType === "touch")
      g.holdT = window.setTimeout(() => {
        if (gest === g && g.kind === "press") {
          g.kind = "compare";
          setCompare("original");
        }
      }, 350);
    else beginPan();
  }
  function beginPan(): void {
    if (!gest || gest.kind !== "press") return;
    gest.kind = "pan";
    S.g.pan = true;
    S.g.cRaw = null;
    S.interacting = true;
    showGrid();
    area.classList.add("grabbing");
  }
  function onMove(e: PointerEvent): void {
    const p = ptrs.get(e.pointerId);
    if (!gest) {
      area.style.cursor = (e.metaKey || e.ctrlKey) && nearCornerOutside(e.clientX, e.clientY) ? "alias" : "";
    }
    if (!p) return;
    const prev = { x: p.x, y: p.y };
    p.x = e.clientX;
    p.y = e.clientY;
    const g = gest;
    if (!g) return;
    S.g.alt = e.altKey;
    if (g.kind === "pinch") return movePinch();
    if (g.kind === "resize") return moveResize(e);
    if (g.kind === "rotate") return moveRotate(e);
    if (g.kind === "press") {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 8) {
        clearTimeout(g.holdT);
        beginPan();
        prev.x = g.x;
        prev.y = g.y;
      } else return;
    }
    if (g.kind === "pan") {
      const k = S.v.k;
      const now = performance.now();
      const dt = Math.max(1, now - g.lt);
      const dx = (e.clientX - prev.x) / k;
      const dy = (e.clientY - prev.y) / k;
      g.vel = [lerp(g.vel[0], dx / dt, 0.4), lerp(g.vel[1], dy / dt, 0.4)];
      g.lt = now;
      panBy(dx, dy, { soft: true });
    }
  }
  function onUp(e: PointerEvent): void {
    ptrs.delete(e.pointerId);
    const g = gest;
    if (!g) return;
    if (g.kind === "pinch") {
      if (ptrs.size < 2) endPinch();
      return;
    }
    if (g.kind === "resize") {
      endResize();
      gest = null;
      return;
    }
    if (g.kind === "rotate") {
      gest = null;
      S.dialMoving = false;
      fadeGridLater();
      commit(L("straighten"), "straighten");
      return;
    }
    clearTimeout(g.holdT);
    if (g.kind === "compare") {
      setCompare(null);
      gest = null;
      return;
    }
    if (g.kind === "press" || (g.kind === "pan" && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 3)) {
      endPanState();
      /* a double tap is told here for touch; a mouse or pen double click arrives as dblclick, which honours the system's click time */
      if (e.pointerType === "touch") {
        const now = performance.now();
        if (now - lastTap.t < 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24) {
          toggleZoomAt(e.clientX, e.clientY);
          lastTap.t = 0;
          touchToggleAt = now;
        } else lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
      gest = null;
      return;
    }
    if (g.kind === "pan") {
      const sp = Math.hypot(...g.vel);
      if (sp > 0.5 && !reduced() && !S.g.cDisp && performance.now() - g.lt < 60) {
        S.g.glide = { v: g.vel, t: performance.now(), t0: performance.now() };
        gest = null;
        requestRender();
        return;
      }
      endPanState();
      endPan();
      commit(L("move"), "pos");
    }
    gest = null;
  }
  function endPanState(): void {
    S.g.pan = false;
    S.interacting = false;
    area.classList.remove("grabbing");
    fadeGridLater();
    requestRender();
  }
  function stepGlide(now: number): void {
    const gl = S.g.glide!;
    const dt = Math.min(32, now - gl.t);
    gl.t = now;
    const decay = Math.exp(-dt / DUR.tau);
    gl.v = [gl.v[0] * decay, gl.v[1] * decay];
    panBy(gl.v[0] * dt, gl.v[1] * dt, { soft: false, snap: false });
    if (Math.hypot(...gl.v) < 0.02 || now - gl.t0 > DUR.glideMax) {
      S.g.glide = null;
      endPanState();
      S.g.cRaw = null;
      commit(L("move"), "pos");
    }
  }
  function toggleZoomAt(cx: number, cy: number): void {
    const [x, y] = toModel(cx, cy);
    const sol = solve();
    zoomTo(sol.s / sol.sFill0 > 1.05 ? 1 : 2, x, y);
    commit(L("zoom"), "zoom");
  }
  /* two fingers: pinch, move and rotate in one gesture, with a rotation dead zone */
  function pinchInfo(): Pinch {
    const [a, b] = [...ptrs.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { d: Math.hypot(b.x - a.x, b.y - a.y), ang: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }
  function startPinch(): void {
    /* finish what the first finger was doing, so nothing of it stays frozen on the stage */
    const prev = gest;
    if (prev && "holdT" in prev) clearTimeout(prev.holdT);
    if (prev?.kind === "pan") {
      S.g.cDisp = null;
      endPanState();
    } else if (prev?.kind === "resize") {
      endResize();
      stopAnim();
    } else if (prev?.kind === "compare") setCompare(null);
    else if (prev?.kind === "rotate") {
      S.dialMoving = false;
      commit(L("straighten"), "straighten");
    }
    S.g.cRaw = null;
    const i = pinchInfo();
    const crop = S.rec.crops[asp()];
    gest = {
      kind: "pinch",
      d0: i.d,
      a0: i.ang,
      last: i,
      rot: false,
      zoomLocked: false,
      th0: S.rec.angle,
      over: false,
      aOff: 0,
      hold: null,
      lastDa: 0,
      wasOver: S.overview,
      crop0: crop && { ...crop },
      focal0: [...S.rec.focal],
      closed: false,
    };
    S.g.zRaw = null;
    S.interacting = true;
    showGrid();
  }
  function movePinch(): void {
    const g = gest;
    if (g?.kind !== "pinch") return;
    const i = pinchInfo();
    const k = S.v.k;
    const [mx, my] = toModel(i.mx, i.my);
    if (g.closed) {
      g.last = i;
      return;
    }
    panBy((i.mx - g.last.mx) / k, (i.my - g.last.my) / k, { soft: false, snap: false });
    const before = solve();
    zoomAt(i.d / g.last.d, mx, my);
    const after = solve();
    /* spreading the fingers in the overview goes back to the frame view; the crop it moved on the way stays as it was */
    if (g.wasOver && i.d / g.d0 > 1.15) {
      g.closed = true;
      S.rec.crops[asp()] = g.crop0 && { ...g.crop0 };
      S.rec.focal = [...g.focal0];
      S.g.cRaw = null;
      coverCache.clear();
      setOverview(false);
      tick();
      requestRender();
      g.last = i;
      return;
    }
    if (after.s <= after.sCov * 1.001 && before.s <= before.sCov * 1.001 && i.d / g.d0 < 0.85) g.over = true;
    let da = i.ang - g.a0;
    da = ((da + 540) % 360) - 180;
    if (!g.rot && !g.zoomLocked) {
      if (Math.abs(i.d / g.d0 - 1) > 0.1) g.zoomLocked = true;
      else if (Math.abs(da) > 4) {
        g.rot = true;
        g.aOff = Math.sign(da) * 4;
      }
    }
    if (g.rot) {
      let v = g.th0 + (da - g.aOff);
      if (Math.abs(v) < 0.3 || (g.th0 + g.lastDa) * v < 0) {
        if (g.hold === null) {
          g.hold = da;
          tick();
        }
      }
      if (g.hold !== null) {
        if (Math.abs(da - g.hold) < 2) v = 0;
        else {
          g.aOff += da - g.hold > 0 ? 2 : -2;
          g.hold = null;
          v = g.th0 + (da - g.aOff);
        }
      }
      g.lastDa = da - g.aOff;
      S.dialMoving = true;
      showGrid("straighten");
      setAngle(clamp(v, -45, 45));
    }
    g.last = i;
  }
  function endPinch(): void {
    const g = gest;
    gest = null;
    S.interacting = false;
    S.dialMoving = false;
    S.g.cRaw = null;
    fadeGridLater();
    if (g?.kind !== "pinch") return;
    if (g.over && !S.overview && !g.closed) {
      setOverview(true);
      tick();
    }
    commit(g.rot ? L("straighten") : L("zoom"), g.rot ? "straighten" : "zoom");
    requestRender();
  }
  /* handles: corners along the aspect diagonal, edges about the opposite edge, Alt from the centre */
  function startResize(h: string, e: PointerEvent): void {
    const sol = solve();
    const r = sol.rect;
    gest = { kind: "resize", h, r0: { ...r }, s0: sol.s, c0: sol.c, rc0: [r.x + r.w / 2, r.y + r.h / 2], x: e.clientX, y: e.clientY };
    S.g.resize = { rect: { ...r }, s: sol.s, a: sol.c };
    S.interacting = true;
    showGrid();
  }
  type ResizeGest = Extract<Gest, { kind: "resize" }>;
  function resizeRect(lam: number, g: ResizeGest, alt: boolean): Rect {
    const r = g.r0;
    /* Frei: an edge handle moves that edge alone, so the aspect follows the drag */
    if (freeShape() && g.h.length === 1) {
      const lw = g.h === "e" || g.h === "w" ? lam : 1;
      const lh = g.h === "n" || g.h === "s" ? lam : 1;
      const fx = alt ? r.x + r.w / 2 : g.h === "w" ? r.x + r.w : r.x;
      const fy = alt ? r.y + r.h / 2 : g.h === "n" ? r.y + r.h : r.y;
      return { x: fx + (r.x - fx) * lw, y: fy + (r.y - fy) * lh, w: r.w * lw, h: r.h * lh };
    }
    const F: Vec = alt
      ? [r.x + r.w / 2, r.y + r.h / 2]
      : (
          {
            nw: [r.x + r.w, r.y + r.h],
            ne: [r.x, r.y + r.h],
            sw: [r.x + r.w, r.y],
            se: [r.x, r.y],
            n: [r.x + r.w / 2, r.y + r.h],
            s: [r.x + r.w / 2, r.y],
            w: [r.x + r.w, r.y + r.h / 2],
            e: [r.x, r.y + r.h / 2],
          } as Record<string, Vec>
        )[g.h]!;
    return { x: F[0] + (r.x - F[0]) * lam, y: F[1] + (r.y - F[1]) * lam, w: r.w * lam, h: r.h * lam };
  }
  function rectFits(rr: Rect, g: ResizeGest): { ok: boolean; a: Vec } {
    const th = S.rec.angle;
    const rc = [rr.x + rr.w / 2, rr.y + rr.h / 2] as Vec;
    const [ox, oy] = A.ap(A.rot(-rad(th)), (rc[0] - g.rc0[0]) / g.s0, (rc[1] - g.rc0[1]) / g.s0);
    const a: Vec = [g.c0[0] + ox, g.c0[1] + oy];
    const [Wo, Ho] = dimsO();
    const ok = cropCornersO(geo(), a, g.s0, th, rr.w, rr.h).every(([x, y]) => x > -0.01 && y > -0.01 && x < Wo + 0.01 && y < Ho + 0.01);
    return { ok, a };
  }
  function moveResize(e: PointerEvent): void {
    const g = gest;
    /* a tap on a handle wobbles: the box follows only from the distance a pan starts at */
    if (g?.kind !== "resize" || (g.lam === undefined && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 3)) return;
    const k = S.v.k;
    const dx = (e.clientX - g.x) / k;
    const dy = (e.clientY - g.y) / k;
    const r = g.r0;
    const alt = e.altKey;
    const mult = alt ? 2 : 1;
    const sx = g.h.includes("w") ? -1 : 1;
    const sy = g.h.includes("n") ? -1 : 1;
    let lam: number;
    if (g.h.length === 2) {
      const D = [sx * r.w, sy * r.h] as Vec;
      lam = 1 + (mult * (dx * D[0] + dy * D[1])) / (D[0] * D[0] + D[1] * D[1]);
    } else if (g.h === "e" || g.h === "w") lam = 1 + (mult * sx * dx) / r.w;
    else lam = 1 + (mult * sy * dy) / r.h;
    const sol = solve();
    const lamMin = Math.max(0.12, ((Math.max(r.w, r.h) / sol.sMax) * g.s0) / Math.max(r.w, r.h));
    let hi = Math.min(lam, S.overview ? 20 : 1);
    let lo = lamMin;
    let lim = hi;
    if (!rectFits(resizeRect(hi, g, alt), g).ok) {
      for (let i = 0; i < 24; i += 1) {
        const m = (lo + hi) / 2;
        if (rectFits(resizeRect(m, g, alt), g).ok) lo = m;
        else hi = m;
      }
      lim = lo;
    }
    let shown = clamp(lam, lamMin, lim);
    if ((lam > lim || lam < lamMin) && !reduced()) {
      const edge = lam > lim ? lim : lamMin;
      shown = edge + (lam - edge) * 0.15 * (1 / Math.max(1, Math.abs(lam - edge) * 4));
      if (!g.limitTicked) {
        tick();
        g.limitTicked = true;
      }
    } else g.limitTicked = false;
    const rr = resizeRect(shown, g, alt);
    g.lam = clamp(lam, lamMin, lim);
    g.alt = alt;
    S.g.resize = { rect: rr, s: g.s0, a: rectFits(rr, g).a };
    requestRender();
  }
  function endResize(): void {
    const g = gest;
    if (g?.kind !== "resize" || !S.g.resize) return;
    const rr = resizeRect(g.lam || 1, g, !!g.alt);
    /* a box left at its size changes nothing: a tap, a resting first finger of a pinch, a drag against the edge */
    const still = Math.abs((g.lam ?? 1) - 1) * Math.max(g.r0.w, g.r0.h) < 0.5;
    const a = still ? g.c0 : rectFits(rr, g).a;
    S.g.resize = null;
    S.interacting = false;
    fadeGridLater();
    /* Frei keeps the dragged aspect; then the crop box grows back to the centred maximal size and the photo scales with it */
    if (freeShape() && !still) S.rec.crops[asp()] = { ...S.rec.crops[asp()]!, ratio: freeRatio(rr.w / rr.h) };
    const rMax = boxFor();
    const sNew = (g.s0 * rMax.w) / rr.w;
    const sol0 = solve();
    /* at the cover scale the crop is stored as "fill", as a zoom stores it: straightening back leaves no zoom behind */
    if (!still) setCrop(a, sNew <= sol0.sCov * 1.0001 ? 1 : Math.max(1, sNew / sol0.sFill0));
    if (!reduced()) {
      stopAnim();
      curAnim = tween(
        DUR.slow,
        EASE.out,
        (e) => {
          const rect = lerpRect(rr, rMax, e);
          const tg = modelTarget();
          cur = { ...tg, rect, s: ((g.s0 * rect.w) / rr.w) * lerp(1, tg.s / sNew, e), a: [lerp(a[0], tg.a[0], e), lerp(a[1], tg.a[1], e)] };
        },
        () => {
          curAnim = null;
        },
      );
    }
    if (!still) commit(L("crop"), "zoom");
  }
  /* Cmd or Ctrl drag just outside a corner rotates (straighten) */
  function startRotate(e: PointerEvent): void {
    const r = area.getBoundingClientRect();
    const d = S.dispRect!;
    const cx = r.left + d.x + d.w / 2;
    const cy = r.top + d.y + d.h / 2;
    gest = { kind: "rotate", cx, cy, a0: (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI, th0: S.rec.angle };
    S.dialMoving = true;
    showGrid("straighten");
  }
  function moveRotate(e: PointerEvent): void {
    const g = gest;
    if (g?.kind !== "rotate") return;
    let da = (Math.atan2(e.clientY - g.cy, e.clientX - g.cx) * 180) / Math.PI - g.a0;
    da = ((da + 540) % 360) - 180;
    setAngle(clamp(g.th0 + da, -45, 45));
  }
  area.addEventListener("pointerdown", onDown);
  area.addEventListener("pointermove", onMove);
  area.addEventListener("pointerup", onUp);
  area.addEventListener("pointercancel", onUp);
  area.addEventListener("dblclick", (e) => {
    /* a browser may send dblclick after a touch double tap that already zoomed */
    if (performance.now() - touchToggleAt < 600) return;
    if (S.img && !(e.target as HTMLElement).closest(".h, .divider")) toggleZoomAt(e.clientX, e.clientY);
  });
  area.addEventListener("contextmenu", (e) => e.preventDefault());

  /* wheel zooms around the pointer, Shift pans, ctrl-wheel is the trackpad pinch */
  let wheelT = 0;
  let safariGesture = false;
  area.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (!S.img || (safariGesture && e.ctrlKey)) return;
      S.g.alt = e.altKey;
      if (e.shiftKey && !e.ctrlKey) panBy(-(e.deltaY || e.deltaX), 0);
      else {
        const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        const [x, y] = toModel(e.clientX, e.clientY);
        S.interacting = true;
        showGrid();
        zoomAt(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.002)), x, y);
      }
      clearTimeout(wheelT);
      wheelT = window.setTimeout(wheelEnd, 400);
    },
    { passive: false },
  );
  function wheelEnd(): void {
    wheelT = 0;
    S.interacting = false;
    S.g.zRaw = null;
    S.g.limitSaid = false;
    S.g.cRaw = null;
    S.zoomSnapped = false;
    root.querySelector("#zoomFig")?.classList.remove("snapped");
    fadeGridLater();
    requestRender();
    commit(L("zoom"), "zoom");
  }
  type GestureEv = Event & { scale: number; rotation: number; clientX: number; clientY: number };
  let sg: { s: number; th0: number } | null = null;
  area.addEventListener("gesturestart", (e) => {
    e.preventDefault();
    safariGesture = true;
    sg = { s: 1, th0: S.rec.angle };
  });
  area.addEventListener("gesturechange", (ev) => {
    const e = ev as GestureEv;
    e.preventDefault();
    if (!sg || !S.img) return;
    const [x, y] = toModel(e.clientX, e.clientY);
    zoomAt(e.scale / sg.s, x, y);
    sg.s = e.scale;
    if (Math.abs(e.rotation) > 4) {
      setAngle(clamp(sg.th0 + e.rotation - Math.sign(e.rotation) * 4, -45, 45));
      showGrid("straighten");
    }
  });
  area.addEventListener("gestureend", (e) => {
    e.preventDefault();
    safariGesture = false;
    sg = null;
    S.g.zRaw = null;
    fadeGridLater();
    commit(L("zoom"), "zoom");
  });

  /* ---------------------------------------------------------------- compare and split divider */
  function setCompare(mode: Compare): void {
    if (S.compare === mode) return;
    S.compare = mode;
    $("#stage").dataset.compare = mode ? "on" : "off";
    setPressed($("#btnOriginal"), !!mode);
    if (mode) announce(L("original"));
    requestRender();
  }
  function bindHold(el: HTMLElement): void {
    let held = false;
    let downAt = 0;
    el.addEventListener("pointerdown", (e) => {
      if (e.button > 0) return;
      held = true;
      downAt = performance.now();
      el.setPointerCapture(e.pointerId);
      setCompare("original");
    });
    const up = (): void => {
      if (!held) return;
      held = false;
      setCompare(null);
      if (performance.now() - downAt < 200) ui.showTip(el, L("holdIt"), 1500);
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("keydown", (e) => {
      if ((e.key === " " || e.key === "Enter") && !e.repeat) {
        e.preventDefault();
        setCompare("original");
      }
    });
    el.addEventListener("keyup", (e) => {
      if (e.key === " " || e.key === "Enter") setCompare(null);
    });
  }
  {
    const dv = $("#divider");
    let drag = false;
    const setDiv = (v: number): void => {
      S.divider = clamp(v, 0, 1);
      dv.setAttribute("aria-valuenow", String(Math.round(S.divider * 100)));
      requestRender();
    };
    dv.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      drag = true;
      dv.setPointerCapture(e.pointerId);
    });
    dv.addEventListener("pointermove", (e) => {
      if (!drag || !S.dispRect) return;
      const r = area.getBoundingClientRect();
      setDiv((e.clientX - r.left - S.dispRect.x) / S.dispRect.w);
    });
    dv.addEventListener("pointerup", () => (drag = false));
    dv.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      setDiv(0.5);
    });
    dv.addEventListener("keydown", (e) => {
      const st = e.shiftKey ? 0.1 : 0.02;
      if (e.key === "ArrowLeft") setDiv(S.divider - st);
      else if (e.key === "ArrowRight") setDiv(S.divider + st);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
  }

  /* ---------------------------------------------------------------- keyboard */
  /** The shortcut overview (kuerzel design): groups in columns, one cap per key, the single key switch in the foot. */
  function keysOverlay(): void {
    const os = keyOs();
    const ks = (ids: KeyId[]): string => comboHtml(ids, os);
    const part = (p: string | KeyId[]): string => (typeof p === "string" ? `<span>${esc(L(p))}</span>` : ks(p));
    const hint = (h: (string | KeyId[])[]): string =>
      `<span class="ks-hint">${hintPhrases(h)
        .map((ph) => `<span class="ks-ph">${ph.map(part).join(" ")}</span>`)
        .join(" ")}</span>`;
    const rows = (g: { rows: KeyRow[] }): string =>
      g.rows
        .map(
          (r) => `<li class="ks-row"${r.single ? " data-single" : ""}><span class="ks-label">${esc(L(r.l))}${r.hint ? hint(r.hint) : ""}</span><span class="ks-keys">${keyRowKeys(r, os)}</span></li>`,
        )
        .join("");
    const dlg = ui.dialog({
      title: L("keysTitle"),
      focusTitle: true,
      size: "xl",
      cls: `ks${S.singleKeys ? "" : " ks-single-off"}`,
      actions: [],
      html: `<div class="ks-body">${KEY_GROUPS.map((g) => `<section class="ks-group" aria-label="${esc(L(g.g))}"><h3>${esc(L(g.g))}</h3><ul>${rows(g)}</ul></section>`).join("")}</div><p class="ks-help"><af-help text topic="help.editor.shortcuts"></af-help></p>`,
    });
    const foot = document.createElement("div");
    foot.slot = "footer";
    foot.className = "ks-foot";
    foot.innerHTML = `<af-switch id="skRow" label="${esc(L("singleKeys"))}" description="${esc(L("k.singleWhy"))}"${S.singleKeys ? " checked" : ""}></af-switch><p class="ks-closehint kc-closehint" aria-hidden="true">${esc(L("k.closeWith"))} ${ks(["esc"])} ${esc(L("k.or"))} ${ks(["?"])}</p>`;
    dlg.append(foot);
    $("#skRow", foot).addEventListener("af-change", (e) => {
      S.singleKeys = (e as CustomEvent<boolean>).detail;
      dlg.classList.toggle("ks-single-off", !S.singleKeys);
    });
  }
  listen(
    window,
    "keydown",
    (e) => {
      if (!S.img || closing || !app.isConnected) return;
      const target = e.composedPath()[0] as HTMLElement;
      const tag = (target.tagName || "").toLowerCase();
      const inField = tag === "input" || tag === "textarea";
      /* a key outside a text field comes from a hardware keyboard (a touch keyboard only types into fields) */
      if (!inField) sawKeys = true;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === "Escape") {
        e.preventDefault();
        if (ui.closeMenu() || ui.closeDialog()) return;
        if (closePopovers()) {
          $$('[aria-expanded="true"]').forEach((x) => x.setAttribute("aria-expanded", "false"));
          return;
        }
        if (!inField) cancel();
        return;
      }
      if (ui.dialogOpen) {
        /* a dialog of the studio owns the keys: the shell's shortcuts (digits, ?) never act behind it */
        e.stopPropagation();
        /* the overview says "Schließen mit Esc oder ?": the same key closes it again */
        if (e.key === "?" && root.querySelector("af-dialog.ks")) {
          e.preventDefault();
          ui.closeDialog();
        }
        return;
      }
      if (mod && e.key === "Enter") {
        e.preventDefault();
        if (sendTargets().length) void send();
        else void save();
        return;
      }
      if (mod && (e.key === "z" || e.key === "Z")) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.key === "s") {
        e.preventDefault();
        void primary();
        return;
      }
      if (inField || mod) return;
      const onStage = root.activeElement === area;
      if (onStage && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const st = (e.shiftKey ? 0.1 : e.altKey ? 0.001 : 0.01) * solve().rect.w;
        const dx = e.key === "ArrowLeft" ? st : e.key === "ArrowRight" ? -st : 0;
        const dy = e.key === "ArrowUp" ? st : e.key === "ArrowDown" ? -st : 0;
        panBy(dx, dy, { snap: false });
        S.g.cRaw = null;
        commitLater(L("move"), 800, "pos");
        return;
      }
      if (onStage && e.key === "Enter") {
        void primary();
        return;
      }
      if (!S.singleKeys) return;
      if (target.closest?.('[role="slider"], [role="radiogroup"]') && ["0", "Backspace", "Delete"].includes(e.key)) return;
      if (target.closest?.('[role="tablist"], [role="radiogroup"], [role="slider"]') && e.key.startsWith("Arrow")) return;
      const k = e.key;
      const [cx, cy] = stageCenter();
      const handled = (): void => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (k === "?") {
        handled();
        keysOverlay();
        return;
      }
      if ((k === "\\" || k === "y" || k === "|") && e.repeat) {
        handled();
        return;
      }
      if (k === "\\" || k === "y") {
        handled();
        setCompare(e.shiftKey && k === "\\" ? "crop" : "original");
        return;
      }
      if (k === "|") {
        handled();
        setCompare("crop");
        return;
      }
      switch (k) {
        case "c":
          setTool("crop");
          break;
        case "l":
          setTool("light");
          break;
        case "m":
          setTool("finish");
          break;
        case "x":
          flipAspect();
          break;
        case "+":
        case "=":
          zoomAt(1.1, cx, cy, { snap: false, anim: DUR.base });
          S.g.zRaw = null;
          commitLater(L("zoom"), 800, "zoom");
          break;
        case "-":
          zoomAt(1 / 1.1, cx, cy, { snap: false, anim: DUR.base });
          S.g.zRaw = null;
          commitLater(L("zoom"), 800, "zoom");
          break;
        case "0":
          if (S.overview) setOverview(false);
          zoomTo(1, cx, cy);
          commit(L("zoom"), "zoom");
          break;
        case "1":
          zoomTo(1 / (devicePixelRatio || 1) / solve().sFill0, cx, cy);
          commit(L("zoom"), "zoom");
          break;
        case "!":
          setOverview(!S.overview);
          break;
        case "[":
        case "{":
        case "]":
        case "}": {
          const sign = k === "[" || k === "{" ? -1 : 1;
          setAngle(S.rec.angle + sign * (e.shiftKey || k === "{" || k === "}" ? 1 : 0.1));
          showGrid("straighten");
          fadeGridLater();
          commitLater(L("straighten"), 800, "straighten");
          break;
        }
        case "a":
          autoStraighten();
          break;
        case "r":
          rotate90(1);
          break;
        case "R":
          rotate90(-1);
          break;
        case "f":
          flip(false);
          break;
        case "F":
          flip(true);
          break;
        case "o":
          S.guide = GUIDES[(GUIDES.indexOf(S.guide) + 1) % 4]!;
          stageMsg(L("guidesSaid", { name: L(`guide.${S.guide}`) }), 1400);
          refreshPanel();
          requestRender();
          break;
        case "h":
          setClean(!S.clean);
          break;
        case "g":
          S.safe = !S.safe;
          refreshPanel();
          requestRender();
          break;
        case "p":
          cycleView(1);
          break;
        case "P":
          cycleView(-1);
          break;
        default:
          // The editor owns single keys while open: the panel's section keys (1 to 5, u) stay quiet.
          if (k.length === 1) e.stopPropagation();
          return;
      }
      handled();
    },
    true,
  );
  listen(window, "keyup", (e) => {
    if (["\\", "y", "|"].includes(e.key) || (e.key === "Shift" && S.compare === "crop")) setCompare(null);
  });

  /* ---------------------------------------------------------------- menus and wiring */
  function setClean(on: boolean): void {
    S.clean = on;
    app.classList.toggle("clean", on);
    onNextFrame(() => {
      computeLayout();
      coverCache.clear();
      requestRender();
    });
    if (on) window.setTimeout(() => focusIn($("#btnRestore")), 50);
  }
  function moreMenu(btn: HTMLElement): void {
    const items: MenuEntry[] = [];
    /* tiny (a 320 px phone, short): undo and redo leave the top bar so the title keeps its room, they live here */
    if (S.tiny) {
      if (S.hi > 0) items.push({ label: `${L("undo")}: ${S.hist[S.hi]!.label}`, run: undo });
      if (S.hi < S.hist.length - 1) items.push({ label: `${L("redo")}: ${S.hist[S.hi + 1]!.label}`, run: redo });
      if (items.length) items.push("-");
    }
    if (S.short) {
      /* short: the quiet half of the save slot has no room in the top bar */
      if (!$("#btnPick").hidden) items.push({ label: L("pickFrames"), run: () => targetPicker($("#btnPick")) });
      if (!$("#btnSave").hidden) items.push({ label: L("save"), run: () => void save() });
      if (items.length) items.push("-");
    }
    items.push(
      { label: L("resetTool", { tool: toolLabel(S.tool) }), run: () => resetSection(S.tool) },
      { label: L("resetAll"), run: resetAll },
      { label: L("restoreOriginal"), run: restoreOriginal },
      "-",
      { label: L("hideTools"), kbd: ["H"], run: () => setClean(true) },
    );
    /* the overview only where keys exist; it is the one place that explains them */
    if (hasKeys()) items.push({ label: L("keysTitle"), kbd: ["?"], run: keysOverlay });
    /* a short phone or a crowded bar: the help mark left the top bar, its link is the last row here */
    if (S.short || getComputedStyle($(".c-title af-help")).display === "none")
      items.push({ label: t("help.tip", { topic: t(`help.page.${helpPage("help.editor")}`) }), run: () => $(".c-title af-help").shadowRoot?.querySelector("a")?.click() });
    menu(btn, items);
  }
  /** Menus show their shortcuts as caps, and none at all on a touch screen without a keyboard. */
  function menu(btn: HTMLElement, items: MenuEntry[], align: "left" | "right" = "right"): void {
    const box = app.getBoundingClientRect();
    const keys = hasKeys();
    const shown = items.map((it) => (it === "-" || keys ? it : { ...it, kbd: undefined }));
    ui.menu(btn, shown, { align, above: btn.getBoundingClientRect().top > box.top + box.height / 2 });
    const el = app.querySelector<HTMLElement>(".menu");
    if (el) scrollCue(el);
  }
  function zoomMenu(btn: HTMLElement): void {
    const [cx, cy] = stageCenter();
    menu(
      btn,
      [
        { label: L("overview"), kbd: ["shift", "1"], run: () => setOverview(true) },
        {
          label: L("fillFrame"),
          kbd: ["0"],
          run: () => {
            setOverview(false);
            zoomTo(1, cx, cy);
            commit(L("zoom"), "zoom");
          },
        },
        {
          label: `200${UNIT_GAP}%`,
          run: () => {
            zoomTo(2, cx, cy);
            commit(L("zoom"), "zoom");
          },
        },
        {
          label: L("pixelExact"),
          kbd: ["1"],
          run: () => {
            zoomTo(1 / (devicePixelRatio || 1) / solve().sFill0, cx, cy);
            commit(L("zoom"), "zoom");
          },
        },
      ],
      "left",
    );
  }
  $("#btnUndo").onclick = undo;
  $("#btnDraftRestore").onclick = () => offer.restore(L("draftRestore")) && announce(L("draftRestored"));
  $("#btnDraftDiscard").onclick = () => offer.discard();
  $("#btnRedo").onclick = redo;
  $("#btnCancel").onclick = cancel;
  $("#btnSave").onclick = () => void save();
  $("#btnSaveMain").onclick = () => void primary();
  $("#btnPick").onclick = () => targetPicker($("#btnPick"));
  // the tip promises Alt+Down: the same chooser opens from the keyboard
  $("#btnPick").addEventListener("keydown", (e) => {
    if (e.altKey && e.key === "ArrowDown") {
      e.preventDefault();
      targetPicker($("#btnPick"));
    }
  });
  $("#btnSend").addEventListener("af-send", () => void send());
  $("#btnSend").addEventListener("af-pick", () => targetPicker($("#btnSend")));
  $("#btnMore").onclick = (e) => moreMenu(e.currentTarget as HTMLElement);
  $("#btnRestore").onclick = () => {
    setClean(false);
    focusIn($("#btnMore"));
  };
  $("#btnChoose").onclick = () => (H.chooseImage ? H.chooseImage() : H.close());
  /* the view plate is the shared af-segmented: the three names, a tooltip each */
  modeSegmented(
    $("#viewSeg"),
    VIEWS.map((v) => ({ v, label: L(`view.${v}`), tip: L(v === "proof" ? "viewProofTip" : "viewTip", { label: L(`view.${v}`) }) })),
    () => S.view,
    (v) => setView(v as View),
    L("view"),
  );
  bindHold($("#btnOriginal"));
  const onRM = (): void => requestRender();
  RM.addEventListener("change", onRM);
  disposers.push(() => RM.removeEventListener("change", onRM));

  /* ---------------------------------------------------------------- size and boot */
  const sizeFor = (w: number, h: number): Size => (w < 600 || isSide(w, h) ? "narrow" : w < 1000 ? "medium" : "wide");
  const shortFor = (w: number, h: number): boolean => isShort(w, h) || isSide(w, h);
  /* a short phone narrower than 360 px: the top bar cannot hold the title next to undo, redo, more and the send button */
  const tinyFor = (w: number, short: boolean): boolean => short && w < 360;
  /* The exits and the history live in the top bar; on narrow they move to the console foot in thumb
     reach. Each part exists once and is moved, never cloned. */
  function arrange(): void {
    // the control itself, not its host: a split button's first control is not the one that had focus
    const focus = root.activeElement && deepActiveElement();
    const [hist, more, sep, actions] = [".undo-group", "#btnMore", ".tb-sep", "#actions"].map((q) => $(q));
    if (S.size === "narrow" && S.short) {
      /* short: the foot merges into the top bar, the save slot's quiet words live in the more menu */
      $(".tb-r").replaceChildren(hist!, more!, actions!);
      $("#foot").replaceChildren();
    } else if (S.size === "narrow") {
      $("#foot").replaceChildren(actions!);
      $(".tb-r").replaceChildren(hist!, more!);
    } else {
      $(".tb-r").replaceChildren(hist!, more!, sep!, actions!);
      $("#foot").replaceChildren();
    }
    if (focus?.isConnected && focus !== deepActiveElement()) focus.focus({ preventScroll: true });
    ($("#viewSeg") as SegEl).sync?.();
  }
  /* An on-screen keyboard shrinks the panel: a rebuild would destroy the field being typed in and close the
     keyboard, so the new arrangement waits until the field is left and the keyboard had time to slide away. */
  const typing = (): boolean => !!root.activeElement && !!deepActiveElement()?.matches("input:not([type=checkbox], [type=radio], [type=range]), textarea");
  let waiting = false;
  let waitT = 0;
  app.addEventListener("focusout", () => {
    if (waiting) waitT = window.setTimeout(onResize, 400);
  });
  disposers.push(() => clearTimeout(waitT));
  function onResize(): void {
    if (S.destroyed) return;
    const s = sizeFor(app.clientWidth, app.clientHeight);
    const short = shortFor(app.clientWidth, app.clientHeight);
    const tiny = tinyFor(app.clientWidth, short);
    // a short upright phone and one held sideways agree on size, short and tiny: the side state is compared on its own
    const side = isSide(app.clientWidth, app.clientHeight);
    const changed = s !== S.size || short !== S.short || tiny !== S.tiny || side !== app.hasAttribute("data-side");
    waiting = changed && typing();
    if (changed && !waiting) {
      S.size = s;
      S.short = short;
      S.tiny = tiny;
      app.dataset.size = s;
      app.toggleAttribute("data-short", short);
      app.toggleAttribute("data-tiny", tiny);
      app.toggleAttribute("data-side", side);
      arrange();
      buildTabs();
      buildPanel();
      updateChrome();
      rulerKey = "";
    }
    computeLayout();
    coverCache.clear();
    requestRender();
    dial?.draw();
  }
  function loadImage(): void {
    app.classList.add("loading");
    $("#stageLoad").hidden = false;
    $("#loadMsg").textContent = L("loadingTitle", { title: H.title });
    $("#cVl").innerHTML = `<p class="c-note">${esc(L("loadingNote"))}</p>`;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      if (S.destroyed) return;
      app.classList.remove("loading");
      $("#stageLoad").hidden = true;
      S.img = { el: img, w: img.naturalWidth, h: img.naturalHeight, title: H.title, origW: Math.max(H.origW, img.naturalWidth), origH: Math.max(H.origH, img.naturalHeight) };
      coverCache.clear();
      R.upload(img);
      if (!R.gl) showNotice("webgl", L("noWebgl"), true);
      if (!resume) histInit();
      offerDraft();
      setSave(isDirty() ? "dirty" : "clean");
      renderTargets();
      buildTabs();
      onResize();
      buildPanel();
      updateChrome();
      stopAnim();
      cur = null;
      requestRender();
    };
    img.onerror = () => {
      if (S.destroyed) return;
      app.classList.remove("loading");
      $("#stageLoad").hidden = true;
      $("#cVl").replaceChildren();
      app.classList.add("no-img");
      for (const q of ["#btnSave", "#btnSaveMain", "#btnPick"]) $(q).toggleAttribute("disabled", true);
      $("#stageErr").hidden = false;
      announce(L("imageError"), true);
      focusIn($("#btnChoose"));
    };
    img.src = H.src;
  }

  $("#title").textContent = H.title;
  $("#title").title = H.title;
  $("#srcSize").textContent = `${formatNumber(H.origW, { useGrouping: false })}${UNIT_GAP}×${UNIT_GAP}${formatNumber(H.origH, { useGrouping: false })}`;
  app.setAttribute("aria-label", L("appLabel", { title: H.title }));
  S.size = sizeFor(app.clientWidth || 1200, app.clientHeight);
  S.short = shortFor(app.clientWidth || 1200, app.clientHeight);
  S.tiny = tinyFor(app.clientWidth || 1200, S.short);
  app.dataset.size = S.size;
  app.toggleAttribute("data-short", S.short);
  app.toggleAttribute("data-tiny", S.tiny);
  app.toggleAttribute("data-side", isSide(app.clientWidth, app.clientHeight));
  arrange();
  updateGround();
  buildTabs();
  renderTargets();
  updateSlot();
  const ro = new ResizeObserver(onResize);
  ro.observe(area);
  ro.observe(app);
  disposers.push(() => ro.disconnect());
  loadImage();
  if (!resume) window.setTimeout(() => announce(L("opened")), 300);

  return {
    destroy(): void {
      S.destroyed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(proofState.timer);
      clearTimeout(descT);
      clearTimeout(coalesceT);
      clearTimeout(wheelT);
      clearTimeout(draftT);
      dial?.dispose();
      for (const d of disposers) d();
      R.dispose();
    },
    requestLeave: async () => {
      if (closing && !isDirty()) return true;
      const ok = await askLeave();
      if (ok) closing = true;
      return ok;
    },
    isDirty,
    handoff: () => {
      if (request || gest || ui.dialogOpen || ($("#btnSend") as AfSendButton).busy) return "busy";
      if (!S.img) return null;
      settle();
      return { ...pick(S), sends: sendTargets().map((x) => x.id), offered: offer.offered };
    },
    fit: () => S.rec.fit,
    debug: {
      S,
      solve,
      zoomAt,
      autoStraighten,
      setTool,
      setView,
      setTarget,
      setItem: (id: string) => {
        S.nItem[S.tool] = id;
        buildItems();
        buildBlock();
      },
      setCompare,
      setOverview,
      setFit,
      setShape,
      setClean,
      rotate90,
      flip,
      setAngle: (v: number) => {
        setAngle(v);
        commit(L("straighten"), "straighten");
      },
      setHelper,
      targetPicker: () => targetPicker(sendTargets().length ? $("#btnSend") : $("#btnPick")),
      resPopover: () => {
        S.nItem.crop = "zoom";
        if (S.tool !== "crop") setTool("crop");
        else buildPanel();
        resPopover($("#resFig"));
      },
      moreMenu: () => moreMenu($("#btnMore")),
      cancel,
      undo,
      zoomTo: (z: number) => {
        const [x, y] = stageCenter();
        zoomTo(z, x, y, 0);
        commit(L("zoom"), "zoom");
      },
      setMat: (pct: number, color: MatColor) => {
        setMat(pct, color);
        commit(L("mat"), "mat");
      },
      setTone: (k: ToneKey, v: number) => {
        S.rec.tone[k] = v;
        commit(L(`tone.${k}`), k);
        syncDials();
        requestRender();
      },
    },
  };
}
