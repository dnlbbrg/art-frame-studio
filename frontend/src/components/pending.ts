import type { ReactiveController, ReactiveControllerHost } from "lit";
import { DUR } from "../styles/motion";

/** How long a wait may last unseen, and how long its sign stays once it shows. */
export interface PendingTimes {
  wait: number;
  min: number;
}

/**
 * One rule for every sign of waiting (skeleton, busy button, saving switch): it appears only when the wait lasts longer
 * than 300 ms and then stays at least 400 ms, so nothing ever flashes. The host calls `sync(active)` in `willUpdate`
 * and draws the sign while `shown`; the controller asks for a render when a time has passed.
 */
export class PendingController implements ReactiveController {
  shown = false;
  private active = false;
  private since = 0;
  private waitTimer = 0;
  private minTimer = 0;
  /** The host left the page while the sign stood. */
  private cut = false;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly times: () => PendingTimes = () => ({ wait: DUR.wait, min: DUR.waitMin }),
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    // taken off while it waited or while its sign stood: the timers were cleared, the next render settles both
    if (this.active || this.cut) this.host.requestUpdate();
    this.cut = false;
  }

  hostDisconnected(): void {
    this.clear();
    this.cut = this.shown;
    this.shown = false;
  }

  sync(active: boolean): boolean {
    this.active = active;
    if (active) {
      window.clearTimeout(this.minTimer);
      this.minTimer = 0;
      if (!this.shown && !this.waitTimer) this.waitTimer = window.setTimeout(() => this.show(), this.times().wait);
      return this.shown;
    }
    window.clearTimeout(this.waitTimer);
    this.waitTimer = 0;
    if (!this.shown) return false;
    const left = this.times().min - (Date.now() - this.since);
    if (left <= 0) this.shown = false;
    else if (!this.minTimer) {
      this.minTimer = window.setTimeout(() => {
        this.minTimer = 0;
        this.shown = false;
        this.host.requestUpdate();
      }, left);
    }
    return this.shown;
  }

  private show(): void {
    this.waitTimer = 0;
    this.shown = true;
    this.since = Date.now();
    this.host.requestUpdate();
  }

  private clear(): void {
    window.clearTimeout(this.waitTimer);
    window.clearTimeout(this.minTimer);
    this.waitTimer = 0;
    this.minTimer = 0;
  }
}
