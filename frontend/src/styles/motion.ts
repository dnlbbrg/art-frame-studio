/**
 * Motion helpers for the Web Animations API. Values mirror the CSS tokens in tokens.css; `test/motion.test.ts` keeps both in sync. Only transform and opacity animate, plus the clip of a panel growing out of its trigger.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";

export const DUR = {
  press: 90,
  fast: 140,
  base: 200,
  slow: 280,
  image: 320,
  sweep: 560,
  exit: 150,
  exitSheet: 210,
  fadeOut: 100,
  /* navigation */
  nav: 200,
  push: 280,
  tab: 160,
  title: 140,
  hold: 120,
  dwell: 60,
  reduced: 120,
  /* switch knob: stretch under the finger, travel to the other side */
  knobPress: 120,
  knobTravel: 280,
  /* the one mark of a tab group gliding to the chosen tab */
  glide: 320,
  /* hold to confirm: the fill, longer when nothing brings the thing back; a tap below `holdTap` gets the hint */
  holdFill: 900,
  holdLong: 1400,
  holdTap: 250,
  /* a screen reader's first click waits this long for the second one */
  holdArmed: 6000,
  /* waiting: nothing shows before `wait`, what shows stays for `waitMin`, then the content takes over in `handover` */
  wait: 300,
  waitMin: 400,
  handover: 360,
  /* how long "Fertig" stands on a button */
  told: 1600,
  /* a panel growing out of the control that opened it, and the bottom sheet it is on a phone */
  grow: 280,
  growExit: 200,
  sheetUp: 340,
} as const;

/** Stagger steps in ms, mirrors of `--af-stagger` (list insert) and `--af-stagger-chart` (chart marks growing in). */
export const STAGGER = { list: 30, chart: 12 } as const;

/** Navigation shifts in px: sibling pages, push, the page underneath, tab panels. */
export const SHIFT = { sibling: 12, push: 24, under: 8, tab: 8, menu: 4, toast: 12 } as const;
/** Opacity of stale content while new data loads (after 150 ms). */
export const DIM_STALE = 0.6;

/** Opacities for keyframes, mirrors of `--af-ghost-opacity` and `--af-dim-stale`. */
export const OPACITY = { ghost: 0.85, dimStale: DIM_STALE } as const;

/**
 * Scale factors for keyframes, mirrors of `--af-press-scale`, `--af-select-scale`, `--af-ghost-scale`,
 * `--af-lift-scale`, `--af-pop-scale`, `--af-drop-scale`, `--af-handle-scale`, `--af-dialog-scale`, `--af-knob-long`, `--af-knob-flat`.
 */
export const SCALE = { press: 0.96, select: 0.94, ghost: 0.9, lift: 1.03, pop: 0.6, drop: 0.2, handle: 1.2, dialog: 0.98, knobLong: 1.3, knobFlat: 0.84 } as const;

/** A `translate()` for a runtime coordinate (a drag ghost follows the pointer): the one place a view needs px in JS. */
export function translatePx(x: number, y: number): string {
  return `translate(${x}px, ${y}px)`;
}

/** The fade-in keyframe pair, shared by every plain appear. */
export const FADE_IN: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];

const EXIT_FACTOR = 0.75;

export const EASE = {
  out: "cubic-bezier(.16, 1, .3, 1)",
  std: "cubic-bezier(.25, 1, .5, 1)",
  in: "cubic-bezier(.7, 0, .84, 0)",
  inout: "cubic-bezier(.65, 0, .35, 1)",
  linear: "linear",
} as const;

/** Entering pages and tabs: expo out, most of the change lands in the first third. */
export const EASE_NAV = EASE.out;
/** The page underneath moves calmer than the one arriving. */
export const EASE_UNDER = EASE.std;

const QUERY = "(prefers-reduced-motion: reduce)";

/**
 * Low-end device (the wall tablet): few cores and little memory, or `?lowend=1` (lab), or sticky
 * once measured slow this session. Shifts drop to 0 and durations run at 80 %.
 */
export function isLowEnd(): boolean {
  try {
    if (new URLSearchParams(globalThis.location?.search ?? "").get("lowend") === "1") return true;
    if (globalThis.sessionStorage?.getItem("af-lowend") === "1") return true;
  } catch {
    /* storage blocked: fall through to the hardware check */
  }
  const nav = globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined;
  return !!nav && (nav.hardwareConcurrency ?? 8) <= 4 && (nav.deviceMemory ?? 4) <= 3;
}

