import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { query, state } from "lit/decorators.js";
import { customElement } from "../define";
import { repeat } from "lit/directives/repeat.js";
import { FINAL_PHASES, type ConfirmStats, type DeliveryEntry } from "../api/contract";
import { deliveryLabel, elapsedSeconds, isStuck, overallProgress } from "../data/delivery";
import { DOCK_HEIGHT_EVENT, SizeController } from "../data/layout";
import { StoreController } from "../data/store";
import { TickController } from "../data/ticker";
import { t } from "../i18n";
import { AfElement, baseStyles, emit, swatchStyles } from "../styles/base";
import { deepActiveElement, focusQuietly, showsFocusRing } from "../styles/focus";
import { within } from "./sheet-focus";
import { afterLanding, landing } from "./drag-landing";
import { animate, DUR, EASE, ReducedMotionController, SHIFT } from "../styles/motion";
import { dockStyles } from "./af-dock-styles";
import "./af-icon";
import "./af-image";
import "./af-sheet";
import { formatElapsed } from "./af-ticket";

/** How long the popover stays open on its own after the user started a delivery. */
export const AUTO_EXPAND_MS = 4000;
/** A delivery counts as "just started here" when the panel sent it this recently. */
const OWN_SEND_WINDOW_MS = 10_000;

/** The confirm timings of a delivery's frame; without them the default range applies. */
export type StatsOf = (d: DeliveryEntry) => ConfirmStats | null;

/** Urgency of a delivery for the collapsed bar: problems first, then jobs past their range, then moving jobs. */
function urgency(d: DeliveryEntry, now: number, statsOf: StatsOf): number {
  if (d.phase === "failed" || d.phase === "unconfirmed") return 4;
  if (isStuck(d, statsOf(d), now)) return 3;
  if (!FINAL_PHASES.has(d.phase)) return 2;
  return 1;
}

export interface DockSummary {
  /** The delivery the bar speaks about (the most urgent one): its title, phase and timer. */
  top: DeliveryEntry;
  count: number;
  /** Elapsed seconds of `top`, so the timer always belongs to the phase next to it. */
  seconds: number;
}

/** What the collapsed bar shows for a list of deliveries (newest first), the same on every width. */
export function dockSummary(list: readonly DeliveryEntry[], now: number, statsOf: StatsOf = () => null): DockSummary | null {
  if (list.length === 0) return null;
  const top = [...list].sort((a, b) => urgency(b, now, statsOf) - urgency(a, now, statsOf))[0]!;
  return { top, count: list.length, seconds: elapsedSeconds(top, now) };
}

/** True for a delivery the user just started from this panel (the dock opens for it once). */
export function isOwnNewSend(d: DeliveryEntry, now: number): boolean {
  return d.source === "panel" && !FINAL_PHASES.has(d.phase) && now - Date.parse(d.created_at) < OWN_SEND_WINDOW_MS;
}

/**
 * Dock: wide and medium: one collapsed 48 px
 * bar at the bottom right (thumb stack, count or title, the most urgent delivery's phase and its
 * timer, chevron) that expands into a popover with all tickets; it opens on its own for 4 s
 * when the user just started a delivery here. Views keep the bar's height free at the end of the
 * scroll area (the shell pads `main`), never a side column. Narrow: one 52 px bar above the bottom
 * navigation that opens all tickets in a bottom sheet. It hides when nothing is in flight.
 */
@customElement("af-dock")
export class AfDock extends AfElement {
  static override styles = [baseStyles, swatchStyles, dockStyles];

