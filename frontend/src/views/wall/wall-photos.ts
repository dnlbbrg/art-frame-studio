import { html, nothing, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import { customElement } from "../../define";
import type { BackgroundBox, BackgroundEntry, BackgroundMeasure } from "../../api/contract";
import { StoreController } from "../../data/store";
import { formatNumber, localName, t } from "../../i18n";
import { AfElement, baseStyles, emit } from "../../styles/base";
import { checkUpload } from "../library/logic";
import { problemOf, problemText, uploadErrorText } from "../../data/upload-errors";
import { cropStyle, defaultCrop, measuredWidth, moveBox, OWN_PHOTO_MM, PHOTO_ASPECT, PHOTO_MAX_MM, PHOTO_MIN_MM, resizeBox } from "./geometry";
import type { SegmentOption } from "../../components/af-segmented";
import "../../components/af-button";
import "../../components/af-hold-button";
import "../../components/af-fields";
import "../../components/af-resize-handle";
import "../../components/af-segmented";
import "../../components/af-sheet";
import "./strings";
import { wallPhotosStyles } from "./wall-photos-styles";
import { fallbackName, nameList, photoDeleteText, placesOn } from "./delete-text";
import { ownPhotoName } from "./model";

/** The file types the picker offers: `image/*` lets a phone offer its camera. */
export const PHOTO_ACCEPT = "image/*";

type Step = "crop" | "scale" | "free";
type Mode = "width" | "line";
type Point = "start" | "end";

/** What the editor changes before it saves. Line and free wall are fractions of the 3 : 2 crop. */
export interface PhotoDraft {
  name: string;
  crop: BackgroundBox;
  mode: Mode;
  /** Wall width in metres (mode "width"). */
  widthM: number;
  line: { x1: number; y1: number; x2: number; y2: number };
  /** Length of the line in centimetres (mode "line"). */
  lineCm: number;
  free: BackgroundBox | null;
}

/** A line across the whole photo at mid height: a measure in this form is a wall width. */
function isWidth(m: BackgroundMeasure): boolean {
  return m.x1 === 0 && m.x2 === 1 && m.y1 === m.y2;
}

/** The editor's starting point for an own photo: what is stored, or the defaults (3 m of wall, the whole photo free). */
export function draftOf(bg: BackgroundEntry, natural: { w: number; h: number } | null): PhotoDraft {
  const m = bg.measure ?? null;
  const crop = bg.crop ?? (natural ? defaultCrop(natural.w, natural.h) : { x: 0, y: 0, w: 1, h: 1 });
  const line = m && !isWidth(m) ? { x1: m.x1, y1: m.y1, x2: m.x2, y2: m.y2 } : { x1: 0.3, y1: 0.6, x2: 0.7, y2: 0.6 };
  const widthMm = m ? (measuredWidth(m) ?? OWN_PHOTO_MM) : OWN_PHOTO_MM;
  return {
    name: localName(bg.name),
    crop,
    mode: m && !isWidth(m) ? "line" : "width",
    widthM: widthMm / 1000,
    line,
    lineCm: m && !isWidth(m) ? Math.round(m.mm / 10) : Math.round((widthMm * Math.hypot(line.x2 - line.x1, (line.y2 - line.y1) / PHOTO_ASPECT)) / 10),
    free: bg.free_areas?.[0] ?? null,
  };
}

/** The measure a draft saves: a wall width is a line across the whole photo. */
export function measureOf(d: PhotoDraft): BackgroundMeasure {
  return d.mode === "width" ? { x1: 0, y1: 0.5, x2: 1, y2: 0.5, mm: Math.round(d.widthM * 1000) } : { ...d.line, mm: Math.round(d.lineCm * 10) };
}

/**
 * Own wall photos: the file picker and drop, the
 * editor (name, 3 : 2 crop, scale by wall width or a measured line, the free wall), replacing the photo and the
 * delete confirmation with the places that fall back to the default wall. It draws no page content of its own: the
 * background chooser and the place menu call `pick`, `add`, `edit` and `deletePhoto`. Fires `wall-photo-ready` once the
 * editor of a new photo closed, with its id and the `wall` it was uploaded for, so the host can put it there. Admin only.
 */
@customElement("af-wall-photos")
export class AfWallPhotos extends AfElement {
  static override styles = [baseStyles, wallPhotosStyles];

  @query("input[type=file]") private fileInput?: HTMLInputElement;
  @query(".board") private boardEl?: HTMLElement;
  /** The wall on screen. A new photo is for the one shown when it was asked for, whatever is shown once it is ready. */
  @property() wall = "";
  private pickedFor = "";
  private freshFor = "";
  /** The own photo in the editor. */
  @state() private editingId = "";
  /** The editor opened right after an upload: closing it puts the photo on the wall (`wall-photo-ready`). */
  @state() private fresh = false;
  @state() private step: Step = "crop";
  @state() private draft: PhotoDraft | null = null;
  @state() private natural: { w: number; h: number } | null = null;
  @state() private busy = false;
  @state() private uploading = false;
  @state() private uploaded: number | null = null;
  /** The file input replaces the photo in the editor instead of adding one. */
  private replacing = false;
  private drag?: {
    kind: "crop" | "free" | "crop-size" | "free-size" | Point;
    x0: number;
    y0: number;
    box?: BackgroundBox;
    line?: PhotoDraft["line"];
  };

  private readonly store = new StoreController(this);

  private entry(id: string): BackgroundEntry | undefined {
    return this.store.value.state.backgrounds.find((b) => b.id === id && !b.shipped);
  }

  /** Whether an upload is running (the chooser's tile shows it). */
  get isUploading(): boolean {
    return this.uploading;
  }

  /** Open the file picker for a new own photo. */
  pick(): void {
    this.replacing = false;
    this.pickedFor = this.wall;
    this.fileInput?.click();
  }

  /** A failed upload names its reason in words, never as a server code; a cancelled one stays silent. */
  private uploadFailed(err: unknown): void {
    const problem = problemOf(err);
    if (problem.code === "aborted") return;
    this.store.value.toast(t("wall.photo.uploadError", { reason: problemText(problem) }), { tone: "red" });
  }

  /** Upload `file` as a new own photo and open its editor. */
  async add(file: File | undefined, wall = this.wall): Promise<void> {
    if (!file || !this.store.value.state.isAdmin || this.uploading) return;
    if (checkUpload(file)) {
      this.store.value.toast(t("wall.photo.type"), { tone: "red" });
      return;
    }
    this.uploading = true;
    emit(this, "wall-photo-busy", true);
    try {
      const entry = await this.store.value.actions.uploadBackground(file, ownPhotoName(this.store.value.state.backgrounds, t("wall.photo.defaultName")));
      this.edit(entry.id, true, wall);
    } catch (err) {
      this.uploadFailed(err);
    } finally {
      this.uploading = false;
      emit(this, "wall-photo-busy", false);
    }
  }

  /** Open the editor of an own photo; `fresh` after its upload starts at the crop, otherwise at the scale. */
  edit(id: string, fresh = false, wall = ""): void {
    const bg = this.entry(id);
    if (!bg) return;
    this.editingId = id;
    this.fresh = fresh;
    this.freshFor = wall;
    this.natural = null;
    this.step = fresh || !bg.measure ? "crop" : "scale";
    this.draft = draftOf(bg, null);
  }

  /** Ask before deleting an own photo; the dialog names the places that move to the default wall. */
  private close(): void {
    const id = this.editingId;
    const fresh = this.fresh;
    this.editingId = "";
    this.draft = null;
    if (fresh && this.entry(id)) emit(this, "wall-photo-ready", { id, wall: this.freshFor });
  }

  private onFile(e: Event): void {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (this.replacing) void this.replace(file);
    else void this.add(file, this.pickedFor);
  }

  private async replace(file: File | undefined): Promise<void> {
    const bg = this.entry(this.editingId);
    if (!file || !bg) return;
    if (checkUpload(file)) {
      this.store.value.toast(t("wall.photo.type"), { tone: "red" });
      return;
    }
    this.uploading = true;
    try {
      const entry = await this.store.value.actions.uploadBackground(file, localName(bg.name), { replace: bg.id, onProgress: (share) => (this.uploaded = share) });
      const name = this.draft?.name ?? localName(entry.name);
      this.natural = null;
      this.draft = { ...draftOf(entry, null), name };
      this.step = "crop";
    } catch (err) {
      this.uploadFailed(err);
    } finally {
      this.uploading = false;
      this.uploaded = null;
    }
  }

  /** The original's size is known once it loaded: an own photo stored before crops existed gets its default crop. */
  private onOriginal(e: Event): void {
    const img = e.target as HTMLImageElement;
    if (!img.naturalWidth || this.natural) return;
    this.natural = { w: img.naturalWidth, h: img.naturalHeight };
    const bg = this.entry(this.editingId);
    if (bg && !bg.crop && this.draft)
      this.draft = {
        ...this.draft,
        crop: defaultCrop(this.natural.w, this.natural.h),
      };
  }

  private widthMm(): number | null {
    return this.draft ? measuredWidth(measureOf(this.draft)) : null;
  }

  private async save(): Promise<boolean | void> {
    const bg = this.entry(this.editingId);
    const d = this.draft;
    if (!bg || !d || this.busy || this.widthMm() === null) return;
    const name = d.name.trim();
    if (!name) return;
    const same = (a: BackgroundBox | null | undefined, b: BackgroundBox | null | undefined) =>
      !!a && !!b && ["x", "y", "w", "h"].every((k) => Math.abs(a[k as keyof BackgroundBox] - b[k as keyof BackgroundBox]) < 1e-4);
    const patch = {
      ...(name !== localName(bg.name) ? { name } : {}),
      ...(!same(d.crop, bg.crop ?? (this.natural ? defaultCrop(this.natural.w, this.natural.h) : d.crop)) ? { crop: d.crop } : {}),
      measure: measureOf(d),
      free_area: d.free,
    };
    this.busy = true;
    try {
      await this.store.value.actions.updateBackground(bg.id, patch);
      this.store.value.toast(t("wall.photo.saved"));
      this.close();
    } catch (err) {
      this.store.value.toast(t("wall.photo.error", { reason: uploadErrorText(err) }), { tone: "red" });
      return false;
    } finally {
      this.busy = false;
    }
  }

  /** Delete an own photo (`entry` knows no shipped one). Called once the button or menu item was held. */
  async deletePhoto(id: string): Promise<void> {
    const bg = this.entry(id);
    if (!bg || this.busy) return;
    const names = placesOn(this.store.value.state, bg.id);
    this.busy = true;
    try {
      const moved = await this.store.value.actions.deleteBackground(bg.id);
      const name = localName(bg.name);
      const places = nameList(names);
      const fallback = fallbackName(this.store.value.state);
      // never silent: the note says which walls now show the shipped photo
      this.store.value.toast(moved.length === 0 ? t("wall.photo.deleted", { name }) : t(moved.length === 1 ? "wall.photo.deletedOne" : "wall.photo.deletedMany", { name, places, fallback }));
      if (this.editingId === bg.id) {
        this.editingId = "";
        this.draft = null;
      }
      emit(this, "wall-photo-deleted", { id: bg.id, moved });
    } catch (err) {
      this.store.value.toast(t("wall.photo.error", { reason: uploadErrorText(err) }), { tone: "red" });
    } finally {
      this.busy = false;
    }
  }

  /* ---------------------------------------------------------------- pointer work on the photo */

  /** A pointer position as fractions of the board. */
  private at(e: PointerEvent): { x: number; y: number } {
    const r = this.boardEl?.getBoundingClientRect();
    if (!r || !r.width) return { x: 0, y: 0 };
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  }

  private start(kind: NonNullable<AfWallPhotos["drag"]>["kind"], e: PointerEvent): void {
    if (!this.draft) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const p = this.at(e);
    this.drag = {
      kind,
      x0: p.x,
      y0: p.y,
      box: kind.startsWith("crop") ? this.draft.crop : (this.draft.free ?? undefined),
      line: this.draft.line,
    };
  }

  /** Height per width of the 3 : 2 crop in fractions of the original. */
  private cropRatio(): number {
    return this.natural ? this.natural.w / this.natural.h / PHOTO_ASPECT : 1;
  }

  private onMove = (e: PointerEvent): void => {
    const drag = this.drag;
    const d = this.draft;
    if (!drag || !d) return;
    const p = this.at(e);
    const dx = p.x - drag.x0;
    const dy = p.y - drag.y0;
    if (drag.kind === "crop" && drag.box) this.draft = { ...d, crop: moveBox(drag.box, dx, dy) };
    else if (drag.kind === "crop-size" && drag.box)
      this.draft = {
        ...d,
        crop: resizeBox(drag.box, p.x, p.y, this.cropRatio()),
      };
    else if (drag.kind === "free" && drag.box) this.draft = { ...d, free: moveBox(drag.box, dx, dy) };
    else if (drag.kind === "free-size" && drag.box) this.draft = { ...d, free: resizeBox(drag.box, p.x, p.y) };
    else if (drag.kind === "start") this.draft = { ...d, line: { ...d.line, x1: p.x, y1: p.y } };
    else if (drag.kind === "end") this.draft = { ...d, line: { ...d.line, x2: p.x, y2: p.y } };
  };

  private onUp = (): void => {
    this.drag = undefined;
  };

  /** The arrow keys on a handle: 1 % a step, 10 % with Shift. */
  private nudge(kind: "crop" | "crop-size" | "free" | "free-size" | Point, e: CustomEvent<{ dx: number; dy: number; big: boolean }>): void {
    const d = this.draft;
    if (!d) return;
    const f = e.detail.big ? 0.1 : 0.01;
    const dx = e.detail.dx * f;
    const dy = e.detail.dy * f;
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    if (kind === "crop-size")
      this.draft = {
        ...d,
        crop: resizeBox(d.crop, d.crop.x + d.crop.w + dx, d.crop.y + d.crop.h + dy, this.cropRatio()),
      };
    else if (kind === "free-size" && d.free)
      this.draft = {
        ...d,
        free: resizeBox(d.free, d.free.x + d.free.w + dx, d.free.y + d.free.h + dy),
      };
    else if (kind === "start")
      this.draft = {
        ...d,
        line: {
          ...d.line,
          x1: clamp(d.line.x1 + dx),
          y1: clamp(d.line.y1 + dy),
        },
      };
    else if (kind === "end")
      this.draft = {
        ...d,
        line: {
          ...d.line,
          x2: clamp(d.line.x2 + dx),
          y2: clamp(d.line.y2 + dy),
        },
      };
  }

  /** The box keys: the arrows move a crop or a free wall. */
  private boxKey(kind: "crop" | "free", e: KeyboardEvent): void {
    const dir = (
      {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      } as const
    )[e.key as "ArrowLeft"];
    const d = this.draft;
    if (!dir || !d) return;
    e.preventDefault();
    const f = e.shiftKey ? 0.1 : 0.01;
    if (kind === "crop") this.draft = { ...d, crop: moveBox(d.crop, dir[0] * f, dir[1] * f) };
    else if (d.free) this.draft = { ...d, free: moveBox(d.free, dir[0] * f, dir[1] * f) };
  }

  /* ---------------------------------------------------------------- render */

  private pct(v: number): string {
    return `${(v * 100).toFixed(3)}%`;
  }

  private boxStyle(b: BackgroundBox): Record<string, string> {
    return {
      left: this.pct(b.x),
      top: this.pct(b.y),
      width: this.pct(b.w),
      height: this.pct(b.h),
    };
  }

  private renderBox(kind: "crop" | "free", b: BackgroundBox): TemplateResult {
    const size = kind === "crop" ? "crop-size" : "free-size";
    return html`<div
      class="box ${kind}"
      style=${styleMap(this.boxStyle(b))}
      tabindex="0"
      role="group"
      aria-label=${t(kind === "crop" ? "wall.photo.cropBox" : "wall.photo.freeBox")}
      @pointerdown=${(e: PointerEvent) => this.start(kind, e)}
      @keydown=${(e: KeyboardEvent) => this.boxKey(kind, e)}
    >
      <af-resize-handle
        corner="se"
        label=${t(kind === "crop" ? "wall.photo.cropHandle" : "wall.photo.freeHandle")}
        @pointerdown=${(e: PointerEvent) => this.start(size, e)}
        @af-nudge=${(e: CustomEvent<{ dx: number; dy: number; big: boolean }>) => this.nudge(size, e)}
      ></af-resize-handle>
    </div>`;
  }

  private renderPoint(which: Point, x: number, y: number): TemplateResult {
    return html`<span class="point" style=${styleMap({ left: this.pct(x), top: this.pct(y) })}>
      <af-resize-handle
        corner="se"
        label=${t(which === "start" ? "wall.photo.lineStart" : "wall.photo.lineEnd")}
        @pointerdown=${(e: PointerEvent) => this.start(which, e)}
        @af-nudge=${(e: CustomEvent<{ dx: number; dy: number; big: boolean }>) => this.nudge(which, e)}
      ></af-resize-handle>
    </span>`;
  }

  private renderBoard(bg: BackgroundEntry, d: PhotoDraft): TemplateResult {
    const src = bg.original_url ?? bg.url;
    const whole = this.step === "crop";
    const ar = whole ? (this.natural ? this.natural.w / this.natural.h : PHOTO_ASPECT) : PHOTO_ASPECT;
    const line = d.line;
    return html`<div class="board" style=${styleMap({ "--_ar": String(ar) })} @pointermove=${this.onMove} @pointerup=${this.onUp} @pointercancel=${this.onUp}>
      <img class=${whole ? "" : "cropped"} src=${src} alt="" draggable="false" style=${whole ? "" : styleMap(cropStyle(d.crop))} @load=${(e: Event) => this.onOriginal(e)} />
      ${whole && this.natural ? this.renderBox("crop", d.crop) : nothing}
      ${
        this.step === "scale" && d.mode === "line"
          ? html`<svg class="line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <line class="edge" x1=${line.x1 * 100} y1=${line.y1 * 100} x2=${line.x2 * 100} y2=${line.y2 * 100}></line>
                <line class="ink" x1=${line.x1 * 100} y1=${line.y1 * 100} x2=${line.x2 * 100} y2=${line.y2 * 100}></line>
              </svg>
              ${this.renderPoint("start", line.x1, line.y1)}${this.renderPoint("end", line.x2, line.y2)}`
          : nothing
      }
      ${this.step === "free" && d.free ? this.renderBox("free", d.free) : nothing}
    </div>`;
  }

  private renderScale(d: PhotoDraft): TemplateResult {
    const modes: SegmentOption[] = [
      { id: "width", label: t("wall.photo.modeWidth") },
      { id: "line", label: t("wall.photo.modeLine") },
    ];
    const mm = this.widthMm();
    return html`<p class="help">${t("wall.photo.scaleHelp")}</p>
      <af-segmented label=${t("wall.photo.scaleMode")} .options=${modes} value=${d.mode} @af-change=${(e: CustomEvent<string>) => (this.draft = { ...d, mode: e.detail as Mode })}></af-segmented>
      ${
        d.mode === "width"
          ? html`<af-field
              class="width"
              variant="value"
              label=${t("wall.photo.widthLabel")}
              helper=${t("wall.photo.widthHelp")}
              type="decimal"
              chars="4"
              stepper
              unit="m"
              .min=${PHOTO_MIN_MM / 1000}
              .max=${PHOTO_MAX_MM / 1000}
              .step=${0.1}
              .value=${String(d.widthM)}
              @af-input=${(e: CustomEvent<string>) => e.detail && (this.draft = { ...d, widthM: Number(e.detail) })}
            ></af-field>`
          : html`<p class="help">${t("wall.photo.lineHelp")}</p>
              <af-field
                class="length"
                variant="value"
                label=${t("wall.photo.lineLabel")}
                type="decimal"
                chars="4"
                stepper
                unit="cm"
                .min=${1}
                .max=${2000}
                .step=${1}
                .value=${String(d.lineCm)}
                @af-input=${(e: CustomEvent<string>) => e.detail && (this.draft = { ...d, lineCm: Number(e.detail) })}
              ></af-field>`
      }
      <p class="result ${mm === null ? "bad" : ""}" role="status">
        ${mm === null ? t("wall.photo.resultBad") : t("wall.photo.result", { m: formatNumber(mm / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}
      </p>`;
  }

  private renderFree(d: PhotoDraft): TemplateResult {
    return html`<p class="help">${t("wall.photo.freeHelp")}</p>
      <div class="row">
        ${
          d.free
            ? html`<af-button class="free-all" variant="quiet" size="sm" @click=${() => (this.draft = { ...d, free: null })}>${t("wall.photo.freeAll")}</af-button>`
            : html`<af-button class="free-mark" size="sm" icon="crop" @click=${() => (this.draft = { ...d, free: { x: 0.1, y: 0.05, w: 0.8, h: 0.6 } })}>${t("wall.photo.freeMark")}</af-button>`
        }
      </div>`;
  }

  private renderEditor(): TemplateResult | typeof nothing {
    const bg = this.entry(this.editingId);
    const d = this.draft;
    if (!bg || !d) return nothing;
    const steps: SegmentOption[] = [
      { id: "crop", label: t("wall.photo.stepCrop") },
      { id: "scale", label: t("wall.photo.stepScale") },
      { id: "free", label: t("wall.photo.stepFree") },
    ];
    const order: Step[] = ["crop", "scale", "free"];
    const last = this.step === "free";
    const ok = !!d.name.trim() && this.widthMm() !== null;
    return html`<div class="editor">
        <af-field
          class="name"
          label=${t("wall.photo.name")}
          .value=${d.name}
          maxlength="80"
          ?error=${!d.name.trim()}
          @af-input=${(e: CustomEvent<string>) => (this.draft = { ...d, name: e.detail })}
        ></af-field>
        <af-segmented class="steps" label=${t("wall.photo.steps")} .options=${steps} value=${this.step} @af-change=${(e: CustomEvent<string>) => (this.step = e.detail as Step)}></af-segmented>
        ${this.step === "crop" ? html`<p class="help">${t("wall.photo.cropHelp")}</p>` : nothing} ${this.renderBoard(bg, d)}
        ${this.step === "scale" ? this.renderScale(d) : this.step === "free" ? this.renderFree(d) : nothing}
        <div class="row photo-actions">
          <af-button
            class="replace"
            variant="quiet"
            size="sm"
            icon="camera"
            ?loading=${this.uploading}
            .progress=${this.uploaded}
            loading-label=${t("wall.uploading")}
            @click=${() => {
              this.replacing = true;
              this.fileInput?.click();
            }}
            >${t("wall.photo.replace")}</af-button
          >
          <af-hold-button class="delete" variant="destructive-quiet" size="sm" icon="trash" irreversible about=${bg.id} ?loading=${this.busy} @af-hold=${() => void this.deletePhoto(bg.id)}
            >${t("wall.photo.delete")}</af-hold-button
          >
        </div>
        <p class="help">${photoDeleteText(this.store.value.state, bg.id)}</p>
      </div>
      ${last ? nothing : html`<af-button slot="footer" class="next" @click=${() => (this.step = order[order.indexOf(this.step) + 1] ?? "free")}>${t("wall.photo.next")}</af-button>`}
      <af-button slot="footer" class="save" variant="primary" ?disabled=${!ok} ?loading=${this.busy} .action=${() => this.save()}>${t("wall.photo.save")}</af-button>`;
  }

  override render(): TemplateResult {
    return html`<input type="file" hidden accept=${PHOTO_ACCEPT} @change=${(e: Event) => this.onFile(e)} />
      <af-dialog size="lg" heading=${t("wall.photo.editTitle")} ?open=${!!this.editingId} @af-close=${() => this.close()}>${this.renderEditor()}</af-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-wall-photos": AfWallPhotos;
  }
}
