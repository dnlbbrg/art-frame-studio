/**
 * `af-router-outlet`: every visited view stays mounted in its own absolutely
 * positioned, self-scrolling layer over the outlet's page ground. A page change commits in the
 * click's own task: the toolbar names the new page, the navigation marks it and the old page starts
 * to fade. On a phone the new layer starts in that same frame, as its
 * skeleton in final shape when the view is not built yet; on a wide panel it joins once it has laid
 * out and painted one frame at opacity 0 (at most --af-nav-hold), so its fade or slide runs on the
 * compositor from its first visible frame (outlet-engine.ts). Pages the user may open next are
 * pre-rendered when the panel is idle (`prerender`), so most changes find a warm layer.
 * Column padding, scroll position and toolbar actions belong to the layer. A layer at rest carries
 * no transform, opacity, containment, background or z-index, so the views' fixed overlays behave as
 * before (3.7).
 */
import { ContextConsumer, ContextProvider } from "@lit/context";
import { storeContext } from "../data/store";
import { html, LitElement, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { layerPhaseContext, type LayerPhase } from "../data/activity";
import { classify, ownsDock, type NavDirection, type ParsedRoute } from "../nav";
import { DUR, EASE, isLowEnd, play, prefersReducedMotion } from "../styles/motion";
import { deepActiveElement } from "../styles/focus";
import { LocalizeController, t } from "../i18n";
import { TOOLBAR_EVENT, type ToolbarSpec } from "../views/mobile/chrome";
import { blockTree, endOpacity, handoffOf, holdStyle, planTransition, runRole, willChangeOf, type BlockNode, type RolePlan, type TransitionPlan } from "./outlet-engine";
import { baseStyles } from "../styles/base";
import { outletStyles } from "./af-router-outlet-styles";
import "./af-empty";
import "./af-button";
import "./af-skeleton";
import "./af-view-skeleton";
import type { SkeletonLayout } from "./af-view-skeleton";

export type { NavDirection };
export { blockTree };
export type { BlockNode, MakeRoomBlocks } from "./outlet-engine";
export type { LayerState, OutletCommit, OutletEntry, ShowOptions } from "./outlet-types";
import type { LayerState, OutletCommit, OutletEntry, ShowOptions } from "./outlet-types";

type ViewEl = HTMLElement & {
  route?: ParsedRoute;
  basePath?: string;
  updateComplete?: Promise<unknown>;
  navReady?: () => Promise<void>;
};

interface Layer {
  key: string;
  entry: OutletEntry;
  section: HTMLElement;
  column: HTMLElement;
  view: ViewEl | null;
  skeleton: HTMLElement | null;
  provider: ContextProvider<typeof layerPhaseContext>;
  state: LayerState;
  toolbar: ToolbarSpec | null;
  used: number;
  /** Resolves once the view element exists (at once for a loaded chunk, after the commit frame for a new layer). */
  ready: Promise<void>;
  /** Builds the view of a layer that shows its skeleton: run once the skeleton's own fade is on the compositor. */
  build?: () => void;
}

interface Flight {
  incoming: Layer;
  outgoing: Layer[];
  /** The layer the user came from (target of a reverse). */
  origin: Layer;
  anims: Animation[];
  /** The two roles at commit, for freezing in paint order on an interruption. */
  top: Layer;
  under: Layer | null;
  reversed: boolean;
  /** The incoming layer still waits in its first frame for its own painted frame. */
  pending: boolean;
  plan: TransitionPlan;
}

const KNOWN_LAYOUTS: readonly string[] = ["wall", "frames", "library", "schedules", "activity", "settings"];
const frame = (): Promise<void> => new Promise((ok) => requestAnimationFrame(() => ok()));
const delay = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));
/** The next idle slot (at most 500 ms away), or the next task where the browser has no idle callbacks. */
const idle = (): Promise<void> => new Promise((ok) => (typeof requestIdleCallback === "function" ? requestIdleCallback(() => ok(), { timeout: 500 }) : setTimeout(ok, 0)));
/** After the next frame has painted (a task queued from its rAF runs after the paint); a hidden tab paints no frames, so at most the hold. */
const painted = (): Promise<void> => Promise.race([new Promise<void>((ok) => requestAnimationFrame(() => setTimeout(ok, 0))), delay(DUR.hold)]);

