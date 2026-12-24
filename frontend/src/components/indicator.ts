/**
 * One sliding indicator: the section rule, the segmented thumb, the place
 * rule, the register rule and the bottom navigation rule all move the same way. The indicator is
 * 1 px wide in CSS with `transform-origin: left`; its position is `translateX(left) scaleX(width)`
 * measured from the current element. The final transform is written inline first, then the slide
 * plays with fill "none", so nothing keeps painting an old end frame over a later resize (LIVE7).
 *
 * Colour: the rule takes the host's level token. A host that sets
 * `--af-mark-level` (`--af-place-mark` where you are, `--af-choice-mark` for a choice inside a view)
 * colours the travelling mark with it; a host that does not keeps the colour its own CSS gives the rule.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { DUR, EASE, play, prefersReducedMotion, translatePx } from "../styles/motion";
import { whenFontsLoad } from "../styles/fonts";

export interface IndicatorOptions {
  /** Positioning box of the indicator. */
  container: () => HTMLElement | null;
  /** The rule or thumb. */
  indicator: () => HTMLElement | null;
  /** The measured current element (label, chip, button); null when nothing is current. */
  current: () => HTMLElement | null;
  /** "width": translateX plus scaleX; "center": translateX only, centred on the current element. */
  mode?: "width" | "center";
  /** The line the current element stands in, when the group may wrap: the rule sits on its bottom edge. */
  row?: () => HTMLElement | null;
  duration?: number;
  easing?: string;
  /**
   * Center mode only: a child of the indicator that must stand still on screen while the indicator
   * moves (the segmented thumb's copy of the labels in the selected colour, so every label stays
   * readable mid-slide). It gets the inverse translation in the same slide.
   */
  counter?: () => HTMLElement | null;
  /**
   * Measure after an update in the next frame's callbacks instead of at once. For the page
   * navigation: a page change updates it in the click task, where reading the layout recalculates
   * the style of both pages once per update (twice per change, 10 ms each at 4x CPU on a phone). In
   * the frame callback the browser computes it once for the frame anyway, and a slide started
   * there shows in that same frame.
   */
  inFrame?: boolean;
}

/** The x translation of a `translateX(…px)` or `matrix(…)` transform; 0 for none. */
export function translateXOf(transform: string): number {
  const m = /^matrix\(([^)]+)\)$/.exec(transform);
  if (m) return Number(m[1]!.split(",")[4] ?? 0);
  const t = /translateX?\((-?[\d.]+)px/.exec(transform);
  return t ? Number(t[1]) : 0;
}

const inverse = (transform: string): string => `translateX(${-translateXOf(transform)}px)`;

/** Transform that puts a 1 px wide indicator under `b`, measured against container `a`; `down` moves it to another line. */
export function indicatorTransform(a: { left: number }, b: { left: number; width: number }, mode: "width" | "center" = "width", own = 1, down = 0): string {
  const left = Math.round((b.left - a.left) * 100) / 100;
  if (mode === "center") return `translateX(${Math.round((left + b.width / 2 - own / 2) * 100) / 100}px)`;
  const move = down ? translatePx(left, Math.round(down * 100) / 100) : `translateX(${left}px)`;
  return `${move} scaleX(${Math.round(b.width * 100) / 100})`;
}

const LEVEL = "--af-mark-level";
/** Set on the container once the rule is placed. CSS marks the current element itself while it is missing, so the choice is never unmarked. */
const PLACED = "data-placed";

export class IndicatorController implements ReactiveController {
  private last = "";
  /** The element the rule stood under at the last placement: a move under the same element is a layout change. */
  private lastCur: HTMLElement | null = null;
  private shown = false;
  private slide: Animation | null = null;
  private counterSlide: Animation | null = null;
  private fade: Animation | null = null;
  private ro?: ResizeObserver;
  private observed: Element[] = [];
  private queued = false;
  private fontWait = false;

  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly opts: IndicatorOptions,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    if (typeof ResizeObserver === "function") this.ro = new ResizeObserver(() => this.sync(false));
  }

  hostDisconnected(): void {
    this.ro?.disconnect();
    this.ro = undefined;
    this.observed = [];
  }

  hostUpdated(): void {
    if (!this.opts.inFrame) {
      this.sync(true);
      return;
    }
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      if (this.host.isConnected) this.sync(true);
    });
  }

  private observe(els: (Element | null)[]): void {
    if (!this.ro) return;
    const next = els.filter((e): e is Element => !!e);
    if (next.length === this.observed.length && next.every((e, i) => e === this.observed[i])) return;
    this.ro.disconnect();
    for (const el of next) this.ro.observe(el);
    this.observed = next;
  }

  /** How far the current line's bottom edge stands from the container's (negative above it), 0 in a group of one line. */
  private drop(box: DOMRect): number {
    const row = this.opts.row?.()?.getBoundingClientRect();
    const by = row ? row.bottom - box.bottom : 0;
    return Math.abs(by) < 1 ? 0 : by;
  }

  /** Re-measure and move: animated unless first placement, a resize or reduced motion. */
  sync(animated = true): void {
    const box = this.opts.container();
    const rule = this.opts.indicator();
    if (!box || !rule) return;
    const cur = this.opts.current();
    this.observe([box, cur]);
    if (!cur) {
      // Nothing current (Settings): fade out in place instead of vanishing.
      if (this.shown) {
        this.shown = false;
        rule.style.opacity = "0";
        this.fade?.cancel();
        this.fade = animated ? play(rule, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.fast, easing: EASE.in }) : null;
      }
      return;
    }
    const a = box.getBoundingClientRect();
    const b = cur.getBoundingClientRect();
    // web fonts change label widths after the first layout
    if (!this.fontWait) this.fontWait = whenFontsLoad(() => ((this.fontWait = false), this.sync(false)));
    if (b.width === 0 && a.width === 0) return; // not laid out yet
    // a scrolling container (the register row) carries the rule in its scrolled content
    const next = indicatorTransform({ left: a.left - (box.scrollLeft || 0) }, b, this.opts.mode, rule.offsetWidth || 1, this.drop(a));
    const wasShown = this.shown;
    // the rule slides only when the choice changed; the same element moving (a resize, fonts, a reflow) snaps it
    const chosen = cur !== this.lastCur;
    this.lastCur = cur;
    if (next === this.last && wasShown) return;
    // the slide starts where the rule is now, also mid-slide
    const from = this.slide && this.slide.playState === "running" ? getComputedStyle(rule).transform : this.last;
    this.slide?.cancel();
    this.slide = null;
    this.counterSlide?.cancel();
    this.counterSlide = null;
    this.last = next;
    rule.style.transform = next;
    const counter = this.opts.counter?.() ?? null;
    if (counter) counter.style.transform = inverse(next);
    if (!wasShown) {
      this.shown = true;
      if (getComputedStyle(this.host).getPropertyValue(LEVEL).trim()) rule.style.background = `var(${LEVEL})`;
      rule.style.opacity = "1";
      // from here on the travelling rule is the mark; until then the current element draws its own (see PLACED)
      box.toggleAttribute(PLACED, true);
      this.fade?.cancel();
      this.fade = animated && from ? play(rule, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.fast, easing: EASE.out }) : null;
    }
    if (animated && chosen && from && from !== "none" && !prefersReducedMotion()) {
      const timing = { duration: this.opts.duration ?? DUR.glide, easing: this.opts.easing ?? EASE.inout };
      this.slide = play(rule, [{ transform: from }, { transform: next }], timing);
      if (counter) this.counterSlide = play(counter, [{ transform: inverse(from) }, { transform: inverse(next) }], timing);
    }
  }
}
