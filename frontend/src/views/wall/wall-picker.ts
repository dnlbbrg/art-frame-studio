import { css, html, nothing, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { wallPickerGridStyles } from "./wall-picker-grid-styles";
import { wallPickerStripStyles } from "./wall-picker-strip-styles";
import { customElement } from "../../define";
import type { ImageEntry } from "../../api/contract";
import { StoreController, errorReason, type LibraryQuery } from "../../data/store";
import { uploadAll } from "../frames/upload-all";
import { TickController } from "../../data/ticker";
import { budgetExhaustedText, t } from "../../i18n";
import { AfElement, baseStyles, emit, FrameRead, shimmerStyles } from "../../styles/base";
import { SIZE } from "../../styles/sizes";
import type { MenuItem } from "../../components/af-menu";
import "../../components/af-button";
import "../../components/af-empty";
import "../../components/af-fields";
import "../../components/af-icon";
import "../../components/af-icon-button";
import "../../components/af-menu";
import "../../components/af-notice";
import "../../components/af-send-button";
import "../../components/af-sheet";
import "../../components/af-thumb";
import { beginDrag, pictureOf, rectOf, type DragSession, type DropHit } from "../../components/af-drag-ghost";
import "./strings";
import { scrollArrow, scrollArrowStyles } from "./scroll-arrow";
import { naturalRatio, visibleRuns } from "./model";

const ALL = "__all";
/** Strip tiles: 72 px tall, 8 px apart. Widths per orientation, for the virtual window. */
const TILE_GAP = SIZE.stripGap;
/** The strip's tile height (as `.tile` in CSS); a tile is as wide as its ratio makes it. */
const TILE_H = (SIZE.thumbLg * 3) / 4;

export interface WallDrag {
  imageId: string;
  x: number;
  y: number;
  phase: "start" | "move" | "drop" | "cancel";
}

/**
 * The image tray of the wall: "Für <frame>" with the album menu and search,
 * a strip of tiles in the frame's orientation, and the send button. `layout="grid"` is the narrow
 * picker sheet (the picker renders the sheet itself): three columns, the send control in the sheet footer. Tiles can be dragged onto a frame; the
 * owner resolves the frame and calls `finishDrag` and `send`.
 */
@customElement("af-wall-picker")
export class AfWallPicker extends AfElement {
  static override styles = [
    baseStyles,
    shimmerStyles,
    scrollArrowStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        /* the content column's edge (OWN2): the tray's contents line up with every other view */
        --_inline: var(--af-edge);
      }
      /* the strip (wide and medium): 104 px, "Für" column, tiles, send with its reason. The tray
         has the whole row: the delivery dock floats above it (the wall view lifts it), so the strip
         always keeps room for tiles (WALL-1, WALL-2). */
      .tray {
        display: grid;
        /* the "Für" column takes a quarter of the tray between its two limits, so on a tight tray the strip gets the room
           the send column does not need, and not the "Für" column */
        grid-template-columns: clamp(var(--af-tile-min), 26%, var(--af-tile-max)) minmax(var(--af-tile-max), 1fr) auto;
        align-items: center;
        gap: var(--af-space-6);
        height: calc(var(--af-thumb-lg) + var(--af-space-2));
        padding: 0 var(--_inline);
        background: var(--af-surface-raised);
        border-top: var(--af-border);
      }
      .for {
        display: flex;
        flex-direction: column;
        gap: var(--af-space-1);
        min-width: 0;
      }
      .for-line {
        display: flex;
        align-items: baseline;
        gap: var(--af-space-2);
        min-width: 0;
      }
      .for .meta {
        flex: none;
        font: var(--af-type-meta);
        color: var(--af-text-2);
      }
      .for .name {
        min-width: 0;
        overflow: hidden;
        font: var(--af-type-ui-strong);
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      /* the steps without a frame: a whole sentence, wrapped rather than cut */
      .for .name.none {
        color: var(--af-text-2);
        font: var(--af-type-ui);
        white-space: normal;
        text-wrap: balance;
      }
      .for .tag {
        flex: none;
        font: var(--af-type-meta);
        color: var(--af-danger-text);
      }
      .tools {
        display: flex;
        align-items: center;
        gap: var(--af-space-1);
        min-width: 0;
      }
      /* the album button's box (its hover layer) starts on the text edge above, never outside it */
      .tools af-field {
        flex: 1;
        min-width: 0;
      }
      .tile {
        flex: none;
        height: calc(var(--af-thumb-lg) * 3 / 4);
        aspect-ratio: 3 / 4;
        scroll-snap-align: start;
        touch-action: pan-x;
        /* a finger holds a picture to lift it: no text selection and no system image menu under that hold */
        user-select: none;
        -webkit-user-select: none;
        -webkit-touch-callout: none;
      }
      :host([orientation="landscape"]) .tile {
        aspect-ratio: 4 / 3;
      }
      /* the shared skeleton look: sunken block, travelling highlight, pulse under reduced motion */
      .tile.skeleton {
        border-radius: var(--af-radius-xs);
        background: var(--af-surface-sunken);
        cursor: default;
      }
      /* a statement or an error spans the whole grid instead of squeezing into one tile cell */
      .grid > :is(af-empty, af-inline-error) {
        grid-column: 1 / -1;
      }
      .note {
        display: flex;
        align-items: center;
        gap: var(--af-space-3);
        min-width: 0;
        font: var(--af-type-ui);
        color: var(--af-text-2);
      }
      .note strong {
        color: var(--af-text);
        font: var(--af-type-ui-strong);
      }
      .sentinel {
        flex: none;
        width: var(--af-line-w);
      }
      /* tiles that fit spread over the whole strip, so the row of pictures runs up to the send column (the page's
         edges); a strip that scrolls has no free room and keeps its gap. The sentinel tucks under the last tile. */
      .strip > .tile:not(:last-of-type) {
        margin-inline-end: auto;
      }
      .strip > .sentinel {
        margin-inline-start: calc(-1 * (var(--af-space-2) + var(--af-line-w)));
      }
      .send {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: var(--af-space-2);
        min-width: 0;
        /* room for two lines of reason under the button in every state, so the button keeps its place when the hint gives way to a notice */
        min-height: calc(var(--af-control-h) + var(--af-space-2) + var(--af-space-10) + var(--af-space-1));
      }
      /* the reason a disabled send waits for, or how else to send: a disabled control says why */
      /* wraps instead of clamping: the reason is always readable in full */
      .send af-send-button {
        max-width: 100%;
      }
      /* a lost connection: the sentence wraps under the button at the hint's width, so the strip and the button keep their place */
      .send af-notice {
        max-width: var(--af-tooltip-max);
        padding: 0;
      }
      .why {
        max-width: var(--af-tooltip-max);
        font: var(--af-type-meta);
        color: var(--af-text-2);
        text-align: right;
        text-wrap: balance;
      }
      .why.alert {
        color: var(--af-danger-text);
      }
    `,
    wallPickerStripStyles,
    wallPickerGridStyles,
  ];

  /** The frame the next image goes to. */
  @property({ attribute: "frame-id" }) frameId = "";
  @property({ reflect: true }) layout: "strip" | "grid" = "strip";
  /** No wall yet (the plain row of a member): the frame to send to is chosen in the row, not on a wall. */
  @property({ type: Boolean, attribute: "no-wall" }) noWall = false;
  /** Grid layout only: the picker sheet is open. Closing asks the owner with `wall-close`. */
  @property({ type: Boolean }) open = false;
  /** Grid layout only: the sheet steps aside while a picture is carried out of it onto the wall. */
  @property({ type: Boolean }) aside = false;
  /** The target frame's orientation: tiles show the matching crop. */
  @property({ reflect: true }) orientation: "portrait" | "landscape" = "portrait";

  @state() private album = ALL;

  /**
   * A tile's shape: the chosen frame's crop, so the tile shows what the frame will show; without a chosen frame the
   * picture's own shape in the strip (a landscape picture never reads as portrait) and a square in the sheet's grid.
   */
  private tileRatio(image: ImageEntry): number {
    if (this.frameId) return this.orientation === "landscape" ? 4 / 3 : 3 / 4;
    return this.layout === "grid" ? 1 : naturalRatio(image);
  }
  @state() private query = "";
  @state() private searchOpen = false;
  @state() private picked = "";
  @state() private sending = false;
  /** No frame chosen: the picture the "Senden an" dialog of the library sends; that dialog loads on first use. */
  @state() private sendImage: ImageEntry | null = null;
  @state() private sendLoaded = false;
  @state() private edge = { start: true, end: false };
  @state() private viewport = { left: 0, width: 800 };
  @query(".strip") private stripEl?: HTMLElement;
  @query(".sentinel") private sentinel?: HTMLElement;
  @query("af-field") private field?: HTMLElement;
  @query(".search-toggle") private searchToggle?: HTMLElement;

  private readonly store = new StoreController(this);
  /** Re-renders the budget countdown in the send reason. */
  private readonly tick = new TickController(this);
  private observer?: IntersectionObserver;
  private searchTimer = 0;
  @state() private uploaded: number | null = null;
  @query("input[type=file]") private fileInput?: HTMLInputElement;

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("keydown", this.onKeydown);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.observer?.disconnect();
    window.clearTimeout(this.searchTimer);
    // a picture landing in a frame hangs in the wall view's root (the sheet closed by its send takes this picker
    // away mid-landing): it finishes its landing there; anything else ends with the picker
    if (!(this.dragHost && this.drag?.state === "ending")) this.drag?.abort();
  }

  private get libraryQuery(): LibraryQuery {
    return { view: "all", album: this.album === ALL ? null : this.album, query: this.query };
  }

  protected override willUpdate(): void {
    const store = this.store.value;
    // an empty result is a result: only fetch when nothing was asked for yet
    if (this.layout === "grid" && !this.open) return;
    if (store.state.status === "ready" && !store.library(this.libraryQuery)) void store.loadLibrary(this.libraryQuery);
  }

  protected override updated(): void {
    this.observer?.disconnect();
    const sentinel = this.sentinel;
    if (sentinel) {
      this.observer = new IntersectionObserver(
        (entries) => {
          const cache = this.store.value.library(this.libraryQuery);
          if (entries.some((e) => e.isIntersecting) && cache && !cache.done && !cache.loading && !cache.error) {
            void this.store.value.loadLibrary(this.libraryQuery, true);
          }
        },
        { rootMargin: "0px 240px 400px 0px" },
      );
      this.observer.observe(sentinel);
    }
    // every render can change the strip's content (skeletons, tiles, a filter): the edges and the tile window follow it
    this.edgeRead.request();
  }

  /* ---------------------------------------------------------------- selection and sending */

  private images(): ImageEntry[] {
    return this.store.value.library(this.libraryQuery)?.images ?? [];
  }

  /** Why sending is not possible right now; `alert` when the cause is outside the user's choice. */
  private blocked(): { text: string; alert: boolean } | null {
    const store = this.store.value;
    if (!store.state.connected) return { text: t("wall.sendDisabledLost"), alert: true };
    if (store.budgetExhausted()) return { text: budgetExhaustedText(new Date(this.tick.now)), alert: true };
    // without a chosen frame a picked picture still sends: the button asks for the frames in the library's dialog
    if (!this.picked) return { text: t(this.frameId ? "wall.sendDisabledImage" : "wall.sendDisabledFrame"), alert: false };
    return null;
  }

  private disabledReason(): string {
    return this.blocked()?.text ?? "";
  }

  /** The empty library's upload: into the album on screen, then the strip loads again. */
  private async upload(files: readonly File[]): Promise<void> {
    if (!this.store.value.state.isAdmin || !files.length || this.uploaded !== null) return;
    const store = this.store.value;
    this.uploaded = 0;
    const done = await uploadAll(store, files, this.album === ALL ? null : this.album, (share) => (this.uploaded = share));
    this.uploaded = null;
    if (done.length) {
      store.invalidateLibrary(this.libraryQuery);
      void store.loadLibrary(this.libraryQuery);
    }
  }

  /** Send an image to a frame (also used by the drop on the wall). */
  async send(imageId: string, deviceId: string): Promise<boolean> {
    const store = this.store.value;
    if (this.sending) return false;
    this.sending = true;
    try {
      await store.actions.send({ image_ids: [imageId], targets: [deviceId], fit: "cover" });
      this.closeSearch();
      emit(this, "wall-sent", { imageId, deviceId });
      return true;
    } catch (err) {
      store.toast(t("wall.sendFailed", { reason: errorReason(err) }), { tone: "red" });
      return false;
    } finally {
      this.sending = false;
    }
  }

  private sendPicked = (): void => {
    if (!this.picked || this.disabledReason()) return;
    if (this.frameId) void this.send(this.picked, this.frameId);
    else this.openSendDialog();
  };

  /** No frame chosen: the picked picture goes to the frames ticked in the library's "Senden an" dialog. */
  private openSendDialog(): void {
    const image = this.images().find((i) => i.id === this.picked);
    if (!image) return;
    this.sendImage = image;
    if (!this.sendLoaded) void import("../library/lib-send").then(() => (this.sendLoaded = true));
  }

  private renderSendDialog(): TemplateResult | typeof nothing {
    if (!this.sendLoaded) return nothing;
    const close = (): void => {
      this.sendImage = null;
    };
    // no toast on sent: the dock's ticket carries the delivery; the sheet closes as after a send to a chosen frame
    return html`<lib-send
      ?open=${!!this.sendImage}
      .images=${this.sendImage ? [this.sendImage] : []}
      .preselect=${[]}
      @lib-close=${close}
      @lib-sent=${() => {
        close();
        this.picked = "";
        this.closeSearch();
        if (this.layout === "grid") emit(this, "wall-close");
      }}
      @lib-schedule=${() => {
        close();
        emit(this, "wall-schedule");
      }}
    ></lib-send>`;
  }

  private pick(id: string): void {
    this.picked = this.picked === id ? "" : id;
  }

  private onTileKey(e: KeyboardEvent, id: string): void {
    if (e.key === "Enter" && this.picked === id) {
      e.preventDefault();
      this.sendPicked();
    }
  }

  /* ---------------------------------------------------------------- strip scrolling */

  private readonly edgeRead = new FrameRead(this, () => this.syncEdge());
  private syncEdge = (): void => {
    const el = this.stripEl;
    if (!el) return;
    const edge = { start: el.scrollLeft <= 2, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 };
    if (edge.start !== this.edge.start || edge.end !== this.edge.end) this.edge = edge;
    // the strip draws only the tiles near the viewport
    if (Math.abs(el.scrollLeft - this.viewport.left) > 40 || el.clientWidth !== this.viewport.width) this.viewport = { left: el.scrollLeft, width: el.clientWidth };
  };

  private onWheel(e: WheelEvent): void {
    const el = this.stripEl;
    if (!el || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    el.scrollLeft += e.deltaY;
  }

  private page(dir: 1 | -1): void {
    const el = this.stripEl;
    el?.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  }

  /* ---------------------------------------------------------------- dragging a tile onto a frame */

  /**
   * The frame under a screen point, set by the wall view: its picture area, whether it takes a picture and why
   * not. The drag engine morphs the ghost to that shape and lands it there.
   */
  @property({ attribute: false }) dropAt?: (x: number, y: number) => DropHit | null;
  /**
   * Where the ghost of a drag is attached: the wall view's own root, so the narrow sheet that closes after a drop
   * does not take the landing picture with it. Unset: this picker.
   */
  @property({ attribute: false }) dragHost?: ParentNode;
  /** The running drag (the shared engine), for tests and the lab. */
  drag?: DragSession;

  private onTileDown(e: PointerEvent, id: string): void {
    if (e.button !== 0) return;
    const image = this.images().find((i) => i.id === id);
    if (!image) return;
    const tile = e.currentTarget as HTMLElement;
    const scroll0 = this.stripEl?.scrollLeft ?? 0;
    const grid = this.layout === "grid";
    // the narrow sheet steps aside while its picture is out and comes back for a flight home: home is where it was pressed
    const home = grid ? rectOf(tile) : null;
    this.drag = beginDrag({
      host: this.dragHost ?? this.renderRoot,
      down: e,
      picture: pictureOf(image, this.tileRatio(image)),
      source: () => home ?? (tile.isConnected ? rectOf(tile) : null),
      // the strip: a pull upwards carries the image to a frame, a sideways pull scrolls the strip; the sheet's grid
      // scrolls with the wheel, so any pull carries (a finger holds to lift in both)
      intent: grid ? undefined : (dx, dy) => (dy < 0 && Math.abs(dy) > Math.abs(dx) * 0.5 ? "drag" : "scroll"),
      onScroll: (dx) => {
        if (this.stripEl) this.stripEl.scrollLeft = scroll0 - dx;
      },
      hit: (x, y) => this.hitAt(x, y),
      onStart: () => {
        tile.toggleAttribute("dragging", true);
        emit<WallDrag>(this, "wall-drag", { imageId: id, x: e.clientX, y: e.clientY, phase: "start" });
      },
      onMove: (x, y) => emit<WallDrag>(this, "wall-drag", { imageId: id, x, y, phase: "move" }),
      onDrop: (x, y) => {
        emit<WallDrag>(this, "wall-drag", { imageId: id, x, y, phase: "drop" });
      },
      onCancel: () => emit<WallDrag>(this, "wall-drag", { imageId: id, x: e.clientX, y: e.clientY, phase: "cancel" }),
      onEnd: () => {
        tile.toggleAttribute("dragging", false);
        this.drag = undefined;
      },
    });
  }

  /** The frame under the pointer for the running drag: the wall's answer, closed while sending cannot start. */
  private hitAt(x: number, y: number): DropHit | null {
    const hit = this.dropAt?.(x, y) ?? null;
    if (!hit) return null;
    const store = this.store.value;
    const blocked = !store.state.connected ? t("wall.sendDisabledLost") : store.budgetExhausted() ? budgetExhaustedText(new Date(this.tick.now)) : "";
    return blocked ? { ...hit, accepts: false, reason: blocked } : hit;
  }

  /** End a running drag at once (the view leaves edit mode, the tray goes away). */
  finishDrag(): void {
    this.drag?.abort();
  }

  /* ---------------------------------------------------------------- render parts */

  private albumItems(): MenuItem[] {
    return [{ id: ALL, label: t("wall.allImages"), checked: this.album === ALL }, ...this.store.value.state.albums.map((a) => ({ id: a.id, label: a.name, checked: this.album === a.id }))];
  }

  private albumLabel(): string {
    return this.album === ALL ? t("wall.allImages") : (this.store.value.album(this.album)?.name ?? t("wall.allImages"));
  }

  private renderTools(): TemplateResult {
    const albumMenu = html`<af-menu .items=${this.albumItems()} label=${t("wall.albums")} @af-select=${(e: CustomEvent<{ id: string }>) => (this.album = e.detail.id)}>
      <af-button slot="trigger" variant="quiet" size="sm" trailing-icon="chevron-down">${this.albumLabel()}</af-button>
    </af-menu>`;
    // the search opens in the album menu's place; the button that opened it stays and closes it
    const toggle = html`<af-icon-button
      class="search-toggle"
      icon=${this.searchOpen ? "close" : "search"}
      size="sm"
      label=${this.searchOpen ? t("action.close") : t("wall.searchOpen")}
      shortcut=${this.searchOpen ? "" : "/"}
      @click=${() => (this.searchOpen ? this.closeSearch(true) : void this.openSearch())}
    ></af-icon-button>`;
    const search = html`<af-field
      variant="search"
      placeholder=${t("wall.searchImages")}
      label=${t("wall.searchImages")}
      .value=${this.query}
      @af-input=${(e: CustomEvent<string>) => {
        window.clearTimeout(this.searchTimer);
        this.searchTimer = window.setTimeout(() => (this.query = e.detail), 220);
      }}
    ></af-field>`;
    return html`${this.searchOpen ? search : albumMenu}${toggle}`;
  }

  /** Escape anywhere in the tray closes an open search first (before a sheet around it closes). */
  private onKeydown = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || !this.searchOpen) return;
    e.preventDefault();
    e.stopPropagation();
    this.closeSearch(true);
  };

  /**
   * Close the search and drop its query. `refocus` (the button, Escape) puts focus back on the search
   * button; a send, a place switch or leaving the view close it without moving focus.
   */
  closeSearch(refocus = false): void {
    window.clearTimeout(this.searchTimer);
    this.query = "";
    if (!this.searchOpen) return;
    this.searchOpen = false;
    if (refocus) void this.updateComplete.then(() => this.searchToggle?.shadowRoot?.querySelector("button")?.focus());
  }

  private openSearch = async (): Promise<void> => {
    this.searchOpen = true;
    await this.updateComplete;
    this.field?.focus();
  };

  /** Focus the search field (the `/` shortcut). */
  focusSearch(): void {
    void this.openSearch();
  }

  private uploadInput(): TemplateResult {
    return html`<input
      type="file"
      multiple
      accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
      hidden
      @change=${(e: Event) => {
        const input = e.target as HTMLInputElement;
        void this.upload([...(input.files ?? [])]);
        input.value = "";
      }}
    />`;
  }

  private skeletons(grid: boolean): TemplateResult {
    return html`${Array.from({ length: grid ? 9 : 10 }, () => html`<div class="tile skeleton shimmer" aria-hidden="true"></div>`)}`;
  }

  private renderTiles(grid: boolean): TemplateResult {
    const store = this.store.value;
    const cache = store.library(this.libraryQuery);
    const images = cache?.images ?? [];
    if (cache?.error && images.length === 0) {
      return html`<af-inline-error
        message=${t("wall.tilesLoadFailed")}
        detail=${t("wall.tilesLoadFailedText")}
        @af-retry=${() => {
          store.invalidateLibrary(this.libraryQuery);
          void store.loadLibrary(this.libraryQuery);
        }}
      ></af-inline-error>`;
    }
    if (!cache || (cache.loading && images.length === 0)) {
      return this.skeletons(grid);
    }
    if (images.length === 0) {
      // the tray strip is one row high: a sentence and one action; the sheet body has room for the whole statement
      const tier = grid ? "page" : "section";
      if (this.query) {
        return html`<af-empty tier=${tier} headline=${t("wall.noMatch", { query: this.query })} text=${t("wall.noMatchText")}>
          <af-button icon="close" @click=${() => this.closeSearch(true)}>${t("wall.clearSearch")}</af-button>
        </af-empty>`;
      }
      // an album without images while the library has some: the empty-library state is only for an empty library
      const albumName = this.album === ALL ? "" : (store.album(this.album)?.name ?? "");
      const everything: LibraryQuery = { view: "all", album: null, query: "" };
      const whole = store.library(everything);
      if (albumName && (!whole || whole.loading)) {
        // is the whole library empty too? the unfiltered page answers that
        void store.loadLibrary(everything);
        return this.skeletons(grid);
      }
      // Adding pictures is admin only: a member keeps the sentence and the other action.
      const admin = store.state.isAdmin;
      if (albumName && (whole?.images.length ?? 0) > 0) {
        return html`<af-empty tier=${tier} headline=${t("wall.albumEmpty", { name: albumName })} text=${admin ? t("wall.albumEmptyText") : ""}>
          ${
            admin
              ? html`<af-button
                  variant="primary"
                  icon="upload"
                  ?loading=${this.uploaded !== null}
                  .progress=${this.uploaded}
                  loading-label=${t("wall.uploading")}
                  @click=${() => this.fileInput?.click()}
                  >${t("wall.uploadImages")}</af-button
                >`
              : nothing
          }
          <af-button @click=${() => (this.album = ALL)}>${t("wall.showAllImages")}</af-button>
          ${admin ? this.uploadInput() : nothing}
        </af-empty>`;
      }
      if (!admin) return html`<af-empty tier=${tier} headline=${t("wall.noImages")}></af-empty>`;
      const frame = this.frameId ? store.frameName(this.frameId) : "";
      return html`<af-empty tier=${tier} headline=${t("wall.noImages")} text=${frame ? t("wall.noImagesText", { frame }) : t("wall.noImagesTextAny")}>
        <af-button variant="primary" icon="upload" ?loading=${this.uploaded !== null} .progress=${this.uploaded} loading-label=${t("wall.uploading")} @click=${() => this.fileInput?.click()}
          >${t("wall.uploadImages")}</af-button
        >
        ${this.uploadInput()}
      </af-empty>`;
    }
    const ratios = images.map((img) => this.tileRatio(img));
    const win = grid
      ? { start: 0, end: images.length, before: 0, after: 0 }
      : visibleRuns(
          this.viewport.left,
          this.viewport.width,
          ratios.map((r) => TILE_H * r),
          TILE_GAP,
          3,
        );
    return html`${win.before ? html`<span style=${`flex:none;width:${win.before - TILE_GAP}px`} aria-hidden="true"></span>` : nothing}${images.slice(win.start, win.end).map(
        (img, i) =>
          html`<af-thumb
            class="tile"
            pressed
            style=${`aspect-ratio:${ratios[win.start + i]!}`}
            ratio=${String(ratios[win.start + i]!)}
            .image=${img}
            ?selected=${this.picked === img.id}
            label=${img.title ?? t("common.untitled")}
            @click=${() => this.pick(img.id)}
            @dblclick=${() => {
              this.picked = img.id;
              this.sendPicked();
            }}
            @keydown=${(e: KeyboardEvent) => this.onTileKey(e, img.id)}
            @pointerdown=${(e: PointerEvent) => this.onTileDown(e, img.id)}
          ></af-thumb>`,
      )}${win.after ? html`<span style=${`flex:none;width:${win.after - TILE_GAP}px`} aria-hidden="true"></span>` : nothing} <span class="sentinel" aria-hidden="true"></span>`;
  }

  private renderSend(): TemplateResult {
    const blocked = this.blocked();
    const reason = blocked?.text ?? "";
    const frame = this.frameId ? this.store.value.frameName(this.frameId) : "";
    const grid = this.layout === "grid";
    // dragging is the other way: the strip names it, the narrow sheet says a picture is held to lift it
    // no frame chosen: the "for" line above already asks for one, so the line under the button does not say it twice
    const needsFrame = !this.frameId && blocked?.text === t("wall.sendDisabledFrame");
    const why = blocked && !needsFrame ? blocked.text : t(grid ? "wall.dragHintHold" : "wall.dragHint");
    const lost = !this.store.value.state.connected;
    // the lost connection is one severity everywhere: the shell's banner says it in yellow, so the notice warns too
    const line = lost
      ? html`<af-notice id="why" slot=${grid ? "footer" : nothing} tone="warning" text=${why}></af-notice>`
      : why
        ? html`<span class="why ${blocked?.alert ? "alert" : ""}" slot=${grid ? "footer" : nothing} id="why" role="status">${why}</span>`
        : nothing;
    const button = this.frameId
      ? html`<af-send-button
          slot=${grid ? "footer" : nothing}
          .targets=${[{ id: this.frameId, name: frame, orientation: this.orientation }]}
          ?narrow=${grid}
          ?disabled=${!!reason}
          disabled-reason=${reason}
          ?busy=${this.sending}
          aria-describedby="why"
          @af-send=${this.sendPicked}
          @af-pick=${() => this.store.value.toast(t(this.noWall ? "wall.chooseFrameRow" : "wall.chooseFrame"))}
        ></af-send-button>`
      : html`<af-button
          slot=${grid ? "footer" : nothing}
          variant="primary"
          icon="send"
          aria-haspopup="dialog"
          ?disabled=${!!reason}
          disabled-reason=${reason}
          aria-describedby="why"
          @click=${this.sendPicked}
          >${t("action.send")}</af-button
        >`;
    // the sheet footer, as every sheet on a phone: the reason above, Abbrechen on the left, the action on the right
    if (grid) return html`${line}<af-button slot="footer" variant="quiet" @click=${() => emit(this, "wall-close")}>${t("action.cancel")}</af-button>${button}`;
    return html`<div class="send">${button}${line}</div>`;
  }

  private renderFor(): TemplateResult {
    const store = this.store.value;
    const entry = this.frameId ? store.frame(this.frameId) : undefined;
    const offline = entry?.status?.online === false;
    return html`<div class="for">
      <div class="for-line">
        ${entry ? html`<span class="meta">${t("wall.for")}</span>` : nothing}
        <span class="name ${entry ? "" : "none"}">${entry ? entry.info.name : t(this.noWall ? "wall.chooseFrameRow" : "wall.chooseFrame")}</span>
        ${offline ? html`<span class="tag">${t("wall.offlineTag")}</span>` : nothing}
      </div>
      <div class="tools">${this.renderTools()}</div>
    </div>`;
  }

  override render(): TemplateResult {
    if (this.layout === "grid") {
      const entry = this.frameId ? this.store.value.frame(this.frameId) : undefined;
      // the picker owns its sheet, so the send control sits in the sheet's footer slot like every other sheet's action
      return html`<af-sheet
          heading=${t("wall.pickTitle")}
          detent="full"
          ?open=${this.open}
          ?aside=${this.aside}
          @af-close=${(e: Event) => {
            // only the sheet's own close: a menu inside it closing must not close the sheet
            if (e.target === e.currentTarget) emit(this, "wall-close");
          }}
        >
          ${
            this.open
              ? html`<div class="head">
                    <div class="for-line">
                      ${entry ? html`${t("wall.for")} <strong>${entry.info.name}</strong>` : html`<strong>${t(this.noWall ? "wall.chooseFrameRow" : "wall.chooseFrame")}</strong>`}
                    </div>
                    ${this.renderTools()}
                  </div>
                  <div class="grid" role="group" aria-label=${t("wall.imagesFor", { frame: entry?.info.name ?? "" })}>${this.renderTiles(true)}</div>
                  ${this.renderSend()}`
              : nothing
          } </af-sheet
        >${this.renderSendDialog()}`;
    }
    const e = this.edge;
    return html`<div class="tray">
        ${this.renderFor()}
        <div class="strip-wrap">
          ${scrollArrow("back", e.start, (n) => this.page(n))}
          <div
            class="strip ${e.start ? "at-start" : ""} ${e.end ? "at-end" : ""}"
            role="group"
            aria-label=${t("wall.imagesFor", { frame: this.frameId ? this.store.value.frameName(this.frameId) : "" })}
            @scroll=${this.syncEdge}
            @wheel=${{ handleEvent: (ev: WheelEvent) => this.onWheel(ev), passive: false }}
          >
            ${this.renderTiles(false)}
          </div>
          ${scrollArrow("fwd", e.end, (n) => this.page(n))}
        </div>
        ${this.renderSend()}
      </div>
      ${this.renderSendDialog()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-wall-picker": AfWallPicker;
  }
}