  private readonly store = new StoreController(this);
  private readonly tick = new TickController(this);
  private readonly size = new SizeController(this);
  private readonly motion = new ReducedMotionController(this);
  @state() private expanded = false;
  /** The popover is painted: true while open and during its exit animation. */
  @state() private popVisible = false;
  @state() private sheetOpen = false;
  @query(".pop") private pop?: HTMLElement;
  @query(".summary") private summaryEl?: HTMLElement;
  private pinned = new Set<string>();
  private seen = new Set<string>();
  private primed = false;
  private autoTimer = 0;
  /** Expanded by the dock itself (own new send), so it may also close itself. */
  private autoOpen = false;
  /** The sends the dock last opened itself for: a view that takes them over (onboarding) learns their id a moment later. */
  private poppedFor: string[] = [];
  private hovering = false;
  /** Bumped on every open or close so a finished close animation never hides a reopened popover. */
  private generation = 0;
  private ro?: ResizeObserver;
  private reported = -1;

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("af-ticket-pin", this.onPin as EventListener);
    this.addEventListener("af-delivery-details", this.onDetails);
    this.addEventListener("pointerenter", this.onEnter);
    this.addEventListener("pointerleave", this.onLeave);
    this.addEventListener("focusin", this.onFocusIn);
    this.addEventListener("focusout", this.onFocusOut);
    document.addEventListener("pointerdown", this.onOutside, true);
    document.addEventListener("keydown", this.onKey);
  }

  /** A ticket's Details leads to the activity log (the shell navigates): the dock folds away first. */
  private onDetails = (): void => {
    // the focused Details button goes with the popover: its bar takes the focus, never the page body
    const active = deepActiveElement();
    if (this.pop && this.summaryEl && within(this.pop, active)) {
      if (showsFocusRing(active)) this.summaryEl.focus();
      else focusQuietly(this.summaryEl);
    }
    this.sheetOpen = false;
    this.setExpanded(false);
  };

  override firstUpdated(): void {
    // The bar floats over the content: report the strip it covers so the shell keeps it free.
    this.ro = new ResizeObserver(() => this.reportHeight());
    this.ro.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener("af-ticket-pin", this.onPin as EventListener);
    this.removeEventListener("af-delivery-details", this.onDetails);
    this.removeEventListener("pointerenter", this.onEnter);
    this.removeEventListener("pointerleave", this.onLeave);
    this.removeEventListener("focusin", this.onFocusIn);
    this.removeEventListener("focusout", this.onFocusOut);
    document.removeEventListener("pointerdown", this.onOutside, true);
    document.removeEventListener("keydown", this.onKey);
    window.clearTimeout(this.autoTimer);
    this.ro?.disconnect();
    if (this.reported > 0) emit(this, DOCK_HEIGHT_EVENT, 0);
    this.reported = -1;
  }

  private onPin = (e: CustomEvent<{ id: string; pinned: boolean }>): void => {
    const next = new Set(this.pinned);
    if (e.detail.pinned) next.add(e.detail.id);
    else next.delete(e.detail.id);
    this.pinned = next;
    e.stopPropagation();
  };

  private onEnter = (): void => {
    this.hovering = true;
  };
  private onLeave = (): void => {
    this.hovering = false;
  };
  /** Focus reaching the dock (Tab) hands a self-opened popover to the user, like a press does. */
  private onFocusIn = (): void => {
    this.onEnter();
    this.handOver();
  };
  private handOver(): void {
    window.clearTimeout(this.autoTimer);
    this.autoTimer = 0;
    this.autoOpen = false;
  }
  private onFocusOut = (e: FocusEvent): void => {
    if (!this.contains(e.relatedTarget as Node | null) && !this.renderRoot.contains(e.relatedTarget as Node | null)) this.onLeave();
  };
  private onOutside = (e: PointerEvent): void => {
    if (!this.expanded) return;
    if (!e.composedPath().includes(this)) {
      this.setExpanded(false);
      return;
    }
    // the user took hold of a popover the dock opened itself: from now on it stays until the user closes it
    this.handOver();
  };
  private onKey = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || !this.expanded) return;
    this.setExpanded(false);
    this.summaryEl?.focus();
  };

  private reportHeight(): void {
    const h = this.hasAttribute("narrow") ? 0 : Math.ceil(this.getBoundingClientRect().height);
    const covered = h > 0 ? h + 24 + 16 : 0; // dock inset from the bottom edge plus a gap above it
    if (covered === this.reported) return;
    this.reported = covered;
    emit(this, DOCK_HEIGHT_EVENT, covered);
  }

  private setExpanded(open: boolean): void {
    window.clearTimeout(this.autoTimer);
    this.autoTimer = 0;
    if (!open) this.autoOpen = false;
    if (open === this.expanded) return;
    const generation = ++this.generation;
    this.expanded = open;
    if (open) {
      this.popVisible = true;
      return;
    }
    // The state flips at once (aria-expanded, chevron); the popover stays painted for its exit.
    const pop = this.pop;
    if (!pop) {
      this.popVisible = false;
      return;
    }
    void animate(
      pop,
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: `translateY(${SHIFT.menu}px)` },
      ],
      { duration: DUR.exit, easing: EASE.in },
    ).then(() => {
      if (generation !== this.generation) return;
      this.popVisible = false;
      this.dropPopAnimations();
    });
  }

  /** Cancel every animation on the popover, finished ones too: they hold their last frame (`fill: both`). */
  private dropPopAnimations(): void {
    for (const a of this.pop?.getAnimations?.() ?? []) a.cancel();
  }

  /** Open for a delivery the user just started here, then fold back unless the pointer is on it. */
  private watchOwnSends(list: readonly DeliveryEntry[]): void {
    const now = this.tick.now;
    const fresh: string[] = [];
    for (const d of list) {
      if (this.seen.has(d.id)) continue;
      this.seen.add(d.id);
      if (isOwnNewSend(d, now)) fresh.push(d.id);
    }
    if (!fresh.length || this.size.value === "narrow" || this.expanded) return;
    // a picture dropped on a frame is still landing: the dock would slide over it, so it opens after the landing
    if (landing()) {
      void afterLanding().then(() => !this.expanded && this.isConnected && this.popOwn(fresh));
      return;
    }
    this.popOwn(fresh);
  }

  /** Whether a view tells every send the dock would open for: then it has nothing to add. */
  private told(ids: readonly string[]): boolean {
    return ids.every((id) => id === this.store.value.state.hosted);
  }

  private popOwn(ids: string[]): void {
    if (this.told(ids)) return;
    this.poppedFor = ids;
    this.generation++;
    this.expanded = true;
    this.popVisible = true;
    this.autoOpen = true;
    window.clearTimeout(this.autoTimer);
    this.autoTimer = window.setTimeout(() => {
      this.autoTimer = 0;
      // the pointer is on it when the time is up: the user has taken hold of it, so it stays until they close it
      if (this.hovering) this.autoOpen = false;
      else this.setExpanded(false);
    }, AUTO_EXPAND_MS);
  }

  protected override willUpdate(): void {
    const store = this.store.value;
    const list = store.dockDeliveries(this.pinned);
    if (!this.primed) {
      // Deliveries already running when the panel opens (they arrive with the bootstrap) never pop
      // the dock open; only sends that start while the panel is ready do.
      if (store.state.status !== "ready") return;
      this.primed = true;
      for (const d of list) this.seen.add(d.id);
      return;
    }
    this.watchOwnSends(list);
    if (this.expanded && (list.length === 0 || (this.autoOpen && this.told(this.poppedFor)))) {
      window.clearTimeout(this.autoTimer);
      this.autoTimer = 0;
      this.expanded = false;
      this.popVisible = false;
      this.autoOpen = false;
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has("expanded" as keyof AfDock) && this.expanded && this.pop) {
      // the exit animation of an earlier close keeps its last frame (opacity 0): without this the reopened
      // popover fades in and vanishes again at once
      this.dropPopAnimations();
      void animate(
        this.pop,
        [
          { opacity: 0, transform: `translateY(${SHIFT.under}px)` },
          { opacity: 1, transform: "none" },
        ],
        { duration: DUR.base, easing: EASE.out, fill: "backwards" },
      );
    }
  }

  /**
   * The bar sits beside a polite status line that is there before any delivery is, so a screen reader announces the
   * top job's title and phase when it changes ("Bild: Wird gesendet"). The bar is the sighted view of the same words.
   */
  override render(): TemplateResult {
    const list = this.store.value.dockDeliveries(this.pinned);
    this.toggleAttribute("narrow", this.size.value === "narrow");
    const statsOf: StatsOf = (d) => this.store.value.frame(d.device_id)?.confirm_stats ?? null;
    const summary = dockSummary(list, this.tick.now, statsOf);
    const say = summary ? `${summary.top.image_title ?? t("common.untitled")}: ${deliveryLabel(summary.top, statsOf(summary.top), this.tick.now)}` : "";
    return html`<span class="sr-only" role="status">${say}</span>${summary ? this.renderBar(list, summary, statsOf) : nothing}`;
  }

  private renderBar(list: DeliveryEntry[], { top, count }: { top: DeliveryEntry; count: number }, statsOf: StatsOf): TemplateResult {
    const narrow = this.size.value === "narrow";
    // only a failure is danger; "Nicht bestätigt" keeps the neutral grey the activity row gives it (phaseSwatch)
    // past the range its ticket prints, the top job reads as stuck here too, not as normal progress
    const stats = statsOf(top);
    const tone = top.phase === "failed" ? "alert" : top.phase === "unconfirmed" ? "unconfirmed" : isStuck(top, stats, this.tick.now) ? "stuck" : "";
    const label = deliveryLabel(top, stats, this.tick.now);
    const progress = overallProgress(top, stats, this.tick.now, this.motion.reduced);
    const line = html`<span class="line ${tone} ${top.phase === "shown" ? "done" : ""}" style="--p:${progress.toFixed(3)}" aria-hidden="true"></span>`;
    // the same two lines on every width: the top job's full title with "+N" for the others, its state below
    const text = html`<span class="text">
      <span class="title-row"><span class="title">${top.image_title ?? t("common.untitled")}</span>${count > 1 ? html`<span class="more">+${count - 1}</span>` : nothing}</span>
      <span class="phase ${tone}">${tone ? html`<span class="swatch" aria-hidden="true"></span>` : nothing}${label}</span>
    </span>`;

    if (narrow) {
      return html`<button class="bar" type="button" @click=${() => (this.sheetOpen = true)} aria-haspopup="dialog">
          <af-image src=${top.image_thumb_url ?? ""} avg-color=${top.image_avg_color ?? ""} alt="" eager></af-image>
          ${text}
          <span class="time">${formatElapsed(top, this.tick.now, true)}</span>
          ${line}
        </button>
        <af-sheet heading=${t("delivery.dock")} ?open=${this.sheetOpen} @af-close=${() => (this.sheetOpen = false)}>
          <div class="sheet-list">
            ${repeat(
              list,
              (d) => d.id,
              (d) => html`<af-ticket narrow static .delivery=${d}></af-ticket>`,
            )}
          </div>
        </af-sheet>`;
    }

    // the tickets follow their button in the DOM, so Tab from the open summary goes into them
    return html`<div role="region" aria-label=${t("delivery.dock")}>
      <button class="summary" type="button" aria-expanded=${String(this.expanded)} aria-controls="dock-pop" @click=${() => this.setExpanded(!this.expanded)}>
        <span class="thumbs">${list.slice(0, 3).map((d) => html`<af-image src=${d.image_thumb_url ?? ""} avg-color=${d.image_avg_color ?? ""} alt="" eager></af-image>`)}</span>
        ${text}
        <span class="time">${formatElapsed(top, this.tick.now)}</span>
        <af-icon class="chevron" name="chevron-up" size="18"></af-icon>
        ${line}
      </button>
      <div class="pop" id="dock-pop" ?hidden=${!this.popVisible}>
        <div class="pop-list">
          ${
            this.popVisible
              ? repeat(
                  list,
                  (d) => d.id,
                  (d) => html`<af-ticket flat .delivery=${d}></af-ticket>`,
                )
              : nothing
          }
        </div>
      </div>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-dock": AfDock;
  }
}
