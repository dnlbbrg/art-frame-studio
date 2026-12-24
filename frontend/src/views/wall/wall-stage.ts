import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";
import type { FrameEntry, Placement } from "../../api/contract";
import { arrivalFor, hairlineFor } from "../../data/delivery";
import { frameState, EXTERNAL_CHANGE_MS } from "../../data/frame-state";
import { frameRef } from "../../data/house";
import { StoreController } from "../../data/store";
import { TickController } from "../../data/ticker";
import { currentLanguage, t } from "../../i18n";
import { AfElement, baseStyles, emit } from "../../styles/base";
import { animate, DUR, EASE, prefersReducedMotion, SHIFT, translatePx } from "../../styles/motion";
import type { AfMenu, MenuItem } from "../../components/af-menu";
import { frameLook } from "../../data/frame-specs";
import "../../components/af-frame";
import { pictureRectOf, type Rect as ScreenRect } from "../../components/af-drag-ghost";
import "../../components/af-icon-button";
import "../../components/af-menu";
import "../../components/af-resize-handle";
import "../../components/af-thumb";
import "../../components/af-wall-label";
import {
  MAX_WIDTH,
  MIN_WIDTH,
  PHOTO_ASPECT,
  clampPlacement,
  cropWindow,
  editWindow,
  heightFor,
  nudge,
  orientationOf,
  rectOf,
  rescaleWall,
  atWallScale,
  DEFAULT_SHAPE,
  type Rect,
  type Shape,
} from "./geometry";
import { shapeOf } from "../../data/frame-specs";
import { entryOffset, pad, placeWallLabel, relLuminance, sampleWall, wallGrid, WALL_SPLIT, type Box, type LabelPlacement, type WallGrid, type WallTone } from "./labels";
import { wallStageStyles } from "./wall-stage-styles";
import { contextMenuItems, frameMenuItems } from "./wall-frame-menu";
import { wallLabelState } from "./wall-label-state";
import { isDecoded, markDecoded } from "./preload";
import { snapCorner, snapMove, type Guide, type SnapContext } from "./snap";
import { BoxAspectController, wideWindow } from "./wall-wide";

type Corner = "nw" | "ne" | "sw" | "se";

/** Snap distance in screen pixels. */
const SNAP_PX = 6;
const KEY_STEP = 0.005;
const KEY_STEP_BIG = 0.03;

interface Drag {
  id: string;
  kind: "move" | "resize";
  corner?: Corner;
  pointer: number;
  startX: number;
  startY: number;
  origin: Placement;
  /** The placements as they were before the gesture: a cancelled touch goes back to them. */
  before: Placement[];
  photo: DOMRect;
  moved: boolean;
  last: Placement[];
}

export interface WallChange {
  placements: Placement[];
  /** False while a gesture is running, true when it ends (one undo step). */
  commit: boolean;
  /** Repeated key presses on one frame join one undo step. */
  coalesce?: string;
}

export type WallAction = "rotate" | "slot" | "remove" | "pick" | "details" | "move";

/**
 * The wall as a picture: the photo, the frames hanging on it at their placements, their labels, and in
 * edit mode the handles, snap guides and keyboard control. Presentation, editing and the narrow
 * crop are the same element with different properties.
 */
@customElement("af-wall-stage")
export class AfWallStage extends AfElement {
  static override styles = [baseStyles, wallStageStyles];

  /** Url of the wall photo; empty draws the plain wall. */
  @property() background = "";
  @property({ attribute: false }) placements: Placement[] = [];
  /** Millimetres of wall the photo width shows (`Place.wall_width_mm`); null takes the first placement's scale. */
  @property({ attribute: false }) wallMm: number | null = null;
  /** Default slots of the background, as snap targets. */
  @property({ attribute: false }) slots: { x: number; y: number; width: number }[] = [];
  /** Free areas of the background (`free_areas`): a frame redrawn at a new scale moves inside them. None: the whole photo. */
  @property({ attribute: false }) areas: readonly Rect[] = [];
  @property({ type: Boolean, reflect: true }) editing = false;
  @property() selected = "";
  /** Show frame labels (off on the narrow stage and in presentation). */
  @property({ type: Boolean }) labels = true;
  /** Show the in-flight hairline under a frame (off on the first-wall preview, where it would read as a leftover marker). */
  @property({ type: Boolean }) progress = true;
  /** Crop the photo to the frames at `aspect` (narrow stage, portrait presentation). */
  @property({ type: Boolean }) crop = false;
  /** Viewport aspect when cropping; the photo's own aspect otherwise. */
  @property({ type: Number }) aspect = PHOTO_ASPECT;
  /** Fill the height of the parent instead of following the width. */
  @property({ type: Boolean, reflect: true }) fill = false;
  @property({ type: Boolean, reflect: true }) touch = false;
  /** Frames react to taps (off in presentation). */
  @property({ type: Boolean }) interactive = true;
  /** False on the overview: no frame leaves it, so neither its menus nor the Delete key offer "Vom Ort entfernen". */
  @property({ type: Boolean }) removable = true;
  /** The frame an image is being dragged over. */
  @property({ attribute: "drop-target" }) dropTarget = "";
  /**
   * A picture from the tray is in the air: no frame shows its hover label (it would sit beside the frame the
   * picture morphs into), and the frame it lands on shows none until the pointer leaves it.
   */
  @property({ type: Boolean }) carrying = false;
  @property({ attribute: "place-name" }) placeName = "";
  @property({ attribute: "stage-radius" }) stageRadius = "";
  /**
   * Narrow editor: show the whole photo, and zoom to the selected frame until it is
   * large enough to grab. The window only moves when the selection changes, never under a drag.
   */
  @property({ type: Boolean }) zoom = false;

