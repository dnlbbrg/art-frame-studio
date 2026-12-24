/**
 * The visual step of a page change: which layer is on top and how each
 * one moves. Pure planning plus a thin WAAPI runner, so the outlet's state machine stays apart
 * from the choreography and a scoped View Transition engine could replace the runner later.
 *
 * Page changes hand over in one frame (a cross-fade of two pages read as abrupt). A cross-
 * fade showed two pages at once; the fade-through that replaced it dipped the whole panel to the bare
 * ground between the two pages. Now the
 * old page leaves in the frame the new one shows, and the new one shows readable (CUT_IN) and
 * settles to full strength while it slides into place, so there is never a frame with two pages nor
 * one with none. A phone shows the new page in the commit frame, whole
 * when it arrives as its skeleton. A wide panel waits until the new page painted once (at most the
 * hold); meanwhile the old page dims a little (`wait`), so the click answers at once. On a phone a
 * push slides the opaque detail in over the list from the right edge and a pop slides it away again
 * (container push); low end phones and reduced motion use the plain change for push and pop too.
 */
import type { NavDirection } from "../nav";
import { DUR, EASE, EASE_NAV, EASE_UNDER, play, SHIFT } from "../styles/motion";

export interface Track {
  keyframes: Keyframe[];
  duration: number;
  easing: string;
}

export interface RolePlan {
  /** z-index while the transition runs: 5 top, 4 under. */
  z: number;
  /**
   * The layer paints the page ground under its content while it runs. Layers are transparent over
   * the outlet's ground, so a fade-through fades only content; a page that moves or fades over another
   * one still showing (push, pop, a change over frozen layers) must cover it.
   */
  solid?: boolean;
  /** Animations on this layer (an arriving page has two: its fade and its slide, each with its own curve). */
  tracks: Track[];
  /**
   * The leaving page's answer to the click while a wide panel waits for the new page to paint
   * (fill forwards, replaced by `tracks` when the new page starts).
   */
  wait?: Track[];
}

export interface TransitionPlan {
  incoming: RolePlan;
  outgoing: RolePlan;
}

export interface PlanOptions {
  /** Layers frozen by an interruption are the under layers; the incoming one fades in on top. */
  frozen?: boolean;
  lowEnd?: boolean;
  /** Narrow panel (phone): the new page starts in the commit frame, push and pop slide the whole page. */
  narrow?: boolean;
  /** Reduced motion: nothing slides a whole page; `play` strips the remaining transforms. */
  reduced?: boolean;
  /**
   * The new page arrives as its skeleton (a phone builds the view after the commit frame): it shows
   * whole at once instead of ramping up, since a faint skeleton reads as an empty page.
   */
  skeleton?: boolean;
}

/** The old page's fade in ms: the wide wait dim and, over frozen pages, when the new page takes over. */
export const THROUGH_OUT = { wide: DUR.press, narrow: DUR.dwell } as const;
/** The outgoing fade's easing (EASE.std) as control points, to find when the old page is faint enough. */
const STD_POINTS = [0.25, 1, 0.5, 1] as const;
/** The old page's opacity at which a new page over frozen ones may start: the motion gate's ghost limit. */
export const HANDOFF_LEVEL = 0.05;

/** Fraction of an EASE.std fade out after which the opacity is at most `level` (cubic Bézier, bisection on x). */
export function fadeOutFraction(level: number): number {
  const [x1, y1, x2, y2] = STD_POINTS;
  const bez = (a: number, b: number, t: number): number => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (1 - bez(y1, y2, mid) > level) lo = mid;
    else hi = mid;
  }
  return bez(x1, x2, hi);
}

/**
 * How long a new page over frozen ones (an interrupted change) waits at opacity 0: as long as a
 * fade out takes to reach HANDOFF_LEVEL (mid change both pages showed, plates of one page
 * over the grid of the next).
 */
export const HANDOFF = {
  wide: Math.ceil(THROUGH_OUT.wide * fadeOutFraction(HANDOFF_LEVEL)),
  narrow: Math.ceil(THROUGH_OUT.narrow * fadeOutFraction(HANDOFF_LEVEL)),
} as const;
/** A new page over frozen ones fades in on an even ramp. */
export const THROUGH_IN = { page: DUR.fast, push: DUR.fadeOut } as const;
/**
 * The new page shows at `from` in the frame the old one leaves (readable at once: a frame at a lower
 * opacity reads as an empty page, the gate fails a whole panel dip) and reaches 1 in `ms` with a
 * decelerating curve. A wide panel's pages carry more contrast at rest, so they start stronger.
 */
export const CUT_IN = { from: { narrow: 0.4, wide: 0.6 }, ms: DUR.tab } as const;
/** How far the leaving page dims while a wide panel waits for the new one to paint. */
export const WAIT_DIM = 0.75;
/** Push and pop slide time: settles within the push budget also on a slow phone. */
export const PUSH_SLIDE = DUR.nav;

const tx = (px: number): string => (px ? `translateX(${px}px)` : "none");
const offsetOf = (ms: number, total: number): number => Math.min(1, Math.round((ms / total) * 1000) / 1000);

