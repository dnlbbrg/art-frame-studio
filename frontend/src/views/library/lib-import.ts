import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { Album, HassLike } from "../../api/contract";
import { t } from "../../i18n";
import { AfElement, baseStyles, emit } from "../../styles/base";
import "../../components/af-button";
import "../../components/af-thumb";
import "../../components/af-help";
import "../../components/af-empty";
import "../../components/af-menu";
import type { MenuItem } from "../../components/af-menu";
import "../../components/af-icon";
import "../../components/af-list-item";
import "../../components/af-sheet";
import "../../components/af-progress-line";
import { deliversImages, isFolder, isImage, signThumb, type Browse, type BrowseNode } from "./media-browse";
import { fitTitles } from "./fit-title";
import { idRange } from "./logic";
import { importStyles } from "./lib-import-styles";
import { deepFocusables } from "../../styles/focus";

/** A media item's title as the picture title it becomes: the file extension dropped. */
function pictureTitle(title: string): string {
  return title.replace(/\.[^.]+$/, "");
}

export interface ImportPick {
  id: string;
  title: string;
  thumb: string;
}

interface Crumb {
  title: string;
  id: string | undefined;
}

/**
 * Import from media sources: breadcrumb, folders as rows, pictures as a
 * five column grid with checkboxes, sources without image bytes listed muted. The view turns the
 * picked items into upload tiles; this dialog only chooses.
 */