const PHASE: Record<LayerState, LayerPhase> = {
  preparing: "preparing",
  incoming: "incoming",
  active: "active",
  outgoing: "outgoing",
  hidden: "hidden",
};

@customElement("af-router-outlet")
export class AfRouterOutlet extends LitElement {
  static override styles = [baseStyles, outletStyles];

  /** Layers kept alive (4, low end 2): the page on screen, the wall and the two pre-rendered neighbours. */
  @property({ type: Number, attribute: false }) keepAlive = 4;
  /** Key of the layer the page on screen goes back to: never evicted, so it stands where the user left it. */
  origin = "";

  /** Narrow panel (phone): push and pop slide the whole page (outlet-engine.ts). */
  @property({ type: Boolean }) narrow = false;

  private readonly cache = new Map<string, Layer>();
  private active: Layer | null = null;
  private flight: Flight | null = null;
  /** Keys the shell asked to pre-render: eviction drops them last. */
  private wanted = new Set<string>();
  private frozen: Layer[] = [];
  /** Layers whose phase the views hear after the commit frame (publishLater). */
  private unpublished = new Set<Layer>();
  /** The layer that takes the focus once it is published (the focus was in the page that left). */
  private focusLater: Layer | null = null;
  private clock = 0;
  /** Read at commit only: the title a page names itself by (ViewDef.pageTitle). */
  private readonly store = new ContextConsumer(this, { context: storeContext, subscribe: false });
  private stack?: HTMLElement;
  private shieldEl?: HTMLElement;
  private readonly localize = new LocalizeController(this);

  /** Also runs on a language change: the cached layers are relabelled, their views translate themselves. */
  override render(): TemplateResult {
    for (const l of this.cache.values()) l.section.setAttribute("aria-label", t(l.entry.def.titleKey));
    return html`<div class="stack"></div>
      <div class="shield"></div>`;
  }

  protected override firstUpdated(): void {
    this.stack = this.renderRoot.querySelector<HTMLElement>(".stack") ?? undefined;
    this.shieldEl = this.renderRoot.querySelector<HTMLElement>(".shield") ?? undefined;
  }

  /** The view element of the last committed layer; target of shell shortcuts. */
  get activeView(): HTMLElement | null {
    const layer = this.active;
    return layer && !layer.skeleton ? layer.view : null;
  }

  /** The active layer's scroller. */
  get activeScroller(): HTMLElement | null {
    return this.active?.section ?? null;
  }

  /** The outlet keeps a layer for `key` (shown, hidden or pre-rendered). */
  holds(key: string): boolean {
    return this.cache.has(key);
  }

  /** Key of the last committed layer. */
  get activeKey(): string {
    return this.active?.key ?? "";
  }

  /** Scroll the active layer to the top (re-select of the current section). */
  scrollActiveToTop(smooth: boolean): void {
    this.active?.section.scrollTo({ top: 0, behavior: smooth && !prefersReducedMotion() ? "smooth" : "auto" });
  }

