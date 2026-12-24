import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { repeat } from "lit/directives/repeat.js";
import type { FrameEntry, Place, Placement } from "../../api/contract";
import { orientationFor } from "../../data/delivery";
import { SizeController } from "../../data/layout";
import { StoreController, errorReason, renameIsNoop } from "../../data/store";
import { ActivityController } from "../../data/activity";
import { layerOf, shellQuery } from "../nav-ready";
import { currentLanguage, t } from "../../i18n";
import type { ParsedRoute } from "../../nav";
import { withFrom } from "../../return-path";
import { AfElement, baseStyles, emit } from "../../styles/base";
import { animate, DUR, EASE, play, prefersReducedMotion } from "../../styles/motion";
import type { MenuItem } from "../../components/af-menu";
import "../../components/af-button";
import "../../components/af-tool-group";
import "../../components/af-empty";
import "../../components/af-filter-register";
import "../../components/af-fields";
import { deepActiveElement, focusButton } from "../../styles/focus";
import "../../components/af-help";
import { shapeOf } from "../../data/frame-specs";
import "../../components/af-frame";
import "../../components/af-frame-label";
import "../../components/af-icon-button";
import "../../components/af-list-item";
import "../../components/af-notice";
import "../../components/af-menu";
import "../../components/af-sheet";
import "../../components/af-thumb";
import "./strings";
import { wallViewStyles } from "./wall-view-styles";
import { wallViewStylesRows } from "./wall-view-styles-rows";
import "./wall-first";
import "./wall-panels";
import "./wall-photos";
import type { AfWallPhotos } from "./wall-photos";
import "./wall-picker";
import "./wall-present";
import "./wall-stage";
import "./wall-tabs";
import "../mobile/m-actions";
import type { ActionItem } from "../mobile/m-actions";
import { TOOLBAR_EVENT, toolbarSignature, type ToolbarSpec } from "../mobile/chrome";
import { dragOffset, stepIndex, swipeDirection } from "../mobile/logic";
import {
  atWallScale,
  clampPlacement,
  DEFAULT_SHAPE,
  fitsWall,
  freeSlot,
  inSlot,
  nextMounting,
  rectOf,
  turnPlacement,
  WALL_OBJECTS,
  wallMm,
  wallScale,
  type Rect,
  type Shape,
  type WallObject,
} from "./geometry";
import { keepFocus, sheetGone, shownTab } from "./wall-focus";
import { orderArrow, orderList } from "./wall-order";
import { SCALE_MAX_M, SCALE_MIN_M, scaleControl } from "./wall-scale";
import { areaButtons } from "./wall-area-choices";
import { History, WallTurns, type WallSnapshot } from "./history";
import { preloadPlaces } from "./preload";
import { WallLift } from "./wall-lift";
import { placeActions, placeMenu } from "./wall-place-menu";
import { cardFrame, cardRowHeight } from "./wall-card-frame";
import { rowHead } from "./wall-row-head";
import { saveFailedHint, saveStatus } from "./wall-save-status";
import { slidePlace, type SlideHost, type SlideMotion } from "./wall-slide";
import { rebaseDraft, samePlacements, type DraftBase } from "./wall-rebase";
import type { WallAction as StageAction } from "./wall-stage";
import { deleteText } from "./delete-text";
import { addableFrames, isOverview, nameTaken, movedIds, PLACE_NAME_MAX, PLAIN_BACKGROUND, resolvePlaceId, sortedPlaces } from "./model";
import type { AfWallPicker, WallDrag } from "./wall-picker";
import { dropTargetStyles, pictureRectOf, type DropHit, type Rect as ScreenRect } from "../../components/af-drag-ghost";
import type { AfWallStage, WallAction, WallChange } from "./wall-stage";

/** The shell listens for this to hide the bottom navigation (imported from app-shell it would form a cycle). */
const CHROME_EVENT = "af-chrome-hide";
const SAVE_DELAY_MS = 600;
const COALESCE_MS = 800;

type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * The wall: places as tabs, the wall photo with the real frames on it, a tray
 * to send images, and the same canvas as a designer in edit mode. One element serves wide, medium
 * and narrow; narrow swaps the tray for a frame row and an image picker sheet.
 */
@customElement("af-view-wall")
export class AfViewWall extends AfElement {
  static override styles = [baseStyles, dropTargetStyles, wallViewStyles, wallViewStylesRows];

  @property({ attribute: false }) route!: ParsedRoute;
  @property() basePath = "";

  @state() private shownPlace = "";
  @state() private selectedId = "";
  @state() private editing = false;
  @state() private draft: Placement[] = [];
  /** The wall's width while it is edited (millimetres per photo width): set by the scale control or a resize. */
  @state() private draftMm: number | null = null;
  /** The scale control of a shipped photo is open for a correction. */
  @state() private scaleOpen = false;
  @state() private save: SaveState = "idle";
  /** Why the last save failed; the toolbar's status carries it as its title. */
  private saveReason = "";
  @state() private canUndo = false;
  @state() private canRedo = false;
  @state() private backgroundOpen = false;
  @state() private photoUploading = false;
  /** The wall photo that did not load, so the notice above the stage says so. */
  @state() private photoFailed = "";
  @state() private newPlaceOpen = false;
  @state() private renameOpen = false;
  @state() private orderOpen = false;
  @state() private pickerOpen = false;
  /** The narrow picker owns its sheet: once opened it stays mounted, so the sheet can animate closed. */
  private pickerMounted = false;
  @state() private presenting = false;
  @state() private dropTarget = "";
  /** A tray picture is in the air (the stage hides its hover labels meanwhile). */
  @state() private carrying = false;
  /**
   * Narrow: a picture carried out of the picker sheet onto the wall. The sheet (and the frame's sheet under it)
   * steps aside for it and stays aside through the landing until the send closes both; a cancel or a failed send
   * brings them back.
   */
  @state() private sheetAside = false;
  @state() private nameDraft = "";
  /** The wall the rename dialog was opened for: it keeps acting on that one when the shown wall changes. */
  @state() private dialogPlace = "";
  @state() private backgroundDraft = "";
  @state() private busy = false;
  /** Narrow: the place actions and the options of one frame open as bottom sheets. */
  @state() private moreOpen = false;
  @state() private frameMenuFor = "";
  /** Height the collapsed dock bar covers at the bottom right; the stage keeps clear of it. */
  @state() private dockReserve = { h: 0 };
  /** Narrow edit mode: width over height of the box the stage fills. */
  @state() private editAspect = 0;

  @query("af-wall-stage") private stageEl?: AfWallStage;
  @query("af-wall-picker.tray") private pickerEl?: AfWallPicker;
  /** The statement bar that stands in the tray's place on a wall without frames. */
  @query(".place-empty") private placeBar?: HTMLElement;
  @query(".swap") private swapEl?: HTMLElement;
  @query(".add-trigger") private addTrigger?: HTMLElement;
  @query("af-wall-photos.place-photos") private photosEl?: AfWallPhotos;

  private readonly store = new StoreController(this);
  private readonly size = new SizeController(this, { shortIsNarrow: true });
  private readonly history = new History<WallSnapshot>(50);
  private readonly turns = new WallTurns();
  private committed: Placement[] = [];
  private saveTimer = 0;
  private dirty = false;
  /** What the open draft last shared with the server (see wall-rebase). */
  private base: DraftBase = { placements: [], backgroundId: "", mm: null };
  /** A save is on its way: the store holds its optimistic place, which is no change from elsewhere. */
  private saving = false;
  /** The place of the store the draft was last compared with. */
  private seen?: Place;
  /** A wall the user could not leave because its edits did not save: the route asks for it until it is back. */
  private refused = "";
  private saveChain: Promise<boolean> = Promise.resolve(true);
  private lastCoalesce = { key: "", at: 0 };
  private mainObserver?: ResizeObserver;
  private skipFade = false;
  private swipe?: { x: number; y: number; dx: number; v: number; lastX: number; lastT: number; active: boolean };
  private dockObserver?: ResizeObserver;
  /** Watches the tray (or the statement bar in its place): its height moves the dock's lift whenever it changes. */
  private trayObserver?: ResizeObserver;
  private observedTray: Element | null = null;
  private readonly lift = new WallLift(this);
  private toolbarSent = "";
  private suppressClick = false;
  private fullscreenEntered = false;
  /** The focus to hand on once the new wall stands, noted before its dialog opened. */
  private newWallFocus?: ReturnType<typeof keepFocus>;
  /** Hands the focus back to where the presentation was started from. */
  private leftPresent?: () => Promise<void>;

  /* ---------------------------------------------------------------- lifecycle */

  /**
   * Kept alive by the router outlet: undo keys and fullscreen belong to the
   * wall only while it is on screen; leaving ends edit mode (saved) and the presentation.
   */
  private readonly activity = new ActivityController(this, {
    activate: () => {
      window.addEventListener("keydown", this.onKey);
      document.addEventListener("fullscreenchange", this.onFullscreen);
      this.syncDockLift();
      // edits that did not save kept the wall in edit mode while the page was away
      if (this.editing) emit(this, CHROME_EVENT, true);
    },
    deactivate: () => {
      window.removeEventListener("keydown", this.onKey);
      document.removeEventListener("fullscreenchange", this.onFullscreen);
      if (this.editing) {
        void this.exitEdit().then((left) => {
          if (left) return;
          this.reportSaveFailure();
          emit(this, CHROME_EVENT, false);
        });
      }
      if (this.presenting) void this.exitPresent();
      this.selectedId = "";
      // the tray's search belongs to this visit: back on the wall it starts closed
      this.pickerEl?.closeSearch();
      // the lifted dock and toasts belong to the page on screen
      this.lift.release();
    },
  });

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("af-shortcut", this.onShortcut as EventListener);
    // the wall fills its layer (the scroller); measured from the layer, never from its own size
    const scroller = layerOf(this);
    if (scroller) {
      this.mainObserver = new ResizeObserver(() => this.fit(scroller));
      this.mainObserver.observe(scroller);
      this.fit(scroller);
    }
    const dock = shellQuery(this, "af-dock");
    if (dock) {
      this.dockObserver = new ResizeObserver(() => this.measureDock());
      this.dockObserver.observe(dock);
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener("af-shortcut", this.onShortcut as EventListener);
    this.mainObserver?.disconnect();
    this.dockObserver?.disconnect();
    this.trayObserver?.disconnect();
    this.observedTray = null;
    this.lift.release();
    window.clearTimeout(this.saveTimer);
    if (this.editing) {
      void this.flush().then((saved) => saved || this.reportSaveFailure());
      emit(this, CHROME_EVENT, false);
    }
    if (document.fullscreenElement && this.fullscreenEntered) void document.exitFullscreen().catch(() => undefined);
  }

