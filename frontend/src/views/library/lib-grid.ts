import { findScroller } from "./scope-scroll";
import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { repeat } from "lit/directives/repeat.js";
import type { FrameEntry, FrameInfo, ImageEntry } from "../../api/contract";
import { frameLook, geometryOf } from "../../data/frame-specs";
import "../../components/af-frame";
import { t } from "../../i18n";
import { AfElement, baseStyles, emit, swatchStyles } from "../../styles/base";
import { animate, DUR, EASE, flip, SCALE } from "../../styles/motion";
import { SIZE } from "../../styles/sizes";
import "../../components/af-button";
import "../../components/af-icon-button";
import "../../components/af-menu";
import type { MenuItem } from "../../components/af-menu";
import "../../components/af-icon";
import "../../components/af-thumb";
import "../../components/af-tooltip";
import {
  cellRect,
  cropHint,
  idRange,
  indexAt,
  indicesInRect,
  justifyRows,
  moveFocus,
  sendAction,
  shownAspect,
  toggled,
  trashDaysLeft,
  trueAspect,
  visibleWindow,
  SLIM_CELL,
  type Cell,
  type RowLayout,
  type Window,
} from "./logic";
import { noHover } from "../../data/hover";
import { trashable, type TileChip } from "./copies";
import { reached } from "./selection-reach";
import { fitSendButtons } from "./send-fit";
import { changesNoTitle, fitTitles } from "./fit-title";
import { beginDrag, pictureOf, rectOf, type DragSession, type DropHit } from "../../components/af-drag-ghost";
import { problemText } from "../../data/upload-errors";
import type { UploadJob } from "./uploads";
import { libGridStyles } from "./lib-grid-styles";
import { libGridStylesPart2 } from "./lib-grid-styles-part2";
import { failActions, fileLabel, fitFailButtons, focusEmptyAction, renderedKey } from "./lib-grid-job";

export type GridItem = { kind: "image"; key: string; image: ImageEntry } | { kind: "job"; key: string; job: UploadJob };

export type JobAction = "retry" | "library" | "remove" | "cancel";

const LONG_PRESS_MS = 420;

/** How far a chosen picture must be pulled before it lifts (px): a quick click to unchoose it slides further than a drag starts. */
const CHOSEN_LIFT = 24;

const inside = (r: DOMRect, x: number, y: number): boolean => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
const MOVE_SLOP = 8;

/** Copy for an upload problem. */
/**
 * The library grid: 3:4 tiles cropped by focal point, virtualised beyond 120
 * items, selection by click, Shift, marquee, long press and touch drag, pinch between 3 and 5
 * columns on narrow panels, drag to albums, and upload tiles with their own states.
 *
 * The grid never owns the selection: it reads `selected` and reports changes in `lib-select`.
 * Layout is plain arithmetic (logic.ts), so the window of rendered rows is exact.
 */
/** A touch screen: no hover, so the tile's menu stays visible. */

/** Long side of the mini frame in an on-frame chip, px. */
const BADGE_PX = 16;
/** Below this width a protected tile has no room for send, editor and menu side by side: send stays in the menu. */
const TIGHT_CELL = 132;
/** Skeleton cells shown at the end of the list while the next page loads. */
const PLACEHOLDERS_MORE = 4;

@customElement("lib-grid")
export class LibGrid extends AfElement {
  static override styles = [baseStyles, swatchStyles, libGridStyles, libGridStylesPart2];

  @property({ attribute: false }) items: GridItem[] = [];
  @property({ type: Boolean, reflect: true }) narrow = false;
  @property({ type: Number }) narrowCols: 3 | 5 = 3;
  @property({ attribute: false }) selected: ReadonlySet<string> = new Set();
  /** Selection mode (checkboxes shown) even with nothing selected. */
  @property({ type: Boolean }) selecting = false;
  @property({ type: Boolean }) loading = false;
  /** Pictures a direct send is waiting for: their send buttons spin and take no click. */
  @property({ attribute: false }) sending: ReadonlySet<string> = new Set();
  @property({ type: Boolean, attribute: "has-more" }) hasMore = false;
  /** image id to short label of the frames showing it ("Auf Büro rechts"). */
  @property({ attribute: false }) chips: ReadonlyMap<string, TileChip> = new Map();
  /** image id to the first frame showing it: drawn as a mini frame in its own colour and orientation in the chip. */
  @property({ attribute: false }) chipFrames: ReadonlyMap<string, FrameInfo> = new Map();
  /** Show "Noch 27 Tage" under tiles (trash). */
  @property({ type: Boolean }) trash = false;
  @property({ attribute: false }) now = Date.now();
  @property({ attribute: false }) albumName: (id: string) => string = () => "";
  @property({ attribute: false }) canTrash = true;
  /** Restoring is an admin command: a non-admin sees the trash without the restore action. */
  @property({ attribute: false }) canRestore = true;
  @property() highlight = "";
  @property({ type: Boolean }) canDownload = true;
  /** The frames, for the crop hint: a picture every one of them crops hard says so on its tile. */
  @property({ attribute: false }) frames: readonly FrameEntry[] = [];
  /** The target under a dragged selection (an album row of the rail), set by the library view. */
  @property({ attribute: false }) dropAt?: (x: number, y: number, ids: readonly string[]) => DropHit | null;
  /** Containers that scroll while a dragged picture nears their edge (the rail). */
  @property({ attribute: false }) dropScrollers?: () => (HTMLElement | null | undefined)[];
  /** The running drag of pictures (the shared engine), for tests and the lab. */
  dragSession?: DragSession;