  /**
   * Make room on the page for a docked side sheet: `change` sets the new inset. Animating the
   * padding moved the page's layout in every frame, fading the relaid page
   * in from transparent showed a white panel for a frame, and a view
   * transition cross-fade of the old snapshot over the new layout showed the whole page twice for
   * 180 ms. Now the layout changes once and the page never fades: each block of the page
   * glides from where it stood to its new place (FLIP, on the compositor), so the ground never shows,
   * nothing is drawn twice, and a block that only moved counts as no layout shift (its transform
   * cancels the move in the frame the layout changed). A block that reflows inside takes its new
   * width at once. Blocks are the view's `layoutBlocks()` (MakeRoomBlocks) or its outer layout boxes.
   */
  makeRoom(change: () => void): void {
    const view = this.active?.view;
    if (!view || prefersReducedMotion()) {
      change();
      return;
    }
    const tree = blockTree(view);
    const flat = (nodes: BlockNode[]): BlockNode[] => nodes.flatMap((n) => [n, ...flat(n.kids)]);
    const all = flat(tree);
    const before = new Map(all.map((n) => [n.el, n.el.getBoundingClientRect()]));
    change();
    const glide = (nodes: BlockNode[], px: number, py: number): void => {
      for (const n of nodes) {
        const a = n.el.getBoundingClientRect();
        const b = before.get(n.el)!;
        // where the block stood, against the move its parent block already plays back
        const dx = Math.round(b.left - a.left);
        const dy = Math.round(b.top - a.top);
        const rx = dx - px;
        const ry = dy - py;
        if (Math.abs(rx) >= 1 || Math.abs(ry) >= 1) play(n.el, [{ transform: `translate(${rx}px, ${ry}px)` }, { transform: "none" }], { duration: DUR.slow, easing: EASE.out });
        glide(n.kids, dx, dy);
      }
    };
    glide(tree, 0, 0);
  }

  /** Drop every layer (logout, a view definition change). */
  reset(): void {
    for (const a of this.flight?.anims ?? []) a.cancel();
    this.flight = null;
    this.frozen = [];
    this.wanted.clear();
    this.unpublished.clear();
    this.focusLater = null;
    this.active = null;
    for (const layer of this.cache.values()) layer.section.remove();
    this.cache.clear();
  }

  /** Show `entry`; resolves when the transition settled or was taken over by a newer one. */
  async show(entry: OutletEntry, opts: ShowOptions): Promise<void> {
    await this.updateComplete;
    const active = this.active;
    if (active && entry.key === active.key && active.entry.def.tag === entry.def.tag) {
      this.setRoute(active, entry);
      return;
    }
    const flight = this.flight;
    if (flight && !flight.reversed && entry.key === flight.origin.key && flight.origin.state === "outgoing") {
      this.setRoute(flight.origin, entry);
      this.reverse(flight);
      return;
    }
    let layer = this.cache.get(entry.key);
    if (layer && layer.entry.def.tag !== entry.def.tag) {
      this.drop(layer);
      layer = undefined;
    }
    const animated = !!active && !opts.instant && opts.direction !== "none";
    if (layer) this.setRoute(layer, entry);
    // A new page builds after the commit frame, so the click paints title, navigation and the old
    // page's fade first. A phone shows the page's skeleton in final shape in that frame, a pushed detail too, so its slide starts with the click.
    else layer = this.createLayer(entry, !animated ? "now" : this.narrow ? "skeleton" : "later");
    layer.used = ++this.clock;
    if (!animated) {
      this.cut(layer);
      return;
    }
    await this.commit(layer, opts.direction);
  }

  /**
   * Pre-render pages the user may open next: each gets its layer, renders
   * and paints once at opacity 0 and then rests hidden, so its first visit is a warm one. Call it when
   * the panel is idle, with entries whose data the store already holds: a pre-render never asks the
   * server for anything. A page whose chunk is not loaded yet loads it first (the first page of a
   * session found no neighbour warm: a phone's Rahmen showed its skeleton for 400 ms);
   * one that fails to load is skipped. Resolves when done.
   */
  async prerender(entries: OutletEntry[]): Promise<void> {
    this.wanted = new Set(entries.map((e) => e.key));
    if (isLowEnd()) return;
    for (const l of this.cache.values()) l.section.toggleAttribute("data-warm", this.wanted.has(l.key));
    for (const entry of entries) {
      if (!customElements.get(entry.def.tag)) {
        const ok = await entry.def.load().then(
          () => true,
          () => false,
        );
        if (!ok || !customElements.get(entry.def.tag) || !this.wanted.has(entry.key)) continue;
      }
      // each build waits for an idle slot of its own: a tap meanwhile never waits for a pre-render
      await idle();
      if (this.flight || !this.active || this.cache.has(entry.key)) continue;
      const layer = this.createLayer(entry, "now");
      layer.section.toggleAttribute("data-warm", true);
      layer.used = ++this.clock;
      this.setState(layer, "preparing", 1);
      await this.layerReady(layer);
      // shown meanwhile, or dropped by a reset: the page is the outlet's again
      if (layer.state === "preparing" && this.cache.get(layer.key) === layer) this.setState(layer, "hidden");
    }
    this.evict();
  }

