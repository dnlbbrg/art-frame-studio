import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { customElement } from "../../define";
import type { ImageEntry } from "../../api/contract";
import { StoreController, type LibraryQuery } from "../../data/store";
import { t } from "../../i18n";
import { AfElement, baseStyles, emit } from "../../styles/base";
import { beginDrag, pictureOf, rectOf, type DragSession, type DropHit } from "../../components/af-drag-ghost";
import { sendAction } from "../library/logic";
import "../library/strings";
import "../../components/af-button";
import "../../components/af-empty";
import "../../components/af-fields";
import "../../components/af-icon-button";
import { takeDrop, UploadLine } from "./upload-all";
import { navClick, scrollHost } from "./ui";
import "./strings";
import { trayStyles } from "./frames-tray-styles";
import "../../components/af-tray-preview";
import { PendingController } from "../../components/pending";
import { trayFailed, trayHint, trayNoMatch, trayRegister, trayLoading, traySendDialog, trayTile, trayUpload } from "./tray-parts";
import { control, TrayRoving } from "./tray-roving";

export { RECENT, trayRatio, addedLine, trayLine, framesShowing, type TraySend } from "./tray-logic";
import { previewItem, RECENT, trayRatio, type PreviewItem, type TraySend } from "./tray-logic";

/**
 * The library beside the frame list: a panel on the page ground, the same card
 * surface as the page's other groups, aligned to the board's top and the page's right edge. Beside the board
 * (`layout="side"`) it stays in view while the frame list scrolls and is as tall as the visible page at most, its
 * pictures scrolling inside it; under the board (`layout="strip"`, 600 to 899 px) the pictures are one row that
 * scrolls sideways. A phone has no tray: "Bild wählen" on every frame is the way there.
 *
 * The register chooses Neueste (the whole library, newest first) or an album, with the count of each; the search
 * opens in the register's place. Tiles are cut to the frames' shape; a picture on a frame wears that frame's mark.
 * A pointer press drags a tile onto a frame row (the shared engine), a click arms it ("Hier zeigen"), Enter sends
 * it: at once to the only frame, else through the "Senden an" dialog.
 *
 * Fires `tray-arm` (the picture, or null), `tray-over` (the device id under a dragged picture, "" when none) and
 * `tray-send` ({ image, deviceId }) for a drop and for Enter with one frame. The view does the sending.
 */
@customElement("af-frames-tray")
export class AfFramesTray extends AfElement {
  static override styles = [baseStyles, trayStyles];

  /** `side`: beside the board, sticky and bounded; `strip`: under the board, one sideways row. */
  @property({ reflect: true }) layout: "side" | "strip" = "side";
  /** The armed picture (a click chose it, a frame is next). */
  @property({ attribute: "armed-id" }) armedId = "";
  /** The frame under a screen point, from the view: the drag engine morphs the ghost to it and lands it there. */
  @property({ attribute: false }) dropAt?: (x: number, y: number) => DropHit | null;
  /** Where a drag's ghost lives: the view's root, so it can fly over the frame list. */
  @property({ attribute: false }) dragHost?: ParentNode;
  /** The panel's base path for "Alle anzeigen" and the schedules link. */
  @property({ attribute: "base-path" }) basePath = "";
  @state() private album = RECENT;
  @state() private query = "";
  @state() private searchOpen = false;
  @state() private uploaded: number | null = null;
  private readonly firstLoad = new PendingController(this);
  @state() private fileOver = false;
  /** The picture whose "Senden an" dialog is open (Enter with several frames). */
  @state() private sendFor: ImageEntry | null = null;
  @state() private sendLoaded = false;
  /** The open large preview: the pictures it steps through, where it opened and the enlarge button that opened it. */
  @state() private preview: { items: PreviewItem[]; start: number; opener: string } | null = null;
  @query(".sentinel") private sentinel?: HTMLElement;
  @query("af-field") private field?: HTMLElement;
  @query(".search-toggle") private searchToggle?: HTMLElement;
  @query("input[type=file]") private fileInput?: HTMLInputElement;
  private readonly store = new StoreController(this);
  readonly roving = new TrayRoving(this);
  private observer?: IntersectionObserver;
  private searchTimer = 0;
  private lastKey = "";
  private scroller: HTMLElement | null = null;
  private sizeObserver?: ResizeObserver;
  private frame = 0;
  /** The running drag (the shared engine), for tests and the lab. */
  drag?: DragSession;

