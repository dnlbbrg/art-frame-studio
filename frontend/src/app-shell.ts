/**
 * `artframe-studio-panel`: the custom element Home Assistant mounts as the panel. It owns the
 * store, language, theme, panel size, routing, the toolbar and bottom navigation, banners, the
 * delivery dock, toasts and keyboard shortcuts. Screens are lazy views from views/registry.ts.
 */
import { ContextProvider } from "@lit/context";
import { html, LitElement, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "./define";
import type { HassLike } from "./api/contract";
import type { createMockTransport } from "./data/mock";
import { DOCK_EVENT, DOCK_HEIGHT_EVENT, MODAL_EVENT, sizeContext, sizeForWidth, type PanelSize } from "./data/layout";
import { frameLook } from "./data/frame-specs";
import { Store, storeContext } from "./data/store";
import type { Transport } from "./data/transport";
import { droppedFiles, uploadFiles } from "./data/upload-files";
import { openTransport } from "./data/open-transport";
import { currentLanguage, LocalizeController, setLanguage, t } from "./i18n";
import { classify, isEditorRoute, REAUTH_HREF, layerKey, navCurrent, neighbours, parseRoute, sameRoute, SECTIONS, sectionHref, type NavDirection, type ParsedRoute, type RouteId } from "./nav";
import { baseStyles, tokenStyles } from "./styles/base";
import { crossFade, isLowEnd, ReducedMotionController } from "./styles/motion";
import { TOOLBAR_EVENT, type ToolbarSpec } from "./views/mobile/chrome";
import { mobileView } from "./views/mobile/registry";
import { VIEWS, type ViewDef } from "./views/registry";
import { hasOwnName, loadProgress, shouldAutoShow } from "./views/onboarding/logic";
import { shellBanner } from "./app-shell-banner";
import { shellStyles } from "./app-shell-styles";
import "./components/af-help";
import "./components/af-bottom-nav";
import "./components/af-button";
import "./components/af-icon-button";
import { pageHasSearch } from "./components/af-dialog-shortcuts";
import "./components/af-dock";
import "./components/af-icon";
import "./components/af-empty";
import "./components/af-frame";
import "./components/af-progress-line";
import "./components/af-toast";
import "./components/af-toolbar";
import { hintAllowedOn } from "./components/af-theme-hint";
import "./components/af-router-outlet";
import type { AfRouterOutlet, OutletCommit } from "./components/af-router-outlet";
import { CHROME_EVENT, FOCUS_EVENT, type NavigateEvent, type NavMode } from "./events";
import { EntrySeq, stepBackTo, writeEntry } from "./panel-history";
import { fromOf } from "./return-path";

const DEFAULT_PREFIX = "/artframe-studio";
export { REAUTH_HREF };

interface PanelInfo {
  config?: { mock?: boolean };
}

/** Mock mode comes from `?mock=1` on the page URL or the panel config (never from the backend). */
function mockRequested(panel?: PanelInfo): string | null {
  // __LAB__ is false in the shipped build, so mock mode is not reachable there (see vite.config.ts).
  if (!__LAB__) return null;
  const params = new URLSearchParams(globalThis.location?.search ?? "");
  if (params.get("mock") !== "1" && !panel?.config?.mock) return null;
  return params.get("fixture") || "default";
}

@customElement("artframe-studio-panel")
export class ArtframeStudioPanel extends LitElement {
  static override styles = [tokenStyles, baseStyles, shellStyles];

  /* The four properties Home Assistant sets on a custom panel. */
  @property({ attribute: false }) hass?: HassLike;
  @property({ type: Boolean }) narrow = false;
  @property({ attribute: false }) route?: { prefix: string; path: string };
  @property({ attribute: false }) panel?: PanelInfo;

  @state() private path = "/wall";
  @state() private size: PanelSize = "wide";
  @state() private modals = 0;
  @state() private hiddenNav = 0;
  @state() private focusMode = 0;
  @state() private keyboardOpen = false;
  @state() private shortcutsOpen = false;
  /** Files are dragged over the panel (any screen but Library, which has its own dropzone). */
  @state() private dropping = false;
  @state() private claimed = false;
  private dragDepth = 0;
  /** Title and actions the narrow view handed to the toolbar (views/mobile/chrome.ts). */
  @state() private toolbarSpec: ToolbarSpec | null = null;

  @query("main") private mainEl?: HTMLElement;
  @query("af-router-outlet") private outlet?: AfRouterOutlet;
  @query(".root") private rootEl?: HTMLElement;
  @query("input[type=file]") private fileInput?: HTMLInputElement;

  readonly store = new Store();
  private readonly storeProvider = new ContextProvider(this, { context: storeContext, initialValue: this.store });
  private readonly sizeProvider = new ContextProvider(this, { context: sizeContext, initialValue: "wide" });
  private readonly localize = new LocalizeController(this);
  private readonly motion = new ReducedMotionController(this);
  private resizeObserver?: ResizeObserver;
  private started = false;
  /** Ends the store listener that repaints the panel (kept so a removed panel is not held by its store). */
  private offStore: (() => void) | null = null;
  /** Counts attaches and detaches, so a store start that waited for the lab files ends when the panel was removed meanwhile. */
  private startRun = 0;
  private mockTransport: ReturnType<typeof createMockTransport> | null = null;
  /** The page the outlet committed last: the toolbar names it (never the requested one early). */
  @state() private committed: OutletCommit | null = null;
  /** The route handed to the outlet last, and the outlet instance it went to. */
  private shownRoute: ParsedRoute | null = null;
  private shownOutlet: AfRouterOutlet | null = null;
  /** History sequence: direction of back and forward, also across reloads. */
  private seq = new EntrySeq();
  private currentSeq: number | null = null;
  private prefetched = new Map<string, number>();
  private idleLoaded = false;
  private lastLanguage = "";
  /** Keeps the "in 9:41 Std." countdown of the exhausted banner current. */
  private minuteTimer = 0;
  /** The first run was considered once this session (it opens on its own at most once). */
  private firstRunChecked = false;

  /* ------------------------------------------------------------ lifecycle */

  override connectedCallback(): void {
    super.connectedCallback();
    this.resizeObserver = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? this.clientWidth;
      this.updateSize(width);
      this.fitHost();
    });
    this.resizeObserver.observe(this);
    this.addEventListener(MODAL_EVENT, this.onModal as EventListener);
    this.addEventListener(DOCK_EVENT, this.onDock as EventListener);
    this.addEventListener(DOCK_HEIGHT_EVENT, this.onDockHeight as EventListener);
    this.addEventListener(CHROME_EVENT, this.onChrome as EventListener);
    this.addEventListener(FOCUS_EVENT, this.onFocusMode as EventListener);
    this.addEventListener("af-navigate", this.onNavigateEvent as EventListener);
    this.addEventListener("af-delivery-details", this.onDeliveryDetails as EventListener);
    this.addEventListener("dragenter", this.onDragEnter);
    this.addEventListener("dragleave", this.onDragLeave);
    this.addEventListener("dragover", this.onDragOver);
    this.addEventListener("drop", this.onDrop);
    this.addEventListener(TOOLBAR_EVENT, this.onToolbar as EventListener);
    this.addEventListener("af-prefetch", this.onPrefetch as EventListener);
    window.addEventListener("keydown", this.onKey);
    window.visualViewport?.addEventListener("resize", this.onViewport);
    this.currentSeq = this.seq.seed(this.basePath);
    this.updateSize(this.clientWidth || 1280);
    this.fitHost();
    this.applyTheme();
    this.minuteTimer = window.setInterval(() => {
      if (this.store.budgetExhausted()) this.requestUpdate();
    }, 30_000);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.minuteTimer);
    this.resizeObserver?.disconnect();
    this.removeEventListener(MODAL_EVENT, this.onModal as EventListener);
    this.removeEventListener(DOCK_EVENT, this.onDock as EventListener);
    this.removeEventListener(DOCK_HEIGHT_EVENT, this.onDockHeight as EventListener);
    this.removeEventListener(CHROME_EVENT, this.onChrome as EventListener);
    this.removeEventListener(FOCUS_EVENT, this.onFocusMode as EventListener);
    this.removeEventListener("af-navigate", this.onNavigateEvent as EventListener);
    this.removeEventListener("af-delivery-details", this.onDeliveryDetails as EventListener);
    this.removeEventListener("dragenter", this.onDragEnter);
    this.removeEventListener("dragleave", this.onDragLeave);
    this.removeEventListener("dragover", this.onDragOver);
    this.removeEventListener("drop", this.onDrop);
    this.removeEventListener(TOOLBAR_EVENT, this.onToolbar as EventListener);
    this.removeEventListener("af-prefetch", this.onPrefetch as EventListener);
    window.removeEventListener("keydown", this.onKey);
    window.visualViewport?.removeEventListener("resize", this.onViewport);
    this.store.stop();
    this.offStore?.();
    this.offStore = null;
    this.started = false;
    this.startRun++;
    // children disconnect after the listeners are gone: their lowering never arrives, a re-attached panel would count on top
    this.hiddenNav = this.modals = this.focusMode = 0;
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has("route") && this.route) {
      const next = this.route.path || "/wall";
      if (!this.holdRoute(next)) this.path = next;
    }
    if (changed.has("hass")) void this.applyLocale();
    if (changed.has("narrow") || changed.has("hass") || changed.has("panel")) this.applyTheme();
    if (changed.has("hass")) {
      const mock = mockRequested(this.panel);
      this.store.setConnected(mock ? !(this.mockTransport?.connectionLost ?? false) : this.hass?.connected !== false);
    }
    if (!this.started && (this.hass || mockRequested(this.panel))) void this.startStore();
  }

  protected override updated(changed: PropertyValues): void {
    this.maybeOpenFirstRun();
    if (changed.has("path") || changed.has("size") || changed.has("route") || this.outlet !== this.shownOutlet) void this.syncView();
    this.idlePreload();
    this.sizeProvider.setValue(this.size);
    this.toggleAttribute("dark", this.isDark());
    this.setAttribute("size", this.size);
    // an assignment of the same value still counts as a change of `lang`: the browser restyles the whole panel
    const lang = currentLanguage();
    if (this.lang !== lang) this.lang = lang;
  }

  /** Right after setup the panel opens on the first run instead of the wall. */
  private maybeOpenFirstRun(): void {
    const s = this.store.state;
    if (this.firstRunChecked || s.status !== "ready") return;
    this.firstRunChecked = true;
    // only from the default landing, never instead of a deep link
    if (!["", "/", "/wall"].includes(this.path)) return;
    const facts = {
      status: s.status,
      isAdmin: s.isAdmin,
      frames: s.frames.length,
      rotations: s.rotations.length,
      deliveries: s.deliveries.length,
      places: s.places.length,
      named: s.frames.every((f) => hasOwnName(f.info)),
    };
    if (shouldAutoShow(facts, loadProgress())) this.navigate(sectionHref(this.basePath, "onboarding"));
  }

  /* ------------------------------------------------------------ store, locale, theme */

  private async startStore(): Promise<void> {
    this.started = true;
    const run = ++this.startRun;
    const { transport, mock } = await openTransport(() => this.hass ?? {}, mockRequested(this.panel));
    if (run !== this.startRun) return; // detached while the lab files loaded
    this.mockTransport = mock;
    if (mock?.connectionLost) this.store.setConnected(false);
    this.offStore = this.store.subscribe(() => this.requestUpdate());
    void this.store.start(transport);
  }

  private isDark(): boolean {
    if (this.hass?.themes?.darkMode !== undefined) return this.hass.themes.darkMode;
    const params = new URLSearchParams(globalThis.location?.search ?? "");
    if (params.get("dark") === "1") return true;
    if (params.get("dark") === "0") return false;
    return mockRequested(this.panel) !== null && globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches === true;
  }

  private applyTheme(): void {
    this.toggleAttribute("dark", this.isDark());
  }

  private async applyLocale(): Promise<void> {
    const params = new URLSearchParams(globalThis.location?.search ?? "");
    const code = this.hass?.locale?.language ?? this.hass?.language ?? params.get("lang") ?? globalThis.navigator?.language;
    const hour = this.hass?.locale?.time_format;
    if (this.lastLanguage && code !== this.lastLanguage && this.rootEl && !this.motion.reduced) {
      this.lastLanguage = code ?? "";
      await crossFade(this.rootEl, () => setLanguage(code, hour, this.hass?.locale));
      return;
    }
    this.lastLanguage = code ?? "";
    setLanguage(code, hour, this.hass?.locale);
  }

  /* ------------------------------------------------------------ size, layers, chrome */

  private updateSize(width: number): void {
    const next = sizeForWidth(width);
    if (next !== this.size) this.size = next;
  }

  private onModal = (e: CustomEvent<number>): void => {
    this.modals = Math.max(0, this.modals + e.detail);
  };
  private onDock = (e: CustomEvent<number>): void => {
    const set = (): void => this.style.setProperty("--af-dock-inset", `${e.detail}px`);
    if (this.outlet) this.outlet.makeRoom(set);
    else set();
  };
  /** The strip the wide dock covers at the bottom; each page's layer keeps it free (see the main styles). */
  private onDockHeight = (e: CustomEvent<number>): void => {
    this.style.setProperty("--af-dock-reserve", `${e.detail}px`);
  };
  private onChrome = (e: CustomEvent<boolean>): void => {
    this.hiddenNav = Math.max(0, this.hiddenNav + (e.detail ? 1 : -1));
  };
  private onFocusMode = (e: CustomEvent<boolean>): void => {
    this.focusMode = Math.max(0, this.focusMode + (e.detail ? 1 : -1));
  };
  private onToolbar = (e: CustomEvent<ToolbarSpec | null>): void => {
    e.stopPropagation();
    this.toolbarSpec = e.detail;
  };
  /** The narrow layout of a screen when the panel is narrow and a mobile layout exists. The image editor has one layout for every size. */
  private viewDef(route: ParsedRoute): ViewDef {
    const editor = isEditorRoute(route);
    return (this.size === "narrow" && !editor ? mobileView(route.section) : undefined) ?? VIEWS[route.section];
  }
  private onViewport = (): void => {
    const vv = window.visualViewport;
    this.keyboardOpen = !!vv && window.innerHeight - vv.height > 150;
  };

  /* ------------------------------------------------------------ routing */

  private get basePath(): string {
    return this.route?.prefix || DEFAULT_PREFIX;
  }

  /**
   * Navigate to an absolute path. Panel paths stay inside the panel, anything else goes to Home
   * Assistant. Each page scrolls in its own layer, so nothing scrolls here; choosing the page that
   * is already shown scrolls it to the top instead (re-select). `mode`: see NavMode (events.ts).
   */
  navigate(href: string, mode: NavMode = "push"): void {
    // a step back arrives a moment later: a second Escape must not step twice, a link waits for it
    if (this.stepping) {
      if (mode === "push") void this.stepping.then(() => this.navigate(href, mode));
      return;
    }
    // The view's route guard (the studio with unsaved changes) may hold the navigation for its question.
    const guard = this.leaveGuard(href);
    if (guard) {
      void guard.then((ok) => {
        if (ok) this.navigate(href, mode);
        // staying drops a Details request too, or a later tap on this page would reveal instead of scrolling up
        else this.revealDue = false;
      });
      return;
    }
    const prefix = this.basePath;
    const inPanel = href === prefix || href.startsWith(`${prefix}/`);
    // Only touch the browser history when this panel really lives under its URL (never in the standalone harness).
    const live = !!globalThis.location?.pathname.startsWith(prefix);
    if (inPanel) {
      const next = href.slice(prefix.length) || "/wall";
      // the same page with another query (a ticket's Details on this frame's log) is a new target
      if (sameRoute(parseRoute(next), this.parsed)) {
        if (!this.reveal()) this.outlet?.scrollActiveToTop(true);
        return;
      }
      const step = live && (mode === "back" || mode === "leave") ? stepBackTo(prefix, href) : null;
      if (step) {
        this.stepping = step.then((there) => {
          this.stepping = null;
          if (!there) this.navigate(href, "replace");
        });
        return;
      }
      this.path = next;
    }
    if (!inPanel || live) writeEntry(href, mode === "replace" || mode === "leave", this.seq.next());
  }

  /** A step back the browser has not finished yet. */
  private stepping: Promise<void> | null = null;

  /** The shown view's leave question for `href` (the studio with unsaved changes), or null when it may go. */
  private leaveGuard(href: string): Promise<boolean> | null {
    return (this.outlet?.activeView as { leaveGuard?: (href: string) => Promise<boolean> | null } | null)?.leaveGuard?.(href) ?? null;
  }

  /**
   * Browser back and Home Assistant hand over a new route after the address already changed. When the
   * shown view guards its page, the route is held before anything renders: the old address comes back
   * and the view's question decides; on yes the navigation the user wanted goes on. True when held.
   */
  private holdRoute(next: string): boolean {
    const loc = globalThis.location;
    const live = !!loc?.pathname.startsWith(this.basePath);
    const to = live && !next.includes("?") ? next + loc.search : next;
    if (!this.shownRoute || (live ? sameRoute(parseRoute(to), this.shownRoute) : parseRoute(to).path === this.shownRoute.path)) return false;
    const guard = this.leaveGuard(this.basePath + to);
    if (!guard) return false;
    const wanted = live ? loc.pathname + loc.search + loc.hash : this.basePath + to;
    if (live) {
      const q = new URLSearchParams(this.shownRoute.query).toString();
      writeEntry(`${this.basePath}${this.shownRoute.path}${q ? `?${q}` : ""}`, false, this.seq.next());
    }
    // the wanted address is the entry right before the studio's again: going on is a step back
    void guard.then((ok) => ok && this.navigate(wanted, "back"));
    return true;
  }

  /** A ticket's Details: the activity log of its frame with that job opened. */
  private onDeliveryDetails = (e: CustomEvent<{ id: string }>): void => {
    e.stopPropagation();
    const d = this.store.state.deliveries.find((x) => x.id === e.detail.id);
    if (!d) return;
    this.revealDue = true;
    this.navigate(`${sectionHref(this.basePath, "activity")}/${encodeURIComponent(d.device_id)}?delivery=${encodeURIComponent(d.id)}`);
  };

  /** A ticket's Details still waits for its page: a kept page whose address did not change hears nothing otherwise. */
  private revealDue = false;

  /** Tell the shown page to bring the asked job forward. True when there was a request and a page to take it. */
  private reveal(): boolean {
    const view = this.revealDue ? this.outlet?.activeView : null;
    this.revealDue = false;
    return !!view?.dispatchEvent(new CustomEvent("af-reveal"));
  }

  private onNavigateEvent = (e: CustomEvent<string> & Partial<NavigateEvent>): void => {
    e.stopPropagation();
    this.navigate(e.detail, e.mode);
  };

  /**
   * Home Assistant gives a custom panel no definite height (LIVE1, OWN1): bound the host to the
   * viewport below its own top edge, so main never grows with its content and every page scrolls
   * inside its layer to its last element. A parent with a definite height still wins (max-height).
   */
  private fitHost(): void {
    const top = Math.max(0, Math.round(this.getBoundingClientRect().top + (globalThis.scrollY ?? 0)));
    this.style.setProperty("--af-host-top", `${top}px`);
  }

  private get parsed(): ParsedRoute {
    // Home Assistant hands over the path without the query; under the panel URL the browser still has it.
    const loc = globalThis.location;
    const search = !this.path.includes("?") && loc?.pathname.startsWith(this.basePath) ? loc.search : "";
    return parseRoute(this.path + search);
  }

  private syncView(): void {
    const outlet = this.outlet;
    if (!outlet || this.store.state.status !== "ready") return;
    const route = this.parsed;
    if (route.section === "kit" && !(mockRequested(this.panel) || new URLSearchParams(location.search).has("kit"))) {
      this.navigate(sectionHref(this.basePath, "wall"));
      return;
    }
    const def = this.viewDef(route);
    const fresh = outlet !== this.shownOutlet;
    const toSeq = this.historySeq();
    const direction: NavDirection = fresh ? "none" : classify({ from: this.shownRoute, to: route, fromSeq: this.currentSeq, toSeq });
    if (toSeq !== null) this.currentSeq = toSeq;
    this.shownRoute = route;
    this.shownOutlet = outlet;
    // the page on screen, the wall and the two pre-rendered neighbours
    outlet.keepAlive = isLowEnd() ? 2 : 4;
    const from = fromOf(route);
    outlet.origin = from ? layerKey(parseRoute(from)) : "";
    const shown = outlet.show({ key: layerKey(route), def, route, basePath: this.basePath }, { direction, instant: fresh });
    if (route.query.delivery) void shown.then(() => this.reveal());
  }

  /** afSeq of the history entry the panel shows, when the panel lives under its URL. */
  private historySeq(): number | null {
    if (!globalThis.location?.pathname.startsWith(this.basePath)) return null;
    const seq = Number(globalThis.history?.state?.afSeq);
    return Number.isFinite(seq) && seq > 0 ? seq : null;
  }

  private onCommit = (e: CustomEvent<OutletCommit>): void => {
    this.committed = e.detail;
    this.toolbarSpec = e.detail.toolbar;
  };

  /**
   * A page change settled: pre-render its neighbours in idle time, from
   * the store's data only. A page whose data is not in the store yet would ask the server, so it waits
   * for a later change.
   */
  private onSettled = (): void => {
    const outlet = this.outlet;
    const route = this.shownRoute;
    if (!outlet || !route || this.store.state.status !== "ready") return;
    // a page the outlet still holds (a detail's list) is ready whatever the store holds now
    const entries = neighbours(route)
      .map((id) => parseRoute(`/${id}`))
      .filter((next) => localReady(this.store, next.section) || outlet.holds(layerKey(next)))
      .map((next) => ({ key: layerKey(next), def: this.viewDef(next), route: next, basePath: this.basePath }));
    whenIdle(() => void outlet.prerender(entries));
  };

  private onOutletToolbar = (e: CustomEvent<ToolbarSpec | null>): void => {
    this.toolbarSpec = e.detail;
  };

  /* Intent prefetch: load the chunk the pointer or focus is heading for. */
  private onPrefetch = (e: CustomEvent<string>): void => {
    const href = e.detail;
    const prefix = this.basePath;
    if (!href?.startsWith(prefix)) return;
    const now = Date.now();
    if ((this.prefetched.get(href) ?? 0) > now - 10_000) return;
    this.prefetched.set(href, now);
    const route = parseRoute(href.slice(prefix.length));
    void this.viewDef(route)
      .load()
      .catch(() => undefined);
  };

  /** After the first ready frame, idle time loads every section chunk, one per idle slot. */
  private idlePreload(): void {
    if (this.idleLoaded || this.store.state.status !== "ready") return;
    this.idleLoaded = true;
    const queue = [...SECTIONS.map((s) => s.id), "settings" as const].map((id) => this.viewDef(parseRoute(`/${id}`)));
    const next = (): void => {
      const def = queue.shift();
      if (!def) return;
      void def
        .load()
        .catch(() => undefined)
        .finally(() => whenIdle(next));
    };
    whenIdle(next);
  }

  /* ------------------------------------------------------------ keyboard, upload */

  private onKey = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const path = e.composedPath();
    const typing = path.some((n) => n instanceof HTMLElement && (n.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(n.tagName)));
    if (typing || this.size === "narrow") return;
    if (e.key === "Escape") return; // owned by the top layer itself
    const digit = Number(e.key);
    if (digit >= 1 && digit <= SECTIONS.length) {
      const id = SECTIONS[digit - 1]?.id;
      // a held key repeats: at most one page change per frame, the last one wins
      if (id) this.queueKeyNav(sectionHref(this.basePath, id));
      return;
    }
    switch (e.key) {
      case "u":
        this.startUpload();
        break;
      case "?":
        // the overview says "Schließen mit Esc oder ?": the same key closes it again
        this.shortcutsOpen = !this.shortcutsOpen;
        break;
      case "/":
      case "e":
      case "f":
        e.preventDefault();
        this.outlet?.activeView?.dispatchEvent(new CustomEvent("af-shortcut", { detail: e.key }));
        break;
      default:
        break;
    }
  };

  private keyNav = "";
  private queueKeyNav(href: string): void {
    const first = !this.keyNav;
    this.keyNav = href;
    if (!first) return;
    requestAnimationFrame(() => {
      const target = this.keyNav;
      this.keyNav = "";
      if (target) this.navigate(target);
    });
  }

  /** The one upload action: the library runs its own queue (tiles with progress, into the open album), every other view uploads through the shell. */
  private startUpload(): void {
    if (!this.store.state.isAdmin) return; // adding pictures is admin only
    const view = this.outlet?.activeView;
    if (this.parsed.section === "library" && view?.localName === "af-view-library") view.dispatchEvent(new CustomEvent("af-upload"));
    else this.fileInput?.click();
  }

  /* ------------------------------------------------------------ drop files anywhere */

  private dropTarget(e: DragEvent): boolean {
    return this.store.state.status === "ready" && this.store.state.isAdmin && this.parsed.section !== "library" && [...(e.dataTransfer?.types ?? [])].includes("Files");
  }
  private onDragEnter = (e: DragEvent): void => {
    if (!this.dropTarget(e)) return;
    this.dragDepth += 1;
    this.dropping = true;
  };
  private onDragLeave = (): void => {
    if (!this.dropping) return;
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (this.dragDepth === 0) this.dropping = false;
  };
  private onDragOver = (e: DragEvent): void => {
    if (!this.dropping) return;
    this.claimed = e.defaultPrevented; // a zone of the page takes these files itself (tray, wall photo): no panel card over it
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  };
  private onDrop = (e: DragEvent): void => {
    if (!this.dropping) return;
    const taken = e.defaultPrevented; // by such a zone (the frame picker ends the drag with a bare event); a drop without a file is still said here, no zone says it
    e.preventDefault();
    [this.dragDepth, this.dropping] = [0, false];
    if (e.dataTransfer) void droppedFiles(e.dataTransfer).then((files) => (!files.length ? void this.store.toast(t("toast.folderEmpty")) : taken ? undefined : this.uploadFiles(files)));
  };

  private uploadFiles(files: File[]): Promise<void> {
    const route = this.parsed;
    return uploadFiles(this.store, files, route.section === "library" ? route.params[0] : undefined);
  }

  /* ------------------------------------------------------------ render */

  private renderBanner(): TemplateResult {
    return shellBanner(this.store, this.size, sectionHref(this.basePath, "settings"), (href) => this.navigate(href));
  }

  private loggedFailure: string | null = null;
  /** The technical message of a failed boot goes to the log, once per failure, never into the copy. */
  private logBootFailure(message: string | null): void {
    if (this.loggedFailure === message) return;
    this.loggedFailure = message;
    if (message) console.warn(`[artframe-studio] bootstrap failed: ${message}`);
  }

  private renderContent(route: ParsedRoute): TemplateResult {
    const state = this.store.state;
    const def = this.viewDef(route);
    if (state.status === "booting" || state.status === "starting") {
      // The frames are being asked (or the integration still starts after a restart, the store asks again by
      // itself): words and one thin line, inside the gate (300 ms, then at least 400 ms).
      // shortcut: the gate unmounts the moment bootstrap data arrives, so its 400 ms minimum does not hold here; keep it mounted around the view if a boot flicker shows.
      const words = t(state.status === "starting" ? "load.starting" : "load.frames");
      return html`<div class="boot">
        <div class="column fill centre">
          <af-skeleton-gate loading><af-progress-line slot="skeleton" class="loading" text=${words}></af-progress-line></af-skeleton-gate>
        </div>
      </div>`;
    }
    if (state.status === "failed") {
      this.logBootFailure(state.error);
      // the frames of an earlier bootstrap keep showing their last image: that is what the copy promises
      const shown = state.frames.filter((f) => f.current_url);
      return html`<div class="boot">
        <div class="column fill">
          <af-empty headline=${t("shell.failed.title")} text=${t("shell.failed.text")}>
            ${
              shown.length
                ? html`<div slot="object" class="objects">
                    ${shown.map((f) => {
                      const look = frameLook(f.info);
                      return html`<af-frame
                        shadow
                        orientation=${look.orientation}
                        gen=${look.gen}
                        size=${look.size}
                        color=${look.color}
                        src=${f.current_url ?? ""}
                        avg-color=${f.avg_color ?? ""}
                        alt=${f.current_title ?? ""}
                        .mat=${f.info.mat_percent}
                      ></af-frame>`;
                    })}
                  </div>`
                : nothing
            }
            <af-button variant="primary" icon="rotate" @click=${() => void this.store.retry()}>${t("action.retry")}</af-button>
            ${this.hass?.user?.is_admin ? html`<af-button variant="quiet" @click=${() => this.navigate("/config/logs")}>${t("shell.failed.logs")}</af-button>` : nothing}
            <af-help slot="help" text topic="help.diagnostics"></af-help>
          </af-empty>
        </div>
      </div>`;
    }
    if (state.status === "not-set-up") {
      const admin = this.hass?.user?.is_admin !== false;
      return html`<div class="boot">
        <div class="column fill">
          <af-empty headline=${t("shell.notSetUp.title")} text=${t(admin ? "shell.notSetUp.text" : "shell.notSetUp.nonAdmin.text")}>
            ${
              admin
                ? html`<af-button variant="primary" icon="plus" @click=${() => this.navigate("/config/integrations/dashboard/add?domain=artframe_studio")}>${t("shell.notSetUp.add")}</af-button
                    ><af-help slot="help" text topic="help.setup.install"></af-help>`
                : html`<af-help slot="help" text topic="help.roles"></af-help>`
            }
          </af-empty>
        </div>
      </div>`;
    }
    return html`<af-router-outlet
      ?locked=${this.modals > 0}
      ?narrow=${this.size === "narrow"}
      @af-outlet-commit=${this.onCommit}
      @af-outlet-settled=${this.onSettled}
      @af-outlet-toolbar=${this.onOutletToolbar}
    ></af-router-outlet>`;
  }

  override render(): TemplateResult {
    const route = this.parsed;
    // the title names the page on screen: it switches with the page at commit, never earlier
    const shownDef = this.committed?.def ?? this.viewDef(route);
    const narrow = this.size === "narrow";
    // the current nav item follows the requested route at once (input feedback within a frame)
    const sectionId = navCurrent(route);
    // a focus count left by a kept-alive editor layer never hides the chrome of another page
    const focus = this.focusMode > 0 && isEditorRoute(route);
    const hideNav = this.modals > 0 || this.hiddenNav > 0 || this.keyboardOpen || focus;
    const hasDock = this.store.dockDeliveries().length > 0;
    // Toasts clear the bottom navigation, the narrow dock bar, the strip the wide dock covers and a view's bottom bar (--af-selbar-lift).
    const toastBottom = narrow
      ? `calc(${hideNav ? "var(--af-space-2)" : "var(--af-bottom-nav-h) + var(--af-space-2)"} + var(--af-safe-bottom)${hasDock ? " + var(--af-dock-bar-narrow-h)" : ""} + var(--af-selbar-lift, 0px))`
      : "calc(max(var(--af-space-6), var(--af-dock-reserve, 0px)) + var(--af-selbar-lift, 0px))";
    const items = SECTIONS.map((s) => ({ id: s.id, icon: s.icon, label: t(s.labelKey), href: sectionHref(this.basePath, s.id) }));
    return html`<div class="root">
        <a
          class="skip"
          href="#main"
          @click=${(e: Event) => {
            e.preventDefault();
            (this.outlet?.activeScroller ?? this.mainEl)?.focus();
          }}
          >${t("nav.main")}</a
        >
        ${
          focus
            ? nothing
            : html`<af-toolbar
                size=${this.size}
                base-path=${this.basePath}
                current=${route.section}
                .pageTitle=${this.toolbarSpec?.title ?? t(shownDef.titleKey)}
                ?ha-menu=${this.narrow}
                .canUpload=${this.store.state.status === "ready" && this.store.state.isAdmin}
                .uploadLabel=${this.toolbarSpec?.uploadLabel ?? ""}
                .budget=${this.store.state.status === "ready" ? this.store.usageFraction() : 0}
                @af-upload=${() => this.startUpload()}
                >${
                  narrow
                    ? this.toolbarSpec?.actions.map((a) =>
                        a.icon
                          ? html`<af-icon-button
                              slot="actions"
                              icon=${a.icon}
                              label=${a.label}
                              ?toggle=${a.pressed !== undefined}
                              ?pressed=${a.pressed}
                              ?disabled=${a.disabled}
                              @click=${a.onSelect}
                            ></af-icon-button>`
                          : html`<af-button slot="actions" variant="quiet" ?disabled=${a.disabled} @click=${a.onSelect}>${a.label}</af-button>`,
                      )
                    : nothing
                }</af-toolbar
              >`
        }
        ${this.renderBanner()}
        <af-theme-hint .hass=${this.hass} ?mock=${mockRequested(this.panel) !== null} ?suppressed=${focus || !hintAllowedOn(route, this.hiddenNav > 0)} size=${this.size}></af-theme-hint>
        <main id="main" tabindex="-1">${this.renderContent(route)}</main>
        <div class="sr-only" aria-live="polite">${this.committed ? t(this.committed.def.titleKey) : ""}</div>
        ${(focus && narrow) || route.section === "kit" ? nothing : html`<af-dock></af-dock>`}
        ${narrow ? html`<af-bottom-nav .items=${items} current=${sectionId} label=${t("nav.main")} ?hidden=${hideNav}></af-bottom-nav>` : nothing}
      </div>
      ${
        this.dropping && !this.claimed
          ? html`<div class="drop" aria-hidden="true">
              <div class="drop-card"><af-icon name="upload" size="28"></af-icon><strong>${t("shell.drop.title")}</strong><span>${t("shell.drop.hint")}</span></div>
            </div>`
          : nothing
      }
      <af-toast-host style="--af-toast-bottom:${toastBottom}"></af-toast-host>
      <af-dialog-shortcuts
        section=${route.section}
        .isAdmin=${this.store.state.isAdmin}
        .hasSearch=${pageHasSearch(this.outlet?.activeView)}
        .hasPlaces=${this.store.state.places.length > 0}
        ?open=${this.shortcutsOpen}
        @af-close=${() => (this.shortcutsOpen = false)}
      ></af-dialog-shortcuts>
      <input
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        hidden
        @change=${(e: Event) => {
          const input = e.target as HTMLInputElement;
          void this.uploadFiles([...(input.files ?? [])]);
          input.value = "";
        }}
      />`;
  }
}

void unsafeCSS;

/** Run `fn` when the browser is idle (at the latest after 3 s). */
function whenIdle(fn: () => void): void {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(fn, { timeout: 3000 });
  else setTimeout(fn, 1500);
}

/**
 * The store holds what the page `id` shows (a pre-render must not ask the server): the frames tray
 * and the library need the loaded library (the library also the trash for an admin), the other
 * pages render from the bootstrap snapshot.
 */
export function localReady(store: Store, id: RouteId): boolean {
  const loaded = (view: "all" | "trash"): boolean => {
    const cache = store.library({ view });
    return !!cache && !cache.loading && !cache.error;
  };
  if (id === "frames") return loaded("all");
  if (id === "library") return loaded("all") && (!store.state.isAdmin || loaded("trash"));
  return id !== "onboarding" && id !== "kit";
}

declare global {
  interface HTMLElementTagNameMap {
    "artframe-studio-panel": ArtframeStudioPanel;
  }
}
