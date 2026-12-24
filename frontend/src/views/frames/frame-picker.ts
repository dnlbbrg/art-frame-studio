import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { repeat } from "lit/directives/repeat.js";
import type { FrameEntry, ImageEntry } from "../../api/contract";
import { ApiError } from "../../data/transport";
import { frameLook, geometryOf, homeLongest } from "../../data/frame-specs";
import { SizeController } from "../../data/layout";
import { errorReason, StoreController, type LibraryCache, type LibraryQuery } from "../../data/store";
import { t } from "../../i18n";
import { AfElement, baseStyles, emit } from "../../styles/base";
import { DUR } from "../../styles/motion";
import { registerStrings } from "../mobile/m-common";
import { fitTitles } from "../library/fit-title";
import { pickerCaptionStyles } from "./picker-caption";
import { pickerFootStyles } from "./frame-picker-foot-styles";
import "../../components/af-button";
import "../../components/af-empty";
import "../../components/af-fields";
import "../../components/af-filter-register";
import "../../components/af-frame";
import "../../components/af-image";
import "../../components/af-segmented";
import "../../components/af-send-button";
import "../../components/af-icon";
import "../../components/af-sheet";
import "../../components/af-skeleton";
import "../../components/af-thumb";
import { PictureWatch } from "./picture-watch";
import { takeDrop, UploadLine } from "./upload-all";
import "./strings";

registerStrings({
  "picker.sub.portrait": ["Für {frame}, hängt im Hochformat", "For {frame}, hangs in portrait"],
  "picker.sub.landscape": ["Für {frame}, hängt im Querformat", "For {frame}, hangs in landscape"],
  "picker.help.cover.portrait": ["Füllt den Rahmen im Hochformat, die Ränder werden beschnitten.", "Fills the frame in portrait, the edges are cropped."],
  "picker.help.cover.landscape": ["Füllt den Rahmen im Querformat, die Ränder werden beschnitten.", "Fills the frame in landscape, the edges are cropped."],
  "picker.help.contain.portrait": ["Zeigt das ganze Bild im Hochformat, freie Flächen bleiben einfarbig.", "Shows the whole picture in portrait, free space stays plain."],
  "picker.help.contain.landscape": ["Zeigt das ganze Bild im Querformat, freie Flächen bleiben einfarbig.", "Shows the whole picture in landscape, free space stays plain."],
  "picker.caption.shown": ["Wird gerade angezeigt", "Showing now"],
  "picker.caption.onFrame": ["Auf dem Rahmen", "On the frame"],
  "picker.summary.cover": ["{title}, füllend.", "{title}, filling the frame."],
  "picker.summary.contain": ["{title}, eingepasst.", "{title}, fitted."],
  "picker.usually": ["Meist {min} bis {max} s.", "Usually {min} to {max} s."],
  "picker.preview": ["Vorschau auf {frame}", "Preview on {frame}"],
  "picker.uploading": ["Lädt hoch …", "Uploading …"],
  "picker.drop": ["Oder Bilder hierher ziehen.", "Or drag pictures here."],
  "picker.dropNow": ["Loslassen zum Hochladen", "Release to upload"],
});

/** The frame hangs in portrait or landscape: its info says so, or its mounting (90 and 270 lie on the side). */
export function orientationOf(entry: FrameEntry): "portrait" | "landscape" {
  return entry.info.orientation ?? (entry.info.mounting % 180 === 90 ? "landscape" : "portrait");
}

/** Tiles built in the frame the sheet starts to slide in; the rest follow once it is in place. */
export const FIRST_TILES = 12;

/** Caption state of a picture for one frame: on screen now, sent there before, or nothing. */
export function pictureState(imageId: string, shownId: string | null, sentIds: ReadonlySet<string>): "shown" | "onFrame" | "" {
  if (imageId === shownId) return "shown";
  return sentIds.has(imageId) ? "onFrame" : "";
}

/**
 * "Bild wählen": pick one library image and send it to a frame (prototype rahmen-konzepte/final).
 * Wide: album rail, captioned grid, the frame as live preview with Füllen / Einpassen, and
 * Abbrechen plus send at the bottom. Medium: albums as a register above the grid. Narrow: a full
 * bottom sheet with the preview and options docked above Abbrechen and Senden. An empty library or
 * album, and a search without hits, take uploads in place (button and drop).
 */
