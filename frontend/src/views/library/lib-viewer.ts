import { html, noChange, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { keyed } from "lit/directives/keyed.js";
import type { Album, FrameEntry, ImageEntry } from "../../api/contract";
import { ActivityController } from "../../data/activity";
import { dateFormat, dateLocale, formatNumber, t } from "../../i18n";
import { AfElement, baseStyles, emit, linkStyles } from "../../styles/base";
import { deepActiveElement, focusButton, focusQuietly, showsFocusRing } from "../../styles/focus";
import "../../components/af-button";
import "../../components/af-empty";
import "../../components/af-fields";
import type { AfField } from "../../components/af-fields";
import "../../components/af-icon-button";
import "../../components/af-menu";
import "../../components/af-resize-handle";
import type { MenuItem } from "../../components/af-menu";
import { sheetHoldsKey } from "../../components/af-sheet";
import { keptItems, keptText } from "./kept";
import { cropStyles } from "./lib-crop";
import { renderFit } from "./viewer-fit";
import { creditLine } from "./lib-credit";
import { trashable } from "./copies";
import { sendAction, trashDaysLeft } from "./logic";
import { viewerStyles } from "./lib-viewer-styles";
import "./note-strings";
import "../../components/af-icon";

const SWIPE = 56;

/** The longest title the backend takes (TITLE_MAX in const.py; a test keeps both equal). The count shows from TITLE_NOTICE short of it. */
const TITLE_MAX = 120;
const TITLE_NOTICE = 20;

/**
 * Image viewer: the picture contained on the page ground with step buttons, an info
 * column with title (renameable in place), albums, frames showing it, what each frame shows of it (the crop
 * per orientation with the frames' names and whether it is cropped), and actions. On narrow panels it is a
 * full screen layer with swipe to step, pinch to zoom, swipe down to close and an info sheet.
 */
@customElement("lib-viewer")
export class LibViewer extends AfElement {
  static override styles = [baseStyles, linkStyles, cropStyles, viewerStyles];

  @property({ attribute: false }) image?: ImageEntry;
  @property({ attribute: false }) neighbours: { prev: ImageEntry | null; next: ImageEntry | null; index: number; total: number } = { prev: null, next: null, index: 0, total: 0 };
  @property({ attribute: false }) albums: Album[] = [];
  @property({ attribute: false }) frameNames: string[] = [];
  /** Every frame, for what each orientation shows of the picture. */
  @property({ attribute: false }) frames: readonly FrameEntry[] = [];
  @property({ type: Boolean }) admin = false;
  @property({ type: Boolean, reflect: true }) narrow = false;
  @property({ attribute: false }) base = "";
  @property({ type: Boolean }) trashed = false;
  @property({ attribute: false }) sending: ReadonlySet<string> = new Set();
  /** Where closing leads when it is not the library ("Zurück zu Wohnzimmer"). */
  @property({ attribute: false }) backLabel = "";

  @state() private infoOpen = false;
  @state() private slideDir: "" | "next" | "prev" = "";
  @state() private zoom = 1;
  @state() private pan = { x: 0, y: 0 };
  @state() private gesture = false;
  /** How long the title in the field is, once it was typed in. */
  @state() private typed: number | null = null;
  @query("af-field.title") private titleInput?: AfField;
  @query(".stage") private stage?: HTMLElement;
  private pointers = new Map<number, { x: number; y: number }>();
  private start = { x: 0, y: 0, dist: 0, zoom: 1, pan: { x: 0, y: 0 } };
  /** A second finger touched: the gesture only zooms and pans, the last finger to lift is no swipe. */
  private multi = false;
  /** The title the field held when the person began: leaving it that way saves nothing, whatever was renamed elsewhere. */
  private editFrom = "";

  constructor() {
    super();
    // the library stays mounted behind the frame page: the keys are the viewer's only while it is on screen
    new ActivityController(this, {
      activate: () => window.addEventListener("keydown", this.onKey),
      deactivate: () => window.removeEventListener("keydown", this.onKey),
    });
  }

  /** A dialog's manners: the keyboard starts on the close button. */
  protected override firstUpdated(): void {
    this.focusClose();
  }

  protected override updated(changed: PropertyValues<this>): void {
    // a new picture always brings its own title: two equal stored titles would leave the typed text standing
    const before = changed.get("image") as ImageEntry | undefined;
    if (before && before.id !== this.image?.id) this.showStoredTitle();
    // a step button that leaves at either end of the list takes the focus with it
    if (this.shadowRoot!.activeElement?.matches(".step[hidden]")) this.focusClose();
  }

  private focusClose(): void {
    const from = deepActiveElement();
    const close = this.renderRoot.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>("af-icon-button.close")!;
    // the ring is for who came by keyboard: after a tap, a click or a direct link the focus moves without it
    if (from && from !== document.body && showsFocusRing(from)) focusButton(close);
    else void close.updateComplete.then(() => focusQuietly(close.shadowRoot!.querySelector("button")!));
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("image")) {
      const prev = changed.get("image") as ImageEntry | undefined;
      if (prev?.id !== this.image?.id) this.typed = null;
      if (prev && this.image && prev.id !== this.image.id) {
        this.zoom = 1;
        this.pan = { x: 0, y: 0 };
      }
      for (const n of [this.neighbours.prev, this.neighbours.next]) if (n) new Image().src = n.image_url;
    }
  }

  private onKey = (e: KeyboardEvent): void => {
    const typing = e.composedPath().some((n) => n instanceof HTMLElement && (n.isContentEditable || ["INPUT", "TEXTAREA"].includes(n.tagName)));
    if (typing || e.metaKey || e.ctrlKey || e.altKey || sheetHoldsKey(e)) return;
    if (e.key === "Escape") {
      if (this.zoom > 1) this.zoom = 1;
      else emit(this, "lib-close");
    } else if (e.key === "ArrowLeft") this.step(-1);
    else if (e.key === "ArrowRight") this.step(1);
  };

  /** Step to a neighbour; remembers the direction for the slide-in. */
  step(delta: 1 | -1): void {
    const target = delta > 0 ? this.neighbours.next : this.neighbours.prev;
    if (!target) return;
    this.slideDir = delta > 0 ? "next" : "prev";
    emit(this, "lib-step", target.id);
  }

  private showStoredTitle(): void {
    this.editFrom = this.image?.title ?? "";
    if (this.titleInput) this.titleInput.value = this.editFrom;
  }

  /** The save of picture `id` failed: its field shows the stored title again, unless the person is typing in it. */
  revertTitle(id: string): void {
    if (this.image?.id === id && this.typed === null) this.showStoredTitle();
  }

  /** Enter or leaving the field keeps a changed title; Escape has put the old one back before the field blurs. */
  private commitRename(): void {
    const image = this.image;
    if (!image) return;
    const value = this.titleInput?.value.trim() ?? "";
    if (value === this.editFrom || value === (image.title ?? "")) this.showStoredTitle();
    else emit(this, "lib-rename", { id: image.id, title: value || null });
  }

  /* ---------------------------------------------------------------- touch gestures */

  private onDown(e: PointerEvent): void {
    if ((e.target as HTMLElement).closest("af-icon-button, button")) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.stage?.setPointerCapture(e.pointerId);
    this.multi = this.pointers.size > 1;
    const pts = [...this.pointers.values()];
    this.start = { x: e.clientX, y: e.clientY, dist: pts.length === 2 ? Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y) : 0, zoom: this.zoom, pan: { ...this.pan } };
    this.gesture = true;
  }

  private onMove(e: PointerEvent): void {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...this.pointers.values()];
    if (pts.length === 2 && this.start.dist) {
      const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      this.zoom = Math.min(4, Math.max(1, (this.start.zoom * dist) / this.start.dist));
    } else if (this.zoom > 1) {
      this.pan = { x: this.start.pan.x + (e.clientX - this.start.x) / this.zoom, y: this.start.pan.y + (e.clientY - this.start.y) / this.zoom };
    }
  }

  private onUp(e: PointerEvent): void {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    const rest = [...this.pointers.values()][0];
    if (!rest) this.gesture = false;
    // the finger that stays pans from where it is, not from where the lifted one began
    else this.start = { x: rest.x, y: rest.y, dist: 0, zoom: this.zoom, pan: { ...this.pan } };
    if (this.zoom <= 1.02) {
      this.zoom = 1;
      this.pan = { x: 0, y: 0 };
    }
    if (this.multi || rest || this.zoom > 1 || e.pointerType === "mouse") return;
    const dx = e.clientX - this.start.x;
    const dy = e.clientY - this.start.y;
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy) * 1.4) this.step(dx < 0 ? 1 : -1);
    else if (dy > SWIPE * 1.6 && dy > Math.abs(dx) * 1.4) emit(this, "lib-close");
  }

  /* ---------------------------------------------------------------- render */

  private dateText(iso: string): string {
    return dateFormat(dateLocale(), { day: "numeric", month: "long" }).format(new Date(iso));
  }

  private moreItems(image: ImageEntry): MenuItem[] {
    const items: MenuItem[] = [{ id: "download", label: t("lib.menu.download"), icon: "download" }];
    if (!this.trashed && this.admin) items.push(...keptItems(this.frames, image, this.sending.has(image.id)));
    if (!this.trashed && this.admin && trashable(image)) items.push({ id: "trash", label: t("lib.menu.trash"), icon: "trash", destructive: true });
    return items;
  }

  override render(): TemplateResult | typeof nothing {
    const image = this.image;
    if (!image) return nothing;
    const title = image.title || t("common.untitled");
    const inAlbums = this.albums.filter((a) => image.albums.includes(a.id));
    const added = image.source === "starter" ? t("lib.viewer.included") : t("lib.viewer.uploaded", { date: this.dateText(image.created_at) });
    const meta = `${formatNumber(image.width)} × ${formatNumber(image.height)}, ${added}`;
    const { prev, next, index, total } = this.neighbours;
    // restoring is an admin command; a non-admin sees the trashed picture without it
    const restore = this.admin ? html`<af-button variant="primary" icon="restore" @click=${() => emit(this, "lib-restore", [image.id])}>${t("lib.trash.restore")}</af-button>` : nothing;
    // the same words as the tile: "An Büro senden" sends at once, "Senden an …" opens the dialog; without a
    // frame the dialog says why nothing can be sent
    const sendLabel = sendAction(this.frames).label;
    const send = this.trashed
      ? restore
      : html`<af-button variant="primary" icon="send" block ?loading=${this.sending.has(image.id)} @click=${() => emit(this, "lib-send", [image.id])}
          >${sendLabel || t("lib.viewer.sendTo")}</af-button
        >`;
    return html`
      <div
        class="stage"
        @pointerdown=${this.onDown}
        @pointermove=${this.onMove}
        @pointerup=${this.onUp}
        @pointercancel=${this.onUp}
        @dblclick=${() => ((this.zoom = this.zoom > 1 ? 1 : 2.4), (this.pan = { x: 0, y: 0 }))}
      >
        <div class="head">
          <af-icon-button class="close" icon="close" label=${this.backLabel || t("action.close")} shortcut="Esc" @click=${() => emit(this, "lib-close")}></af-icon-button>
          <span class="name">${title}</span>
          ${total > 1 ? html`<span class="counter" aria-live="polite">${formatNumber(index + 1)} / ${formatNumber(total)}</span>` : nothing}
        </div>
        ${
          this.trashed
            ? html`<af-empty
                class="trashed"
                headline=${t("lib.viewer.trashed")}
                text=${t("lib.viewer.trashedText", { date: this.dateText(image.trashed_at ?? image.created_at), n: trashDaysLeft(image.trashed_at, Date.now()) })}
              >
                <img
                  slot="object"
                  class="photo trashed"
                  style="--ar:${image.width / image.height};aspect-ratio:${image.width}/${image.height};background:${image.avg_color}"
                  src=${image.image_url}
                  alt=${title}
                  draggable="false"
                />
                <af-button variant="quiet" @click=${() => emit(this, "lib-close")}>${this.backLabel || t("lib.viewer.toLibrary")}</af-button>
              </af-empty>`
            : html`<div class="holder" style="--ground:${image.avg_color}">
                ${keyed(
                  image.id,
                  html`<img
                    class="photo ${this.slideDir ? `in-${this.slideDir}` : ""} ${this.gesture ? "dragging" : ""}"
                    style="--zoom:${this.zoom};--tx:${this.pan.x}px;--ty:${this.pan.y}px;--ar:${image.width / image.height};aspect-ratio:${image.width}/${image.height};background:${image.avg_color}"
                    src=${image.image_url}
                    alt=${title}
                    draggable="false"
                  />`,
                )}
              </div>`
        }
        <af-icon-button class="step prev" icon="previous" label=${t("lib.viewer.prev")} shortcut="←" ?hidden=${!prev || this.narrow} @click=${() => this.step(-1)}></af-icon-button>
        <af-icon-button class="step next" icon="next" label=${t("lib.viewer.next")} shortcut="→" ?hidden=${!next || this.narrow} @click=${() => this.step(1)}></af-icon-button>
      </div>
      <aside class=${this.infoOpen ? "open" : ""} aria-label=${t("lib.viewer.info")}>
        <div class="grabber" @click=${() => (this.infoOpen = !this.infoOpen)}>
          <af-resize-handle expandable ?expanded=${this.infoOpen} label=${t("lib.viewer.info")}></af-resize-handle><span aria-hidden="true">${t("lib.viewer.info")}</span>
        </div>
        <div>
          <af-field
            class="title"
            variant="inline"
            .value=${this.typed === null ? (image.title ?? "") : noChange}
            placeholder=${t("common.untitled")}
            accessible-name=${t("lib.viewer.rename")}
            title=${t("lib.viewer.rename")}
            maxlength=${TITLE_MAX}
            @focusin=${() => (this.editFrom = image.title ?? "")}
            @af-input=${(e: CustomEvent<string>) => (this.typed = e.detail.length)}
            @focusout=${() => {
              this.typed = null;
              this.commitRename();
            }}
          ></af-field>
          <!-- its own line, not the field's helper: the inline field hangs out of the column, and the count stands on the text edge -->
          <div class="count" aria-live="polite">${this.typed !== null && this.typed >= TITLE_MAX - TITLE_NOTICE ? t("lib.viewer.titleCount", { n: this.typed, max: TITLE_MAX }) : nothing}</div>
          <div class="meta">${meta}</div>
          ${keptText(this.frames, image.id) ? html`<div class="meta kept"><af-icon name="pin" size="16"></af-icon> ${keptText(this.frames, image.id)}</div>` : nothing}
          ${image.credit ? html`<div class="meta credit">${creditLine(image.credit)}</div>` : nothing}
        </div>
        ${
          this.frameNames.length
            ? html`<div>
                <h3>${t("lib.viewer.onFrames")}</h3>
                <div class="on">${this.frameNames.join("; ")}</div>
              </div>`
            : nothing
        }
        ${
          this.trashed && !inAlbums.length
            ? nothing
            : html`<div>
                <h3>${t("lib.viewer.albums")}</h3>
                <div class="albums">
                  ${inAlbums.map(
                    (a) =>
                      html`<div class="album-row">
                        <a
                          href="${this.base}/library/album/${encodeURIComponent(a.id)}"
                          @click=${(e: Event) => {
                            e.preventDefault();
                            emit(this, "lib-open-album", a.id);
                          }}
                          >${a.name}</a
                        >
                        ${this.trashed ? nothing : html`<af-icon-button size="sm" icon="close" label=${t("lib.viewer.removeFrom", { album: a.name })} @click=${() => emit(this, "lib-album-remove", { id: image.id, album: a.id })}></af-icon-button>`}
                      </div>`,
                  )}
                </div>
                ${this.trashed ? nothing : html`<af-button variant="quiet" size="sm" icon="plus" @click=${() => emit(this, "lib-albums", [image.id])}>${t("lib.viewer.toAlbum")}</af-button>`}
              </div>`
        }
        ${renderFit(this, image, this.frames, this.trashed)}
        <div class="actions">
          ${this.narrow ? nothing : send}
          <div class="row">
            ${this.trashed ? nothing : html`<af-button @click=${() => emit(this, "lib-edit", image.id)}>${t("lib.viewer.edit")}</af-button>`}
            <af-menu .items=${this.moreItems(image)} label=${t("action.more")} @af-select=${(e: CustomEvent<{ id: string }>) => emit(this, "lib-menu", { id: e.detail.id, image })}>
              <af-button slot="trigger" icon="more" aria-label=${t("action.more")}>${t("action.more")}</af-button>
            </af-menu>
          </div>
        </div>
      </aside>
      <div class="bar">
        ${
          this.trashed
            ? restore
            : html`<af-button variant="primary" icon="send" ?loading=${this.sending.has(image.id)} @click=${() => emit(this, "lib-send", [image.id])}>${sendLabel || t("action.send")}</af-button>
                <af-button @click=${() => emit(this, "lib-edit", image.id)}>${t("lib.viewer.edit")}</af-button>`
        }
        <af-menu .items=${this.moreItems(image)} label=${t("action.more")} @af-select=${(e: CustomEvent<{ id: string }>) => emit(this, "lib-menu", { id: e.detail.id, image })}>
          <af-icon-button slot="trigger" icon="more" label=${t("action.more")}></af-icon-button>
        </af-menu>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "lib-viewer": LibViewer;
  }
}