  /* ------------------------------------------------------------ layers */

  /** `build`: the view at once, after the next painted frame, or after it with the screen's skeleton shown until then. */
  private createLayer(entry: OutletEntry, build: "now" | "later" | "skeleton"): Layer {
    const section = document.createElement("section");
    section.className = ownsDock(entry.route) ? "layer own-dock" : "layer";
    section.tabIndex = -1;
    section.dataset.key = entry.key;
    section.setAttribute("aria-label", t(entry.def.titleKey));
    const column = document.createElement("div");
    column.className = `column${entry.def.bleed ? " bleed" : ""}`;
    section.append(column);
    const provider = new ContextProvider(section, { context: layerPhaseContext, initialValue: "preparing" as LayerPhase });
    const layer: Layer = {
      key: entry.key,
      entry,
      section,
      column,
      view: null,
      skeleton: null,
      provider,
      state: "preparing",
      toolbar: null,
      used: 0,
      ready: Promise.resolve(),
    };
    section.dataset.state = "preparing";
    section.inert = true;
    section.addEventListener(TOOLBAR_EVENT, ((e: CustomEvent<ToolbarSpec | null>) => {
      e.stopPropagation();
      layer.toolbar = e.detail;
      if (layer === this.active) this.dispatchEvent(new CustomEvent("af-outlet-toolbar", { detail: e.detail }));
    }) as EventListener);
    this.stack?.append(section);
    this.cache.set(entry.key, layer);
    const loaded = !!customElements.get(entry.def.tag);
    if (loaded && build === "skeleton") {
      const sk = this.skeletonFor(entry);
      column.append(sk);
      layer.skeleton = sk;
      layer.build = () => {
        layer.build = undefined;
        void this.swapIn(layer);
      };
    } else if (loaded && build === "later") {
      layer.ready = painted().then(() => {
        if (this.cache.get(layer.key) !== layer || layer.view) return;
        layer.view = this.makeView(layer.entry);
        column.append(layer.view);
      });
    } else if (loaded) {
      layer.view = this.makeView(entry);
      column.append(layer.view);
    } else {
      // A cold chunk never blocks the click: the layer starts with the screen's skeleton, whose gate
      // shows blocks only after 300 ms, and the real view swaps in place when the chunk arrives.
      const gate = Object.assign(document.createElement("af-skeleton-gate"), { loading: true, keep: true });
      const sk = this.skeletonFor(entry);
      sk.setAttribute("slot", "skeleton");
      gate.append(sk);
      column.append(gate);
      layer.skeleton = gate;
      layer.ready = entry.def.load().then(
        () => this.swapIn(layer),
        () => this.loadFailed(layer),
      );
    }
    return layer;
  }

  /** The screen's skeleton in its final shape. */
  private skeletonFor(entry: OutletEntry): HTMLElement {
    const sk = document.createElement("af-view-skeleton");
    sk.setAttribute("layout", KNOWN_LAYOUTS.includes(entry.route.section) && !entry.route.params[0] ? (entry.route.section as SkeletonLayout) : "page");
    return sk;
  }

  private makeView(entry: OutletEntry): ViewEl {
    const el = document.createElement(entry.def.tag) as ViewEl;
    el.route = entry.route;
    el.basePath = entry.basePath;
    return el;
  }

  /** Hand a kept layer its route; an equal route is not handed again (a re-render in the click task would hold the commit frame). */
  private setRoute(layer: Layer, entry: OutletEntry): void {
    layer.entry = entry;
    const view = layer.view;
    if (!view) return;
    const was = view.route;
    if (!was || was.path !== entry.route.path || JSON.stringify(was.query) !== JSON.stringify(entry.route.query)) view.route = entry.route;
    if (view.basePath !== entry.basePath) view.basePath = entry.basePath;
  }