@customElement("af-frame-picker")
export class AfFramePicker extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: contents;
      }
      /* ------------------------------------------------------------ wide and medium */
      .layout {
        display: grid;
        grid-template-columns: var(--af-rail) minmax(0, 1fr) var(--af-picker-side-w);
        height: 100%;
        min-height: 0;
        border-top: var(--af-border);
      }
      .layout.medium {
        grid-template-columns: minmax(0, 1fr) var(--af-picker-side-w-medium);
      }
      /* nothing to pick: no preview panel, so no empty frame stands beside the statement */
      .layout.bare {
        grid-template-columns: var(--af-rail) minmax(0, 1fr);
      }
      .layout.bare.medium,
      .layout.none {
        grid-template-columns: minmax(0, 1fr);
      }
      /* the statement stands in the middle of the free column, under the search, so no quadrant stays dead */
      .layout.bare .main {
        display: flex;
        flex-direction: column;
      }
      .layout.bare .main > .gate > * {
        flex: 1 1 auto;
        min-height: 0;
      }
      .rail {
        min-height: 0;
        overflow: auto;
        padding: var(--af-space-4) var(--af-space-3) var(--af-space-4) var(--af-sheet-inset); /* the register hangs by its row padding */
        border-right: var(--af-border);
      }
      .main {
        min-height: 0;
        overflow: auto;
        overscroll-behavior: contain;
        padding: var(--af-space-4) var(--af-sheet-inset) var(--af-space-6);
      }
      .side {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--af-space-4);
        min-height: 0;
        overflow: auto;
        padding: var(--af-space-8) var(--af-space-6) var(--af-space-6);
        background: var(--af-surface-sunken);
        border-left: var(--af-border);
        text-align: center;
      }
      /* the home's longest frame (--_l mm) is one tile wide, this one (--_w mm wide) on the same scale */
      .side af-frame {
        --af-frame-w: calc(var(--af-frame-scale-home) * var(--_w) / var(--_l));
        max-width: 100%;
      }
      .help {
        margin: 0;
        max-width: var(--af-measure-help);
        color: var(--af-text-2);
        font: var(--af-type-meta);
        text-wrap: pretty;
      }
      .tools {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--af-space-3) var(--af-space-6);
        margin-bottom: var(--af-space-4);
      }
      .tools af-filter-register {
        flex: 1 1 var(--af-toolbar-field-w);
        min-width: 0;
      }
      .tools af-field {
        flex: 0 1 var(--af-toolbar-field-w);
        min-width: var(--af-tile-min);
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(var(--af-tile-min), 1fr));
        gap: var(--af-space-5) var(--af-space-4);
        align-items: start;
      }
      .tile {
        min-width: 0;
      }
      .skeleton {
        --af-skeleton-ratio: 3 / 4;
        --af-skeleton-h: auto;
      }
      .sentinel {
        height: var(--af-line-w);
      }
      .gate {
        display: contents;
      }
    `,
    pickerFootStyles,
    pickerCaptionStyles,
  ];

  @property({ attribute: "device-id" }) deviceId = "";
  @property({ type: Boolean, reflect: true }) open = false;
  /** Start with "only for a while" switched on (menu entry "Für eine Weile zeigen"). */
  @property({ type: Boolean }) temporary = false;
  @state() private album = "all";
  @state() private search = "";
  @state() private selected = "";
  @state() private fit: "cover" | "contain" = "cover";
  @state() private temp = false;
  @state() private sending = false;
  /** How many tiles the grid builds: none until the page is idle, FIRST_TILES until the sheet is in place. */
  @state() private tiles = 0;
  @query(".sentinel") private sentinel?: HTMLElement;
  @query(".grid") private grid?: HTMLElement;
  private readonly store = new StoreController(this);
  private readonly size = new SizeController(this);
  private observer?: IntersectionObserver;
  /** Refits the titles when the grid gets its width (the sheet opens, the window changes). */
  private readonly titleFit = new ResizeObserver(() => fitTitles(this.renderRoot));
  private searchTimer = 0;
  private tilesTimer = 0;
  private idle = 0;
  private lastKey = "";
  private readonly watch = new PictureWatch();
  private held?: ImageEntry;

  /** The chosen picture. It stays in hand while the pages that listed it come and go (another search). */
  private get chosen(): ImageEntry | undefined {
    const found = this.selected ? this.store.value.image(this.selected) : undefined;
    if (found) this.held = found;
    return found ?? (this.held?.id === this.selected ? this.held : undefined);
  }

  private get query(): LibraryQuery {
    return { view: "all", album: this.album === "all" ? null : this.album, query: this.search };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // Fetch the pictures and build the first tiles while the page is idle: the sheet opens on its
    // grid instead of a skeleton, and the tap that opens it only starts the slide.
    const prefetch = (): void => {
      this.idle = 0;
      if (this.open || !this.isConnected || !this.deviceId) return;
      void this.store.value
        .loadLibrary(this.query)
        .then(() => {
          if (this.tiles < FIRST_TILES) this.tiles = FIRST_TILES;
        })
        .catch(() => undefined);
    };
    this.idle = typeof requestIdleCallback === "function" ? requestIdleCallback(prefetch, { timeout: 1500 }) : window.setTimeout(prefetch, 600);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("open") && this.open) {
      this.temp = this.temporary;
      this.selected = "";
      this.fit = "cover";
      // the first frame builds only what the sheet shows while it slides in
      if (this.tiles < FIRST_TILES) this.tiles = FIRST_TILES;
      window.clearTimeout(this.tilesTimer);
      // the rest once the slide (DUR.slow, often a frame or two late) and the shell's reaction to it are done
      this.tilesTimer = window.setTimeout(() => (this.tiles = Number.POSITIVE_INFINITY), DUR.slow + 160);
    }
    // a chosen picture that went elsewhere is no choice any more: nothing to show, nothing to send
    const store = this.store.value;
    if (store)
      this.watch.check(store, this.selected, (id) => {
        if (this.selected === id) this.selected = "";
      });
  }

  protected override updated(): void {
    fitTitles(this.renderRoot);
    if (this.grid) this.titleFit.observe(this.grid);
    if (!this.open) return;
    const key = JSON.stringify(this.query);
    if (key !== this.lastKey || this.store.value.libraryDropped(this.query)) {
      this.lastKey = key;
      void this.store.value.loadLibrary(this.query);
    }
    this.observer?.disconnect();
    const sentinel = this.sentinel;
    if (sentinel && typeof IntersectionObserver === "function") {
      this.observer = new IntersectionObserver((entries) => {
        const cache = this.store.value.library(this.query);
        if (entries.some((e) => e.isIntersecting) && cache && !cache.done && !cache.loading) void this.store.value.loadLibrary(this.query, true);
      });
      this.observer.observe(sentinel);
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.observer?.disconnect();
    this.titleFit.disconnect();
    window.clearTimeout(this.searchTimer);
    window.clearTimeout(this.tilesTimer);
    if (this.idle && typeof cancelIdleCallback === "function") cancelIdleCallback(this.idle);
    else window.clearTimeout(this.idle);
    this.idle = 0;
  }

  private async send(): Promise<void> {
    const store = this.store.value;
    const chosen = this.chosen;
    if (!chosen || this.sending) return;
    this.sending = true;
    try {
      await store.actions.send({
        image_ids: [chosen.id],
        targets: [this.deviceId],
        fit: this.fit,
        temporary_seconds: this.temp ? 3600 : null,
      });
      emit(this, "af-close");
    } catch (err) {
      const reason = err instanceof ApiError && err.code === "budget_exhausted" ? t("term.budgetExhausted") : errorReason(err);
      store.toast(t("frames.sendFailed", { reason }), { tone: "red" });
    } finally {
      this.sending = false;
    }
  }

  /** New pictures arrived through the empty state: one is the one to send, so it is selected. */
  private onUploaded = (e: CustomEvent<ImageEntry[]>): void => {
    if (e.detail.length === 1) this.selected = e.detail[0]?.id ?? "";
    // a search without hits took the upload: clear it, so the new pictures show
    window.clearTimeout(this.searchTimer);
    this.search = "";
    this.store.value.invalidateLibrary(this.query);
    this.lastKey = "";
    this.requestUpdate();
  };

  private clearSearch = (): void => {
    window.clearTimeout(this.searchTimer);
    this.search = "";
  };

  /** Nothing to pick: an empty library or album takes uploads in place, a search without a hit clears. */
  private renderEmpty(frameName: string): TemplateResult {
    if (this.search) {
      return html`<af-empty headline=${t("frames.picker.empty.title", { query: this.search })} text=${t("frames.picker.empty.text")}>
        <af-button icon="close" @click=${this.clearSearch}>${t("frames.picker.empty.action")}</af-button>
      </af-empty>`;
    }
    const album = this.store.value.state.albums.find((a) => a.id === this.album);
    const [headline, text] = album
      ? [t("picker.empty.album.title", { album: album.name }), t("picker.empty.album.text")]
      : [t("picker.empty.library.title"), t("picker.empty.library.text", { frame: frameName })];
    return html`<af-picker-upload album-id=${album?.id ?? ""} headline=${headline} text=${text} @af-uploaded=${this.onUploaded}></af-picker-upload>`;
  }

  private renderGrid(frame: FrameEntry, ratio: string): TemplateResult {
    const store = this.store.value;
    const cache = store.library(this.query);
    // The gate shows the skeleton only after 300 ms and then holds it for 400 ms: a quick answer goes straight to the tiles, whose pictures fade in over their colour.
    const loading = !cache || (cache.loading && cache.images.length === 0);
    return html`<af-skeleton-gate class="gate" ?loading=${loading}>
      <div slot="skeleton" class="grid" style="--_ratio:${ratio}">${Array.from({ length: 12 }, () => html`<af-skeleton class="skeleton"></af-skeleton>`)}</div>
      ${loading || !cache ? nothing : this.renderLoaded(frame, ratio, cache)}
    </af-skeleton-gate>`;
  }

  private renderLoaded(frame: FrameEntry, ratio: string, cache: LibraryCache): TemplateResult {
    const store = this.store.value;
    if (cache.error && cache.images.length === 0) {
      return html`<af-inline-error
        message=${t("frames.picker.failed")}
        detail=${cache.error}
        @af-retry=${() => {
          store.invalidateLibrary(this.query);
          this.lastKey = "";
          this.requestUpdate();
        }}
      ></af-inline-error>`;
    }
    if (cache.images.length === 0) return this.renderEmpty(this.store.value.frameName(frame.info.device_id));
    const budget = store.budgetExhausted();
    const deliveries = store.state.deliveries.filter((d) => d.device_id === frame.info.device_id);
    const shownId = deliveries.find((d) => d.phase === "shown")?.image_id ?? null;
    const sent = new Set(deliveries.filter((d) => d.phase === "shown" || d.phase === "replaced").map((d) => d.image_id));
    const albums = store.state.albums;
    return html`<div class="grid" role="radiogroup" aria-label=${t("frames.picker.title")} style="--_ratio:${ratio}">
        ${repeat(
          cache.images.slice(0, this.tiles),
          (i) => i.id,
          (i) => {
            const st = pictureState(i.id, shownId, sent);
            const line = st === "shown" ? t("picker.caption.shown") : st === "onFrame" ? t("picker.caption.onFrame") : (albums.find((a) => i.albums.includes(a.id))?.name ?? "");
            return html`<af-thumb
              class="tile"
              radio
              .image=${i}
              ratio=${ratio}
              ?selected=${this.selected === i.id}
              data-id=${i.id}
              @click=${() => (this.selected = i.id)}
              @dblclick=${() => {
                this.selected = i.id;
                if (!budget) void this.send();
              }}
            >
              <span slot="caption" class="cap">
                <span class="picture-title" data-title=${i.title ?? t("common.untitled")}></span>
                <span class="state" data-title=${line}></span>
              </span>
            </af-thumb>`;
          },
        )}
      </div>
      ${this.tiles === Number.POSITIVE_INFINITY ? html`<div class="sentinel"></div>` : nothing}`;
  }

  override render(): TemplateResult | typeof nothing {
    const store = this.store.value;
    const frame = store.frame(this.deviceId);
    if (!frame) return nothing;
    const name = store.frameName(frame.info.device_id);
    const orientation = orientationOf(frame);
    const ratio = orientation === "landscape" ? "4 / 3" : "3 / 4";
    const size = this.size.value;
    const narrow = size === "narrow";
    const budget = store.budgetExhausted();
    const all = store.library({ view: "all", album: null, query: "" })?.total;
    const options = [{ id: "all", label: t("frames.picker.all"), ...(all != null ? { count: all } : {}) }, ...store.state.albums.map((a) => ({ id: a.id, label: a.name, count: a.image_ids.length }))];
    const chosen = this.chosen;
    const register = (variant: "inline" | "list"): TemplateResult =>
      html`<af-filter-register
        variant=${variant}
        label=${t("frames.picker.albums")}
        .options=${options}
        value=${this.album}
        @af-change=${(e: CustomEvent<string>) => {
          this.album = e.detail;
          this.selected = "";
        }}
      ></af-filter-register>`;
    const search = html`<af-field
      variant="search"
      label=${t("frames.picker.search")}
      placeholder=${t("frames.picker.search")}
      .value=${this.search}
      @af-input=${(e: CustomEvent<string>) => {
        window.clearTimeout(this.searchTimer);
        this.searchTimer = window.setTimeout(() => (this.search = e.detail), 250);
      }}
    ></af-field>`;
    const look = frameLook(frame.info);
    const preview = html`<af-frame
      orientation=${orientation}
      gen=${look.gen}
      size=${look.size}
      color=${look.color}
      style=${`--_w:${geometryOf(look).w};--_l:${homeLongest(store.state.frames)}`}
      fit=${this.fit}
      src=${chosen?.image_url ?? ""}
      avg-color=${chosen?.avg_color ?? ""}
      .focal=${chosen?.focal ?? [0.5, 0.5]}
      mat-color=${this.fit === "contain" ? frame.info.contain_background : ""}
      alt=${t("picker.preview", { frame: name })}
      .sweep=${false}
      shadow
    ></af-frame>`;
    const fit = html`<af-segmented
      label=${t("frames.picker.fit")}
      .options=${[
        { id: "cover", label: t("term.fit.cover") },
        { id: "contain", label: t("term.fit.contain") },
      ]}
      value=${this.fit}
      @af-change=${(e: CustomEvent<string>) => (this.fit = e.detail as "cover" | "contain")}
    ></af-segmented>`;
    const help = html`<p class="help">${t(`picker.help.${this.fit}.${orientation}`)}</p>`;
    const temp = html`<af-checkbox label=${t("term.temporary")} ?checked=${this.temp} @af-change=${(e: CustomEvent<boolean>) => (this.temp = e.detail)}></af-checkbox>`;
    const stats = frame.confirm_stats;
    const summary = budget
      ? html`<p class="summary reason">${t("term.budgetExhausted")}</p>`
      : chosen
        ? html`<p class="summary">
            ${t(`picker.summary.${this.fit}`, { title: chosen.title ?? t("common.untitled") })}
            ${stats ? t("picker.usually", { min: Math.round(stats.median_s), max: Math.round(stats.p90_s) }) : nothing}
          </p>`
        : html`<p class="summary">${t("frames.picker.pickFirst")}</p>`;
    const cancel = html`<af-button @click=${() => emit(this, "af-close")}>${t("action.cancel")}</af-button>`;
    // The one fixed frame is the target: the main door sends. There is no list to open, so `single` draws no chevron door.
    const sendButton = (block = false): TemplateResult =>
      html`<af-send-button
        class="send"
        single
        ?narrow=${block}
        .targets=${[{ id: frame.info.device_id, name, orientation }]}
        ?busy=${this.sending}
        ?disabled=${!chosen || budget}
        disabled-reason=${budget ? t("term.budgetExhausted") : t("frames.picker.pickFirst")}
        @af-send=${() => void this.send()}
      ></af-send-button>`;
    const sub = t(`picker.sub.${orientation}`, { frame: name });
    const close = (e: Event): void => {
      e.stopPropagation();
      emit(this, "af-close");
    };
    if (narrow) {
      return html`<af-sheet ?open=${this.open} focus-title detent="full" heading=${t("frames.picker.title")} sub=${sub} @af-close=${close}>
        <div class="nbody">${register("inline")}${search}${this.renderGrid(frame, ratio)}</div>
        <div class="nfoot" slot="footer">
          ${
            chosen
              ? html`<div class="dock">
                  ${preview}
                  <div class="opts">${fit}${help}${temp}</div>
                </div>`
              : nothing
          }
          ${budget || !chosen ? summary : nothing}
          <div class="actions">
            <af-button block @click=${() => emit(this, "af-close")}>${t("action.cancel")}</af-button>
            ${sendButton(true)}
          </div>
        </div>
      </af-sheet>`;
    }
    const medium = size === "medium";
    const cache = store.library(this.query);
    // a picture chosen before the search stays sendable, so its preview and options stay too
    const bare = !chosen && !!cache && !cache.loading && !cache.error && cache.images.length === 0;
    // no pictures at all: only the statement and its upload
    const none = bare && this.album === "all" && !this.search;
    return html`<af-dialog size="xl" ?open=${this.open} focus-title heading=${t("frames.picker.title")} sub=${sub} @af-close=${close}>
      <div class="layout ${medium ? "medium" : ""} ${bare ? "bare" : ""} ${none ? "none" : ""}">
        ${medium || none ? nothing : html`<nav class="rail">${register("list")}</nav>`}
        <div class="main">${none ? nothing : html`<div class="tools">${medium ? register("inline") : nothing}${search}</div>`} ${this.renderGrid(frame, ratio)}</div>
        ${bare ? nothing : html`<div class="side">${preview}${fit}${help}${temp}</div>`}
      </div>
      <div class="foot" slot="footer">${summary}${cancel}${sendButton()}</div>
    </af-dialog>`;
  }
}

/**
 * Empty picker with upload in place: "Bilder hochladen" and a drop target, through the store's upload action (the one
 * the shell's upload uses), into the album on screen. Emits `af-uploaded` with the new pictures; failures show as a toast.
 */
@customElement("af-picker-upload")
export class AfPickerUpload extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
      }
      /* invisible until files are dragged over it (then the shared drop outline); it hangs by its inline padding: the words meet the edge */
      .drop {
        margin-block: auto;
        margin-inline: calc(-1 * var(--af-space-4));
        padding: 0 var(--af-space-4) var(--af-space-4);
      }
      .drop.over {
        outline: var(--af-border-drop);
        outline-offset: calc(-1 * var(--af-rule-w));
      }
      af-empty {
        padding-bottom: 0;
      }
      /* the statement's own column and alignment: centred under a centred statement (narrow, where it stands at the start, has no hint) */
      .hint {
        width: var(--af-statement-max);
        max-width: 100%;
        margin: var(--af-space-3) auto 0;
        text-align: center;
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
    `,
  ];

  @property() headline = "";
  @property() text = "";
  /** Album the pictures go into; empty for the library without an album. */
  @property({ attribute: "album-id" }) albumId = "";
  /** The share of the running upload that is through, 0 to 1; null while none runs. */
  @state() private uploaded: number | null = null;
  @state() private over = false;
  @query("input[type=file]") private input?: HTMLInputElement;
  private readonly store = new StoreController(this);
  private readonly size = new SizeController(this);

  private readonly line = new UploadLine((share) => (this.uploaded = share));

  async upload(files: readonly File[]): Promise<void> {
    if (!this.store.value.state.isAdmin) return;
    const done = await this.line.add(this.store.value, files, this.albumId || null);
    if (done.length) emit(this, "af-uploaded", done);
  }

  private files(e: DragEvent): boolean {
    return [...(e.dataTransfer?.types ?? [])].includes("Files");
  }

  private onOver = (e: DragEvent): void => {
    if (!this.files(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    this.over = true;
  };

  private onLeave = (e: DragEvent): void => {
    if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) this.over = false;
  };

  private onDrop = (e: DragEvent): void => {
    if (!this.files(e)) return;
    this.over = false;
    takeDrop(e, this, this.store.value, (files) => this.upload(files));
  };

  override render(): TemplateResult {
    // Adding pictures is admin only: a member sees the headline, no action, no drop target.
    if (!this.store.value.state.isAdmin) return html`<af-empty headline=${this.headline}></af-empty>`;
    return html`<div class="drop ${this.over ? "over" : ""}" @dragenter=${this.onOver} @dragover=${this.onOver} @dragleave=${this.onLeave} @drop=${this.onDrop}>
      <af-empty headline=${this.headline} text=${this.text}>
        <af-button variant="primary" icon="upload" ?loading=${this.uploaded !== null} .progress=${this.uploaded} loading-label=${t("picker.uploading")} @click=${() => this.input?.click()}
          >${t("picker.empty.library.action")}</af-button
        >
      </af-empty>
      ${this.size.value === "narrow" ? nothing : html`<p class="hint" aria-hidden="true">${this.over ? t("picker.dropNow") : t("picker.drop")}</p>`}
      <input
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        hidden
        @change=${(e: Event) => {
          const input = e.target as HTMLInputElement;
          void this.upload([...(input.files ?? [])]);
          input.value = "";
        }}
      />
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-frame-picker": AfFramePicker;
    "af-picker-upload": AfPickerUpload;
  }
}
