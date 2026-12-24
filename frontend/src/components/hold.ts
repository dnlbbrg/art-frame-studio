import { noChange } from "lit";
import { AsyncDirective, directive, type ElementPart } from "lit/async-directive.js";
import { DUR, EASE, prefersReducedMotion } from "../styles/motion";

export interface HoldOptions {
  /** How long to hold: `DUR.holdFill`, `DUR.holdLong` when nothing brings the thing back. */
  duration: number;
  /** The layer that fills while held; it rests at `scaleX(0)`. */
  fill: (el: HTMLElement) => HTMLElement | null | undefined;
  /** Held to the end. */
  done: () => void;
  /** Let go at once: say that it wants to be held. */
  tap: () => void;
  /** A click without a press (a screen reader, a switch control): `true` arms, the next click confirms. */
  arm: (armed: boolean) => void;
  /** Off or busy: nothing starts, and a hold on its way ends. */
  off?: boolean;
  /** What it is about (the id of the wall to delete): once that changes under the finger, the hold ends without acting. */
  about?: string;
}

/** Letting go empties the fill this much faster than holding fills it. */
const EMPTY = 2;

/** Whether a person can still reach the control: a closed sheet or menu keeps its content in the page, out of sight or on its way out. */
function offered(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  for (let n: Node | null = el; n; n = (n as Element).assignedSlot ?? n.parentNode ?? (n as ShadowRoot).host ?? null) {
    if (n instanceof Element && n.matches("[inert], af-sheet:not([open])")) return false;
  }
  return typeof el.checkVisibility !== "function" || el.checkVisibility({ visibilityProperty: true });
}

/** A touch belongs to the control it began on until the finger lifts; let it go, so sliding off is noticed as with a mouse. */
function letSlide(el: HTMLElement, pointerId: number): void {
  try {
    // taken first: the browser may have given the touch to a child of the control
    el.setPointerCapture(pointerId);
    el.releasePointerCapture(pointerId);
  } catch {
    // no such pointer any more: nothing holds it
  }
}

/** The key is still down when the hold ends and the focus may move on: its repeats must not press what gets the focus. */
function swallowKey(key: string): void {
  const down = (e: KeyboardEvent): void => {
    if (e.key === key && e.repeat) {
      e.preventDefault();
      e.stopImmediatePropagation();
    } else stop();
  };
  const up = (e: KeyboardEvent): void => {
    if (e.key !== key) return;
    e.preventDefault();
    stop();
  };
  const stop = (): void => {
    window.removeEventListener("keydown", down, true);
    window.removeEventListener("keyup", up, true);
  };
  window.addEventListener("keydown", down, true);
  window.addEventListener("keyup", up, true);
}

/**
 * Hold to confirm, for one element: pointer, Enter and Space fill it, letting go empties it at twice the speed, a press
 * in between goes on from where the fill stands. A click never confirms on its own, except for assistive tech that has
 * no press to offer: its first click arms, its second one confirms. Anything else a person does meanwhile (Escape, a
 * press elsewhere, leaving the window) takes the hold back, and so does a control that is closed, off or about something else.
 */
export class HoldPress {
  private level = 0;
  private since = 0;
  private dir: -1 | 0 | 1 = 0;
  private timer = 0;
  private armTimer = 0;
  private pressed = 0;
  /** The key that holds, "" for a pointer. */
  private key = "";
  private bar: Animation | null = null;
  private watching = false;

  constructor(
    private readonly el: HTMLElement,
    public options: HoldOptions,
  ) {
    el.addEventListener("pointerdown", this.onDown);
    for (const type of ["pointerup", "pointerleave", "pointercancel", "blur"]) el.addEventListener(type, this.release);
    el.addEventListener("keydown", this.onKeydown);
    el.addEventListener("keyup", this.onKeyup);
    el.addEventListener("click", this.onClick);
    // a long press on a touch screen would open the context menu over the control
    el.addEventListener("contextmenu", this.onContext);
  }

  /** The element left the page or the control went off: stop without a word. */
  reset(): void {
    window.clearTimeout(this.timer);
    this.disarm();
    this.dir = 0;
    this.level = 0;
    this.pressed = 0;
    this.bar?.cancel();
    this.bar = null;
    this.watch(false);
  }

  /** New options of a render: a hold on its way ends when the control went off or is about something else now. */
  update(options: HoldOptions): void {
    const before = this.options;
    this.options = options;
    const other = before.about !== options.about;
    if (other && this.dir !== 0) {
      // what is filled was held for the thing before: the next press starts empty
      window.clearTimeout(this.timer);
      this.bar?.cancel();
      this.bar = null;
      this.level = this.dir = this.pressed = 0;
      this.watch(false);
    } else if (options.off && this.dir > 0) {
      this.pressed = 0;
      this.move(-1);
    }
    // disarming asks the host for a render, and this is one
    if (other || options.off) queueMicrotask(() => this.disarm());
    if (before.off && !options.off) this.clear();
  }

  /** While it is held or armed: what a person does elsewhere takes it back. */
  private watch(on: boolean): void {
    if (on === this.watching) return;
    this.watching = on;
    const set = on ? window.addEventListener : window.removeEventListener;
    for (const type of ["keydown", "pointerdown", "click", "blur"]) set.call(window, type, this.elsewhere, true);
  }