  @state() private guides: Guide[] = [];
  @state() private dragging = "";
  @state() private photoPx = { w: 0, h: 0 };
  @state() private labelPlaces: Record<string, LabelPlacement & WallTone> = {};
  /** The frame the pointer rests on (after the dwell) and the one the keyboard focus is on. */
  @state() private hovered = "";
  @state() private focused = "";
  @state() private previousBackground = "";
  @state() private loaded: Record<string, boolean> = {};
  /** Wall photos that failed to load. */
  @state() private failed: Record<string, boolean> = {};
  @state() private viewPx = 0;
  @state() private zoomWin: Rect | null = null;
  @query(".photo") private photoEl?: HTMLElement;
  @query(".viewport") private viewportEl?: HTMLElement;
  /** Where the photo was on screen before the window changed, for the FLIP of the zoom. */
  private photoBefore?: DOMRect;

  private readonly store = new StoreController(this);
  private readonly tick = new TickController(this);
  private readonly box = new BoxAspectController(
    this,
    () => this.renderRoot?.querySelector(".fit"),
    () => (this.photoBefore = this.photoEl?.getBoundingClientRect()),
  );
  private drag?: Drag;
  /** The running press began on a frame: its click is not one on bare wall, wherever the zoom moved the photo to. */
  private pressedFrame = false;
  private pinch?: { id: string; origin: Placement; before: Placement[]; dist0: number };
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private resizeObserver?: ResizeObserver;
  private labelSig = "";
  private bgTimer = 0;
  private hoverTimer = 0;
  /** Luminance grids of the wall photos by url (null: the canvas could not be read). */
  private readonly grids = new Map<string, WallGrid | null>();

  override connectedCallback(): void {
    super.connectedCallback();
    this.resizeObserver = new ResizeObserver(() => {
      this.measurePhoto();
      const w = this.viewportEl?.offsetWidth ?? 0;
      if (w !== this.viewPx) this.viewPx = w;
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resizeObserver?.disconnect();
    window.clearTimeout(this.bgTimer);
    window.clearTimeout(this.hoverTimer);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("carrying")) {
      window.clearTimeout(this.hoverTimer);
      this.hovered = "";
    }
    // a decoded background shows at once, so there is nothing to cross-fade from
    if (changed.has("background") && changed.get("background") !== undefined && changed.get("background") !== this.background && !isDecoded(this.background)) {
      this.previousBackground = (changed.get("background") as string) ?? "";
      window.clearTimeout(this.bgTimer);
      this.bgTimer = window.setTimeout(() => (this.previousBackground = ""), 420);
    }
    if (this.zoom && (changed.has("zoom") || changed.has("aspect") || changed.has("selected") || changed.has("viewPx" as keyof AfWallStage) || changed.has("editing") || !this.zoomWin)) {
      const p = this.scaled.find((x) => x.device_id === this.selected);
      const next = editWindow(p ? rectOf(p, this.shape(p.device_id)) : null, this.aspect, this.viewPx);
      if (JSON.stringify(next) !== JSON.stringify(this.zoomWin)) {
        this.photoBefore = this.photoEl?.getBoundingClientRect();
        this.zoomWin = next;
      }
    } else if (!this.zoom && this.zoomWin) {
      this.photoBefore = this.photoEl?.getBoundingClientRect();
      this.zoomWin = null;
    }
    this.style.setProperty("--aspect", String(this.windowAspect()));
    if (this.stageRadius) this.style.setProperty("--stage-radius", this.stageRadius);
    else this.style.removeProperty("--stage-radius");
  }

  protected override firstUpdated(): void {
    if (this.photoEl) this.resizeObserver?.observe(this.photoEl);
    if (this.viewportEl) this.resizeObserver?.observe(this.viewportEl);
  }

  protected override updated(): void {
    if (!this.photoPx.w) this.measurePhoto();
    this.layoutLabels();
    this.flipPhoto();
  }

  /** The zoom of the narrow editor moves the photo by transform only (FLIP), never by layout. */
  private flipPhoto(): void {
    const before = this.photoBefore;
    this.photoBefore = undefined;
    const el = this.photoEl;
    if (!before || !el || prefersReducedMotion() || !before.width) return;
    const after = el.getBoundingClientRect();
    if (!after.width) return;
    const sx = before.width / after.width;
    const sy = before.height / after.height;
    const dx = before.left - after.left;
    const dy = before.top - after.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01) return;
    void animate(
      el,
      [
        { transformOrigin: "0 0", transform: `${translatePx(dx, dy)} scale(${sx}, ${sy})` },
        { transformOrigin: "0 0", transform: "none" },
      ],
      {
        duration: DUR.slow,
        easing: EASE.out,
      },
    );
  }

  private windowAspect(): number {
    return this.box.wide ? this.box.aspect : this.crop || this.zoom ? this.aspect : PHOTO_ASPECT;
  }