/** The choreography table for one direction. */
export function planTransition(direction: NavDirection, opts: PlanOptions = {}): TransitionPlan {
  const scale = opts.lowEnd ? 0.8 : 1;
  const shift = (px: number): number => (opts.lowEnd ? 0 : px);
  const dur = (ms: number): number => Math.round(ms * scale);
  // a new page over frozen ones waits as long as a fade out takes to reach HANDOFF_LEVEL
  const handoff = dur(opts.narrow ? HANDOFF.narrow : HANDOFF.wide);
  const outFade = dur(opts.narrow ? THROUGH_OUT.narrow : THROUGH_OUT.wide);

  /** Held at 0 for the handoff, then an even ramp to 1 (the delay lives in the keyframes, so the layer never shows at rest style before it starts and a reverse plays it back exactly). */
  const fadeIn = (ms: number): Track => {
    const total = handoff + dur(ms);
    const keyframes: Keyframe[] = handoff
      ? [
          { opacity: 0, offset: 0 },
          { opacity: 0, offset: offsetOf(handoff, total) },
          { opacity: 1, offset: 1 },
        ]
      : [{ opacity: 0 }, { opacity: 1 }];
    return { keyframes, duration: total, easing: EASE.linear };
  };
  /** Waits the handoff in place at `from`, then slides home with the navigation curve. */
  const slideIn = (from: number, ms: number): Track[] => {
    if (!from) return [];
    const total = handoff + dur(ms);
    const start = { transform: tx(from) };
    const keyframes: Keyframe[] = handoff
      ? [
          { ...start, offset: 0 },
          { ...start, offset: offsetOf(handoff, total), easing: EASE_NAV },
          { transform: "none", offset: 1 },
        ]
      : [{ ...start, easing: EASE_NAV }, { transform: "none" }];
    return [{ keyframes, duration: total, easing: EASE.linear }];
  };
  /**
   * The change: the old page is gone from the frame the new one shows on (opacity 0 until the end, so
   * nothing of it shows under the new one), the new page shows readable in that frame and slides from
   * `from` px. A phone's skeleton shows whole. A wide panel dims the old page while it waits.
   */
  const cut = (from: number, slideMs: number, solid = false): TransitionPlan => {
    const start = opts.narrow ? CUT_IN.from.narrow : CUT_IN.from.wide;
    const whole = opts.narrow && opts.skeleton;
    const fade: Track[] = whole ? [] : [{ keyframes: [{ opacity: start }, { opacity: 1 }], duration: dur(CUT_IN.ms), easing: EASE.out }];
    const slide: Track[] = shift(from) ? [{ keyframes: [{ transform: tx(shift(from)) }, { transform: "none" }], duration: dur(slideMs), easing: EASE_NAV }] : [];
    const total = Math.max(1, ...[...fade, ...slide].map((t) => t.duration));
    const wait: Track[] = opts.narrow ? [] : [{ keyframes: [{ opacity: 1 }, { opacity: WAIT_DIM }], duration: outFade, easing: EASE.std }];
    return {
      incoming: { z: 5, solid, tracks: [...fade, ...slide] },
      outgoing: { z: 4, tracks: [{ keyframes: [{ opacity: 0 }, { opacity: 0 }], duration: total, easing: EASE.linear }], ...(wait.length ? { wait } : {}) },
    };
  };

  if (opts.frozen) {
    const from = direction === "back" ? -SHIFT.sibling : direction === "pop" ? -SHIFT.under : direction === "push" ? SHIFT.push : direction === "replace" ? 0 : SHIFT.sibling;
    const long = direction === "push" || direction === "pop";
    // the frozen pages stay where they stopped: the new one covers them as it fades in
    return { incoming: { z: 5, solid: true, tracks: [fadeIn(THROUGH_IN.page), ...slideIn(shift(from), long ? PUSH_SLIDE : DUR.nav)] }, outgoing: { z: 3, tracks: [] } };
  }
  const container = opts.narrow && !opts.lowEnd && !opts.reduced;
  if (direction !== "none" && !((direction === "push" || direction === "pop") && container)) {
    if (direction === "forward") return cut(SHIFT.sibling, DUR.nav);
    if (direction === "back") return cut(-SHIFT.sibling, DUR.nav);
    // the detail covers the list it arrives over
    if (direction === "push") return cut(SHIFT.push, PUSH_SLIDE, true);
    if (direction === "pop") return cut(-SHIFT.under, PUSH_SLIDE);
    return cut(0, DUR.nav);
  }
  if (direction === "push") {
    // the opaque detail slides in from the right edge over the list, which drifts back a little
    return {
      incoming: { z: 5, solid: true, tracks: [{ keyframes: [{ transform: "translateX(100%)" }, { transform: "none" }], duration: PUSH_SLIDE, easing: EASE_NAV }] },
      outgoing: { z: 4, tracks: [{ keyframes: [{ transform: "none" }, { transform: tx(-SHIFT.push) }], duration: PUSH_SLIDE, easing: EASE_UNDER }] },
    };
  }
  if (direction === "pop") {
    // the mirror: the opaque detail stays on top and slides out to the right, uncovering the list
    return {
      incoming: { z: 4, tracks: [{ keyframes: [{ transform: tx(-SHIFT.push) }, { transform: "none" }], duration: PUSH_SLIDE, easing: EASE_UNDER }] },
      outgoing: { z: 5, solid: true, tracks: [{ keyframes: [{ transform: "none" }, { transform: "translateX(100%)" }], duration: PUSH_SLIDE, easing: EASE_NAV }] },
    };
  }
  return { incoming: { z: 5, tracks: [] }, outgoing: { z: 4, tracks: [] } };
}