  /**
   * On wide and medium the wall fills the shell's main area above the space it keeps for the dock
   * bar (its padding); on narrow it flows and scrolls. Uses the content box, so the wall's own
   * height never feeds back into the size it reads.
   */
  private fit(main: Element): void {
    const css = getComputedStyle(main);
    const top = Number.parseFloat(css.paddingTop) || 0;
    if (this.size.value === "narrow") {
      // narrow flows and scrolls; it fills at least the screen so the edit bar sits at the bottom
      this.style.height = "";
      const offset = this.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
      const inner = main.clientHeight - offset - (Number.parseFloat(css.paddingBottom) || 0);
      this.style.setProperty("--_fill", `${Math.max(0, Math.floor(inner))}px`);
      const area = this.editing ? this.renderRoot.querySelector<HTMLElement>(".stage-area") : null;
      const aspect = area && area.clientHeight > 0 ? Math.round((area.clientWidth / area.clientHeight) * 1000) / 1000 : 0;
      if (aspect !== this.editAspect) this.editAspect = aspect;
      return;
    }
    // the dock's bottom padding is cancelled by the host's negative margin (styles), so it is not subtracted
    this.style.removeProperty("--_fill");
    this.style.height = `${Math.max(0, Math.floor(main.clientHeight - top))}px`;
  }

  /**
   * Wide and medium: how tall the collapsed dock bar is with its 24 px inset and a 16 px gap, the
   * room the stage keeps free below itself (view mode: the bar floats 16 px above the tray, so the
   * stage ends 24 px above the bar). Measured from the bar itself, not from its popover or its
   * lifted position, so opening or lifting the dock never moves the wall.
   */
  private measureDock(): void {
    const dock = shellQuery(this, "af-dock");
    const bar = dock?.shadowRoot?.querySelector<HTMLElement>(".summary");
    let h = 0;
    if (bar && !this.narrow) {
      const r = bar.getBoundingClientRect();
      if (r.width > 0) h = Math.ceil(r.height) + 24 + 16;
    }
    if (h !== this.dockReserve.h) this.dockReserve = { h };
  }

  /**
   * Wide and medium: the dock floats above the tray instead of sharing its row (WALL-1, WALL-2), so
   * the tray keeps its full width for the strip and the send reason. Folded tray (edit mode), the
   * presentation, narrow and an inactive page put the dock back at the bottom.
   */
  private syncDockLift(): void {
    const tray = !this.narrow && !this.editing && !this.presenting && this.activity.interactive ? (this.pickerEl ?? this.placeBar) : null;
    this.watchTray(this.pickerEl ?? this.placeBar ?? null);
    const h = tray?.offsetHeight ?? 0;
    // the dock sits 24 px above the bottom edge: lift it so it floats 16 px above the tray's top
    this.lift.dockAbove(h > 0 ? `${h - 24 + 16}px` : "");
    // the phone edit bar sticks to the bottom of the page and the tray fills the bottom of the wide wall: a toast stands above
    // them (and so above the dock that floats over the tray), never over their buttons
    const bar = this.activity.interactive ? this.renderRoot.querySelector<HTMLElement>(".edit-bar") : null;
    this.lift.toastsAbove(bar ? `calc(${bar.offsetHeight}px - var(--af-safe-bottom))` : h > 0 ? `${h}px` : "");
  }

  /**
   * The tray renders its own contents after this view did, and its height changes with them (library loaded,
   * place switched): measuring only on this view's updates left the dock over the send button. Re-measure on
   * every resize of the tray itself.
   */
  private watchTray(el: Element | null): void {
    if (el === this.observedTray) return;
    this.observedTray = el;
    this.trayObserver ??= new ResizeObserver(() => this.syncDockLift());
    this.trayObserver.disconnect();
    if (el) this.trayObserver.observe(el);
  }

  /**
   * A page that leaves (outgoing) or is kept hidden skips an update that changes nothing of its own:
   * the phase change itself and store ticks. Rendering then would only fit the wall and measure the
   * place rule inside the click's long task; the next phase change renders the current state.
   */
  protected override shouldUpdate(changed: PropertyValues<this>): boolean {
    const phase = this.activity.phase;
    return changed.size > 0 || (phase !== "outgoing" && phase !== "hidden");
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    // a sheet that opens again (the picker, or a frame's sheet for a new choice) comes up in place, not aside
    // where the last drag out of it left it
    const reopened = (changed.has("pickerOpen" as keyof AfViewWall) && this.pickerOpen) || (changed.has("selectedId" as keyof AfViewWall) && !!this.selectedId);
    if (reopened && !this.carrying) this.sheetAside = false;
    const wanted = resolvePlaceId(this.store.value.state.places, this.route?.params[0]);
    if (!this.shownPlace) this.shownPlace = wanted;
    this.setAttribute("size", this.size.value);
    if (this.pickerOpen) this.pickerMounted = true;
    // a wall deleted in another browser: what was open for it closes, with a note, never moving on to the next wall
    const gone = !!this.shownPlace && !this.place && !this.busy && (this.editing || this.backgroundOpen || this.moreOpen || this.pickerOpen || !!this.frameMenuFor || !!this.selectedId);
    if (gone || (this.renameOpen && !this.dialogTarget)) this.store.value.toast(t("wall.deletedElsewhere"));
    if (gone) this.leaveGoneWall();
    if (!this.dialogTarget) this.renameOpen = false;
    if (!this.places.length) this.orderOpen = false;
    this.rebase();
  }

  private leaveGoneWall(): void {
    const handOn = keepFocus(this);
    this.backgroundOpen = this.moreOpen = this.pickerOpen = false;
    this.frameMenuFor = this.selectedId = "";
    if (!this.editing) return;
    // the edits have nowhere to go
    window.clearTimeout(this.saveTimer);
    this.editing = this.dirty = false;
    emit(this, CHROME_EVENT, false);
    if (this.activity.interactive) void handOn(() => shownTab(this.renderRoot));
  }

  protected override updated(): void {
    const scroller = layerOf(this);
    if (scroller && this.activity.renders) this.fit(scroller);
    this.measureDock();
    this.syncDockLift();
    this.sendToolbar();
    const wanted = resolvePlaceId(this.store.value.state.places, this.route?.params[0]);
    if (wanted === this.shownPlace) this.refused = "";
    else void this.showPlace(wanted);
    if (this.narrow && this.activity.renders) this.preloadBackgrounds();
  }

  /** Narrow: decode the neighbours' backgrounds now and the rest on idle, so a switch never waits. */
  private preloadBackgrounds(): void {
    const store = this.store.value;
    const places = this.places;
    const urls = places.map((p) => store.background(p.background_id)?.url ?? "");
    preloadPlaces(
      urls,
      Math.max(
        0,
        places.findIndex((p) => p.id === this.shownPlace),
      ),
    );
  }

  /** Switch the place on stage: cross-fade on wide and medium, the stage strip slides on narrow. */
  private async showPlace(id: string): Promise<void> {
    if (this.shownPlace === id || this.switching || id === this.refused) return;
    this.switching = true;
    try {
      if (this.editing && !(await this.flush())) {
        // edits that did not save stay on their wall, with the reason
        this.refused = id;
        this.reportSaveFailure();
        this.goToPlace(this.shownPlace);
        return;
      }
      await this.switchPlace(id);
    } finally {
      this.switching = false;
    }
    // a tab clicked during the switch: the updates that came meanwhile saw `switching` and left it alone
    this.requestUpdate();
  }

  private switching = false;