/** Current reduced-motion preference, read live. */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia(QUERY).matches;
}

/** Lit controller: re-renders the host when the preference changes. */
export class ReducedMotionController implements ReactiveController {
  reduced = prefersReducedMotion();
  private mq?: MediaQueryList;
  private readonly onChange = (): void => {
    this.reduced = prefersReducedMotion();
    this.host.requestUpdate();
  };
  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this);
  }
  hostConnected(): void {
    if (typeof matchMedia !== "function") return;
    this.mq = matchMedia(QUERY);
    this.mq.addEventListener("change", this.onChange);
    this.onChange();
  }
  hostDisconnected(): void {
    this.mq?.removeEventListener("change", this.onChange);
  }
}

export interface AnimateOptions {
  duration?: number;
  easing?: string;
  delay?: number;
  fill?: FillMode;
}

/**
 * Animate an element. Under reduced motion every keyframe that moves is reduced to its opacity
 * channel (sheets and dialogs fade, nothing slides or scales). Returns a settled promise.
 *
 * The default fill "both" keeps the end state alive after the animation, which exits need (the
 * element stays hidden until it is removed). A finished animation that still fills keeps its element
 * a stacking context, which traps popovers inside it under later siblings. Entrances that end at the
 * resting state therefore pass `fill: "backwards"`.
 */
/**
 * Play an animation and hand back the Animation (for pause, commitStyles, cancel, reverse). Default
 * fill "none": the caller sets the end state as inline style (or it is the element's natural style),
 * so nothing stays applied after the end. Reduced motion (read live): transform and clip channels are
 * stripped and the duration is capped at DUR.reduced. Returns null when WAAPI is missing.
 * Navigation, tabs and indicators use this, never `animate()`.
 */
export function play(el: Element, keyframes: Keyframe[], options: AnimateOptions = {}): Animation | null {
  if (typeof el.animate !== "function") return null;
  const reduced = prefersReducedMotion();
  const frames = reduced ? keyframes.map(({ transform: _t, translate: _tr, clipPath: _c, ...rest }) => rest) : keyframes;
  const duration = options.duration ?? DUR.base;
  return el.animate(frames, {
    duration: reduced ? Math.min(duration, DUR.reduced) : duration,
    easing: options.easing ?? EASE.out,
    delay: options.delay ?? 0,
    fill: options.fill ?? "none",
  });
}

export function animate(el: Element, keyframes: Keyframe[], options: AnimateOptions = {}): Promise<void> {
  if (typeof el.animate !== "function") return Promise.resolve();
  const reduced = prefersReducedMotion();
  const frames = reduced ? keyframes.map(({ transform: _t, ...rest }) => rest) : keyframes;
  const anim = el.animate(frames, {
    duration: reduced ? Math.min(options.duration ?? DUR.base, DUR.exit) : (options.duration ?? DUR.base),
    easing: options.easing ?? EASE.out,
    delay: options.delay ?? 0,
    fill: options.fill ?? "both",
  });
  return anim.finished.then(
    () => undefined,
    () => undefined,
  );
}

/** The JS twin of `--af-ease-out` for values a script steps itself (a figure counting up): expo out. */
function easeOutValue(progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  return p >= 1 ? 1 : 1 - 2 ** (-10 * p);
}

/**
 * Step a value from `from` to `to` over `duration` ms on animation frames (a figure counting up). Calls `frame`
 * with each value and last with `to` exactly; under reduced motion or without rAF it calls `frame(to)` once.
 * Returns a cancel function.
 */
export function tween(from: number, to: number, duration: number, frame: (value: number) => void): () => void {
  if (prefersReducedMotion() || typeof requestAnimationFrame !== "function" || duration <= 0 || from === to) {
    frame(to);
    return () => undefined;
  }
  let start = 0;
  let id = 0;
  const step = (now: number): void => {
    if (!start) start = now;
    const p = (now - start) / duration;
    if (p >= 1) {
      frame(to);
      return;
    }
    frame(from + (to - from) * easeOutValue(p));
    id = requestAnimationFrame(step);
  };
  id = requestAnimationFrame(step);
  return () => cancelAnimationFrame(id);
}

/**
 * Run `enter` once, when `el` first shows on screen (a chart below the fold grows in when it is scrolled to).
 * Without IntersectionObserver it runs at once. Returns a disconnect function.
 */