  /** The chunk arrived (or the page built) for a layer that shows the skeleton: put the view in its place. */
  private async swapIn(layer: Layer): Promise<void> {
    if (this.cache.get(layer.key) !== layer || layer.view) return;
    const view = this.makeView(layer.entry);
    layer.view = view;
    const gate = layer.skeleton as (HTMLElement & { loading?: boolean; released?: () => Promise<void> }) | null;
    if (!gate || layer.state === "preparing" || layer.state === "hidden") {
      gate?.remove();
      layer.skeleton = null;
      layer.column.append(view);
      return;
    }
    // committed with the skeleton: the view builds invisibly in its place, then the two cross-fade,
    // so the screen never dips to the bare ground between them. Only these two properties are the
    // outlet's: a view sizes itself inline as it connects (the wall's height), and that stays.
    view.style.position = "relative";
    view.style.opacity = "0";
    layer.column.append(view);
    if (gate.localName === "af-skeleton-gate") gate.loading = false;
    await Promise.all([gate.released?.(), Promise.race([this.viewReady(view), delay(120)])]);
    if (layer.skeleton !== gate) return;
    // offsets against the layer (the column is not positioned), which scrolls both alike
    const box = { top: gate.offsetTop, left: gate.offsetLeft, width: gate.offsetWidth };
    gate.style.cssText = `position:absolute;top:${box.top}px;left:${box.left}px;width:${box.width}px;pointer-events:none`;
    view.style.removeProperty("position");
    view.style.removeProperty("opacity");
    layer.skeleton = null;
    if (layer === this.active) this.dispatchEvent(new CustomEvent("af-outlet-view", { detail: layer.key }));
    const fade = !prefersReducedMotion() && typeof view.animate === "function";
    // the same handover as every skeleton gate: both layers cross-fade in one place
    if (fade) {
      view.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DUR.handover, easing: EASE.out });
      await gate.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR.handover, easing: EASE.std, fill: "forwards" }).finished.catch(() => undefined);
    }
    gate.remove();
  }

  private loadFailed(layer: Layer): void {
    const empty = document.createElement("af-empty");
    empty.setAttribute("headline", t("shell.viewFailed.title"));
    empty.setAttribute("text", t("shell.viewFailed.text"));
    const retry = document.createElement("af-button");
    retry.setAttribute("variant", "primary");
    retry.setAttribute("icon", "rotate");
    retry.textContent = t("action.retry");
    retry.addEventListener("click", () => {
      empty.remove();
      layer.skeleton?.style.removeProperty("display");
      layer.ready = layer.entry.def.load().then(
        () => this.swapIn(layer),
        () => this.loadFailed(layer),
      );
    });
    empty.append(retry);
    layer.skeleton?.style.setProperty("display", "none");
    layer.column.append(empty);
  }

  private async viewReady(view: ViewEl): Promise<void> {
    await customElements.whenDefined(view.localName);
    await view.updateComplete;
    await view.navReady?.();
  }

  /** Resolves when the view (or its skeleton) has rendered and painted once. */
  private async layerReady(layer: Layer): Promise<void> {
    if (!layer.view && !layer.skeleton) await layer.ready;
    if (layer.view) await this.viewReady(layer.view);
    else await (layer.skeleton as (HTMLElement & { updateComplete?: Promise<unknown> }) | null)?.updateComplete;
    await frame();
    await frame();
  }

  /**
   * The only writer of a layer's state, stacking order (`data-z`, styled in CSS) and phase. Every visible
   * layer of a transition gets an explicit z-index; at rest nothing is left inline.
   */
  private setState(layer: Layer, state: LayerState, z?: number, later = false): void {
    const s = layer.section;
    layer.state = state;
    s.dataset.state = state;
    s.style.removeProperty("opacity");
    s.style.removeProperty("transform");
    s.style.removeProperty("will-change");
    delete s.dataset.z;
    delete s.dataset.solid;
    if (z !== undefined && state !== "active" && state !== "hidden") s.dataset.z = String(z);
    if (state === "incoming" || state === "outgoing") s.style.willChange = "transform, opacity";
    if (state === "preparing") s.style.willChange = "opacity";
    if (state === "active" || state === "incoming") s.removeAttribute("aria-hidden");
    else s.setAttribute("aria-hidden", "true");
    if (later) this.publishLater(layer);
    else this.publish(layer);
  }

  private publish(layer: Layer): void {
    this.unpublished.delete(layer);
    layer.section.inert = layer.state !== "active" && layer.state !== "incoming";
    layer.provider.setValue(PHASE[layer.state]);
  }

  /**
   * A page change's commit frame paints before the layers turn inert or interactive and before the
   * views hear their phases: `inert` recalculates the style of the whole page (1100 elements on
   * settings, 20 ms at 4x CPU), and a view answers its phase with a render and often a layout read
   * (the wall fits its photo, the frames list aligns its heads). Both run in the next task instead,
   * with the layer's state at that time, so a layer always ends in its current phase.
   */
  private publishLater(layer: Layer): void {
    this.unpublished.add(layer);
    if (this.unpublished.size > 1) return;
    void painted().then(() => {
      for (const l of [...this.unpublished]) this.publish(l);
      this.shield(false);
      const focus = this.focusLater;
      this.focusLater = null;
      if (focus && focus === this.active) focus.section.focus({ preventScroll: true });
    });
  }

  private drop(layer: Layer): void {
    this.cache.delete(layer.key);
    layer.section.remove();
  }

  /** Least recently used hidden layers go, pre-rendered neighbours last; the wall (home screen), the origin and the shown ones stay. */
  private evict(): void {
    const limit = Math.max(2, isLowEnd() ? 2 : this.keepAlive);
    const rank = (l: Layer): number => (this.wanted.has(l.key) ? 1 : 0);
    const hidden = [...this.cache.values()].filter((l) => l.state === "hidden" && l.key !== "wall" && l.key !== this.origin).sort((a, b) => rank(a) - rank(b) || a.used - b.used);
    let over = this.cache.size - limit;
    for (const layer of hidden) {
      if (over <= 0) break;
      this.drop(layer);
      over -= 1;
    }
  }

  /* ------------------------------------------------------------ transitions */

  /** First page, or a cut: one frame, no animation. */
  private cut(layer: Layer): void {
    const old = this.active;
    this.stopFlight();
    for (const f of this.frozen) if (f !== layer) this.setState(f, "hidden");
    this.frozen = [];
    if (old && old !== layer) this.setState(old, "hidden");
    this.active = layer;
    this.setState(layer, "active");
    layer.build?.();
    this.announce(layer);
    this.evict();
    this.dispatchEvent(new CustomEvent("af-outlet-settled", { detail: layer.key }));
  }

  private stopFlight(): void {
    const f = this.flight;
    if (!f) return;
    this.flight = null;
    for (const a of f.anims) a.cancel();
  }

  /** Freeze a running transition exactly where it is, in the paint order the user saw. */
  private interrupt(): void {
    const f = this.flight;
    if (!f) return;
    this.flight = null;
    for (const a of f.anims) {
      a.pause();
      try {
        a.commitStyles();
      } catch {
        /* the layer is not rendered: nothing to keep */
      }
      a.cancel();
    }
    for (const old of this.frozen) if (old !== f.top && old !== f.under) this.setState(old, "hidden");
    const under = f.under && f.under !== f.top ? f.under : null;
    this.frozen = under ? [under, f.top] : [f.top];
    // keep the committed inline values, only the roles change
    const keep = (l: Layer): { o: string; tr: string } => ({ o: l.section.style.opacity, tr: l.section.style.transform });
    this.frozen.forEach((l, i) => {
      const k = keep(l);
      this.setState(l, "outgoing", this.frozen.length === 2 ? 2 + i : 3);
      if (k.o) l.section.style.opacity = k.o;
      if (k.tr) l.section.style.transform = k.tr;
    });
  }

  private async commit(layer: Layer, direction: NavDirection): Promise<void> {
    if (this.flight) this.interrupt();
    const outgoing = this.active;
    if (!outgoing || outgoing === layer) {
      this.cut(layer);
      return;
    }
    const frozen = this.frozen.length > 0;
    const reduced = prefersReducedMotion();
    const plan = planTransition(direction, { frozen, lowEnd: isLowEnd(), narrow: this.narrow, reduced, skeleton: !!layer.build });
    const focusInside = (() => {
      const a = deepActiveElement();
      let n: Node | null = a;
      while (n) {
        if (n === outgoing.section) return true;
        n = n.parentNode ?? (n as ShadowRoot).host ?? null;
      }
      return false;
    })();
    this.active = layer;
    const outs = frozen ? [...this.frozen.filter((l) => l !== layer)] : [outgoing];
    if (frozen && !outs.includes(outgoing) && outgoing !== layer) {
      // the old active page is not part of the frozen pair: it was covered already
      this.setState(outgoing, "hidden");
    }
    if (!frozen) this.setState(outgoing, "outgoing", plan.outgoing.z, true);
    this.setState(layer, "incoming", plan.incoming.z, true);
    if (!frozen) outgoing.section.style.willChange = willChangeOf(plan.outgoing);
    layer.section.style.willChange = willChangeOf(plan.incoming);
    if (plan.incoming.solid) layer.section.dataset.solid = "";
    if (!frozen && plan.outgoing.solid) outgoing.section.dataset.solid = "";
    // the new page waits in its first frame until it painted once: invisible on a wide panel (the old
    // page still shows), off the edge for a container push
    const hold = holdStyle(plan.incoming, reduced, !this.narrow && !frozen);
    for (const [prop, value] of Object.entries(hold)) layer.section.style.setProperty(prop, value);
    this.frozen = [];
    this.shield(true);
    this.announce(layer);
    // the focus follows once the new layer is no longer inert (publishLater)
    if (focusInside) this.focusLater = layer;
    // a new page over frozen ones fades in after its handoff; every other change moves both pages together
    const handoff = handoffOf(plan.incoming);
    const flight: Flight = {
      incoming: layer,
      outgoing: outs,
      origin: outgoing,
      // a wide panel's old page answers the click while the new one gets ready
      anims: frozen
        ? []
        : (plan.outgoing.wait ?? []).map((tr) => play(outgoing.section, tr.keyframes, { duration: tr.duration, easing: tr.easing, fill: "forwards" })).filter((a): a is Animation => !!a),
      top: plan.incoming.z > plan.outgoing.z || frozen ? layer : outgoing,
      under: frozen ? null : plan.incoming.z > plan.outgoing.z ? outgoing : layer,
      reversed: false,
      pending: true,
      plan,
    };
    this.flight = flight;
    // A phone never holds: the new page, warm or as its skeleton, starts
    // in the commit frame. A wide panel lets a page that is still building paint once first (at most
    // the hold), so it never shows as an empty layer.
    let skip = 0;
    if (!this.narrow) {
      const t0 = performance.now();
      await Promise.race([this.layerReady(layer), delay(isLowEnd() ? 100 : DUR.hold)]);
      if (this.flight !== flight || flight.reversed) return;
      skip = frozen ? performance.now() - t0 : 0;
    }
    flight.pending = false;
    // the wait ends here: its cancel rejects `finished`, which nobody else awaits (an unhandled rejection otherwise)
    for (const a of flight.anims) {
      a.finished.catch(() => undefined);
      a.cancel();
    }
    flight.anims = [];
    for (const prop of Object.keys(hold)) layer.section.style.removeProperty(prop);
    flight.anims.push(...runRole(layer.section, plan.incoming, skip, handoff));
    if (!frozen) {
      flight.anims.push(...runRole(outgoing.section, plan.outgoing));
      this.restAtEnd(outgoing, plan.outgoing);
    }
    // a skeleton page builds once its animations started and two frames with them painted: the
    // compositor then runs the fade and the slide through the build's long task (built earlier,
    // the long task held their start and the screen stood still for 80 ms)
    if (layer.build) {
      const started = Promise.all(flight.anims.map((a) => a.ready.catch(() => undefined)));
      void Promise.race([started, delay(DUR.hold)])
        .then(painted)
        .then(painted)
        .then(() => layer.build?.());
    }
    await Promise.all(flight.anims.map((a) => a.finished.catch(() => undefined)));
    if (this.flight !== flight || flight.reversed) return;
    this.flight = null;
    for (const l of outs) if (l !== layer) this.setState(l, "hidden");
    this.setState(layer, "active");
    this.evict();
    this.dispatchEvent(new CustomEvent("af-outlet-settled", { detail: layer.key }));
  }

  /**
   * A leaving page rests where its role ends (opacity 0) while its animation still runs: the fade
   * runs on the compositor, and when it ends while the main thread is busy (a new page building),
   * the compositor shows the layer's rest style until the outlet hides it. At its full rest opacity
   * the old page came back over the new one.
   */
  private restAtEnd(layer: Layer, role: RolePlan): void {
    const end = endOpacity(role);
    if (end !== null && end < 1) layer.section.style.opacity = String(end);
  }

  /**
   * Taps in the commit frame: the layers turn inert only after it painted
   * (publishLater), so a transparent shield over the stack takes every tap meanwhile. One element
   * whose pointer-events change costs nothing, where pointer-events on a leaving page restyle all of
   * its elements.
   */
  private shield(on: boolean): void {
    this.shieldEl?.toggleAttribute("data-on", on);
  }

  /** Back to the origin while the change still runs: play it backwards from where it is. */
  private reverse(flight: Flight): void {
    flight.reversed = true;
    const origin = flight.origin;
    const back = flight.incoming;
    this.active = origin;
    // the old page plays back from where it is: its rest is its own again
    origin.section.style.removeProperty("opacity");
    if (flight.pending) {
      // the new page never showed: it leaves at once, only the old page's dim plays back
      flight.pending = false;
      this.setState(back, "hidden");
    } else {
      this.setState(back, "outgoing", back.section.dataset.z ? Number(back.section.dataset.z) : 5);
      // played back, the new page ends at its first frame: it rests there until it is hidden
      for (const [prop, value] of Object.entries(holdStyle(flight.plan.incoming, prefersReducedMotion()))) back.section.style.setProperty(prop, value);
    }
    origin.state = "incoming";
    origin.section.dataset.state = "incoming";
    origin.section.inert = false;
    origin.provider.setValue("incoming");
    this.announce(origin);
    if (!flight.anims.length) {
      this.finishReverse(flight);
      return;
    }
    for (const a of flight.anims) {
      a.effect?.updateTiming({ fill: "backwards" });
      a.reverse();
    }
    void Promise.all(flight.anims.map((a) => a.finished.catch(() => undefined))).then(() => {
      if (this.flight === flight) this.finishReverse(flight);
    });
  }

  private finishReverse(flight: Flight): void {
    this.flight = null;
    this.setState(flight.incoming, "hidden");
    this.setState(flight.origin, "active");
    for (const a of flight.anims) a.cancel();
  }

  /**
   * The page the shell names from now on. A page that has not published its toolbar yet (a new frame
   * detail builds after the commit frame) is named from the store at once, so the toolbar never
   * shows the section's name first and the page's own name 200 ms later.
   */
  private announce(layer: Layer): void {
    const store = this.store.value;
    const title = !layer.toolbar && this.narrow && store ? layer.entry.def.pageTitle?.(layer.entry.route, store) : undefined;
    const toolbar = layer.toolbar ?? (title ? { title, actions: [] } : null);
    const detail: OutletCommit = { key: layer.key, route: layer.entry.route, def: layer.entry.def, toolbar };
    this.dispatchEvent(new CustomEvent<OutletCommit>("af-outlet-commit", { detail }));
  }
}

/** Direction for a change between two routes, re-exported for the shell. */
export { classify };

declare global {
  interface HTMLElementTagNameMap {
    "af-router-outlet": AfRouterOutlet;
  }
}