  private async switchPlace(id: string): Promise<void> {
    const swap = (): void => {
      this.shownPlace = id;
      this.selectedId = "";
      this.pickerEl?.closeSearch();
      if (this.editing) this.beginDraft(id);
    };
    const el = this.swapEl;
    const slide = this.pendingSlide;
    this.pendingSlide = null;
    if (el && this.narrow && !this.skipFade && !this.editing && !prefersReducedMotion()) {
      const from = this.places.findIndex((p) => p.id === this.shownPlace);
      const to = this.places.findIndex((p) => p.id === id);
      await this.slidePlace(el, swap, slide ? { ...slide, swiped: true } : { dir: to < from ? -1 : 1, dx: 0, swiped: false });
      return;
    }
    if (!el || this.skipFade || this.narrow) {
      this.skipFade = false;
      el?.style.removeProperty("transform");
      swap();
      return;
    }
    // Overlapping cross-fade: the old place stays on screen as a still stage
    // on top, the new place renders and decodes underneath, then the old one fades away. Each stage
    // shows exactly one place, so a photo never carries another place's frames, and no frame shows
    // an empty ground.
    this.ghost = this.ghostOf();
    await this.updateComplete;
    const ghostEl = this.renderRoot.querySelector<HTMLElement & { updateComplete?: Promise<unknown> }>("af-wall-stage.ghost");
    await ghostEl?.updateComplete;
    swap();
    await this.updateComplete;
    const stage = this.stageEl as (HTMLElement & { updateComplete?: Promise<unknown> }) | undefined;
    await stage?.updateComplete;
    const img = stage?.shadowRoot?.querySelector<HTMLImageElement>(".bg.current img, .bg img");
    await Promise.race([img?.decode?.().catch(() => undefined), new Promise((ok) => setTimeout(ok, DUR.hold))]);
    const fade = ghostEl ? play(ghostEl, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.nav, easing: EASE.out, fill: "forwards" }) : null;
    await fade?.finished.catch(() => undefined);
    this.ghost = null;
  }

  /** A released swipe hands its direction and offset to the slide (narrow). */
  private pendingSlide: { dir: 1 | -1; dx: number } | null = null;

  /** Narrow place switch (WALL-4): see wall-slide. */
  private slidePlace(el: HTMLElement, swap: () => void, motion: SlideMotion): Promise<void> {
    const host: SlideHost = {
      root: this.renderRoot,
      settled: () => this.updateComplete,
      stage: this.stageEl as SlideHost["stage"],
      hold: () => (this.heldRow = this.placeFrames()),
      release: () => (this.heldRow = null),
      ghost: (on) => (this.ghost = on ? this.ghostOf() : null),
    };
    return slidePlace(host, el, swap, motion);
  }

  /** The place on stage as a still stage that stays while the next one comes in. */
  private ghostOf(): NonNullable<AfViewWall["ghost"]> {
    const bg = this.background();
    return { placements: this.placements, slots: bg.slots, areas: bg.areas, url: bg.url, name: this.place?.name ?? "", wallMm: this.stageWallMm() };
  }

  /** Narrow: the frames the list under the stage still shows while a place switch fades it out. */
  @state() private heldRow: FrameEntry[] | null = null;

  /** The place that is fading out during a place switch (desktop and medium). */
  @state() private ghost: { placements: Placement[]; slots: { x: number; y: number; width: number }[]; areas: readonly Rect[]; url: string; name: string; wallMm: number | null } | null = null;

  /** The wall width the live stage draws at: the place's one scale, none while it is edited (the draft carries it). */
  private stageWallMm(): number | null {
    return this.editing ? null : this.placeMm();
  }

  /** The shown place's one scale: its photo's width, or the one the user set. */
  private placeMm(): number | null {
    const place = this.place;
    return place ? wallScale(place, this.store.value.background(place.background_id)) : null;
  }

  /** The scale the wall is drawn at now: the draft's while editing. */
  private currentMm(): number | null {
    return this.editing ? (this.draftMm ?? wallMm(this.draft, this.shapeById)) : this.placeMm();
  }

  /* ---------------------------------------------------------------- data */

  private get places(): Place[] {
    return sortedPlaces(this.store.value.state.places);
  }

  private get place(): Place | undefined {
    return this.places.find((p) => p.id === this.shownPlace);
  }

  private get dialogTarget(): Place | undefined {
    return this.places.find((p) => p.id === this.dialogPlace);
  }

  private get isAdmin(): boolean {
    return this.store.value.state.isAdmin;
  }

  private get narrow(): boolean {
    return this.size.value === "narrow";
  }

  /** The shell shows its narrow toolbar: the tools live there. On a short viewport the shell stays wide, so the place bar keeps them. */
  private get shellNarrow(): boolean {
    return this.size.panel === "narrow";
  }

  private get placements(): Placement[] {
    return this.editing ? this.draft : (this.place?.placements ?? []);
  }

  /** Frames of the shown place that exist, in the order they hang (left to right). */
  private placeFrames(): FrameEntry[] {
    const store = this.store.value;
    return [...this.placements]
      .sort((a, b) => a.x - b.x || a.y - b.y)
      .map((p) => store.frame(p.device_id))
      .filter((f): f is FrameEntry => !!f);
  }

  private background(): { url: string; slots: { x: number; y: number; width: number }[]; objects: readonly WallObject[]; areas: readonly Rect[] } {
    const bg = this.place ? this.store.value.background(this.place.background_id) : undefined;
    return { url: bg?.url ?? "", slots: bg?.default_slots ?? [], objects: (bg && WALL_OBJECTS[bg.id]) ?? [], areas: bg?.free_areas ?? [] };
  }

  /** The frame the tray sends to: the selected one, or the only one on the wall. */
  private target(): string {
    if (this.selectedId) return this.selectedId;
    const frames = this.place ? this.placeFrames() : this.store.value.state.frames;
    return frames.length === 1 ? (frames[0]?.info.device_id ?? "") : "";
  }

  private targetOrientation(): "portrait" | "landscape" {
    const id = this.target();
    const entry = this.store.value.frame(id);
    if (!entry) return "portrait";
    return orientationFor(entry.info.mounting);
  }

  private navigate(href: string): void {
    emit(this, "af-navigate", href);
  }

  /* ---------------------------------------------------------------- keyboard, shortcuts */

  private onShortcut = (e: CustomEvent<string>): void => {
    if (this.presenting) return;
    if (e.detail === "e" && this.isAdmin && this.place) void (this.editing ? this.exitEdit() : this.enterEdit());
    else if (e.detail === "f" && this.places.length) void this.present();
    else if (e.detail === "/" && !this.editing) this.pickerEl?.focusSearch();
  };

  private onKey = (e: KeyboardEvent): void => {
    if (this.presenting || !this.activity.interactive) return;
    const typing = e.composedPath().some((n) => n instanceof HTMLElement && (n.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(n.tagName)));
    if (typing) return;
    if (this.editing && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (e.key === "Escape" && !e.defaultPrevented && this.selectedId && !this.anyDialogOpen()) {
      this.selectedId = "";
    }
  };

  private anyDialogOpen(): boolean {
    return this.backgroundOpen || this.newPlaceOpen || this.renameOpen || this.orderOpen || this.pickerOpen;
  }

  /* ---------------------------------------------------------------- selection */

  private onSelect = (e: CustomEvent<string>): void => {
    if (this.suppressClick) return;
    const id = e.detail;
    this.selectedId = id;
  };

  private selectFromRow(id: string): void {
    this.selectedId = this.selectedId === id ? "" : id;
  }

  /* ---------------------------------------------------------------- edit mode */

  private beginDraft(placeId: string): void {
    const place = this.places.find((p) => p.id === placeId);
    const base = this.baseOf(place);
    this.draft = base.placements;
    this.draftMm = base.mm ?? wallMm(this.draft, this.shapeById);
    this.scaleOpen = false;
    this.committed = this.draft;
    this.history.clear();
    this.syncHistory();
    this.save = "idle";
    this.dirty = false;
    [this.base, this.seen] = [base, place];
  }

  /** What a place offers the draft. A legacy wall or a frame resized in its settings starts on the wall's one scale. */
  private baseOf(place: Place | undefined): DraftBase {
    const bg = place ? this.store.value.background(place.background_id) : undefined;
    const mm = place ? wallScale(place, bg) : null;
    return { placements: atWallScale(structuredClone(place?.placements ?? []), this.shapeById, mm, false, bg?.free_areas ?? []), backgroundId: place?.background_id ?? "", mm };
  }

  /** A place that changed on the server while it is edited (another browser, a new photo, a new frame) reaches the draft. */
  private rebase(): void {
    const place = this.place;
    if (!this.editing || !place || this.saving || place === this.seen) return;
    this.seen = place;
    const remote = this.baseOf(place);
    const result = rebaseDraft(this.base, this.draft, remote);
    if (result.kind === "same") return;
    if (result.kind === "reset") {
      if (this.dirty) this.store.value.toast(t("wall.rebased"));
      this.beginDraft(this.shownPlace);
      return;
    }
    this.base = remote;
    if (samePlacements(result.placements, this.draft)) return;
    // shortcut: the undo steps hold walls without the new frames, so they start over, when undo learns about merges
    this.draft = this.committed = result.placements;
    this.history.clear();
    this.syncHistory();
  }

  private syncHistory(): void {
    this.canUndo = this.history.canUndo;
    this.canRedo = this.history.canRedo;
  }

  private async enterEdit(): Promise<void> {
    if (!this.isAdmin || !this.place || this.editing) return;
    this.selectedId = "";
    this.beginDraft(this.shownPlace);
    // a picture still in the air goes home: the tray folds away
    this.pickerEl?.finishDrag();
    this.editing = true;
    emit(this, CHROME_EVENT, true);
    await this.updateComplete;
    if (this.draft.length) this.stageEl?.focusFrame();
    else focusButton(this.addTrigger);
  }

  /** False when the edits did not save: the wall then stays in edit mode with its draft and the retry. */
  private async exitEdit(): Promise<boolean> {
    if (!this.editing) return true;
    if (!(await this.flush())) return false;
    const handOn = keepFocus(this);
    this.editing = false;
    this.selectedId = "";
    emit(this, CHROME_EVENT, false);
    // the edit tools go: back to the pencil that opened them, on a phone (the shell's toolbar holds it) to the wall's tab
    if (this.activity.interactive) void handOn(() => this.renderRoot.querySelector('.tools af-icon-button[icon="edit"]') ?? shownTab(this.renderRoot));
    return true;
  }

  private onChange = (e: CustomEvent<WallChange>): void => {
    const { placements, commit, coalesce } = e.detail;
    this.draft = placements;
    this.followScale();
    // an arrow key at the edge or a pinch that ended where it began changes nothing: no undo step, no save
    if (!commit || samePlacements(placements, this.committed)) return;
    this.commit(coalesce);
  };

  /** Close one change: it becomes one undo step (key presses on one frame within a moment join one). */
  private commit(coalesce?: string): void {
    const now = Date.now();
    const joined = !!coalesce && coalesce === this.lastCoalesce.key && now - this.lastCoalesce.at < COALESCE_MS;
    this.lastCoalesce = { key: coalesce ?? "", at: now };
    if (!joined) this.history.record(this.snapshot(this.committed));
    this.committed = this.draft;
    this.syncHistory();
    this.scheduleSave();
  }

  private undo = (): void => {
    const prev = this.history.undo(this.snapshot(this.draft));
    if (!prev) return;
    this.restore(prev);
    this.lastCoalesce = { key: "", at: 0 };
  };

  private redo = (): void => {
    const next = this.history.redo(this.snapshot(this.draft));
    if (!next) return;
    this.restore(next);
  };

  /** The placements plus the current mounting of every frame on them. */
  private snapshot(placements: Placement[]): WallSnapshot {
    const mountings: Record<string, number> = {};
    for (const p of placements) {
      const entry = this.store.value.frame(p.device_id);
      if (entry) mountings[p.device_id] = entry.info.mounting;
    }
    return { placements, mountings };
  }

  private restore(snap: WallSnapshot): void {
    this.draft = snap.placements;
    this.committed = snap.placements;
    this.followScale();
    for (const [id, mounting] of this.turns.restorable(snap.mountings, (x) => this.store.value.frame(x)?.info.mounting)) void this.setMounting(id, mounting);
    this.syncHistory();
    this.scheduleSave();
  }

  /** Orientation is a setting of the frame itself; turning it on the wall changes that setting. */
  private async setMounting(id: string, mounting: number): Promise<void> {
    try {
      await this.store.value.actions.updateFrame(id, { mounting });
      this.turns.wrote(id, mounting);
    } catch (err) {
      this.store.value.toast(t("wall.saveError", { reason: errorReason(err) }), { tone: "red" });
    }
  }

  private scheduleSave(): void {
    this.dirty = true;
    this.save = "saving";
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => (samePlacements(this.draft, this.committed) ? void this.flush() : this.scheduleSave()), SAVE_DELAY_MS); // not mid-drag: a cancelled one is never saved
  }

  /** Save now (optimistic through the store); several calls queue up behind each other. Resolves false when the save failed. */
  private flush(): Promise<boolean> {
    window.clearTimeout(this.saveTimer);
    this.saveChain = this.saveChain.then(async () => {
      if (!this.dirty || !this.place) return true;
      this.dirty = false;
      const placeId = this.shownPlace;
      const sent = this.draft;
      const backgroundId = this.place.background_id;
      this.save = "saving";
      this.saving = true;
      try {
        await this.store.value.actions.setPlacements(placeId, sent, this.draftMm ?? undefined);
        this.base = { placements: sent, backgroundId, mm: this.placeMm() };
        this.saving = false;
        if (!this.dirty) this.save = "saved";
        return true;
      } catch (err) {
        this.saving = false;
        this.dirty = true;
        this.save = "error";
        // the toolbar says it once, with the retry beside it; where the toolbar is gone a toast says it (reportSaveFailure)
        this.saveReason = errorReason(err);
        return false;
      }
    });
    return this.saveChain;
  }

  private reportSaveFailure(): void {
    this.store.value.toast(t("wall.saveError", { reason: this.saveReason }), { tone: "red" });
  }

  private retrySave = (): void => {
    this.dirty = true;
    void this.flush();
  };

  /** A corner drag or an undo may have changed the draft's scale: the control follows it. */
  private followScale(): void {
    const drawn = wallMm(this.draft, this.shapeById);
    if (drawn && (!this.draftMm || Math.abs(drawn / this.draftMm - 1) >= 0.005)) this.draftMm = drawn;
  }

  /** The scale control: the wall in the photo is `metres` wide; every frame keeps its centre at its real size. */
  private setWallWidth(metres: number): void {
    if (!Number.isFinite(metres) || metres <= 0) return;
    const mm = Math.round(Math.min(SCALE_MAX_M, Math.max(SCALE_MIN_M, metres)) * 10) * 100;
    if (mm === this.draftMm) return;
    this.draftMm = mm;
    this.draft = atWallScale(this.draft, this.shapeById, mm, true, this.background().areas);
    this.commit("scale");
    this.hintNoRoom(this.draft.map((p) => p.device_id));
  }

  private onAction = (e: CustomEvent<{ action: WallAction; id: string }>): void => {
    const { action, id } = e.detail;
    if (action === "pick") {
      this.selectedId = id;
      if (this.narrow) this.pickerOpen = true;
      else void this.updateComplete.then(() => this.pickerEl?.focusSearch());
      return;
    }
    if (action === "details") {
      this.navigate(withFrom(`${this.basePath}/frames/${encodeURIComponent(id)}`, this.route?.path));
      return;
    }
    if (!this.isAdmin) return;
    if (action === "move") {
      void this.enterEdit().then(() => {
        this.selectedId = id;
        this.stageEl?.focusFrame(id);
      });
      return;
    }
    // in view mode the wall changes straight away: a draft of the shown place, saved at once
    const live = !this.editing;
    if (live) this.beginDraft(this.shownPlace);
    const p = this.draft.find((x) => x.device_id === id);
    const entry = this.store.value.frame(id);
    if (!p || !entry) return;
    const m = entry.info.mounting;
    if (action === "rotate") {
      const next = nextMounting(m);
      const others = this.draft.filter((x) => x.device_id !== id).map((x) => rectOf(x, this.shapeById(x.device_id) ?? DEFAULT_SHAPE));
      this.draft = this.draft.map((x) => (x.device_id === id ? turnPlacement(x, shapeOf(entry.info), shapeOf(entry.info, next), others, this.background().areas) : x));
      // Record the step while the store still holds the old mounting, then turn the frame.
      this.commit();
      this.hintNoRoom([id], (x) => (x === id ? shapeOf(entry.info, next) : this.shapeById(x)));
      void this.setMounting(id, next);
    } else if (action === "slot") {
      const slot = freeSlot(
        this.background().slots,
        this.draft.filter((x) => x.device_id !== id),
        this.background().objects,
      );
      this.draft = this.draft.map((x) => (x.device_id === id ? inSlot(x, slot, this.draft, this.shapeById, this.currentMm(), this.background().areas) : x));
      this.commit();
      this.hintNoRoom([id]);
    } else {
      const placeId = this.shownPlace;
      this.draft = this.draft.filter((x) => x.device_id !== id);
      this.selectedId = "";
      this.commit();
      // the toast undoes this removal, not whatever changed last: a later change would otherwise be undone instead
      this.store.value.toast(t("wall.removed", { frame: entry.info.name, place: this.place?.name ?? "" }), {
        action: { label: t("action.undo"), run: () => void this.restoreRemoved(placeId, p) },
      });
    }
    if (live) void this.flush();
  };

  /** The undo of a removal toast: `p` hangs on its place again where it hung, whatever changed since. */
  private async restoreRemoved(placeId: string, p: Placement): Promise<void> {
    if (this.editing && this.shownPlace === placeId) {
      if (this.draft.some((x) => x.device_id === p.device_id)) return;
      this.draft = [...this.draft, p];
      this.commit();
      return;
    }
    const place = this.places.find((x) => x.id === placeId);
    if (!place || place.placements.some((x) => x.device_id === p.device_id)) return;
    try {
      await this.store.value.actions.setPlacements(placeId, [...place.placements, p], wallScale(place, this.store.value.background(place.background_id)) ?? undefined);
    } catch (err) {
      this.store.value.toast(t("wall.saveError", { reason: errorReason(err) }), { tone: "red" });
    }
  }

  private readonly shapeById = (id: string): Shape | undefined => {
    const info = this.store.value.frame(id)?.info;
    return info ? shapeOf(info) : undefined;
  };

  /**
   * After the wall placed frames by itself: say so when one of `ids` found no free wall (it then hangs where it covers
   * the least, see geometry.freeSpot), so the user drags it where it belongs. `shape` gives the shapes when the store
   * still holds a turned frame's old mounting.
   */
  private hintNoRoom(ids: readonly string[], shape: (id: string) => Shape | undefined = this.shapeById): void {
    const box = (p: Placement): Rect => rectOf(p, shape(p.device_id) ?? DEFAULT_SHAPE);
    const id = ids.find((one) => {
      const p = this.draft.find((x) => x.device_id === one);
      return p && !fitsWall(box(p), this.background().areas, this.draft.filter((x) => x !== p).map(box));
    });
    const name = id ? this.store.value.frame(id)?.info.name : undefined;
    if (name) this.store.value.toast(t("wall.noRoom", { frame: name }));
  }

  private addFrame(deviceId: string): void {
    const entry = this.store.value.frame(deviceId);
    if (!entry || this.draft.some((p) => p.device_id === deviceId)) return;
    const slot = freeSlot(this.background().slots, this.draft, this.background().objects);
    const placement = inSlot({ device_id: deviceId, x: slot.x, y: slot.y, width: slot.width, rotation: 0 }, slot, this.draft, this.shapeById, this.currentMm(), this.background().areas);
    this.draft = [...this.draft, placement];
    this.commit();
    this.hintNoRoom([deviceId]);
    this.selectedId = deviceId;
  }

  private addItems(): MenuItem[] {
    const store = this.store.value;
    const { unplaced, others } = addableFrames(store.state.frames, store.state.places, this.shownPlace);
    const items: MenuItem[] = [...unplaced, ...others].filter((f) => !this.draft.some((p) => p.device_id === f.info.device_id)).map((f) => ({ id: f.info.device_id, label: f.info.name }));
    return items.length ? items : [{ id: "", label: t("wall.addFrameNone"), disabled: true }];
  }

  /* ---------------------------------------------------------------- places */

  private goToPlace(id: string): void {
    this.navigate(`${this.basePath}/wall/${encodeURIComponent(id)}`);
  }

  private async submitRename(): Promise<boolean | void> {
    const place = this.dialogTarget;
    const name = this.nameDraft.trim();
    if (!place || !name || nameTaken(name, this.places, place.id)) return;
    // nothing changed (or the default place got its own default back): close without a request
    if (renameIsNoop(place, name)) {
      this.renameOpen = false;
      return;
    }
    this.busy = true;
    try {
      await this.store.value.actions.updatePlace(place.id, { name });
      this.renameOpen = false;
    } catch (err) {
      this.store.value.toast(t("wall.placeError", { reason: errorReason(err) }), { tone: "red" });
      return false;
    } finally {
      this.busy = false;
    }
  }

  private async submitNewPlace(): Promise<boolean | void> {
    const name = this.nameDraft.trim();
    if (!name || nameTaken(name, this.places)) return;
    // the chosen own photo may have been deleted meanwhile: then the first wall; the plain wall has no photo to lose
    const kept = this.backgroundDraft === PLAIN_BACKGROUND || this.store.value.background(this.backgroundDraft);
    const background = (kept ? this.backgroundDraft : "") || this.store.value.state.backgrounds[0]?.id;
    if (!background) return;
    this.busy = true;
    try {
      const place = await this.store.value.actions.createPlace(name, background);
      this.newPlaceOpen = false;
      this.goToPlace(place.id);
      if (this.isAdmin) {
        this.skipFade = true;
        await this.updateComplete;
        await this.enterEdit();
        const handOn = this.newWallFocus ?? keepFocus(this);
        // the dialog gives the focus to a wall tab on its way out: the empty wall's next step takes it from there
        void sheetGone(this.renderRoot.querySelector("af-dialog.new-wall")).then(() => handOn(() => this.addTrigger, true));
      }
    } catch (err) {
      this.store.value.toast(t("wall.placeError", { reason: errorReason(err) }), { tone: "red" });
      return false;
    } finally {
      this.busy = false;
    }
  }

  private async chooseBackground(id: string, wall = this.shownPlace): Promise<void> {
    const place = this.places.find((p) => p.id === wall);
    // an upload can outlast its wall: the photo stays in the choice and goes on no other one
    if (!place) this.store.value.toast(t("wall.photo.wallGone"));
    if (!place || id === place.background_id) {
      this.backgroundOpen = false;
      return;
    }
    this.backgroundOpen = false;
    // the server refits the placements it holds: edits not saved yet go first, so the refit starts from them
    if (this.editing && !(await this.flush())) {
      this.reportSaveFailure();
      return;
    }
    try {
      await this.store.value.actions.updatePlace(place.id, { background_id: id });
    } catch (err) {
      this.store.value.toast(t("wall.placeError", { reason: errorReason(err) }), { tone: "red" });
    }
  }

  private async movePlace(id: string, dir: -1 | 1): Promise<void> {
    const handOn = keepFocus(this);
    this.busy = true;
    try {
      await this.store.value.actions.reorderPlaces(movedIds(this.places, id, dir));
    } catch (err) {
      this.store.value.toast(t("wall.placeError", { reason: errorReason(err) }), { tone: "red" });
    } finally {
      this.busy = false;
      void handOn(() => orderArrow(this.renderRoot, id, dir));
    }
  }

  private async deletePlace(place: Place): Promise<void> {
    if (this.busy) return;
    const handOn = keepFocus(this);
    this.busy = true;
    try {
      const next = this.places.find((p) => p.id !== place.id)?.id;
      const shown = place.id === this.shownPlace;
      await this.store.value.actions.deletePlace(place.id);
      const asked = this.route?.params[0];
      // another wall was shown, or chosen meanwhile: it stays, with its edits
      if (!shown || (asked && asked !== place.id && this.places.some((p) => p.id === asked))) return;
      // edits to the deleted wall have nowhere to go; a failed delete above kept them
      if (this.editing) this.dirty = false;
      this.selectedId = "";
      await this.exitEdit();
      this.skipFade = true;
      this.navigate(next ? `${this.basePath}/wall/${encodeURIComponent(next)}` : `${this.basePath}/wall`);
      void handOn(() => shownTab(this.renderRoot));
    } catch (err) {
      this.store.value.toast(t("wall.placeError", { reason: errorReason(err) }), { tone: "red" });
    } finally {
      this.busy = false;
    }
  }

  private onMore = (e: CustomEvent<{ id: string }>): void => {
    const place = this.place;
    if (!place) return;
    switch (e.detail.id) {
      case "rename":
        this.nameDraft = place.name;
        this.dialogPlace = place.id;
        this.renameOpen = true;
        break;
      case "background":
        this.backgroundOpen = true;
        break;
      case "photo-upload":
        this.photosEl?.pick();
        break;
      case "photo-edit":
        this.photosEl?.edit(place.background_id);
        break;
      case "order":
        this.orderOpen = true;
        break;
      case "delete":
        // the menu item was held, its second line said what goes
        void this.deletePlace(place);
        break;
    }
  };

  /** Whether the shown place hangs on an own photo (its "…" menu then edits it). */
  private ownPhoto(): boolean {
    const bg = this.place ? this.store.value.background(this.place.background_id) : undefined;
    return !!bg && !bg.shipped;
  }

  /** The place menu (see wall-place-menu). */
  private moreItems(): MenuItem[] {
    const { rotations, sleep } = this.store.value.state;
    const id = this.place?.id ?? "";
    return placeMenu(isOverview(this.place), this.ownPhoto(), this.places.length > 1, deleteText(rotations, sleep.plans, id), id);
  }

  /* ---------------------------------------------------------------- narrow: toolbar and sheets */

  /**
   * Narrow: edit, present and the place actions live in the shell's toolbar so the place register gets the full width under it.
   */
  private toolbarSpec(): ToolbarSpec | null {
    if (!this.shellNarrow || this.presenting) return null;
    const actions: ToolbarSpec["actions"] = [];
    const hasPlace = !!this.place;
    if (this.isAdmin && hasPlace) {
      actions.push({ id: "edit", icon: "edit", label: t("wall.edit"), pressed: this.editing, onSelect: () => void (this.editing ? this.exitEdit() : this.enterEdit()) });
    }
    if (this.places.length && !this.editing) actions.push({ id: "present", icon: "fullscreen", label: t("wall.present"), onSelect: () => void this.present() });
    if (this.isAdmin && hasPlace && !this.editing) actions.push({ id: "more", icon: "more", label: t("wall.more"), onSelect: () => (this.moreOpen = true) });
    return { actions };
  }

  private sendToolbar(): void {
    const spec = this.toolbarSpec();
    const signature = toolbarSignature(spec);
    if (signature === this.toolbarSent) return;
    this.toolbarSent = signature;
    emit(this, TOOLBAR_EVENT, spec);
  }

  private moreActions(): ActionItem[] {
    return placeActions(this.moreItems());
  }

  private frameActions(): ActionItem[] {
    const items = this.stageEl?.frameMenu() ?? [];
    return items.map((m) => ({ id: m.id, label: m.label, icon: m.icon, destructive: m.destructive }));
  }

  /* ---------------------------------------------------------------- presentation */

  private async present(): Promise<void> {
    const opener = deepActiveElement();
    const handOn = keepFocus(this);
    this.leftPresent = () => handOn(() => (opener?.isConnected ? opener : this.renderRoot.querySelector('.tools af-icon-button[icon="fullscreen"]')));
    this.selectedId = "";
    this.presenting = true;
    await this.updateComplete;
    const el = this.renderRoot.querySelector<HTMLElement>("af-wall-present");
    try {
      await el?.requestFullscreen?.();
      this.fullscreenEntered = !!document.fullscreenElement;
    } catch {
      /* no Fullscreen API (iOS Safari): the fixed full-viewport layer is the presentation */
    }
  }

  private async exitPresent(): Promise<void> {
    const el = this.renderRoot.querySelector<HTMLElement>("af-wall-present");
    if (el && !prefersReducedMotion()) await animate(el, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.exit, easing: EASE.in });
    this.presenting = false;
    if (this.activity.interactive) void this.leftPresent?.();
    if (document.fullscreenElement && this.fullscreenEntered) await document.exitFullscreen().catch(() => undefined);
    this.fullscreenEntered = false;
  }

  private onFullscreen = (): void => {
    // the browser's own Esc leaves fullscreen: leave the presentation with it
    if (this.presenting && this.fullscreenEntered && !document.fullscreenElement) {
      this.fullscreenEntered = false;
      this.presenting = false;
      void this.leftPresent?.();
    }
  };

  /* ---------------------------------------------------------------- image drag onto a frame */

  private onDrag = (e: CustomEvent<WallDrag>): void => {
    const d = e.detail;
    const stage = this.stageEl;
    // the tray on wide and medium, the picker sheet on narrow: the drag comes from the picker that sent it
    const picker = (e.currentTarget as AfWallPicker | null) ?? this.pickerEl;
    const fromSheet = picker?.getAttribute("layout") === "grid";
    this.carrying = (d.phase === "move" || d.phase === "start") && !this.editing;
    if (fromSheet) this.sheetAside = this.carrying || (d.phase === "drop" && !this.editing);
    if (!stage || this.editing) return;
    if (this.carrying) this.dropTarget = this.frameUnder(d.x, d.y)?.id ?? "";
    else {
      const target = d.phase === "drop" ? (this.frameUnder(d.x, d.y)?.id ?? null) : null;
      this.dropTarget = "";
      if (!picker) return;
      if (!target) {
        if (fromSheet) this.sheetAside = false;
        return;
      }
      // the drag engine drops the picture into the frame's picture area; the send is the same as a click on send.
      // From the sheet a sent picture closes it (wall-sent); a failed send brings the sheet back.
      void picker.send(d.imageId, target).then((sent) => {
        if (!sent && fromSheet) this.sheetAside = false;
      });
    }
  };

  /**
   * The frame under a screen point and its picture area: on the wall's photo, or (narrow) a card of the frame row
   * under it, whose frames are drawn larger than the wall's and take a picture from the picker sheet as well.
   */
  private frameUnder(x: number, y: number): { id: string; shape: ScreenRect | null } | null {
    const stage = this.stageEl;
    const id = stage?.frameAt(x, y);
    if (stage && id) return { id, shape: stage.pictureRect(id) };
    if (!this.narrow) return null;
    for (const card of this.renderRoot.querySelectorAll<HTMLElement>(".frames-here .card[data-id]")) {
      const r = card.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { id: card.dataset.id ?? "", shape: pictureRectOf(card.querySelector("af-frame")) };
    }
    return null;
  }

  /** The frame under a dragged picture: its picture area, and a note when it is offline (the job waits). */
  private dropHit = (x: number, y: number): DropHit | null => {
    if (!this.stageEl || this.editing || this.presenting) return null;
    const under = this.frameUnder(x, y);
    if (!under?.id) return null;
    const { id, shape } = under;
    const store = this.store.value;
    const offline = store.frame(id)?.status?.online === false;
    return { id, accepts: true, shape, land: shape, reason: offline ? t("targets.noteOffline", { name: store.frameName(id) }) : undefined };
  };

  /* ---------------------------------------------------------------- narrow: swipe between places */

  private onSwipeDown = (e: PointerEvent): void => {
    if (!this.narrow || this.editing || e.pointerType !== "touch" || this.places.length < 2) return;
    this.swipe = { x: e.clientX, y: e.clientY, dx: 0, v: 0, lastX: e.clientX, lastT: e.timeStamp, active: false };
  };

  private onSwipeMove = (e: PointerEvent): void => {
    const s = this.swipe;
    const el = this.swapEl;
    if (!s || !el) return;
    const dx = e.clientX - s.x;
    if (!s.active) {
      if (Math.abs(e.clientY - s.y) > 10 && Math.abs(e.clientY - s.y) > Math.abs(dx)) {
        this.swipe = undefined;
        return;
      }
      if (Math.abs(dx) < 8) return;
      s.active = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    s.v = (e.clientX - s.lastX) / Math.max(1, e.timeStamp - s.lastT);
    s.lastX = e.clientX;
    s.lastT = e.timeStamp;
    const index = this.places.findIndex((p) => p.id === this.shownPlace);
    s.dx = dragOffset(dx, index > 0, index < this.places.length - 1);
    el.style.transform = `translateX(${s.dx}px)`;
  };

  /** Release: a far or fast swipe goes to the neighbour, anything else settles back. */
  private onSwipeEnd = async (e: PointerEvent): Promise<void> => {
    const s = this.swipe;
    const el = this.swapEl;
    this.swipe = undefined;
    if (!s || !el || !s.active) return;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    this.suppressClick = true;
    window.setTimeout(() => (this.suppressClick = false), 0);
    const width = el.clientWidth || 1;
    const index = this.places.findIndex((p) => p.id === this.shownPlace);
    const dir = swipeDirection(s.dx, s.v, width);
    const next = this.places[stepIndex(index, dir, this.places.length)];
    const reduced = prefersReducedMotion();
    if (next && dir !== 0 && next.id !== this.shownPlace) {
      // the strip carries on from the finger to the next place (slidePlace); reduced motion cuts
      this.pendingSlide = { dir: dir === 1 ? 1 : -1, dx: s.dx };
      this.goToPlace(next.id);
      await this.showPlace(next.id);
    } else {
      if (!reduced) await animate(el, [{ transform: `translateX(${s.dx}px)` }, { transform: "none" }], { duration: DUR.base, easing: EASE.out });
      el.style.transform = "";
    }
  };

  /* ---------------------------------------------------------------- render */

  /** "Rahmen hinzufügen"; the overview already holds every frame, so it has nothing to add. */
  private renderAdd(): TemplateResult | typeof nothing {
    if (isOverview(this.place)) return nothing;
    const compact = this.size.value !== "wide";
    return html`<af-menu .items=${this.addItems()} label=${t("wall.addFrame")} @af-select=${(e: CustomEvent<{ id: string }>) => e.detail.id && this.addFrame(e.detail.id)}>
      ${
        compact
          ? html`<af-icon-button class="add-trigger" slot="trigger" icon="plus" label=${t("wall.addFrame")}></af-icon-button>`
          : html`<af-button class="add-trigger" slot="trigger" variant="quiet" icon="plus">${t("wall.addFrame")}</af-button>`
      }
    </af-menu>`;
  }

  /** The edit hint, one piece per sentence so a tight line wraps between sentences instead of cutting words. A failed save takes its place. */
  private renderHint(cls: string): TemplateResult {
    if (this.save === "error") return saveFailedHint(cls, this.saveReason, this.retrySave);
    const text = t("wall.hint");
    return html`<p class="hint ${cls}" role="note" title=${text}>${text.split(/(?<=\.)\s+/).map((s) => html`<span>${s}</span>`)}</p>`;
  }

  /** The wall width control (admins edit, so only they see it), see wall-scale. */
  private renderScale(): TemplateResult | typeof nothing {
    const mm = this.currentMm();
    if (!this.isAdmin || !this.place || !mm) return nothing;
    const known = !!this.store.value.background(this.place.background_id)?.width_mm;
    const open = (): void => {
      const handOn = keepFocus(this);
      this.scaleOpen = true;
      void handOn(() => this.renderRoot.querySelector(".scale af-field"));
    };
    return scaleControl(mm, known && !this.scaleOpen, open, (metres) => this.setWallWidth(metres), this.narrow);
  }

  /** Wide and medium: the band above the stage. A medium bar has no room for the wall width beside the tabs, so it stands here. */
  private renderBand(): TemplateResult {
    if (this.size.value !== "medium") return this.renderHint("stage-hint");
    return html`<div class="stage-hint band">${this.renderHint("")}${this.renderScale()}</div>`;
  }

  private renderEditTools(): TemplateResult {
    const compact = this.size.value !== "wide";
    return html`<div class="edit-tools">
      ${compact ? nothing : this.renderScale()}
      <af-tool-group label=${t("wall.edit")}>
        ${this.renderAdd()}
        ${
          compact
            ? html`<af-icon-button icon="camera" label=${t("wall.background")} @click=${() => (this.backgroundOpen = true)}></af-icon-button>`
            : html`<af-button variant="quiet" @click=${() => (this.backgroundOpen = true)}>${t("wall.background")}</af-button>`
        }
      </af-tool-group>
      <af-tool-group label=${t("wall.history")}>
        <af-icon-button icon="undo" label=${t("wall.undo")} shortcut="⌘Z" ?disabled=${!this.canUndo} @click=${this.undo}></af-icon-button>
        <af-icon-button class="redo" icon="redo" label=${t("wall.redo")} shortcut="⇧⌘Z" ?disabled=${!this.canRedo} @click=${this.redo}></af-icon-button>
      </af-tool-group>
      <div class="save-slot">${saveStatus(this.save, this.saveReason)}</div>
      <af-help topic="help.wall.edit" about=${t("wall.edit")}></af-help>
      <af-button @click=${() => void this.exitEdit()}>${t("wall.done")}</af-button>
    </div>`;
  }

  private renderTools(): TemplateResult {
    const hasPlace = !!this.place;
    if (!this.places.length && !(this.isAdmin && hasPlace)) return html`<div class="tools"></div>`;
    return html`<div class="tools">
      <af-tool-group label=${t("wall.tools")}>
        ${
          this.isAdmin && hasPlace
            ? html`<af-icon-button
                toggle
                icon="edit"
                ?pressed=${this.editing}
                label=${t("wall.edit")}
                shortcut="E"
                @click=${() => void (this.editing ? this.exitEdit() : this.enterEdit())}
              ></af-icon-button>`
            : nothing
        }
        ${this.places.length ? html`<af-icon-button icon="fullscreen" label=${t("wall.present")} shortcut="F" @click=${() => void this.present()}></af-icon-button>` : nothing}
        ${
          this.isAdmin && hasPlace
            ? html`<af-menu .items=${this.moreItems()} label=${t("wall.more")} @af-select=${this.onMore}>
                <af-icon-button slot="trigger" icon="more" label=${t("wall.more")}></af-icon-button>
              </af-menu>`
            : nothing
        }
      </af-tool-group>
    </div>`;
  }

  private renderBar(): TemplateResult {
    const store = this.store.value;
    const placeTab = (p: Place) => ({ id: p.id, label: p.name, count: p.placements.filter((x) => store.frame(x.device_id)).length });
    // one row: the walls, in their order. Rooms in Home Assistant do not regroup them: a
    // wall is a picture of a real wall the owner named, and its frames may stand in several rooms.
    const tabs = this.places.map(placeTab);
    const current = resolvePlaceId(store.state.places, this.route?.params[0]);
    // narrow: "+" stays pinned beside the tabs in edit mode too (a new place leaves the edit first)
    const addPlace = this.isAdmin && (!this.editing || this.narrow);
    return html`<div class="bar ${this.editing && !this.narrow ? "editing" : ""}">
      <div class="places">
        ${
          tabs.length
            ? html`<af-wall-tabs label=${t("wall.places")} .tabs=${tabs} value=${current} @af-change=${(e: CustomEvent<string>) => this.goToPlace(e.detail)}>
                  ${addPlace && !this.narrow ? this.renderAddPlace() : nothing} </af-wall-tabs
                >${addPlace && this.narrow ? this.renderAddPlace() : nothing}`
            : this.isAdmin
              ? this.renderAddPlace()
              : nothing
        }
        ${this.editing ? nothing : html`<af-help topic="help.wall.places" about=${t("wall.places")}></af-help>`}
      </div>
      ${this.shellNarrow || (this.narrow && this.editing) ? nothing : this.editing ? this.renderEditTools() : this.renderTools()}
    </div>`;
  }

  private renderAddPlace(): TemplateResult {
    return this.narrow
      ? html`<span class="add-place pinned"><af-icon-button icon="plus" label=${t("wall.newPlace")} @click=${() => void this.openNewPlace()}></af-icon-button></span>`
      : html`<af-button class="add-place" variant="quiet" size="sm" icon="plus" @click=${() => void this.openNewPlace()}>${t("wall.addPlace")}</af-button>`;
  }

  private async openNewPlace(): Promise<void> {
    // the draft of the wall being edited is saved before a new place takes over
    this.newWallFocus = keepFocus(this);
    if (this.editing && !(await this.exitEdit())) return;
    this.nameDraft = "";
    this.backgroundDraft = this.store.value.state.backgrounds[0]?.id ?? "";
    this.newPlaceOpen = true;
  }

  /** Narrow send path: open the image picker for the selected frame, or the first one. */
  private pickFromRow(frames: FrameEntry[]): void {
    if (!this.selectedId) this.selectedId = frames[0]?.info.device_id ?? "";
    this.pickerOpen = true;
  }

  private renderRow(frames: FrameEntry[], plain: boolean): TemplateResult {
    return html`<section class="frames-here ${plain ? "plain-wall" : ""}" aria-labelledby="row-head" ?inert=${!plain && !!this.heldRow}>
      ${rowHead(plain, () => this.pickFromRow(frames))}
      <div class="row" style="--_frame-box:${cardRowHeight(frames, this.store.value)}px">
        ${repeat(
          frames,
          // keyed: another place's frames get their own cards, so no card cross-fades one frame's picture into another's
          (f) => f.info.device_id,
          (f) =>
            html`<af-thumb
              class="card"
              data-id=${f.info.device_id}
              data-drop=${this.dropTarget === f.info.device_id ? "over" : nothing}
              bare
              pressed
              ?selected=${this.selectedId === f.info.device_id}
              @click=${() => this.selectFromRow(f.info.device_id)}
            >
              <span class="frame-wrap" slot="media">${cardFrame(f, this.store.value, this.selectedId === f.info.device_id)}</span>
              <af-frame-label slot="caption" device-id=${f.info.device_id}></af-frame-label>
            </af-thumb>`,
        )}
      </div>
    </section>`;
  }

  private renderEmpty(): TemplateResult {
    const store = this.store.value;
    const frames = store.state.frames;
    if (frames.length === 0) {
      // nothing to hang yet: say where frames come from and how to get help (no buttons without admin rights)
      return html`<div class="empty-wrap wide">
        <af-empty headline=${t("term.noFrames")} text=${t("wall.noFramesText")}>
          <!-- the buttons go straight into af-empty's actions row: on a phone af-empty stacks them full width like every page empty -->
          ${this.isAdmin ? html`<af-button variant="primary" trailing-icon="external" href="/config/integrations/integration/artframe_studio">${t("wall.checkIntegration")}</af-button>` : nothing}
          ${this.isAdmin ? html`<af-help slot="help" text topic="help.setup.noFrames">${t("wall.setupHelp")}</af-help>` : html`<af-help slot="help" text topic="help.wall"></af-help>`}
        </af-empty>
      </div>`;
    }
    // frames and no wall: only an admin gets here (everyone else sees the plain row, renderEmptyPlain)
    return html`<af-wall-first></af-wall-first>`;
  }

  private renderStage(frames: FrameEntry[]): TemplateResult {
    const place = this.place;
    const bg = this.background();
    const narrow = this.narrow;
    return html`${bg.url && bg.url === this.photoFailed ? this.renderPhotoMissing() : nothing}
      <div class="swap" @pointerdown=${this.onSwipeDown} @pointermove=${this.onSwipeMove} @pointerup=${this.onSwipeEnd} @pointercancel=${this.onSwipeEnd}>
        <af-wall-stage
          ?fill=${!narrow}
          ?touch=${narrow}
          .crop=${narrow && !this.editing}
          .zoom=${narrow && this.editing}
          .aspect=${narrow && this.editing && this.editAspect ? this.editAspect : 4 / 3}
          .labels=${!this.presenting}
          .editing=${this.editing}
          .slots=${bg.slots}
          .areas=${bg.areas}
          .placements=${this.placements}
          .wallMm=${this.stageWallMm()}
          .interactive=${true}
          .removable=${!isOverview(place)}
          selected=${this.selectedId}
          drop-target=${this.dropTarget}
          .carrying=${this.carrying}
          background=${bg.url}
          place-name=${place?.name ?? ""}
          @wall-photo-failed=${(e: CustomEvent<string>) => (this.photoFailed = e.detail)}
          @wall-select=${this.onSelect}
          @wall-change=${this.onChange}
          @wall-action=${this.onAction}
          @wall-menu=${(e: CustomEvent<string>) => (this.frameMenuFor = e.detail)}
        ></af-wall-stage>
        ${
          this.ghost
            ? html`<af-wall-stage
                class="ghost"
                aria-hidden="true"
                inert
                ?fill=${!narrow}
                .crop=${narrow}
                .aspect=${4 / 3}
                .labels=${false}
                .slots=${this.ghost.slots}
                .areas=${this.ghost.areas}
                .placements=${this.ghost.placements}
                .wallMm=${this.ghost.wallMm}
                .interactive=${false}
                background=${this.ghost.url}
                place-name=${this.ghost.name}
              ></af-wall-stage>`
            : nothing
        }
        ${
          !bg.url && this.isAdmin && !this.editing
            ? html`<div class="corner"><af-button variant="secondary" size="sm" icon="camera" @click=${() => (this.backgroundOpen = true)}>${t("wall.chooseBackground")}</af-button></div>`
            : nothing
        }
      </div>`;
  }

  /** The wall photo does not load: the notice sits above the stage, the frames hang on the plain ground below it. */
  private renderPhotoMissing(): TemplateResult {
    return html`<af-notice class="photo-note" tone="danger" text=${t("wall.photoMissing")}>
      ${this.isAdmin ? html`<af-button variant="secondary" size="sm" icon="camera" @click=${() => (this.backgroundOpen = true)}>${t("wall.choosePhoto")}</af-button>` : nothing}
    </af-notice>`;
  }

  /** A wall without frames: a statement bar in the tray's place (same height), never in the stage column. */
  private renderPlaceEmpty(): TemplateResult {
    return html`<div class="place-empty">
      <p class="say"><strong>${t("wall.placeEmpty")}</strong><span>${t("wall.placeEmptyText")}</span></p>
      ${
        this.isAdmin && !isOverview(this.place)
          ? html`<af-button
              variant="primary"
              icon="plus"
              @click=${async () => {
                await this.enterEdit();
                await this.updateComplete;
                this.addTrigger?.click();
              }}
              >${t("wall.placeEmptyAction")}</af-button
            >`
          : nothing
      }
    </div>`;
  }

  /** The wall exists, shows no frames and is not being edited: the statement replaces the tray. */
  private get showsPlaceEmpty(): boolean {
    return !!this.place && !this.editing && this.placeFrames().length === 0;
  }

  private renderTray(): TemplateResult {
    if (this.showsPlaceEmpty) return this.renderPlaceEmpty();
    // stays mounted while editing (no refetch, keeps its scroll), folded away and inert
    return html`<div class="tray-wrap ${this.editing ? "folded" : ""}" ?inert=${this.editing}>
      <div class="clip">
        <af-wall-picker
          class="tray"
          frame-id=${this.target()}
          orientation=${this.targetOrientation()}
          ?no-wall=${!this.place}
          .dropAt=${this.dropHit}
          @wall-drag=${this.onDrag}
          @wall-schedule=${() => this.navigate(`${this.basePath}/schedules`)}
        ></af-wall-picker>
      </div>
    </div>`;
  }

  private renderEditBar(): TemplateResult {
    return html`<p class="hint" role="note">${t("wall.hintTouch")}</p>
      ${this.renderScale()}
      <div class="edit-bar ${this.save === "error" ? "failed" : ""}" role="toolbar" aria-label=${t("wall.edit")}>
        <af-tool-group label=${t("wall.edit")}>
          ${this.renderAdd()}
          <af-icon-button icon="camera" label=${t("wall.background")} @click=${() => (this.backgroundOpen = true)}></af-icon-button>
        </af-tool-group>
        <af-tool-group label=${t("wall.history")}>
          <af-icon-button icon="undo" label=${t("wall.undo")} ?disabled=${!this.canUndo} @click=${this.undo}></af-icon-button>
          <af-icon-button icon="redo" label=${t("wall.redo")} ?disabled=${!this.canRedo} @click=${this.redo}></af-icon-button>
        </af-tool-group>
        <span class="grow">${saveStatus(this.save, this.saveReason, { markOnly: true, onRetry: this.retrySave })}</span>
        ${this.save === "error" ? nothing : html`<af-help topic="help.wall.edit" about=${t("wall.edit")}></af-help>`}
        <af-button @click=${() => void this.exitEdit()}>${t("wall.done")}</af-button>
      </div>`;
  }

  private renderSheets(): TemplateResult {
    const place = this.place;
    const target = this.dialogTarget;
    const store = this.store.value;
    const narrow = this.narrow;
    const selected = this.selectedId ? store.frame(this.selectedId) : undefined;
    const sheetOpen = !!selected && !this.editing && !this.presenting;
    const taken = this.nameDraft.trim() !== "" && nameTaken(this.nameDraft, this.places, this.renameOpen ? this.dialogPlace : "");
    const nameField = html`<af-field
      label=${t("wall.name")}
      placeholder=${t("wall.namePlaceholder")}
      .value=${this.nameDraft}
      maxlength=${PLACE_NAME_MAX}
      ?error=${taken}
      helper=${taken ? t("wall.nameTaken") : ""}
      @af-input=${(e: CustomEvent<string>) => (this.nameDraft = e.detail)}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key === "Enter") void (this.renameOpen ? this.submitRename() : this.submitNewPlace());
      }}
    ></af-field>`;
    const nameOk = this.nameDraft.trim() !== "" && !taken;
    return html`
      <af-sheet heading=${selected?.info.name ?? ""} ?open=${sheetOpen} ?aside=${this.sheetAside} @af-close=${() => (this.selectedId = "")}>
        ${
          selected
            ? html`<af-wall-frame-detail
                device-id=${selected.info.device_id}
                base-path=${this.basePath}
                from=${this.route?.path ?? ""}
                ?narrow=${narrow}
                ?can-pick=${narrow}
                ?can-remove=${!isOverview(place) && this.placements.some((p) => p.device_id === selected.info.device_id)}
                @wall-action=${this.onAction}
                @wall-pick=${() => (this.pickerOpen = true)}
              ></af-wall-frame-detail>`
            : nothing
        }
      </af-sheet>

      ${
        narrow && (this.pickerOpen || this.pickerMounted)
          ? html`<af-wall-picker
              layout="grid"
              ?open=${this.pickerOpen}
              ?aside=${this.sheetAside}
              ?no-wall=${!this.place}
              frame-id=${this.target()}
              orientation=${this.targetOrientation()}
              .dropAt=${this.dropHit}
              .dragHost=${this.renderRoot}
              @wall-drag=${this.onDrag}
              @wall-close=${() => (this.pickerOpen = false)}
              @wall-schedule=${() => this.navigate(`${this.basePath}/schedules`)}
              @wall-sent=${() => {
                this.pickerOpen = false;
                this.selectedId = "";
              }}
            ></af-wall-picker>`
          : nothing
      }
      ${
        narrow
          ? html`<af-m-actions
                heading=${place?.name ?? t("wall.title")}
                ?open=${this.moreOpen}
                .items=${this.moreActions()}
                @af-close=${() => (this.moreOpen = false)}
                @af-action=${(e: CustomEvent<{ id: string }>) => {
                  this.moreOpen = false;
                  this.onMore(e);
                }}
              ></af-m-actions>
              <af-m-actions
                heading=${this.frameMenuFor ? t("wall.frameOptions", { frame: store.frameName(this.frameMenuFor) }) : ""}
                ?open=${!!this.frameMenuFor}
                .items=${this.frameMenuFor ? this.frameActions() : []}
                @af-close=${() => (this.frameMenuFor = "")}
                @af-action=${(e: CustomEvent<{ id: string }>) => {
                  const id = this.frameMenuFor;
                  this.frameMenuFor = "";
                  this.onAction(new CustomEvent("wall-action", { detail: { action: e.detail.id as StageAction, id } }));
                }}
              ></af-m-actions>`
          : nothing
      }

      <af-sheet heading=${t("wall.backgroundTitle")} ?open=${this.backgroundOpen} .dockable=${false} @af-close=${() => (this.backgroundOpen = false)}>
        <af-help slot="header-actions" topic="help.wall.background" about=${t("wall.backgroundTitle")}></af-help>
        <af-wall-backgrounds
          label=${t("wall.backgroundTitle")}
          ?manage=${this.isAdmin}
          .backgrounds=${store.state.backgrounds}
          plain
          value=${place?.background_id ?? ""}
          .editor=${() => this.photosEl}
          .uploading=${this.photoUploading}
          @af-change=${(e: CustomEvent<string>) => void this.chooseBackground(e.detail)}
        ></af-wall-backgrounds>
      </af-sheet>

      <af-dialog heading=${t("wall.renameTitle")} ?open=${this.renameOpen} @af-close=${() => (this.renameOpen = false)}>
        ${this.renameOpen ? nameField : nothing}
        <af-button slot="footer" variant="quiet" @click=${() => (this.renameOpen = false)}>${t("action.cancel")}</af-button>
        <af-button slot="footer" variant="primary" ?disabled=${!nameOk || (!!target && renameIsNoop(target, this.nameDraft))} ?loading=${this.busy} .action=${() => this.submitRename()}
          >${t("action.save")}</af-button
        >
      </af-dialog>

      <af-dialog class="new-wall" heading=${t("wall.newPlace")} ?open=${this.newPlaceOpen} @af-close=${() => (this.newPlaceOpen = false)}>
        ${
          this.newPlaceOpen
            ? html`<div class="new-place">
                ${nameField} ${areaButtons(store.state.home, this.places, this.nameDraft, (name) => (this.nameDraft = name))}
                <div role="group" aria-labelledby="photo-label" aria-describedby="photo-hint">
                  <span class="group-label" id="photo-label">${t("wall.photoLabel")}</span>
                  <span class="group-hint" id="photo-hint">${t("wall.photoHint")}</span>
                  <af-wall-backgrounds
                    label=${t("wall.photoLabel")}
                    ?manage=${this.isAdmin}
                    .backgrounds=${store.state.backgrounds}
                    plain
                    value=${this.backgroundDraft}
                    @af-change=${(e: CustomEvent<string>) => (this.backgroundDraft = e.detail)}
                  ></af-wall-backgrounds>
                </div>
              </div>`
            : nothing
        }
        <af-button slot="footer" variant="quiet" @click=${() => (this.newPlaceOpen = false)}>${t("action.cancel")}</af-button>
        <af-button slot="footer" variant="primary" ?disabled=${!nameOk} ?loading=${this.busy} .action=${() => this.submitNewPlace()}>${t("wall.create")}</af-button>
      </af-dialog>

      <af-dialog heading=${t("wall.reorderTitle")} ?open=${this.orderOpen} @af-close=${() => (this.orderOpen = false)}>
        ${orderList(this.places, this.busy, (id, dir) => void this.movePlace(id, dir))}
        <af-button slot="footer" @click=${() => (this.orderOpen = false)}>${t("wall.done")}</af-button>
      </af-dialog>

      ${
        this.isAdmin
          ? html`<af-wall-photos
              class="place-photos"
              wall=${this.shownPlace}
              @wall-photo-busy=${(e: CustomEvent<boolean>) => (this.photoUploading = e.detail)}
              @wall-photo-ready=${(e: CustomEvent<{ id: string; wall: string }>) => void this.chooseBackground(e.detail.id, e.detail.wall)}
            ></af-wall-photos>`
          : nothing
      }
    `;
  }

  private renderBody(): TemplateResult {
    const store = this.store.value;
    const place = this.place;
    const noPlaceFrames = !place ? store.state.frames : [];
    const frames = this.placeFrames();
    if (!place) {
      // no places: the empty state carries the next step (set up frames, or create the first place),
      // so there is no place bar; non-admins get a plain row so sending still works
      const showRow = noPlaceFrames.length > 0 && !this.isAdmin;
      return html`<div class="page">
        <div class="body">${showRow ? html`<div class="empty-wrap wide top">${this.renderEmptyPlain(noPlaceFrames)}</div>` : this.renderEmpty()}</div>
        ${showRow && !this.narrow ? this.renderTray() : nothing}
      </div>`;
    }
    if (this.narrow) {
      // during a place switch the list keeps the old place's frames until its fade out ends
      const rowFrames = this.heldRow ?? frames;
      return html`<div class="page ${this.editing ? "editing" : ""}" ?inert=${this.presenting}>
        ${this.renderBar()}
        <div class="stage-area">${this.renderStage(frames)}</div>
        ${this.editing ? this.renderEditBar() : rowFrames.length ? this.renderRow(rowFrames, false) : this.showsPlaceEmpty ? this.renderPlaceEmpty() : nothing}
      </div>`;
    }
    // the collapsed dock bar floats over the stage's bottom right (above the tray, or at the bottom
    // while editing): the stage ends above it in both modes, so no frame or label hides under it
    // before the first delivery there is no bar to measure: the same strip is kept free from the start (the bar is
    // space-12 high, plus its 24 px inset and 16 px gap), so the stage never jumps when the dock appears
    const keepClear = `padding-bottom:max(var(--af-space-6), ${this.dockReserve.h > 0 ? `${this.dockReserve.h}px` : "calc(var(--af-space-12) + 40px)"})`;
    return html`<div class="page" ?inert=${this.presenting}>
      ${this.renderBar()}
      <div class="stage-area" style=${keepClear}>${this.editing ? this.renderBand() : nothing} ${this.renderStage(frames)}</div>
      ${this.renderTray()}
    </div>`;
  }

  private renderEmptyPlain(frames: FrameEntry[]): TemplateResult {
    return html`<af-empty start headline=${t("wall.emptyTitle")} text=${t("wall.emptyNonAdmin")}>
        <af-button @click=${() => this.navigate(`${this.basePath}/frames`)}>${t("wall.toFrames")}</af-button> </af-empty
      >${this.renderRow(frames, true)}`;
  }

  override render(): TemplateResult {
    const present = this.presenting
      ? html`<af-wall-present
          .places=${this.places}
          .backgrounds=${this.store.value.state.backgrounds}
          .index=${Math.max(
            0,
            this.places.findIndex((p) => p.id === this.shownPlace),
          )}
          @wall-present-exit=${() => void this.exitPresent()}
          @wall-present-change=${(e: CustomEvent<{ index: number }>) => {
            const next = this.places[e.detail.index];
            if (next) {
              this.skipFade = true;
              this.goToPlace(next.id);
            }
          }}
        ></af-wall-present>`
      : nothing;
    return html`<h1 class="sr-only">${t("wall.title")}</h1>
      ${this.renderBody()}${this.renderSheets()}${present}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-view-wall": AfViewWall;
  }
}