export function onFirstSight(el: Element, enter: () => void): () => void {
  if (typeof IntersectionObserver !== "function") {
    enter();
    return () => undefined;
  }
  const io = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    io.disconnect();
    enter();
  });
  io.observe(el);
  return () => io.disconnect();
}

/**
 * A part that grows in once, when it first shows on screen (a chart below the fold grows in when it is scrolled to),
 * never again on a later render. Before its first render with content (`ready`) it decides: under reduced motion or
 * without IntersectionObserver it is `entered` at once; otherwise it is `waiting` (the host draws the part at its
 * start, the bars at the baseline) until `target` first shows, then it is `entered`, re-renders the host and calls
 * `enter` to play the grow.
 */
export class FirstSightController implements ReactiveController {
  waiting = false;
  entered = false;
  private watched = false;
  private off: () => void = () => undefined;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly ready: () => boolean,
    private readonly target: () => Element | null | undefined,
    private readonly enter: () => void,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    // taken off before it was seen: watch again on the next render
    if (this.waiting) this.host.requestUpdate();
  }

  hostDisconnected(): void {
    this.off();
    this.watched = false;
  }

  hostUpdate(): void {
    if (this.entered || this.waiting || !this.ready()) return;
    if (prefersReducedMotion() || typeof IntersectionObserver !== "function") this.entered = true;
    else this.waiting = true;
  }

  hostUpdated(): void {
    if (!this.waiting || this.watched) return;
    const el = this.target();
    if (!el) return;
    this.watched = true;
    this.off = onFirstSight(el, () => {
      this.entered = true;
      this.waiting = false;
      this.host.requestUpdate();
      void this.host.updateComplete.then(() => this.enter());
    });
  }
}

/** How far a clipped panel's shadow reaches past its edges, in px: the grown state must not cut it. */
const SHADOW_ROOM = 48;

interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The two ends of a panel growing out of its trigger: a strip as wide as the trigger on the panel's near edge, and the
 * whole panel with its shadow. `translate` closes the gap to the trigger; it is its own property, so the transform that
 * places the panel stays untouched.
 */
export function growFrames(panel: Edges, from: Edges | null, radius: string): [Keyframe, Keyframe] {
  const full: Keyframe = { opacity: 1, clipPath: `inset(${-SHADOW_ROOM}px round ${radius})`, translate: "0 0" };
  if (!from) return [{ opacity: 0 }, { opacity: 1 }];
  const above = from.top + from.bottom > panel.top + panel.bottom;
  const height = Math.max(0, panel.bottom - panel.top);
  const width = Math.max(0, panel.right - panel.left);
  const side = (gap: number): number => Math.round(Math.min(Math.max(0, gap), width));
  const left = side(from.left - panel.left);
  const right = side(panel.right - from.right);
  const inset = above ? `${height}px ${right}px 0px ${left}px` : `0px ${right}px ${height}px ${left}px`;
  return [{ opacity: 0, clipPath: `inset(${inset} round ${radius})`, translate: `0 ${above ? SHIFT.menu : -SHIFT.menu}px` }, full];
}

/** Exit duration for an entrance duration (exits run at 75 %). */
export function exitDuration(entrance: number): number {
  return Math.round(entrance * EXIT_FACTOR);
}

/**
 * FLIP: measure, mutate, measure again, then play the inverse transform back to identity.
 * `mutate` runs synchronously and must change layout (for example reorder state and await a Lit
 * update inside `afterMutate`). Under reduced motion elements simply jump.
 */
export async function flip(elements: Iterable<HTMLElement>, mutate: () => void | Promise<void>, duration: number = DUR.slow): Promise<void> {
  const list = [...elements];
  const first = new Map(list.map((el) => [el, el.getBoundingClientRect()]));
  await mutate();
  if (prefersReducedMotion()) return;
  const plays: Promise<void>[] = [];
  for (const el of list) {
    const a = first.get(el);
    if (!a || !el.isConnected) continue;
    const b = el.getBoundingClientRect();
    const dx = a.left - b.left;
    const dy = a.top - b.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    plays.push(
      animate(el, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        duration,
        easing: EASE.out,
        fill: "backwards",
      }),
    );
  }
  await Promise.all(plays);
}

/** Cross-fade the content of a container: out at 100 ms ease-in, `swap`, in at 140 ms ease-out. */
export async function crossFade(el: HTMLElement, swap: () => void | Promise<void>): Promise<void> {
  await animate(el, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.fadeOut, easing: EASE.in });
  await swap();
  await animate(el, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.fast, easing: EASE.out });
}