/**
 * Start every track of a role on its layer (fill "none": the end state is the layer's rest style).
 * `skip` ms of the role already passed (the new page joins an outgoing fade that started earlier);
 * it never skips past `cap`, so a late page still runs its whole visible ramp.
 */
export function runRole(el: HTMLElement, role: RolePlan, skip = 0, cap = 0): Animation[] {
  const out: Animation[] = [];
  const ahead = Math.max(0, Math.min(skip, cap));
  for (const track of role.tracks) {
    const anim = play(el, track.keyframes, { duration: track.duration, easing: track.easing });
    if (!anim) continue;
    if (ahead) anim.currentTime = ahead;
    out.push(anim);
  }
  return out;
}

/**
 * The role's first frame as inline style: the layer waits in it until its tracks start (reduced
 * motion keeps only opacity). `hidden`: the layer waits invisible (a wide panel's new page until it
 * painted once), only its place is held.
 */
export function holdStyle(role: RolePlan, reduced: boolean, hidden = false): Partial<Record<"opacity" | "transform", string>> {
  const style: Partial<Record<"opacity" | "transform", string>> = hidden ? { opacity: "0" } : {};
  for (const track of role.tracks) {
    const first = track.keyframes[0] ?? {};
    if (first.opacity !== undefined && !hidden) style.opacity = String(first.opacity);
    if (!reduced && typeof first.transform === "string" && first.transform !== "none") style.transform = first.transform;
  }
  return style;
}

/**
 * The will-change a role's layer needs: transform only when a track moves it. A layer that starts to
 * transform becomes the containing block of its fixed children, so the browser recalculates the
 * style of the whole page (1100 elements on settings, 8 ms at 4x CPU in a phone's commit frame).
 */
export function willChangeOf(role: RolePlan): string {
  const moves = role.tracks.some((t) => t.keyframes.some((k) => typeof k.transform === "string" && k.transform !== "none"));
  return moves ? "transform, opacity" : "opacity";
}

/** How long the incoming role waits at its first frame (its handoff), from its opacity track. */
export function handoffOf(role: RolePlan): number {
  const fade = role.tracks.find((t) => t.keyframes.some((k) => "opacity" in k));
  if (!fade || fade.keyframes.length < 3) return 0;
  return Math.round(((fade.keyframes[1]?.offset as number | undefined) ?? 0) * fade.duration);
}

/** The opacity a role leaves its layer at (its last opacity keyframe), or null when it does not fade. */
export function endOpacity(role: RolePlan): number | null {
  let end: number | null = null;
  for (const track of role.tracks) {
    const last = [...track.keyframes].reverse().find((k) => k.opacity !== undefined);
    if (last) end = Number(last.opacity);
  }
  return end;
}

/**
 * Hook contract of makeRoom (docked side sheet): a view may name the blocks that glide to their new
 * place when the page relays, outermost first, each with the blocks inside it that move on their
 * own. Without it the outlet takes the view's outer layout boxes (blockTree).
 */
export interface MakeRoomBlocks {
  layoutBlocks(): BlockNode[];
}
export interface BlockNode {
  el: Element;
  kids: BlockNode[];
}

/** Laid out element children of an element's own tree (its shadow root if it has one; no style, slot or display: contents boxes). */
const boxesIn = (el: Element): Element[] => [...(el.shadowRoot ?? el).children].filter((c) => c.localName !== "style" && c.localName !== "slot" && c.getBoundingClientRect().width > 0);

/**
 * The blocks of a view that glide on makeRoom: its own `layoutBlocks()`, or its outer layout boxes
 * (through single wrappers) with two levels of the boxes inside each (a centred picture inside a
 * column that widened moves on its own).
 * shortcut: three levels of a view's own boxes, text inside a block that reflows still counts as a layout shift; a view with a deeper layout implements MakeRoomBlocks.
 */
export function blockTree(view: Element): BlockNode[] {
  const hook = (view as Partial<MakeRoomBlocks>).layoutBlocks;
  if (typeof hook === "function") return hook.call(view);
  let outer = boxesIn(view);
  for (let i = 0; i < 3 && outer.length === 1; i += 1) {
    const inner = boxesIn(outer[0]!);
    if (!inner.length) break;
    outer = inner;
  }
  const tree = (el: Element, depth: number): BlockNode => ({ el, kids: depth > 0 ? boxesIn(el).map((k) => tree(k, depth - 1)) : [] });
  return outer.map((el) => tree(el, 2));
}