  @state() private width = 0;
  @state() private win: Window = { start: 0, end: 0, topPad: 0, bottomPad: 0 };
  @state() private hoverKey = "";
  @state() private focusKey = "";
  @state() private marquee: { x: number; y: number; w: number; h: number } | null = null;
  @query(".surface") private surface?: HTMLElement;

  private scroller: HTMLElement | null = null;
  private ro?: ResizeObserver;
  private raf = 0;
  private layout: RowLayout = justifyRows([], { width: 800, narrow: false });
  private anchor = "";
  private suppressClick = false;
  private press: { id: string; x: number; y: number; timer: number; pointer: number } | null = null;
  private touchSelect: { anchorIndex: number; base: ReadonlySet<string> } | null = null;
  private drag: { x: number; y: number; base: ReadonlySet<string>; active: boolean; pointer: number; from: HTMLElement | null } | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch0 = 0;
  private seen = new Set<string>();

  /* ---------------------------------------------------------------- lifecycle */

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("touchmove", this.onTouchMove, { passive: false });
    // a grid moved back into the page watches its sizes again (the first time is firstUpdated)
    if (this.hasUpdated) this.observe();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.dragSession?.abort();
    this.removeEventListener("touchmove", this.onTouchMove);
    this.ro?.disconnect();
    this.scroller?.removeEventListener("scroll", this.onScroll);
    this.scroller = null;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    window.clearTimeout(this.press?.timer);
  }

  protected override firstUpdated(): void {
    this.observe();
  }

  /**
   * Nothing is measured during a render: the first resize observation arrives after layout, finds
   * the scroller (its style is computed by then) and reads the width and the scroll position, so a
   * cold build forces no layout and no style pass in the click task. The scroller is observed from the next frame:
   * WebKit logs a loop when an observer is given a target above the one it is delivering.
   */
  private observe(): void {
    this.ro ??= new ResizeObserver(() => this.onResize());
    if (this.surface) this.ro.observe(this.surface);
    if (this.scroller) this.ro.observe(this.scroller);
  }

  private onResize(): void {
    if (!this.scroller) {
      this.scroller = findScroller(this);
      if (this.scroller) {
        this.scroller.addEventListener("scroll", this.onScroll, { passive: true });
        requestAnimationFrame(() => this.isConnected && this.scroller && this.ro?.observe(this.scroller));
      }
    }
    this.width = this.surface?.clientWidth ?? 0;
    this.measure();
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has("items") || changed.has("width") || changed.has("narrow") || changed.has("narrowCols") || changed.has("loading")) {
      this.layout = this.computeLayout();
      this.win = this.computeWindow();
    }
  }

  protected override updated(changed: PropertyValues): void {
    if (changed.has("items") || changed.has("width") || changed.has("narrow") || changed.has("narrowCols")) {
      this.checkMore();
      // content above the grid may have moved it: read the real position in the next frame
      if (this.scroller) this.onScroll();
    }
    if (changed.has("highlight") && this.highlight) this.scrollToId(this.highlight);
    if (changed.has("items") && this.refocus !== null) {
      const { keys, still } = this.refocus;
      this.focusStop(still ? renderedKey(this.renderRoot, keys) : (keys.find((key) => this.items.some((i) => i.key === key)) ?? ""), still);
      this.refocus = null;
    }
    if (!changesNoTitle(changed)) fitTitles(this.renderRoot);
    fitSendButtons(this.renderRoot, this.sendFit);
    fitFailButtons(this.renderRoot, this.takeIcons);
    this.syncTiles();
  }

  /** The send action's words fitted to each tile (see `fitSendButtons`). */
  private readonly sendFit = new WeakMap<Element, string>();

  /* ---------------------------------------------------------------- geometry and scrolling */

  /** Placeholders after the pictures: a short run while a next page loads. */
  private get placeholders(): number {
    return this.loading && this.items.length > 0 ? PLACEHOLDERS_MORE : 0;
  }

  private computeLayout(): RowLayout {
    const aspects = this.items.map((it) => shownAspect(it.kind === "image" ? it.image : (it.job.image ?? {})));
    for (let i = 0; i < this.placeholders; i += 1) aspects.push(shownAspect({}));
    return justifyRows(aspects, { width: this.width || 800, narrow: this.narrow, pinch: this.narrowCols === 5 });
  }

  /** Display position of the item at this index in `items`, or -1. */
  private posOf(index: number): number {
    return this.layout.cells.find((c) => c.index === index)?.pos ?? -1;
  }

  /** Where the scroller's viewport starts inside the grid and how tall it is, as last read after layout. */
  private view = { top: 0, viewport: 800 };

  private computeWindow(): Window {
    return visibleWindow(this.layout, this.view.top, this.view.viewport);
  }

  /** Reads layout: only from the resize observer and the scroll frame, never from a render. */
  private scrollInfo(): { top: number; viewport: number } {
    const s = this.scroller;
    const surface = this.surface;
    if (!s || !surface) return { top: 0, viewport: 800 };
    const rect = surface.getBoundingClientRect();
    return { top: s.getBoundingClientRect().top - rect.top, viewport: s.clientHeight };
  }

  private onScroll = (): void => {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.measure();
    });
  };

  private measure(): void {
    this.view = this.scrollInfo();
    const next = this.computeWindow();
    if (next.start !== this.win.start || next.end !== this.win.end || next.topPad !== this.win.topPad) this.win = next;
    this.checkMore();
  }

  private checkMore(): void {
    if (!this.hasMore || this.loading || !this.items.length) return;
    const { top, viewport } = this.view;
    if (this.layout.total - (top + viewport) < viewport * 1.5) emit(this, "lib-more");
  }

  /** Scroll so the item with this id is visible (also when its row is not rendered yet). */
  scrollToId(id: string): void {
    const i = this.items.findIndex((it) => it.key === id);
    if (i >= 0) this.scrollToIndex(i);
  }

  /** `partly`: a tile that itself shows in part (not only its margin or caption) is left where it is. */
  scrollToIndex(index: number, partly = false): void {
    const s = this.scroller;
    const surface = this.surface;
    if (!s || !surface) return;
    const pos = this.posOf(index);
    if (pos < 0) return;
    const r = cellRect(this.layout, pos);
    const gridTop = surface.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop;
    const view = { top: s.scrollTop, bottom: s.scrollTop + s.clientHeight };
    const y0 = gridTop + r.y - SIZE.tileCaption;
    const y1 = gridTop + r.y + r.h + this.layout.captionH + this.layout.rowGap;
    if (partly && gridTop + r.y + r.h > view.top && gridTop + r.y < view.bottom) return;
    if (y0 < view.top) s.scrollTo({ top: Math.max(0, y0) });
    else if (y1 > view.bottom) s.scrollTo({ top: y1 - s.clientHeight });
  }

  /* ---------------------------------------------------------------- motion helpers for the view */

  /** Exit fades that hold their end state until `glide` has rendered the mutation. */
  private exiting: Animation[] = [];

  /** Fade the tiles with these keys out (call before removing them from `items`, then `glide`). */
  async animateOut(keys: readonly string[]): Promise<void> {
    const cells = this.cells().filter((c) => keys.includes(c.dataset.key ?? ""));
    const fades = cells.map((c) => {
      const before = new Set(c.getAnimations?.() ?? []);
      const done = animate(
        c,
        [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: `scale(${SCALE.select})` },
        ],
        { duration: DUR.exit, easing: EASE.in },
      );
      this.exiting.push(...(c.getAnimations?.() ?? []).filter((a) => !before.has(a)));
      return done;
    });
    await Promise.all(fades);
  }

  /**
   * Run a mutation and glide the remaining tiles to their new places. Exit fades from `animateOut`
   * are cancelled once the mutation has rendered (or failed): Lit reuses cell nodes for the images
   * that move up, and a held opacity 0 would leave those images invisible.
   */
  async glide(mutate: () => void | Promise<void>): Promise<void> {
    await flip(this.cells(), async () => {
      try {
        await mutate();
        await this.updateComplete;
      } finally {
        for (const a of this.exiting.splice(0)) a.cancel();
      }
    });
  }

  private cells(): HTMLElement[] {
    return [...(this.renderRoot.querySelectorAll<HTMLElement>(".cell[data-key]") ?? [])];
  }

  /** Failed tiles whose words did not fit, by key: the width they were cut at. */
  private readonly cutAt = new Map<string, number>();

  private readonly takeIcons = (key: string, width: number): void => {
    this.cutAt.set(key, width);
    this.requestUpdate();
  };

  /** The tiles to focus, first one there, once the items say what became of a job, whose button goes with its old state. */
  private refocus: { keys: string[]; still?: boolean } | null = null;

  /** A finished job's tile makes way for its picture: the focus on the tile goes along, else to a neighbour. The list does not scroll. */
  handOn(job: UploadJob): void {
    if ((job.state !== "done" && job.state !== "duplicate") || !this.renderRoot.querySelector(`.cell[data-key="job:${job.id}"]`)?.contains(this.shadowRoot!.activeElement)) return;
    const at = this.items.findIndex((i) => i.key === `job:${job.id}`);
    this.refocus = { keys: [job.image?.id ?? "", (this.items[at + 1] ?? this.items[at - 1])?.key ?? ""], still: true };
  }

  private jobAct(action: JobAction, item: GridItem, index: number): void {
    this.refocus = { keys: [action === "retry" || action === "library" ? item.key : ((this.items[index + 1] ?? this.items[index - 1])?.key ?? "")] };
    emit(this, "lib-job", { action, id: (item as Extract<GridItem, { kind: "job" }>).job.id });
  }

  /** Focus `want`, else the first tile (after a notice or a tile went); an emptied grid hands on to the empty state beside it. */
  focusStop(want = this.focusKey, still = false): void {
    const key = want && this.items.some((i) => i.key === want) ? want : this.items[0]?.key;
    if (key) this.focusKeyed(key, false, still);
    else focusEmptyAction(this);
  }

  /** Focus the tile with this key (after a dialog closes, for example). `partly` as in `scrollToIndex`; `still` never scrolls. */
  focusKeyed(key: string, partly = false, still = false): void {
    const i = this.items.findIndex((it) => it.key === key);
    if (i < 0) return;
    this.focusKey = key;
    if (!still) this.scrollToIndex(i, partly);
    // a far tile is not rendered yet, and the scroll event that would window it comes after the focus call
    this.measure();
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>(`.cell[data-key="${CSS.escape(key)}"] .tile`)?.focus({ preventScroll: true }));
  }

  /* ---------------------------------------------------------------- selection and interaction */

  private imageIds(): string[] {
    return this.items.filter((i): i is Extract<GridItem, { kind: "image" }> => i.kind === "image").map((i) => i.image.id);
  }

  private select(ids: Set<string>): void {
    emit(this, "lib-select", ids);
  }

  private onTileClick(e: MouseEvent, item: GridItem): void {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    if (item.kind === "job") {
      if (item.job.state === "done" && item.job.image) emit(this, "lib-open", item.job.image.id);
      return;
    }
    const id = item.image.id;
    const selecting = this.selecting || this.selected.size > 0;
    if (e.shiftKey && this.anchor) this.select(reached(this.selected, this.imageIds(), this.anchor, id));
    else if (e.metaKey || e.ctrlKey || selecting) {
      this.anchor = id;
      this.select(toggled(this.selected, id));
    } else emit(this, "lib-open", id);
  }

  private onTileKey(e: KeyboardEvent, item: GridItem, index: number): void {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      const pos = this.posOf(index);
      const next = this.layout.cells[moveFocus(this.layout, pos, e.key)]?.index ?? index;
      const target = this.items[next];
      if (target && next !== index) this.focusKeyed(target.key);
    } else if (e.key === " " && item.kind === "image") {
      // the tile (af-thumb) would also click on Space: this handler is the only one that acts
      e.preventDefault();
      e.stopImmediatePropagation();
      const reach = e.shiftKey && this.anchor;
      this.select(reach ? reached(this.selected, this.imageIds(), this.anchor, item.image.id) : toggled(this.selected, item.image.id));
      if (!reach) this.anchor = item.image.id;
    } else if ((e.key === "Delete" || e.key === "Backspace") && item.kind === "image" && this.canTrash) {
      e.preventDefault();
      emit(this, "lib-trash", this.selected.has(item.image.id) ? [...this.selected] : [item.image.id]);
    }
  }

  private rel(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.surface!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onPointerDown(e: PointerEvent): void {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2 && this.narrow) {
      const [a, b] = [...this.pointers.values()];
      this.pinch0 = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      window.clearTimeout(this.press?.timer);
      this.press = null;
      return;
    }
    const target = e.target as HTMLElement;
    if (target.closest(".actions, .job-actions, .fail, af-menu")) return;
    const cell = target.closest<HTMLElement>(".cell[data-key]");
    const key = cell?.dataset.key ?? "";
    const item = this.items.find((i) => i.key === key);
    if (e.pointerType === "touch") {
      // a finger holding a picture that is already chosen lifts the selection towards an album (when the rail is
      // there to take it); every other hold chooses, as before
      if (item?.kind === "image" && this.dropAt && this.selected.has(item.image.id) && target.closest(".tile, .foot af-tooltip")) return this.pressPicture(e, item.image);
      if (item?.kind === "image") {
        const id = item.image.id;
        const timer = window.setTimeout(() => this.longPress(id, e.pointerId), LONG_PRESS_MS);
        this.press = { id, x: e.clientX, y: e.clientY, timer, pointer: e.pointerId };
      }
      return;
    }
    if (e.button !== 0) return;
    // A marquee starts on a gap, on the caption, or anywhere while selecting (a plain click still toggles).
    // the lock lies on the picture and takes the pointer only for its tooltip: it counts as the picture
    const onImage = !!target.closest(".tile, .foot af-tooltip");
    const selecting = this.selecting || this.selected.size > 0;
    // a press on a picture may carry it (or the selection it belongs to) to an album
    if (onImage && item?.kind === "image" && (!selecting || this.selected.has(item.image.id))) return this.pressPicture(e, item.image);
    if (onImage && !selecting) return;
    const { x, y } = this.rel(e);
    // The pointer is captured only once the marquee really starts (onPointerMove): capturing here
    // would retarget the click to the surface, and a plain click on a tile in selection mode would
    // no longer toggle it.
    // it adds to what is chosen and never replaces it: a quick click that slid a little once emptied the selection
    this.drag = { x, y, base: new Set(this.selected), active: false, pointer: e.pointerId, from: onImage ? cell : null };
  }

  private longPress(id: string, pointer: number): void {
    if (!this.press || this.press.pointer !== pointer) return;
    this.press = null;
    this.suppressClick = true;
    navigator.vibrate?.(8);
    const ids = this.imageIds();
    this.touchSelect = { anchorIndex: ids.indexOf(id), base: new Set(this.selected) };
    this.anchor = id;
    this.select(new Set([...this.selected, id]));
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.press && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > MOVE_SLOP) {
      window.clearTimeout(this.press.timer);
      this.press = null;
    }
    if (this.touchSelect) {
      const { x, y } = this.rel(e);
      const pos = indexAt(this.layout, x, y);
      const item = pos >= 0 ? this.items[this.layout.cells[pos]!.index] : undefined;
      if (item?.kind === "image") {
        const ids = this.imageIds();
        const range = idRange(ids, ids[this.touchSelect.anchorIndex] ?? item.image.id, item.image.id);
        this.select(new Set([...this.touchSelect.base, ...range]));
      }
      return;
    }
    if (this.pointers.size === 2) return;
    const d = this.drag;
    if (!d || d.pointer !== e.pointerId) return;
    const { x, y } = this.rel(e);
    if (!d.active && Math.hypot(x - d.x, y - d.y) < 6) return;
    // pressed on a picture: as long as the pointer stays on it this is a click, however far the hand slides
    if (!d.active && d.from && inside(d.from.getBoundingClientRect(), e.clientX, e.clientY)) return;
    if (!d.active) this.surface?.setPointerCapture(e.pointerId);
    d.active = true;
    const rect = { x: Math.min(x, d.x), y: Math.min(y, d.y), w: Math.abs(x - d.x), h: Math.abs(y - d.y) };
    this.marquee = rect;
    const hits = indicesInRect(this.layout, rect)
      .map((pos) => this.items[this.layout.cells[pos]!.index])
      .filter((it): it is Extract<GridItem, { kind: "image" }> => it?.kind === "image")
      .map((it) => it.image.id);
    this.select(new Set([...d.base, ...hits]));
  }

  private onPointerUp(e: PointerEvent): void {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch0 = 0;
    window.clearTimeout(this.press?.timer);
    this.press = null;
    if (this.touchSelect) {
      this.touchSelect = null;
      // the finger lifts on the last tile: swallow the click that follows
      this.suppressClick = true;
      setTimeout(() => (this.suppressClick = false), 350);
    }
    if (this.drag?.pointer === e.pointerId) {
      if (this.drag.active) {
        this.suppressClick = true;
        setTimeout(() => (this.suppressClick = false), 50);
      }
      this.drag = null;
      this.marquee = null;
    }
  }

  /** Spreading two fingers shows 3 columns, pinching shows 5. */
  private onPinch(): void {
    if (this.pointers.size !== 2 || !this.pinch0) return;
    const [a, b] = [...this.pointers.values()];
    const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y);
    const ratio = distance / this.pinch0;
    if (ratio > 1.3 && this.narrowCols === 5) emit(this, "lib-cols", 3);
    else if (ratio < 0.75 && this.narrowCols === 3) emit(this, "lib-cols", 5);
    else return;
    this.pinch0 = distance;
  }

  /** Once a touch long press selected, the finger drags the selection instead of scrolling. */
  private onTouchMove = (e: TouchEvent): void => {
    if (this.touchSelect && e.cancelable) e.preventDefault();
  };

  /**
   * Carry a picture, or the selection it belongs to, with the shared drag engine: a mouse or a pen at once, a
   * finger after holding a chosen picture (the engine's long press; a finger that moves first scrolls the grid).
   */
  private pressPicture(e: PointerEvent, image: ImageEntry): void {
    if (!this.dropAt || this.trash) return;
    const ids = this.selected.has(image.id) ? this.imageIds().filter((id) => this.selected.has(id)) : [image.id];
    const byId = new Map(this.items.flatMap((it) => (it.kind === "image" ? [[it.image.id, it.image] as const] : [])));
    const tile = (e.target as HTMLElement).closest<HTMLElement>(".cell")?.querySelector<HTMLElement>("af-thumb") ?? null;
    const others = ids.filter((id) => id !== image.id).flatMap((id) => (byId.has(id) ? [pictureOf(byId.get(id)!)] : []));
    const lifted = (on: boolean): void => {
      for (const el of this.renderRoot.querySelectorAll<HTMLElement>(".cell[data-key] af-thumb")) {
        const key = el.closest<HTMLElement>(".cell")?.dataset.key ?? "";
        const it = this.items.find((i) => i.key === key);
        if (it?.kind === "image" && ids.includes(it.image.id)) el.toggleAttribute("dragging", on);
      }
    };
    this.dragSession = beginDrag({
      host: this.renderRoot,
      down: e,
      picture: pictureOf(image),
      stack: others,
      count: ids.length,
      intent: (dx, dy) => (this.selected.has(image.id) && Math.hypot(dx, dy) < CHOSEN_LIFT ? null : "drag"),
      source: () => (tile?.isConnected ? rectOf(tile) : null),
      hit: (x, y) => this.dropAt?.(x, y, ids) ?? null,
      scrollers: () => this.dropScrollers?.() ?? [],
      onStart: () => {
        lifted(true);
        emit(this, "lib-dragging", true);
      },
      onEnd: () => {
        lifted(false);
        this.dragSession = undefined;
        emit(this, "lib-dragging", false);
      },
    });
  }

  /* ---------------------------------------------------------------- render */

  private menuItems(image: ImageEntry, send: string): MenuItem[] {
    const items: MenuItem[] = [
      ...(send ? [{ id: "send", label: send, icon: "send", disabled: this.sending.has(image.id) }] : []),
      { id: "edit", label: t("lib.menu.edit"), icon: "pencil" },
      { id: "album", label: t("lib.menu.toAlbum"), icon: "album" },
    ];
    if (this.canDownload) items.push({ id: "download", label: t("lib.menu.download"), icon: "download" });
    if (this.canTrash && trashable(image)) items.push({ id: "trash", label: t("lib.menu.trash"), icon: "trash", destructive: true });
    return items;
  }

  /**
   * The frame showing a picture as a 16 px mini frame: its colour, mat and
   * orientation. Each badge fills its own 16 px on the long side, so it shows shape and colour, not size.
   */
  private miniFrame(info: FrameInfo | undefined): TemplateResult | typeof nothing {
    if (!info) return nothing;
    const look = frameLook(info);
    const g = geometryOf(look);
    return html`<af-frame aria-hidden="true" gen=${look.gen} size=${look.size} color=${look.color} orientation=${look.orientation} .scale=${BADGE_PX / Math.max(g.w, g.h)} .sweep=${false}></af-frame>`;
  }

  /** The crop hint on the picture: the sentence, its one word on a slim cell. The tile's name carries the sentence. */
  private renderCropHint(hint: string, cell: Cell): TemplateResult | typeof nothing {
    if (!hint) return nothing;
    return html`<span class="chip cropped" aria-hidden="true">${cell.w < SLIM_CELL ? t("lib.fit.cropped") : hint}</span>`;
  }

  /**
   * The top row of a tile (overlay contract, 4.20.1). A pointer sees it on hover, the keyboard on focus; a touch
   * screen has no hover, so there the menu stays on the tile (not on the five column phone grid, where a tap opens
   * the picture with the same actions). The labelled send action needs a pointer; on a touch screen it is in the menu.
   */
  private renderActions(image: ImageEntry, hover: boolean, selecting: boolean): TemplateResult | typeof nothing {
    if (this.trash) {
      if (selecting || !this.canRestore) return nothing;
      return html`<div class="actions always">
        <af-icon-button class="end" tone="on-image" size="sm" icon="restore" label=${t("lib.trash.restore")} @click=${() => emit(this, "lib-restore", [image.id])}></af-icon-button>
      </div>`;
    }
    const touch = noHover();
    if (selecting || !(hover || touch) || (this.narrow && this.narrowCols === 5)) return nothing;
    const send = sendAction(this.frames).label;
    const sending = this.sending.has(image.id);
    return html`<div class="actions ${touch ? "always" : ""}">
      ${
        send && hover && !touch
          ? html`<af-button class="send" variant="on-image" size="sm" icon="send" ?loading=${sending} @click=${() => emit(this, "lib-send", [image.id])}>${send}</af-button>
              <af-tooltip class="send-mid" text=${send}>
                <af-button variant="on-image" size="sm" icon="send" ?loading=${sending} @click=${() => emit(this, "lib-send", [image.id])}>${t("action.send")}</af-button>
              </af-tooltip>
              <af-icon-button class="send-short" tone="on-image" size="sm" icon="send" label=${send} ?disabled=${sending} @click=${() => emit(this, "lib-send", [image.id])}></af-icon-button>`
          : nothing
      }
      ${
        image.protected
          ? html`<af-icon-button class="edit" tone="on-image" size="sm" icon="pencil" label=${t("lib.menu.edit")} @click=${() => emit(this, "lib-menu", { id: "edit", image })}></af-icon-button>`
          : nothing
      }
      <af-menu class="end" .items=${this.menuItems(image, send)} label=${t("action.more")} @af-select=${(e: CustomEvent<{ id: string }>) => emit(this, "lib-menu", { id: e.detail.id, image })}>
        <af-icon-button slot="trigger" tone="on-image" size="sm" icon="more" label=${t("action.more")}></af-icon-button>
      </af-menu>
    </div>`;
  }

  private renderImageTile(item: Extract<GridItem, { kind: "image" }>, index: number, cell: Cell): TemplateResult {
    const image = item.image;
    const selected = this.selected.has(image.id);
    const chip = this.chips.get(image.id);
    // the last tile the pointer entered or the focus reached keeps its controls; CSS shows them while it is pointed or focused.
    // shortcut: those hidden controls stay tab stops until another tile is pointed, clear hoverKey on the grid's pointerleave if keyboard users trip over them
    const hover = this.hoverKey === item.key || this.focusKey === item.key;
    const title = image.title || t("common.untitled");
    const selecting = this.selecting || this.selected.size > 0;
    const hint = this.trash ? "" : cropHint(trueAspect(image), this.frames);
    const name = [title, chip?.hint, hint, image.protected ? t("lib.protectedHint") : ""].filter(Boolean).join(", ");
    return html`<div
      class="cell ${selected ? "selected" : ""} ${hover ? "hover" : ""} ${this.highlight === item.key ? "pulse" : ""} ${selecting ? "selecting" : ""} ${image.protected && cell.w < TIGHT_CELL ? "tight" : ""}"
      role="gridcell"
      aria-selected=${selected ? "true" : "false"}
      data-key=${item.key}
      data-index=${index}
      style="width:${cell.w}px"
      title=${image.albums[0] ? `${title}, ${this.albumName(image.albums[0])}` : title}
      @pointerenter=${(e: PointerEvent) => e.pointerType === "mouse" && (this.hoverKey = item.key)}
    >
      <div class="pic" style="height:${cell.h}px">
        <af-thumb
          class="tile"
          .image=${image}
          ratio="${cell.w}/${cell.h}"
          label=${name}
          sizes="${Math.ceil(cell.w)}px"
          selectable
          ?selected=${selected}
          ?selecting=${selecting}
          ?narrow=${this.narrow}
          @click=${(e: MouseEvent) => this.onTileClick(e, item)}
          @keydown=${(e: KeyboardEvent) => this.onTileKey(e, item, index)}
          @focus=${() => (this.focusKey = item.key)}
          @dragstart=${(e: DragEvent) => e.preventDefault()}
        ></af-thumb>
        ${
          chip || hint || image.protected
            ? html`<div class="foot">
                <span class="words">
                  ${this.renderCropHint(hint, cell)}
                  ${chip ? html`<span class="chip frame ${this.trash && trashDaysLeft(image.trashed_at, this.now) < 7 ? "warn" : ""}" title=${chip.hint ?? nothing}>${this.miniFrame(this.chipFrames.get(image.id))}<span class="name">${(this.narrow || cell.w < SLIM_CELL) && chip.short ? chip.short : chip.text}</span></span>` : nothing}
                </span>
                ${
                  image.protected
                    ? html`<af-tooltip text=${t("lib.protectedHint")} @click=${(e: MouseEvent) => this.onTileClick(e, item)}
                        ><span class="chip lock" role="img" aria-label=${t("lib.protectedHint")}><af-icon name="lock"></af-icon></span
                      ></af-tooltip>`
                    : nothing
                }
              </div>`
            : nothing
        }
        ${this.renderActions(image, hover, selecting)}
      </div>
      <div class="caption">
        <span class="name ${image.title ? "" : "untitled"}" data-title=${title}></span>
      </div>
    </div>`;
  }

  private renderJobTile(item: Extract<GridItem, { kind: "job" }>, index: number, cell: Cell): TemplateResult {
    const job = item.job;
    const src = job.image?.thumb_url || job.preview;
    const active = job.state === "queued" || job.state === "uploading" || job.state === "processing";
    const fresh = !this.seen.has(item.key);
    this.seen.add(item.key);
    const name = job.title || t("common.untitled");
    const status =
      job.state === "queued"
        ? t("lib.job.queued")
        : job.state === "uploading"
          ? t("lib.job.uploading", { percent: Math.round(job.progress * 100) })
          : job.state === "processing"
            ? job.kind === "import"
              ? t("lib.job.importing")
              : t("lib.job.checking")
            : "";
    const bad = job.state === "error";
    const message = bad ? problemText(job.problem) : "";
    return html`<div
      class="cell ${fresh ? "fresh" : ""} ${job.state === "queued" ? "queued" : ""} ${bad ? "errored" : ""} ${this.highlight === item.key ? "pulse" : ""}"
      role="gridcell"
      data-key=${item.key}
      data-index=${index}
      style="width:${cell.w}px"
      title=${bad ? `${name}: ${message}` : name}
    >
      <div class="pic" style="height:${cell.h}px">
        <af-thumb
          class="tile"
          ratio="${cell.w}/${cell.h}"
          label=${`${name}, ${bad ? message : status}`}
          @click=${(e: MouseEvent) => this.onTileClick(e, item)}
          @focus=${() => (this.focusKey = item.key)}
          @keydown=${(e: KeyboardEvent) => this.onTileKey(e, item, index)}
        >
          <span slot="media" class="art ${bad ? "flat" : "pending"}">
            ${
              src
                ? html`<img src=${src} alt="" decoding="async" draggable="false" style="image-orientation:from-image" @load=${(e: Event) => (e.target as HTMLElement).classList.add("loaded")} />`
                : nothing
            }
            ${status ? html`<span class="scrim"></span><span class="status">${status}</span>` : nothing}
            ${
              active || job.state === "done"
                ? html`<span
                    class="bar ${job.state === "processing" ? "processing" : job.state === "done" ? "done" : ""}"
                    style="--p:${job.progress}"
                    role="progressbar"
                    aria-valuemin="0"
                    aria-valuemax="100"
                    aria-valuenow=${Math.round(job.progress * 100)}
                    aria-label=${status}
                    ><i></i
                  ></span>`
                : nothing
            }
          </span>
        </af-thumb>
        ${
          bad
            ? html`<div class="fail" role="alert" style="--lines:${cell.h < 116 ? 2 : cell.h < 136 ? 3 : 4}">
                <af-icon name="alert"></af-icon>
                ${this.narrow ? fileLabel(job.fileName ?? name) : nothing}
                <span class="msg">${message}</span>
                <span class="btns"> ${failActions(job, this.narrow || cell.w <= (this.cutAt.get(item.key) ?? 0), (action) => this.jobAct(action, item, index))} </span>
              </div>`
            : active
              ? html`<div class="job-actions">
                  <af-icon-button tone="on-image" size="sm" icon="close" label=${t("lib.job.cancel")} @click=${() => this.jobAct("cancel", item, index)}></af-icon-button>
                </div>`
              : nothing
        }
      </div>
      <div class="caption">${bad ? html`<span class="state bad"><span class="swatch"></span>${fileLabel(job.fileName ?? name)}</span>` : html`<span class="name" data-title=${name}></span>`}</div>
    </div>`;
  }

  private renderSkeleton(key: string, cell: Cell): TemplateResult {
    return html`<div class="cell" role="gridcell" aria-hidden="true" data-skeleton=${key} style="width:${cell.w}px">
      <div class="pic" style="height:${cell.h}px"><div class="skeleton"></div></div>
      ${this.narrow ? nothing : html`<div class="sk-line"></div>`}
    </div>`;
  }

  /** One thumb is one tab stop: af-thumb sets every tile focusable, so the roving stop and the chosen state are put back after each render. */
  private syncTiles(): void {
    const first = this.layout.cells[0] ? this.items[this.layout.cells[0].index]?.key : undefined;
    const stop = this.focusKey && this.items.some((i) => i.key === this.focusKey) ? this.focusKey : first;
    for (const cell of this.cells()) {
      const thumb = cell.querySelector<HTMLElement & { selected: boolean; updateComplete: Promise<unknown> }>("af-thumb");
      if (!thumb) continue;
      const item = this.items.find((i) => i.key === cell.dataset.key);
      void thumb.updateComplete.then(() => {
        thumb.tabIndex = cell.dataset.key === stop ? 0 : -1;
        // the grid owns the selection: a click that af-thumb toggled itself but the grid did not take is undone
        if (item?.kind === "image") thumb.selected = this.selected.has(item.image.id);
      });
    }
  }

  override render(): TemplateResult {
    const l = this.layout;
    const w = this.win;
    const selecting = this.selecting || this.selected.size > 0;
    const rows = l.rows.slice(w.start, w.end);
    const style = `--gap:${l.gap}px;--row-gap:${l.rowGap}px;--caption-h:${l.captionH}px;--top-pad:${w.topPad}px;--bottom-pad:${w.bottomPad}px`;
    const cell = (c: Cell): TemplateResult => {
      const item = this.items[c.index];
      if (!item) return this.renderSkeleton(`s${c.index}`, c);
      return item.kind === "image" ? this.renderImageTile(item, c.index, c) : this.renderJobTile(item, c.index, c);
    };
    return html`<div
      class="surface ${selecting ? "selecting" : ""}"
      style=${style}
      @pointerdown=${this.onPointerDown}
      @pointermove=${(e: PointerEvent) => {
        this.onPointerMove(e);
        this.onPinch();
      }}
      @pointerup=${this.onPointerUp}
      @pointercancel=${this.onPointerUp}
    >
      <div class="grid" role="grid" aria-label=${t("lib.gridLabel")} aria-multiselectable="true" aria-rowcount=${l.rows.length}>
        ${repeat(
          rows,
          (r) => r.top,
          (r) => html`<div class="row" role="row" style="height:${r.h + l.captionH}px">${r.cells.map(cell)}</div>`,
        )}
      </div>
      ${this.marquee ? html`<div class="marquee" style="left:${this.marquee.x}px;top:${this.marquee.y}px;width:${this.marquee.w}px;height:${this.marquee.h}px"></div>` : nothing}
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "lib-grid": LibGrid;
  }
}
