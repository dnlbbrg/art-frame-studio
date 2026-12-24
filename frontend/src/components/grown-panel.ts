import { autoUpdate, computePosition, flip, offset, shift, type Placement, type ReferenceElement } from "@floating-ui/dom";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { DUR, EASE, growFrames, play } from "../styles/motion";

export interface GrownPanelOptions {
  /** The panel (`popover="manual"`), rendered while `present`. */
  panel: () => HTMLElement | null | undefined;
  /** What it grows out of: the field or button that opened it, or a point. */
  from: () => ReferenceElement | null | undefined;
  placement: () => Placement;
  /** Gap in px between the two. */
  distance: () => number;
}

/** Space in px the panel keeps to the edge of the window. */
const EDGE = 8;

/**
 * One way for a panel to come and go beside its trigger (menus, choice panels): it stands in the top layer, floating-ui
 * places it, it grows out of the trigger's edge in 280 ms and shrinks back into it in 200 ms. The host calls
 * `sync(open)` in `willUpdate` and renders the panel while `present`; on its way out the panel is `leaving` (render it
 * `inert`), and opening again on the way turns it around where it is.
 */
export class GrownPanel implements ReactiveController {
  present = false;
  leaving = false;
  private shown: HTMLElement | null = null;
  private motion: Animation | null = null;
  private unplace?: () => void;
  private run = 0;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly options: GrownPanelOptions,
  ) {
    host.addController(this);
  }

  sync(open: boolean): boolean {
    if (open) {
      this.present = true;
      this.leaving = false;
    } else if (this.present && !this.leaving) {
      // no engine, or a phone where a sheet stands in for the panel: gone at once
      if (this.shown && typeof this.shown.animate === "function") this.leaving = true;
      else this.drop();
    }
    return this.present;
  }

  hostUpdated(): void {
    const panel = this.present ? this.options.panel() : null;
    if (!panel) {
      if (this.shown) this.release();
      return;
    }
    if (this.leaving) {
      if (this.run > 0) void this.shrink(panel);
    } else if (this.shown !== panel || this.run < 0) void this.grow(panel);
  }

  hostDisconnected(): void {
    this.drop();
  }

  private async grow(panel: HTMLElement): Promise<void> {
    const turned = this.shown === panel ? this.standing(panel) : null;
    this.motion?.cancel();
    this.shown = panel;
    this.run = 1;
    if (typeof panel.showPopover === "function" && !panel.matches(":popover-open")) panel.showPopover();
    const from = this.options.from();
    if (from) {
      const place = async (): Promise<void> => {
        const { x, y } = await computePosition(from, panel, {
          strategy: "fixed",
          placement: this.options.placement(),
          middleware: [offset(this.options.distance()), flip(), shift({ padding: EDGE })],
        });
        panel.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      };
      this.unplace?.();
      if (from instanceof Element) this.unplace = autoUpdate(from, panel, () => void place());
      await place();
      if (this.shown !== panel || this.leaving) return;
    }
    const [small, full] = this.frames(panel);
    this.motion = play(panel, [turned ?? small, full], { duration: DUR.grow, easing: EASE.out });
    // turned around on the way: the cancelled growth is no error
    this.motion?.finished?.catch(() => undefined);
  }

  private async shrink(panel: HTMLElement): Promise<void> {
    const [small, full] = this.frames(panel);
    const from = this.motion?.playState === "running" ? this.standing(panel) : full;
    this.motion?.cancel();
    this.run = -1;
    const motion = play(panel, [from, small], { duration: DUR.growExit, easing: EASE.in, fill: "forwards" });
    this.motion = motion;
    await motion?.finished?.catch(() => undefined);
    if (this.motion !== motion || !this.leaving) return;
    this.drop();
    this.host.requestUpdate();
  }

  private frames(panel: HTMLElement): [Keyframe, Keyframe] {
    const from = this.options.from()?.getBoundingClientRect();
    return growFrames(panel.getBoundingClientRect(), from ?? null, getComputedStyle(panel).borderTopLeftRadius || "0px");
  }

  /** Where a running growth stands right now, so turning around never jumps. */
  private standing(panel: HTMLElement): Keyframe {
    const { clipPath, opacity, translate } = getComputedStyle(panel);
    return { clipPath, opacity, translate };
  }

  private release(): void {
    this.unplace?.();
    this.unplace = undefined;
    this.motion = null;
    this.shown = null;
    this.run = 0;
  }

  private drop(): void {
    this.present = false;
    this.leaving = false;
    this.release();
  }
}