  get libraryQuery(): LibraryQuery {
    return { view: "all", album: this.album === RECENT ? null : this.album, query: this.query };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("keydown", this.onKeydown);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener("keydown", this.onKeydown);
    this.observer?.disconnect();
    this.sizeObserver?.disconnect();
    this.scroller?.removeEventListener("scroll", this.onPageScroll);
    this.scroller = null;
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.searchTimer);
    this.drag?.abort();
  }

  protected override firstUpdated(): void {
    this.scroller = scrollHost(this);
    this.scroller?.addEventListener("scroll", this.onPageScroll, { passive: true });
    if (typeof ResizeObserver === "function") {
      this.sizeObserver = new ResizeObserver(this.onPageScroll);
      if (this.scroller) this.sizeObserver.observe(this.scroller);
      this.sizeObserver.observe(this);
    }
    this.measure();
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    const key = JSON.stringify(this.libraryQuery);
    if (key !== this.lastKey || this.store.value.libraryDropped(this.libraryQuery)) {
      this.lastKey = key;
      void this.store.value.loadLibrary(this.libraryQuery);
    }
    this.observer?.disconnect();
    const sentinel = this.sentinel;
    if (sentinel && typeof IntersectionObserver === "function") {
      this.observer = new IntersectionObserver((entries) => {
        const cache = this.store.value.library(this.libraryQuery);
        if (entries.some((e) => e.isIntersecting) && cache && !cache.done && !cache.loading) void this.store.value.loadLibrary(this.libraryQuery, true);
      });
      this.observer.observe(sentinel);
    }
    if (changed.has("layout")) this.measure();
  }

  private onPageScroll = (): void => {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.measure());
  };

  /**
   * The height the side panel may take: from where it stands now (its sticky top once the page has scrolled) to
   * the end of the visible page less the same gap, or to the end of the board when that comes first. At rest under
   * the page title it ends above the fold, stuck it fills the page's height, at the page's end it ends with the
   * board; it never runs below the visible page and its head is never pushed under the toolbar.
   */
  private measure(): void {
    const scroller = this.scroller;
    if (this.layout !== "side" || !scroller) return;
    const style = getComputedStyle(this);
    const stick = parseFloat(style.top) || 0;
    const view = scroller.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
    const top = Math.max(this.getBoundingClientRect().top, view.top + stick);
    // at the end of the page the board ends above the fold: the panel ends with it, its top stays where it sticks
    const board = this.parentElement?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY;
    const avail = Math.round(Math.min(view.bottom - pad - stick, board) - top);
    if (avail > 0) this.style.setProperty("--_avail", `${avail}px`);
  }

  /* ---------------------------------------------------------------- keyboard and search */

  private onKeydown = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || !this.searchOpen) return;
    e.preventDefault();
    e.stopPropagation();
    this.closeSearch(true);
  };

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

  /**
   * Enter on a tile sends it (the click arms it): with exactly one frame that takes pictures at once, with several
   * through the "Senden an" dialog of the library, where every frame says how it shows this picture. Runs in the
   * capture phase, before the tile turns Enter into a click.
   */
  private onTileKey = (e: KeyboardEvent, image: ImageEntry): void => {
    if (e.key !== "Enter" || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (this.store.value.budgetExhausted()) return;
    const { direct } = sendAction(this.store.value.state.frames);
    if (direct) {
      emit<TraySend>(this, "tray-send", { image, deviceId: direct.info.device_id });
      return;
    }
    if (!this.store.value.state.frames.length) return;
    this.sendFor = image;
    if (!this.sendLoaded) void import("../library/lib-send").then(() => (this.sendLoaded = true));
  };

  /** Opens the large preview on a picture, stepping through the list the tray shows now (tab and search). */
  private openPreview(image: ImageEntry): void {
    const store = this.store.value;
    const now = Date.now();
    const items = (store.library(this.libraryQuery)?.images ?? []).map((im) => previewItem(im, store.state.albums, (id) => (store.frame(id) ? store.frameName(id) : null), now));
    const start = items.findIndex((i) => i.image.id === image.id);
    if (start >= 0) this.preview = { items, start, opener: image.id };
  }

  private closePreview(refocus = true): void {
    const opener = this.preview?.opener;
    this.preview = null;
    if (!refocus || !opener) return;
    void this.updateComplete.then(() => control(this.renderRoot.querySelector(`.cell[data-id="${CSS.escape(opener)}"] .enlarge`))?.focus());
  }

  /* ---------------------------------------------------------------- drag */

  private onTileDown(e: PointerEvent, image: ImageEntry, ratio: number): void {
    // a finger holds to lift (a swipe still scrolls the tray, a tap arms); mouse and pen drag at once
    if (e.button !== 0 || this.store.value.budgetExhausted()) return;
    const tile = e.currentTarget as HTMLElement;
    this.drag = beginDrag({
      host: this.dragHost ?? this.renderRoot,
      down: e,
      picture: pictureOf(image, ratio),
      source: () => (tile.isConnected ? rectOf(tile) : null),
      hit: (x, y) => this.dropAt?.(x, y) ?? null,
      // the frame list scrolls under a picture held near the page's edge
      scrollers: () => [this.scroller],
      onStart: () => {
        emit(this, "tray-arm", null);
        tile.toggleAttribute("dragging", true);
      },
      onMove: (_x, _y, hit) => emit(this, "tray-over", hit?.id ?? ""),
      onDrop: (_x, _y, hit) => {
        emit<TraySend>(this, "tray-send", { image, deviceId: hit.id });
      },
      onEnd: () => {
        tile.toggleAttribute("dragging", false);
        emit(this, "tray-over", "");
        this.drag = undefined;
      },
    });
  }

  /* ---------------------------------------------------------------- upload (empty library) */

  private readonly line = new UploadLine((share) => (this.uploaded = share));

  private async uploadFiles(files: readonly File[]): Promise<void> {
    const store = this.store.value;
    const done = await this.line.add(store, files, this.album === RECENT ? null : this.album);
    if (done.length) {
      store.invalidateLibrary(this.libraryQuery);
      this.lastKey = "";
      this.requestUpdate();
    }
  }

  private onFileOver = (e: DragEvent): void => {
    if (!this.store.value.state.isAdmin) return;
    if (![...(e.dataTransfer?.types ?? [])].includes("Files")) return;
    e.preventDefault();
    this.fileOver = true;
  };

  /**
   * The outline goes only when the files really leave the tray: a dragleave also fires between the tray's own
   * children (and some browsers give it no relatedTarget), so the pointer's place decides, not the event's target.
   */
  onFileLeave = (e: DragEvent): void => {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    const inside = e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom;
    if (inside || el.contains(e.relatedTarget as Node | null)) return;
    this.fileOver = false;
  };

  private onFileDrop = (e: DragEvent): void => {
    this.fileOver = false;
    if (!this.store.value.state.isAdmin) return;
    if (![...(e.dataTransfer?.types ?? [])].includes("Files")) return;
    takeDrop(e, this, this.store.value, (files) => this.uploadFiles(files));
  };

  /* ---------------------------------------------------------------- render */

  private renderTools(total: number | null): TemplateResult {
    const store = this.store.value;
    if (this.searchOpen) {
      return html`<af-field
        variant="search"
        label=${t("frames.picker.search")}
        placeholder=${t("frames.picker.search")}
        .value=${this.query}
        @af-input=${(e: CustomEvent<string>) => {
          window.clearTimeout(this.searchTimer);
          this.searchTimer = window.setTimeout(() => (this.query = e.detail), 220);
        }}
      ></af-field>`;
    }
    return trayRegister(store, this.album, total, (album) => {
      this.album = album;
      emit(this, "tray-arm", null);
    });
  }

  /** The body: skeleton, error, empty statement or the pictures. */
  private renderBody(images: readonly ImageEntry[], ratio: { css: string; value: number }, budget: boolean): TemplateResult {
    const store = this.store.value;
    const cache = store.library(this.libraryQuery);
    const loading = !cache || (cache.loading && images.length === 0);
    const skeletonOn = this.firstLoad.sync(loading);
    if (loading || skeletonOn) {
      return trayLoading(ratio.css, this.layout === "side" ? 12 : 6, skeletonOn);
    }
    if (cache.error && images.length === 0) {
      return trayFailed(() => {
        store.invalidateLibrary(this.libraryQuery);
        this.lastKey = "";
        this.requestUpdate();
      });
    }
    if (images.length === 0) {
      if (this.query) return trayNoMatch(this.query, store.album(this.album)?.name, () => this.closeSearch(true));
      // the empty library (or album) takes pictures in place: the button, or files dropped on the panel
      return html`<div class="state">
        <af-empty tier="section" headline=${this.album === RECENT ? t("frames.tray.emptyText") : t("frames.tray.emptyAlbum")}></af-empty>
        ${trayUpload(
          store.state.isAdmin,
          this.uploaded,
          () => this.fileInput?.click(),
          (files) => void this.uploadFiles(files),
        )}
      </div>`;
    }
    const now = Date.now();
    return html`<div class="body">
      <div class="grid" role="group" aria-label=${t("nav.library")} style="--_ratio:${ratio.css}">
        ${repeat(
          images,
          (im) => im.id,
          (im) =>
            trayTile({
              image: im,
              ratio,
              budget,
              now,
              store,
              armed: this.armedId === im.id,
              stop: this.roving.isStop(im.id, images),
              onDown: (e) => this.onTileDown(e, im, ratio.value),
              onKey: (e) => this.onTileKey(e, im),
              onArm: () => emit(this, "tray-arm", this.armedId === im.id ? null : im),
              onEnlarge: () => this.openPreview(im),
            }),
        )}
        ${cache.done ? nothing : html`<div class="sentinel" aria-hidden="true"></div>`}
      </div>
    </div>`;
  }

  private renderSend(): TemplateResult | typeof nothing {
    if (!this.sendLoaded) return nothing;
    const image = this.sendFor;
    return traySendDialog(
      image,
      () => (this.sendFor = null),
      () => {
        this.sendFor = null;
        emit(this, "af-navigate", `${this.basePath}/schedules`);
      },
    );
  }

  private renderPreview(): TemplateResult | typeof nothing {
    const p = this.preview;
    if (!p) return nothing;
    return html`<af-tray-preview
      .items=${p.items}
      .start=${p.start}
      @tray-preview-close=${() => this.closePreview()}
      @tray-preview-pick=${(e: CustomEvent<{ image: ImageEntry }>) => {
        this.closePreview(false);
        emit(this, "tray-arm", e.detail.image);
      }}
    ></af-tray-preview>`;
  }

  override render(): TemplateResult {
    const store = this.store.value;
    const cache = store.library(this.libraryQuery);
    const images = cache?.images ?? [];
    const budget = store.budgetExhausted();
    const ratio = trayRatio(store.state.frames);
    const href = `${this.basePath}/library`;
    // nothing in the whole library: no register, no search and no link, the upload is the content
    const libraryEmpty = this.album === RECENT && !this.query && !!cache && !cache.loading && !cache.error && images.length === 0;
    const hint = trayHint(budget);
    return html`<section class="panel" aria-label=${t("nav.library")} data-drop=${this.fileOver ? "over" : ""} @dragover=${this.onFileOver} @dragleave=${this.onFileLeave} @drop=${this.onFileDrop}>
      <header class="head">
        <div class="title-row">
          <h2>${t("nav.library")}</h2>
          ${
            libraryEmpty
              ? nothing
              : html`<af-button class="more" variant="link" href=${href} @click=${(e: MouseEvent) => navClick(e, this, href)}>${t("frames.showAll")}</af-button>
                  <af-icon-button
                    class="search-toggle"
                    size="sm"
                    icon=${this.searchOpen ? "close" : "search"}
                    label=${this.searchOpen ? t("action.close") : t("frames.tray.searchOpen")}
                    @click=${() => (this.searchOpen ? this.closeSearch(true) : void this.openSearch())}
                  ></af-icon-button>`
          }
        </div>
        ${libraryEmpty && !budget ? nothing : html`<p class="hint ${budget ? "warning" : ""}">${hint}</p>`}
        ${libraryEmpty ? nothing : html`<div class="tools">${this.renderTools(cache?.total ?? null)}</div>`}
      </header>
      ${this.renderBody(images, ratio, budget)} ${this.renderSend()} ${this.renderPreview()}
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-frames-tray": AfFramesTray;
  }
}