@customElement("lib-import")
export class LibImport extends AfElement {
  static override styles = [baseStyles, importStyles];

  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) browse?: Browse;
  @property({ attribute: false }) hass?: HassLike;
  @property({ attribute: false }) albums: Album[] = [];
  @property() albumId = "";
  @state() private stack: Crumb[] = [];
  @state() private node: BrowseNode | null = null;
  @state() private loading = false;
  @state() private error = "";
  @state() private picked: ImportPick[] = [];
  @state() private thumbs = new Map<string, string>();
  @state() private target = "";
  private anchor = "";
  private shiftDown = false;
  private token = 0;
  // the five columns follow the sheet, and the sheet the window, so a resize refits the captions
  private onResize = (): void => fitTitles(this.renderRoot);

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("resize", this.onResize);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("resize", this.onResize);
  }

  /** The row, tile or link with the focus goes while the next folder loads: the heading holds the focus, then the first entry takes it. */
  private refocus = false;

  protected override update(changed: PropertyValues<this>): void {
    const held = this.open && this.hasUpdated ? this.shadowRoot?.activeElement : null;
    super.update(changed);
    if (held && !held.isConnected) {
      this.refocus = true;
      this.renderRoot.querySelector("af-dialog")?.focusHeading();
    }
  }

  /** The first entry of the folder just loaded, unless the focus moved on from the heading meanwhile. */
  private focusEntry(): void {
    if (!this.refocus || this.loading) return;
    this.refocus = false;
    const dialog = this.renderRoot.querySelector("af-dialog");
    if (this.shadowRoot?.activeElement !== dialog) return;
    const first = this.renderRoot.querySelector<HTMLElement & { updateComplete?: Promise<unknown> }>(".pane af-list-item:not([disabled]), .pane af-thumb, .pane af-button");
    // the control of a row or link sits in its shadow tree: focus() on such a host reaches nothing
    void first?.updateComplete?.then(() => (deepFocusables(first.shadowRoot ?? first)[0] ?? first).focus());
  }

  protected override updated(): void {
    this.focusEntry();
    fitTitles(this.renderRoot);
    // the picks are the sheet's own: a tile that af-thumb toggled itself on a click is put back to the state
    for (const thumb of this.renderRoot.querySelectorAll<HTMLElement & { selected: boolean }>("af-thumb[data-id]")) thumb.selected = this.isPicked(thumb.dataset.id ?? "");
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("open") && this.open) {
      this.picked = [];
      this.target = this.albumId;
      this.stack = [{ title: t("lib.import.root"), id: undefined }];
      void this.load(undefined);
    }
  }

  private async load(id: string | undefined): Promise<void> {
    const run = ++this.token;
    this.loading = true;
    this.error = "";
    this.node = null;
    try {
      const node = await this.browse?.(id);
      if (run !== this.token || !node) return;
      const thumbs = new Map<string, string>();
      await Promise.all(
        (node.children ?? [])
          .filter((c) => c.thumbnail)
          .slice(0, 150)
          .map(async (c) => thumbs.set(c.media_content_id, await signThumb(this.hass, c.thumbnail))),
      );
      if (run !== this.token) return;
      this.thumbs = thumbs;
      this.node = node;
    } catch (err) {
      if (run === this.token) this.error = err instanceof Error ? err.message : String(err);
    } finally {
      if (run === this.token) this.loading = false;
    }
  }

  private enter(child: BrowseNode): void {
    this.stack = [...this.stack, { title: child.title, id: child.media_content_id }];
    this.anchor = "";
    void this.load(child.media_content_id);
  }

  private goto(index: number): void {
    const crumb = this.stack[index];
    if (!crumb || index === this.stack.length - 1) return;
    this.stack = this.stack.slice(0, index + 1);
    this.anchor = "";
    void this.load(crumb.id);
  }

  private images(): BrowseNode[] {
    return (this.node?.children ?? []).filter(isImage);
  }

  private isPicked(id: string): boolean {
    return this.picked.some((p) => p.id === id);
  }

  private pick(n: BrowseNode): ImportPick {
    return { id: n.media_content_id, title: pictureTitle(n.title), thumb: this.thumbs.get(n.media_content_id) ?? "" };
  }

  /** Runs on af-toggle, after the tile toggled itself: a render between two click listeners would be undone by that toggle. */
  private onThumb(n: BrowseNode): void {
    const id = n.media_content_id;
    const shift = this.shiftDown;
    this.shiftDown = false;
    if (shift && this.anchor) {
      const ids = idRange(
        this.images().map((i) => i.media_content_id),
        this.anchor,
        id,
      );
      const add = this.images()
        .filter((i) => ids.includes(i.media_content_id) && !this.isPicked(i.media_content_id))
        .map((i) => this.pick(i));
      this.picked = [...this.picked, ...add];
    } else {
      this.picked = this.isPicked(id) ? this.picked.filter((p) => p.id !== id) : [...this.picked, this.pick(n)];
    }
    this.anchor = id;
  }

  private toggleAll(): void {
    const imgs = this.images();
    const all = imgs.every((i) => this.isPicked(i.media_content_id));
    const ids = new Set(imgs.map((i) => i.media_content_id));
    this.picked = all ? this.picked.filter((p) => !ids.has(p.id)) : [...this.picked, ...imgs.filter((i) => !this.isPicked(i.media_content_id)).map((i) => this.pick(i))];
  }

  private albumItems(): MenuItem[] {
    return [{ id: "", label: t("lib.import.noAlbum"), checked: this.target === "" }, ...this.albums.map((a) => ({ id: a.id, label: a.name, checked: this.target === a.id }))];
  }

  /** A statement stands in the body: the dialog then takes the height its content needs instead of the fixed grid height, so no void is left under it. */
  private get statement(): boolean {
    if (this.loading) return this.wasStatement;
    const children = this.node?.children ?? [];
    const folders = children.filter(isFolder);
    const none = !this.images().length;
    return !!this.error || (none && (!folders.length || folders.every((f) => !deliversImages(f))));
  }

  private wasStatement = false;

  private renderBody(): TemplateResult {
    if (this.loading) return html`<div class="pane"><af-progress-line text=${t("load.library")}></af-progress-line></div>`;
    // the technical message stays out of the copy
    if (this.error) {
      return html`<div class="pane">
        <af-inline-error message=${t("lib.import.error")} detail=${t("lib.import.errorText")} @af-retry=${() => void this.load(this.stack[this.stack.length - 1]?.id)}></af-inline-error>
      </div>`;
    }
    const children = this.node?.children ?? [];
    const folders = children.filter(isFolder);
    const images = this.images();
    if (!folders.length && !images.length) {
      const here = this.stack[this.stack.length - 1]?.title ?? "";
      // Not one media source exists. This folder holds no pictures.
      return this.stack.length <= 1
        ? html`<div class="pane">
            <af-empty headline=${t("lib.import.empty")} text=${t("lib.import.emptyText")}>
              <af-button variant="primary" trailing-icon="external" href="/media-browser">${t("lib.import.emptyAction")}</af-button>
              <af-help slot="help" text topic="help.library.mediaSource"></af-help>
            </af-empty>
          </div>`
        : html`<div class="pane">
            <af-empty headline=${t("lib.import.folderEmpty", { folder: here })} text=${t("lib.import.folderEmptyText")}>
              <af-button icon="chevron-up" @click=${() => this.goto(this.stack.length - 2)}>${t("lib.import.folderEmptyAction")}</af-button>
            </af-empty>
          </div>`;
    }
    // The sources listed here hand out no image files. Below the root the action goes back to the sources; at the root it lists them again.
    const noBytes = !images.length && folders.every((f) => !deliversImages(f));
    const noBytesError = noBytes
      ? html`<af-inline-error message=${t("lib.import.noBytes")} detail=${t("lib.import.noBytesText")} retry-label=""></af-inline-error>
          <af-button class="other" size="sm" icon="back" @click=${() => (this.stack.length > 1 ? this.goto(0) : void this.load(undefined))}>${t("lib.import.noBytesAction")}</af-button>`
      : nothing;
    return html`<div class="pane" role="group" aria-label=${this.stack[this.stack.length - 1]?.title ?? ""}>
      ${noBytesError}
      ${folders.map((f) => {
        const ok = deliversImages(f);
        const thumb = this.thumbs.get(f.media_content_id);
        return html`<af-list-item ?disabled=${!ok} @af-activate=${() => ok && this.enter(f)}>
          <span slot="leading" class="glyph">${thumb ? html`<img src=${thumb} alt="" />` : html`<af-icon name="album"></af-icon>`}</span>
          ${f.title} ${ok ? html`<af-icon slot="trailing" name="next"></af-icon>` : noBytes ? nothing : html`<span slot="trailing">${t("lib.import.noBytes")}</span>`}
        </af-list-item>`;
      })}
      ${
        images.length
          ? html`<div class="grid" role="group" @keydown=${{ handleEvent: (e: KeyboardEvent) => (this.shiftDown = e.shiftKey && (e.key === "Enter" || e.key === " ")), capture: true }}>
              ${images.map((n) => {
                const on = this.isPicked(n.media_content_id);
                return html`<af-thumb
                  selectable
                  selecting
                  ?selected=${on}
                  label=${n.title}
                  title=${n.title}
                  data-id=${n.media_content_id}
                  @pointerdown=${(e: PointerEvent) => (this.shiftDown = e.shiftKey)}
                  @af-toggle=${() => this.onThumb(n)}
                  ><img slot="media" src=${this.thumbs.get(n.media_content_id) ?? ""} alt="" loading="lazy" decoding="async" /><span
                    slot="caption"
                    class="cap"
                    aria-hidden="true"
                    data-title=${pictureTitle(n.title)}
                  ></span
                ></af-thumb>`;
              })}
            </div>`
          : nothing
      }
    </div>`;
  }

  override render(): TemplateResult {
    const statement = this.statement;
    if (!this.loading) this.wasStatement = statement;
    const images = this.images();
    const allOn = images.length > 0 && images.every((i) => this.isPicked(i.media_content_id));
    const target = this.albums.find((a) => a.id === this.target);
    return html`<af-dialog size=${statement ? "lg" : "xl"} detent=${statement ? "fit" : ""} ?open=${this.open} heading=${t("lib.import.title")} @af-close=${() => emit(this, "lib-close")}>
      <af-help slot="header-actions" topic="help.library.import" about=${t("lib.import.title")}></af-help>
      ${
        statement && this.stack.length <= 1 && !this.node?.children?.length
          ? nothing
          : html`<nav class="crumbs" aria-label=${t("lib.import.path")}>
              ${this.stack.map((c, i) => {
                const last = i === this.stack.length - 1;
                return html`${i ? html`<span class="sep" aria-hidden="true">/</span>` : nothing}${last ? html`<span class="here" aria-current="page">${c.title}</span>` : html`<af-button variant="link" @click=${() => this.goto(i)}>${c.title}</af-button>`}`;
              })}
              ${images.length ? html`<af-button class="all" variant="quiet" size="sm" @click=${() => this.toggleAll()}>${allOn ? t("lib.import.noneInFolder") : t("lib.import.allInFolder")}</af-button>` : nothing}
            </nav>`
      }
      ${this.renderBody()}
      ${
        statement
          ? nothing
          : html`<div slot="footer" class="target">
                <span>${t("lib.import.into")}</span>
                <af-menu .items=${this.albumItems()} label=${t("lib.import.into")} @af-select=${(e: CustomEvent<{ id: string }>) => (this.target = e.detail.id)}>
                  <af-button slot="trigger" variant="quiet" icon="album" trailing-icon="chevron-down">${target?.name ?? t("lib.import.noAlbum")}</af-button>
                </af-menu>
              </div>
              ${this.picked.length ? nothing : html`<span slot="footer" class="pick-hint">${t("lib.import.pickHint")}</span>`}
              <af-button
                slot="footer"
                class="confirm"
                variant="primary"
                ?disabled=${this.picked.length === 0}
                disabled-reason=${t("lib.import.pickHint")}
                @click=${() => emit(this, "lib-import", { items: this.picked, albumId: target?.id ?? null })}
              >
                ${this.picked.length ? t("lib.import.confirm", { n: this.picked.length }) : t("lib.import.confirmNone")}
              </af-button>`
      }
    </af-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "lib-import": LibImport;
  }
}