  private measurePhoto(): void {
    const el = this.photoEl;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (w !== this.photoPx.w || h !== this.photoPx.h) this.photoPx = { w, h };
  }

  /* ---------------------------------------------------------------- public helpers */

  /** The frame under a screen point (for dropping an image on a frame), or null. Forgiving by 6 px on three sides, not below: the label hangs there. */
  frameAt(clientX: number, clientY: number): string | null {
    for (const el of this.renderRoot.querySelectorAll<HTMLElement>(".slot")) {
      const r = el.getBoundingClientRect();
      if (clientX >= r.left - 6 && clientX <= r.right + 6 && clientY >= r.top - 6 && clientY <= r.bottom) return el.dataset.id ?? null;
    }
    return null;
  }

  /** The picture area of a frame on screen (inside its bezel and mat), where a dragged picture lands. */
  pictureRect(id: string): ScreenRect | null {
    return pictureRectOf(this.renderRoot.querySelector<HTMLElement>(`.slot[data-id="${CSS.escape(id)}"]`));
  }

  /** Centre of a frame on screen, for the drop animation. */
  frameCentre(id: string): { x: number; y: number } | null {
    const el = this.renderRoot.querySelector<HTMLElement>(`.slot[data-id="${CSS.escape(id)}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  /** Move focus to the selected (or first) frame. */
  focusFrame(id?: string): void {
    const sel = id ? `.slot[data-id="${CSS.escape(id)}"] .hit` : ".slot .hit";
    this.renderRoot.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
  }

  /* ---------------------------------------------------------------- data helpers */

  /** Frames the user just placed on this stage (one id added, nothing removed); they play slot-in once. */
  private fresh = new Set<string>();
  private lastIds: Set<string> | null = null;
  private markFresh(ids: string[]): typeof nothing {
    const prev = this.lastIds;
    const next = new Set(ids);
    if (prev && ids.length === prev.size + 1 && [...prev].every((id) => next.has(id))) {
      this.fresh = new Set(ids.filter((id) => !prev.has(id)));
    } else if (prev && (ids.length !== prev.size || ids.some((id) => !prev.has(id)))) {
      this.fresh = new Set();
    }
    this.lastIds = next;
    return nothing;
  }

  private entry(id: string): FrameEntry | undefined {
    return this.store.value.frame(id);
  }

  /** Outer millimetres of a frame as it hangs; an unknown frame counts as the factory frame upright. */
  private shape(id: string): Shape {
    const info = this.entry(id)?.info;
    return info ? shapeOf(info) : DEFAULT_SHAPE;
  }

  /** The placements as drawn: every frame at its real outer width on the wall's one scale. */
  private get scaled(): Placement[] {
    return atWallScale(this.placements, this.shapeById, this.wallMm, false, this.areas);
  }

  private readonly shapeById = (id: string): Shape | undefined => {
    const info = this.entry(id)?.info;
    return info ? shapeOf(info) : undefined;
  };

  private contextFor(id: string): SnapContext {
    const others = this.scaled.filter((p) => p.device_id !== id && this.entry(p.device_id)).map((p) => rectOf(p, this.shape(p.device_id)));
    const slots = this.slots.map((s) => ({ x: s.x, y: s.y, w: s.width, h: heightFor(s.width, DEFAULT_SHAPE) }));
    const photo = this.photoPx;
    return { others, slots, threshold: { x: SNAP_PX / Math.max(1, photo.w), y: SNAP_PX / Math.max(1, photo.h) } };
  }

  private replace(id: string, next: Placement): Placement[] {
    return this.scaled.map((p) => (p.device_id === id ? next : p));
  }

  private change(placements: Placement[], commit: boolean, coalesce?: string): void {
    emit<WallChange>(this, "wall-change", { placements, commit, coalesce });
  }

  /* ---------------------------------------------------------------- pointer gestures */

  /** A second finger on another frame or a corner ends the first one's drag where it is: its preview must not stay unsaved. */
  private endDrag(): void {
    const d = this.drag;
    this.drag = undefined;
    this.guides = [];
    if (d?.moved) this.change(d.last, true);
  }

  private onSlotDown(e: PointerEvent, p: Placement): void {
    if (!this.interactive) return;
    if (!this.editing) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if ((e.target as HTMLElement).closest(".chips, .handle")) return;
    const id = p.device_id;
    if (this.zoom && this.selected !== id) {
      // the first tap selects and zooms; a drag in the same gesture would start on the old window
      emit(this, "wall-select", id);
      return;
    }
    if (this.selected !== id) emit(this, "wall-select", id);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const slot = e.currentTarget as HTMLElement;
    slot.setPointerCapture(e.pointerId);
    if (this.pointers.size === 2 && this.selected === id) {
      // two fingers on the selected frame: pinch to scale
      const [a, b] = [...this.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      this.pinch = { id, origin: p, before: this.drag?.before ?? this.placements, dist0: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
      this.drag = undefined;
      return;
    }
    const photo = this.photoEl?.getBoundingClientRect();
    if (!photo) return;
    this.endDrag();
    this.drag = { id, kind: "move", pointer: e.pointerId, startX: e.clientX, startY: e.clientY, origin: p, before: this.placements, photo, moved: false, last: this.scaled };
  }

  private onHandleDown(e: PointerEvent, p: Placement, corner: Corner): void {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.stopPropagation();
    e.preventDefault();
    const photo = this.photoEl?.getBoundingClientRect();
    if (!photo) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.endDrag();
    this.drag = { id: p.device_id, kind: "resize", corner, pointer: e.pointerId, startX: e.clientX, startY: e.clientY, origin: p, before: this.placements, photo, moved: false, last: this.scaled };
    this.dragging = p.device_id;
  }

  private onMove = (e: PointerEvent): void => {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinch) {
      const pts = [...this.pointers.values()];
      if (pts.length >= 2) {
        const [a, b] = pts as [{ x: number; y: number }, { x: number; y: number }];
        const factor = (Math.hypot(a.x - b.x, a.y - b.y) || 1) / this.pinch.dist0;
        const o = this.pinch.origin;
        const m = this.shape(o.device_id);
        const before = rectOf(o, m);
        const width = Math.min(Math.max(MAX_WIDTH, o.width), Math.max(Math.min(MIN_WIDTH, o.width), o.width * factor));
        const after = rectOf({ ...o, width }, m);
        const next = clampPlacement({ ...o, width, x: before.x + before.w / 2 - after.w / 2, y: before.y + before.h / 2 - after.h / 2 }, m);
        this.dragging = o.device_id;
        this.change(rescaleWall(this.scaled, next, this.shapeById), false);
      }
      return;
    }
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    if (!d.moved) {
      d.moved = true;
      this.dragging = d.id;
    }
    const m = this.shape(d.id);
    const ctx = this.contextFor(d.id);
    const snapping = !e.altKey;
    let next: Placement;
    let guides: Guide[] = [];
    if (d.kind === "move") {
      const moved = clampPlacement({ ...d.origin, x: d.origin.x + dx / d.photo.width, y: d.origin.y + dy / d.photo.height }, m);
      if (snapping) {
        const snapped = snapMove(rectOf(moved, m), ctx);
        next = clampPlacement({ ...moved, x: snapped.rect.x, y: snapped.rect.y }, m);
        guides = snapped.guides;
      } else next = moved;
    } else {
      const hpw = heightFor(1, m);
      const origin = rectOf(d.origin, m);
      const c = d.corner!;
      const sx = c.endsWith("e") ? 1 : -1;
      const sy = c.startsWith("s") ? 1 : -1;
      const anchor = { x: sx > 0 ? origin.x : origin.x + origin.w, y: sy > 0 ? origin.y : origin.y + origin.h };
      const wx = Math.max(0, sx * (origin.x + (sx > 0 ? origin.w : 0) + dx / d.photo.width - anchor.x));
      const wy = Math.max(0, sy * (origin.y + (sy > 0 ? origin.h : 0) + dy / d.photo.height - anchor.y)) / hpw;
      // a frame drawn narrower than MIN_WIDTH (or wider than MAX_WIDTH) on the wall's scale keeps that as its bound
      const [lo, hi] = [Math.min(MIN_WIDTH, d.origin.width), Math.max(MAX_WIDTH, d.origin.width)];
      let width = Math.min(hi, Math.max(lo, (wx + wy) / 2));
      if (snapping) {
        const s = snapCorner(anchor, { x: anchor.x + sx * width, y: anchor.y + sy * width * hpw }, hpw, ctx);
        width = Math.min(hi, Math.max(lo, s.width));
        guides = s.guides;
      }
      const h = width * hpw;
      next = clampPlacement({ ...d.origin, width, x: sx > 0 ? anchor.x : anchor.x - width, y: sy > 0 ? anchor.y : anchor.y - h }, m);
    }
    this.guides = guides;
    d.last = d.kind === "move" ? this.replace(d.id, next) : rescaleWall(this.scaled, next, this.shapeById);
    this.change(d.last, false);
  };

  /** A cancelled touch (a system gesture took it) puts the frames back as they were before it: no change, no undo step. */
  private onUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    const cancelled = e.type === "pointercancel";
    if (this.pinch) {
      if (this.pointers.size < 2) {
        this.change(cancelled ? this.pinch.before : this.scaled, !cancelled);
        this.pinch = undefined;
        this.dragging = "";
      }
      return;
    }
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    this.drag = undefined;
    this.guides = [];
    this.dragging = "";
    if (d.moved) this.change(cancelled ? d.before : d.last, !cancelled);
  };

  /* ---------------------------------------------------------------- keyboard */

  private onKey(e: KeyboardEvent): void {
    if (this.interactive && !this.touch && (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey))) {
      const slot = e.composedPath().find((n): n is HTMLElement => n instanceof HTMLElement && n.classList.contains("slot"));
      if (slot?.dataset.id) {
        e.preventDefault();
        const box = slot.getBoundingClientRect();
        this.openContext(slot.dataset.id, box.left + box.width / 2, box.top + box.height / 2);
      }
      return;
    }
    if (!this.editing || !this.selected || e.metaKey || e.ctrlKey) return;
    const p = this.scaled.find((x) => x.device_id === this.selected);
    if (!p) return;
    const step = e.shiftKey ? KEY_STEP_BIG : KEY_STEP;
    const m = this.shape(p.device_id);
    const move = (dx: number, dy: number): void => {
      e.preventDefault();
      this.change(this.replace(p.device_id, nudge(p, m, dx, dy)), true, `key:${p.device_id}`);
    };
    switch (e.key) {
      case "ArrowLeft":
        return move(-step, 0);
      case "ArrowRight":
        return move(step, 0);
      case "ArrowUp":
        return move(0, -step);
      case "ArrowDown":
        return move(0, step);
      case "r":
      case "R":
        e.preventDefault();
        return this.act("rotate", p.device_id);
      case "Delete":
      case "Backspace":
        if (!this.removable) return;
        e.preventDefault();
        return this.act("remove", p.device_id);
      default:
    }
  }

  @state() private contextId = "";

  private act(action: WallAction, id: string): void {
    emit(this, "wall-action", { action, id });
  }

  private menuItems(): MenuItem[] {
    return frameMenuItems(this.slots.length > 0, this.removable);
  }

  private openContext(id: string, x: number, y: number): void {
    const slot = this.renderRoot.querySelector<HTMLElement>(`.slot[data-id="${CSS.escape(id)}"]`);
    this.contextId = id;
    void this.updateComplete.then(() => {
      const hit = slot?.querySelector<HTMLElement>(".hit") ?? undefined;
      this.renderRoot.querySelector<AfMenu>("af-menu.context")?.openAt(x, y, hit);
    });
  }

  /* ---------------------------------------------------------------- labels */

  /** Labels that show, in placement order: the selected frame, the focused one, the hovered one. Nothing while dragging. */
  private shownIds(): string[] {
    if (!this.labels || this.dragging || this.carrying) return [];
    const known = new Set(this.placements.map((p) => p.device_id));
    return [...new Set([this.selected, this.focused, this.hovered])].filter((id) => id && known.has(id) && this.entry(id));
  }

  private onSlotEnter(e: PointerEvent, id: string): void {
    if (e.pointerType === "touch" || this.carrying) return;
    window.clearTimeout(this.hoverTimer);
    if (this.hovered === id) return;
    this.hoverTimer = window.setTimeout(() => (this.hovered = id), DUR.dwell);
  }

  private onSlotLeave(e: PointerEvent): void {
    if (e.pointerType === "touch") return;
    window.clearTimeout(this.hoverTimer);
    this.hoverTimer = window.setTimeout(() => (this.hovered = ""), DUR.hold);
  }

  /** Keyboard focus shows the label at once; a click focus (`:focus-visible` false) does not. */
  private onFocusIn(e: FocusEvent, id: string): void {
    let visible: boolean;
    try {
      visible = (e.target as HTMLElement).matches(":focus-visible");
    } catch {
      visible = false;
    }
    if (visible) this.focused = id;
  }

  /** A length token in pixels, measured on a hidden probe (the tokens are rem, the placement works in px). */
  private probe(name: string): number {
    return this.renderRoot.querySelector<HTMLElement>(`.probe.${name}`)?.offsetWidth ?? 0;
  }

  /** The part of the photo the viewport shows, in photo pixels. */
  private visibleBox(placed: Placement[]): Box {
    const win = this.viewWindow(placed);
    const { w, h } = this.photoPx;
    return { x: win.x * w, y: win.y * h, w: win.w * w, h: win.h * h };
  }

  /** Tone of the wall under a label: sampled from the photo, or the plain wall's own luminance. */
  private toneAt(box: Box): WallTone {
    const grid = this.grids.get(this.background);
    if (grid) return sampleWall(grid, box, this.photoPx);
    if (this.background) return { tone: "ink", mixed: false };
    const wall = getComputedStyle(this).getPropertyValue("--af-surface-wall").trim();
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(wall);
    const lum = m ? relLuminance(parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)) : 1;
    return { tone: lum > WALL_SPLIT ? "ink" : "paper", mixed: false };
  }

  /** Measure the shown labels and place each beside its frame, off every frame, mark and earlier label. */
  private layoutLabels(): void {
    const ids = this.shownIds();
    if (!ids.length || !this.photoPx.w) return;
    const placed = this.scaled.filter((p) => this.entry(p.device_id));
    const { w: pw, h: ph } = this.photoPx;
    const boxOf = (p: Placement): Box => {
      const r = rectOf(p, this.shape(p.device_id));
      return { x: r.x * pw, y: r.y * ph, w: r.w * pw, h: r.h * ph };
    };
    const frames = new Map(placed.map((p) => [p.device_id, boxOf(p)]));
    const gap = this.probe("gap");
    const inset = this.probe("inset");
    const tight = this.probe("tight");
    const photo = this.photoEl?.getBoundingClientRect();
    // the failure marks and the selected frame's buttons stay in sight
    const marks: Box[] = photo
      ? [...this.renderRoot.querySelectorAll<HTMLElement>(".mark, .chips")].map((m) => {
          const r = m.getBoundingClientRect();
          return { x: r.left - photo.left, y: r.top - photo.top, w: r.width, h: r.height };
        })
      : [];
    const bounds = this.visibleBox(placed);
    const next: Record<string, LabelPlacement & WallTone> = { ...this.labelPlaces };
    const hung: Box[] = [];
    const sig: unknown[] = [pw, ph, bounds, gap, inset];
    for (const id of ids) {
      const label = this.renderRoot.querySelector<HTMLElement>(`af-wall-label[data-id="${CSS.escape(id)}"]`);
      const frame = frames.get(id);
      if (!label || !frame) continue;
      const size = { w: label.offsetWidth, h: label.offsetHeight };
      if (!size.w) {
        // not rendered yet: place it as soon as it is
        const el = label as unknown as { hasUpdated?: boolean; updateComplete?: Promise<unknown> };
        if (!el.hasUpdated) void el.updateComplete?.then(() => this.requestUpdate());
        continue;
      }
      const others = [...frames].filter(([k]) => k !== id).map(([, b]) => pad(b, inset));
      const spot = placeWallLabel(frame, size, bounds, [...others, ...marks, ...hung.map((b) => pad(b, tight))], { gap, inset });
      const box = { x: spot.x, y: spot.y, w: size.w, h: size.h };
      hung.push(box);
      next[id] = { ...spot, ...this.toneAt(box) };
      sig.push(id, spot, next[id]!.tone, next[id]!.mixed);
    }
    const key = JSON.stringify(sig);
    if (key === this.labelSig) return;
    this.labelSig = key;
    this.labelPlaces = next;
  }

  /* ---------------------------------------------------------------- render */

  private renderBackground(): TemplateResult {
    const layer = (url: string, cls: string): TemplateResult =>
      html`<div class="bg ${cls}">
        <img
          class=${this.loaded[url] || isDecoded(url) ? "loaded" : ""}
          src=${url}
          alt=""
          draggable="false"
          @error=${() => {
            this.failed = { ...this.failed, [url]: true };
            emit(this, "wall-photo-failed", url);
          }}
          @load=${(e: Event) => {
            markDecoded(url);
            // the wall photo is a signed path on the panel's own origin, so its canvas can be read
            if (!this.grids.has(url)) this.grids.set(url, wallGrid(e.target as HTMLImageElement));
            this.labelSig = "";
            this.loaded = { ...this.loaded, [url]: true };
          }}
        />
      </div>`;
    const photo = (url: string, cls: string): TemplateResult => (this.failed[url] ? html`<div class="bg"><div class="plain"></div></div>` : layer(url, cls));
    return html`${this.previousBackground ? photo(this.previousBackground, "prev") : nothing}
    ${this.background ? photo(this.background, "current") : html`<div class="bg"><div class="plain"></div></div>`}`;
  }

  private renderGuide(g: Guide): TemplateResult {
    const pct = (n: number): string => `${(n * 100).toFixed(3)}%`;
    if (g.kind === "line") {
      const style = g.axis === "x" ? { left: pct(g.pos), top: pct(g.from), height: pct(g.to - g.from) } : { top: pct(g.pos), left: pct(g.from), width: pct(g.to - g.from) };
      return html`<div class="guide ${g.axis} ${g.dashed ? "dashed" : ""}" style=${styleMap(style)}></div>`;
    }
    const style = g.axis === "x" ? { left: pct(g.from), width: pct(g.to - g.from), top: pct(g.at) } : { top: pct(g.from), height: pct(g.to - g.from), left: pct(g.at) };
    // a horizontal span (axis x) is drawn as a horizontal line, so it uses the y line style
    return html`<div class="guide gap ${g.axis === "x" ? "y" : "x"}" style=${styleMap(style)}></div>`;
  }

  private renderSlot(p: Placement, index: number): TemplateResult | typeof nothing {
    const store = this.store.value;
    const entry = this.entry(p.device_id);
    if (!entry) return nothing;
    const info = entry.info;
    const now = this.tick.now;
    const delivery = store.activeDelivery(info.device_id);
    const external = store.state.externalChange[info.device_id];
    const state = frameState({ entry, delivery, externalAt: external, nowMs: now });
    const hairline = this.progress ? hairlineFor(delivery, entry.confirm_stats, now) : null;
    const online = entry.status?.online;
    const imageState = !entry.status ? "loading" : online === false ? "offline" : entry.current_url ? "idle" : "empty";
    const orientation = orientationOf(info.mounting);
    const r = rectOf(p, this.shape(info.device_id));
    const selected = this.selected === info.device_id;
    const showHandles = this.editing && selected;
    const name = frameRef(entry, store.state.frames, store.state.home, currentLanguage());
    const room = this.roomOf(info.area_id);
    const roomText = room ? this.roomText(room) : "";
    const aria = room
      ? entry.current_title
        ? t("wall.frameAria", { name, room: roomText, title: entry.current_title, state: state.text })
        : t("wall.frameAriaNoTitle", { name, room: roomText, state: state.text })
      : entry.current_title
        ? t("wall.frameAriaNoRoom", { name, title: entry.current_title, state: state.text })
        : t("wall.frameAriaNoRoomNoTitle", { name, state: state.text });
    const mark = wallLabelState(entry, delivery, store.lastDelivery(info.device_id), store.state.dismissed).kind;
    const style = { left: `${(p.x * 100).toFixed(3)}%`, top: `${(p.y * 100).toFixed(3)}%`, width: `${(p.width * 100).toFixed(3)}%` };
    void index;
    const chipsBelow = r.y < 0.1;
    return html`<div
      class="slot ${this.fresh.has(info.device_id) ? "fresh" : ""} ${selected ? "selected" : ""} ${this.dragging === info.device_id ? "dragging" : ""} ${this.dropTarget === info.device_id ? "drop" : ""}"
      data-id=${info.device_id}
      style=${styleMap(style)}
      @pointerdown=${(e: PointerEvent) => this.onSlotDown(e, p)}
      @pointerenter=${(e: PointerEvent) => this.onSlotEnter(e, info.device_id)}
      @pointerleave=${(e: PointerEvent) => this.onSlotLeave(e)}
      @contextmenu=${(e: MouseEvent) => this.onContext(e, info.device_id)}
    >
      <af-thumb
        class="hit"
        bare
        ?pressed=${this.interactive}
        ?selected=${selected}
        ?disabled=${!this.interactive}
        label=${aria}
        @focusin=${(e: FocusEvent) => this.onFocusIn(e, info.device_id)}
        @focusout=${() => this.focused === info.device_id && (this.focused = "")}
        @click=${(e: MouseEvent) => {
          e.stopPropagation();
          if (!this.interactive) return;
          // editing selects on pointer down; this covers the keyboard
          if (this.editing) {
            if (!selected) emit(this, "wall-select", info.device_id);
          } else emit(this, "wall-select", selected ? "" : info.device_id);
        }}
      >
        <div class="lift" slot="media">
          <af-frame
            shadow
            orientation=${orientation}
            gen=${frameLook(info).gen}
            size=${frameLook(info).size}
            color=${frameLook(info).color}
            src=${entry.current_url ?? ""}
            avg-color=${entry.avg_color ?? ""}
            alt=${entry.current_title ?? ""}
            .mat=${info.mat_percent}
            state=${imageState}
            hairline=${hairline?.color ?? ""}
            hairline-fill=${hairline?.fill ?? 1}
            .arrival=${this.progress ? arrivalFor(store.lastDelivery(info.device_id), entry.confirm_stats, now) : null}
            .sweep=${external === undefined || now - external > EXTERNAL_CHANGE_MS}
          ></af-frame>
        </div>
      </af-thumb>
      ${mark === "failed" ? html`<span class="mark failed" aria-hidden="true"></span>` : nothing}
      ${
        showHandles
          ? html`<div class="handles">
                ${(["nw", "ne", "sw", "se"] as const).map(
                  (c) =>
                    html`<af-resize-handle
                      corner=${c}
                      pointer-only
                      label=${t("wall.resizeHandle", { frame: info.name })}
                      @pointerdown=${(e: PointerEvent) => this.onHandleDown(e, p, c)}
                    ></af-resize-handle>`,
                )}
              </div>
              <div class="chips ${chipsBelow ? "below" : ""}" role="group" aria-label=${t("wall.frameOptions", { frame: info.name })}>
                <af-icon-button size="sm" tone="on-image" icon="rotate" label=${t("wall.rotateFrame", { frame: info.name })} @click=${() => this.act("rotate", info.device_id)}></af-icon-button>
                ${
                  this.touch
                    ? html`<af-icon-button
                        size="sm"
                        tone="on-image"
                        icon="more"
                        label=${t("wall.frameOptions", { frame: info.name })}
                        @click=${() => emit(this, "wall-menu", info.device_id)}
                      ></af-icon-button>`
                    : html`<af-menu
                        anchor=".slot"
                        placement="bottom-end"
                        distance="14"
                        .items=${this.menuItems()}
                        label=${t("wall.frameOptions", { frame: info.name })}
                        @af-select=${(e: CustomEvent<{ id: WallAction }>) => this.act(e.detail.id, info.device_id)}
                      >
                        <af-icon-button slot="trigger" size="sm" tone="on-image" icon="more" label=${t("wall.frameOptions", { frame: info.name })}></af-icon-button>
                      </af-menu>`
                }
              </div>`
          : nothing
      }
    </div>`;
  }

  /** The options of a frame, for the owner's bottom sheet on touch. */
  frameMenu(): MenuItem[] {
    return this.menuItems();
  }

  private onContext(e: MouseEvent, id: string): void {
    if (!this.interactive) return;
    if (this.touch) {
      // a long press: the owner's bottom sheet, in view mode too (browsers without a long press contextmenu keep the kebab)
      if (!this.store.value.state.isAdmin) return;
      e.preventDefault();
      emit(this, "wall-menu", id);
      return;
    }
    e.preventDefault();
    if (this.editing && this.selected !== id) emit(this, "wall-select", id);
    this.openContext(id, e.clientX, e.clientY);
  }

  /** The room of a frame by area id, with its floor, as the house page orders them. */
  private roomOf(areaId: string | null | undefined): { area: string; floor: string | null } | null {
    if (!areaId) return null;
    for (const section of this.store.value.house().sections) {
      const room = section.rooms.find((r) => r.area.area_id === areaId);
      if (room) return { area: room.area.name, floor: section.floor?.name ?? null };
    }
    return null;
  }

  /** "Büro" or, in a home with more than one floor, "Büro, Erdgeschoss". */
  private roomText(room: { area: string; floor: string | null }): string {
    return room.floor && this.store.value.state.home.floors.length > 1 ? `${room.area}, ${room.floor}` : room.area;
  }

  private renderLabel(p: Placement): TemplateResult | typeof nothing {
    const store = this.store.value;
    const entry = this.entry(p.device_id);
    if (!entry) return nothing;
    const place = this.labelPlaces[p.device_id];
    const room = this.roomOf(entry.info.area_id);
    const state = wallLabelState(entry, store.activeDelivery(p.device_id), store.lastDelivery(p.device_id), store.state.dismissed);
    const off = place ? entryOffset(place.side, SHIFT.menu) : { dx: 0, dy: 0 };
    const shown = this.shownIds().includes(p.device_id);
    return html`<af-wall-label
      class="${shown ? "on" : ""} ${p.device_id === this.selected ? "selected" : ""}"
      data-id=${p.device_id}
      name=${frameRef(entry, store.state.frames, store.state.home, currentLanguage())}
      .area=${room?.area ?? null}
      .floor=${room?.floor ?? null}
      .floors=${store.state.home.floors.length}
      .kind=${state.kind}
      text=${state.text}
      tone=${place?.tone ?? "ink"}
      ?mixed=${place?.mixed ?? false}
      ?narrow=${this.touch}
      style=${styleMap({ left: place ? `${place.x.toFixed(1)}px` : "0", top: place ? `${place.y.toFixed(1)}px` : "0", "--dx": `${off.dx}px`, "--dy": `${off.dy}px` })}
    ></af-wall-label>`;
  }

  /**
   * The frames drop onto the wall one after another (first run): 90 ms
   * apart, 320 ms ease-out without overshoot. Under reduced motion they only fade in.
   */
  async dropIn(): Promise<void> {
    await this.updateComplete;
    const lifts = [...this.renderRoot.querySelectorAll<HTMLElement>(".slot .lift")];
    await Promise.all(
      lifts.map((el, i) =>
        animate(
          el,
          [
            { opacity: 0, transform: `translateY(${-SHIFT.push}px)` },
            { opacity: 1, transform: "none" },
          ],
          {
            duration: DUR.image,
            easing: EASE.out,
            delay: i * 90,
            fill: "backwards",
          },
        ),
      ),
    );
  }

  /** The part of the photo the viewport shows, as fractions: the zoom window, the crop to the frames, or all of it. */
  private viewWindow(placed: Placement[]): Rect {
    if (this.zoom && this.zoomWin) return this.zoomWin;
    const wide = this.box.wide;
    if (!wide && !this.crop) return { x: 0, y: 0, w: 1, h: 1 };
    const boxes = placed.map((p) => rectOf(p, this.shape(p.device_id)));
    return wide ? wideWindow(boxes, this.box.aspect) : cropWindow(boxes, this.aspect);
  }

  override render(): TemplateResult {
    const store = this.store.value;
    const placed = this.scaled.filter((p) => store.frame(p.device_id));
    const win = this.viewWindow(placed);
    const photoStyle = {
      left: `${((-win.x / win.w) * 100).toFixed(4)}%`,
      top: `${((-win.y / win.h) * 100).toFixed(4)}%`,
      width: `${(100 / win.w).toFixed(4)}%`,
      height: `${(100 / win.h).toFixed(4)}%`,
    };
    const missing = !!this.background && !!this.failed[this.background];
    return html`<div
      class="fit"
      @pointerdown=${(e: PointerEvent) => (this.pressedFrame = !!(e.target as HTMLElement).closest(".slot"))}
      @click=${(e: MouseEvent) => {
        // a press and click on bare wall clear the selection; a frame and the context menu are not the wall
        const wall = !this.pressedFrame && !e.composedPath().some((n) => n instanceof Element && n.matches(".slot, af-menu"));
        this.pressedFrame = false;
        if (this.interactive && wall) emit(this, "wall-select", "");
      }}
    >
      <div
        class="viewport ${this.editing ? "edit" : ""} ${this.zoom ? "zoom" : ""} ${this.labels ? "" : "labels-off"} ${missing ? "missing" : ""}"
        role="group"
        aria-label=${t("wall.stage", { place: this.placeName })}
        @keydown=${this.onKey}
        @pointermove=${this.onMove}
        @pointerup=${this.onUp}
        @pointercancel=${this.onUp}
      >
        <div class="probes" aria-hidden="true"><i class="probe gap"></i><i class="probe inset"></i><i class="probe tight"></i></div>
        <div class="photo ${this.background ? "on-photo" : ""}" style=${styleMap(photoStyle)}>
          ${this.renderBackground()}
          <div class="layer">
            ${this.markFresh(placed.map((p) => p.device_id))}${repeat(
              placed,
              (p) => p.device_id,
              (p, i) => this.renderSlot(p, i),
            )}
            ${this.labels ? placed.map((p) => this.renderLabel(p)) : nothing}
            <div class="guides" aria-hidden="true">${this.guides.map((g) => this.renderGuide(g))}</div>
          </div>
        </div>
      </div>
      <af-menu
        class="context"
        .items=${contextMenuItems(this.store.value.state.isAdmin, this.slots.length > 0, this.removable)}
        label=${t("wall.frameOptions", { frame: this.store.value.frame(this.contextId)?.info.name ?? "" })}
        @af-select=${(e: CustomEvent<{ id: WallAction }>) => this.act(e.detail.id, this.contextId)}
      ></af-menu>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-wall-stage": AfWallStage;
  }
}