  private readonly elsewhere = (e: Event): void => {
    if (e.type === "keydown") {
      if ((e as KeyboardEvent).key !== "Escape") return;
    } else if (e.type === "blur") {
      // the window itself: a control inside it that loses the focus passes here as well
      if (e.target instanceof Node) return;
    } else if (e.composedPath().includes(this.el)) return;
    this.pressed = 0;
    if (this.dir > 0) this.move(-1);
    this.disarm();
  };

  private now(): number {
    const run = this.dir === 0 ? 0 : (performance.now() - this.since) / this.options.duration;
    return Math.min(1, Math.max(0, this.level + (this.dir > 0 ? run : -run * EMPTY)));
  }

  private move(dir: 1 | -1): void {
    this.level = this.now();
    this.dir = dir;
    this.since = performance.now();
    window.clearTimeout(this.timer);
    const to = dir > 0 ? 1 : 0;
    const ms = (Math.abs(to - this.level) * this.options.duration) / (dir > 0 ? 1 : EMPTY);
    this.paint(to, ms);
    this.timer = window.setTimeout(() => this.arrived(dir), ms);
    this.watch(dir > 0);
  }

  private paint(to: 0 | 1, duration: number): void {
    const fill = this.options.fill(this.el);
    this.bar?.cancel();
    this.bar = null;
    if (!fill || typeof fill.animate !== "function") return;
    // under reduced motion nothing travels: the layer gets stronger over the whole control instead
    const frame = (level: number): Keyframe => (prefersReducedMotion() ? { opacity: level, transform: "none" } : { opacity: 1, transform: `scaleX(${level})` });
    this.bar = fill.animate([frame(this.level), frame(to)], { duration, easing: "linear", fill: to ? "forwards" : "none" });
    // a cancelled run is the normal case here (letting go), not an error
    this.bar.finished?.catch(() => undefined);
  }

  private arrived(dir: 1 | -1): void {
    this.level = dir > 0 ? 1 : 0;
    this.dir = 0;
    this.watch(false);
    if (dir < 0) return;
    if (this.options.off || !offered(this.el)) return this.reset();
    this.pressed = 0;
    if (this.key) swallowKey(this.key);
    this.options.done();
    // the fill stays full for as long as the host works on it; the next press starts empty
    this.level = 0;
    window.setTimeout(() => !this.options.off && this.clear(), DUR.handover);
  }

  /** The work is over or was refused: take the full layer away. */
  clear(): void {
    if (this.dir !== 0 || !this.bar) return;
    this.bar.cancel();
    this.bar = null;
    const fill = this.options.fill(this.el);
    const full = "scaleX(1)";
    fill?.animate(
      [
        { opacity: 1, transform: full },
        { opacity: 0, transform: full },
      ],
      { duration: DUR.base, easing: EASE.out },
    );
  }

  private press(): void {
    if (this.options.off || this.dir > 0) return;
    this.disarm();
    this.pressed = performance.now();
    this.move(1);
  }

  private readonly release = (): void => {
    if (this.dir <= 0) return;
    const short = performance.now() - this.pressed < DUR.holdTap;
    this.pressed = 0;
    this.move(-1);
    if (short) this.options.tap();
  };

  private readonly onDown = (e: PointerEvent): void => {
    if (e.button !== 0 || e.isPrimary === false) return;
    this.key = "";
    letSlide(this.el, e.pointerId);
    this.press();
  };

  private readonly onKeydown = (e: KeyboardEvent): void => {
    if (e.key !== "Enter" && e.key !== " ") return;
    // the browser would turn the key into a click
    e.preventDefault();
    if (e.repeat) return;
    this.press();
    this.key = e.key;
  };

  private readonly onKeyup = (e: KeyboardEvent): void => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    this.release();
  };

  private readonly onContext = (e: Event): void => {
    if (this.dir > 0) e.preventDefault();
  };

  private readonly onClick = (e: MouseEvent): void => {
    // no click of this control reaches a host listener: what counts is the hold
    e.preventDefault();
    e.stopImmediatePropagation();
    // a pointer's click carries its count, a click made by assistive tech carries none
    if (this.options.off || e.detail > 0 || this.dir !== 0) return;
    if (!this.armTimer) {
      this.armTimer = window.setTimeout(() => this.disarm(), DUR.holdArmed);
      this.watch(true);
      this.options.arm(true);
      return;
    }
    this.disarm();
    if (offered(this.el)) this.options.done();
  };

  private disarm(): void {
    if (!this.armTimer) return;
    window.clearTimeout(this.armTimer);
    this.armTimer = 0;
    if (this.dir <= 0) this.watch(false);
    this.options.arm(false);
  }
}

class HoldDirective extends AsyncDirective {
  private press?: HoldPress;

  override render(_options: HoldOptions): typeof noChange {
    return noChange;
  }

  override update(part: ElementPart, [options]: [HoldOptions]): typeof noChange {
    if (!this.press) this.press = new HoldPress(part.element as HTMLElement, options);
    else this.press.update(options);
    return noChange;
  }

  protected override disconnected(): void {
    this.press?.reset();
  }
}

/** `<button ${hold({...})}>`: makes one element want to be held. */
export const hold = directive(HoldDirective);
