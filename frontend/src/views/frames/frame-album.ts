import { html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { customElement } from "../../define";
import type { FrameAlbum } from "../../api/contract";
import { StoreController } from "../../data/store";
import { formatNumber, t } from "../../i18n";
import { AfElement, baseStyles, emit, sectionStyles } from "../../styles/base";
import type { MenuItem } from "../../components/af-menu";
import { NavigateEvent } from "../../events";
import { registerStrings } from "../mobile/m-common";
import { frameTokens } from "./frames-styles";
import { albumStyles } from "./frame-album-styles";
import { doomedStyles } from "./frame-doomed";
import "../../components/af-button";
import "../../components/af-empty";
import "../../components/af-help";
import "../../components/af-icon";
import "../../components/af-icon-button";
import "../../components/af-menu";
import "../../components/af-image";
import "../../components/af-notice";
import "../../components/af-progress-line";
import "../../components/af-skeleton";
import "../../components/af-tooltip";
import { noHover } from "../../data/hover";
import { errorReason } from "../../data/store-helpers";
import { REAUTH_HREF } from "../../nav";
import { withFrom } from "../../return-path";
import { imageHref } from "../library/logic";
import { keepsNoMore } from "../library/kept";
import { AlbumDelete, goes } from "./album-delete";
import { albumFill, deleteGate, showing } from "./logic";
import { navClick } from "./ui";
import "./strings";

registerStrings({
  "load.album.title": ["Rahmen wird nach seinem Album gefragt", "Asking the frame for its album"],
  "frames.album.trashedGoing.single": ["Ein Bild aus dem Papierkorb wird beim nächsten Aufwachen vom Rahmen entfernt.", "One picture from the trash leaves the frame when it next wakes."],
  "frames.album.trashedGoing.several": ["{n} Bilder aus dem Papierkorb werden beim nächsten Aufwachen vom Rahmen entfernt.", "{n} pictures from the trash leave the frame when it next wakes."],
});

export type AlbumLoad = { status: "loading" } | { status: "ready"; entries: FrameAlbum["entries"]; capacity: number; unknown?: number; mostKept?: number } | { status: "error"; code: string };

/**
 * "Auf dem Rahmen": the frame's own album from the SwitchBot app, as a strip of thumbnails (design
 * system 5.3.2). No captions under the thumbs: five columns cut every title, so each title lives in
 * the tooltip and the accessible name, the same on every model and in every state.
 */
@customElement("af-frame-album")
export class AfFrameAlbum extends AfElement {
  static override styles = [baseStyles, sectionStyles, frameTokens, doomedStyles, albumStyles];

  @property({ attribute: false }) load: AlbumLoad = { status: "loading" };
  /** UPLOAD_JOINS_ROTATION is unsupported (Gen 1): one hint line. */
  @property({ type: Boolean }) gen1 = false;
  /** How the frame hangs; sets the tile shape. */
  @property({ reflect: true }) orientation: "portrait" | "landscape" = "portrait";
  @property({ type: Boolean }) admin = false;
  @property({ attribute: "settings-href" }) settingsHref = "";
  /** The panel's base path: a picture with a library copy links to it there. */
  @property({ attribute: "base-path" }) basePath = "";
  /** The frame page's own address, the way back of a picture opened from here. */
  @property() from = "";
  /** The frame: its name heads the delete question and its capabilities decide whether a picture can be deleted. */
  @property({ attribute: "device-id" }) deviceId = "";
  private readonly store = new StoreController(this);
  private readonly deletion = new AlbumDelete(this, {
    store: () => this.store.value,
    device: () => this.deviceId,
    changed: (first) => this.deleted(first),
  });
  /** Where the focus goes once the album is read again after a delete: the place of the picture that was deleted. */
  private focusAt: number | null = null;

  /**
   * no app account is connected (the store says "none"). The backend sends "none" to every non admin, so only an
   * admin's "none" is a fact. Outside the panel there is no store: then nothing is claimed.
   */
  private noApp(): boolean {
    try {
      return this.admin && this.store.state.appConnection === "none";
    } catch {
      return false;
    }
  }

  /**
   * The entry as the library holds its copy now. The list was fetched when the page opened; a copy trashed, restored
   * or deleted since then (from its own page, its toast or another browser) shows without asking the cloud again.
   */
  private current(e: FrameAlbum["entries"][number]): FrameAlbum["entries"][number] {
    let fate: string | undefined;
    try {
      fate = e.image_id ? this.store.state.fates[e.image_id] : undefined;
    } catch {
      return e;
    }
    if (!fate) return e;
    return { ...e, image_id: fate === "deleted" ? null : e.image_id, in_trash: fate === "trashed" };
  }

  /** An admin of a frame that supports deleting, with the app account signed in. Outside the panel there is no store: then nothing is offered. */
  private canDelete(): boolean {
    try {
      const info = this.store.value.frame(this.deviceId)?.info;
      return !!info && this.admin && deleteGate(info, true, this.store.state.appAuthFailed).available;
    } catch {
      return false;
    }
  }

  private frameName(): string {
    try {
      return this.store.value.frameName(this.deviceId);
    } catch {
      return "";
    }
  }

  private deleted(first: FrameAlbum["entries"][number]): void {
    this.focusAt =
      this.load.status === "ready"
        ? Math.max(
            0,
            this.load.entries.findIndex((e) => e.album_id === first.album_id),
          )
        : 0;
    emit(this, "af-album-changed");
  }

  protected override updated(changed: Map<string, unknown>): void {
    if (!changed.has("load") || this.focusAt === null || this.load.status !== "ready") return;
    const cells = this.renderRoot.querySelectorAll<HTMLElement>(".strip .cell");
    (cells[Math.min(this.focusAt, cells.length - 1)] ?? this.renderRoot.querySelector<HTMLElement>("h2"))?.focus();
    this.focusAt = null;
  }

  private menuItems(e: FrameAlbum["entries"][number], href: string | null): MenuItem[] {
    const items: MenuItem[] = href ? [{ id: "open", label: t("frames.album.open"), icon: "library" }] : [];
    const hint = e.pending ? t("frames.album.pending") : t("frames.album.onDisplay");
    const most = this.mostKept();
    // the frame's entry also counts the pictures on their way; an older backend leaves it out
    const frame = this.store.value.frame(this.deviceId);
    const full = frame?.kept ? keepsNoMore(frame, e.image_id) : this.keptNow() >= most;
    if (e.kept) items.push({ id: "allow", label: t("frames.album.allow"), icon: "pin-off" });
    else if (most)
      items.push({ id: "keep", label: t("frames.album.keep"), icon: "pin", disabled: full, hint: full ? t("frames.album.keepLimit", { max: formatNumber(frame?.kept?.most ?? most) }) : undefined });
    items.push({ id: "delete", label: t("frames.delete.confirm"), icon: "trash", destructive: true, disabled: !goes(e), hint: goes(e) ? undefined : hint });
    return items;
  }

  /** The one small action of a notice: a link to `href`, for admins only. */
  private action(label: string, href: string, icon?: string): TemplateResult | typeof nothing {
    return this.admin ? html`<af-button size="sm" href=${href} icon=${icon ?? nothing} @click=${(e: MouseEvent) => navClick(e, this, href)}>${label}</af-button>` : nothing;
  }

  /** The fill and its colour belong to the pictures on the frame, not to how many of them are kept. */
  private head(count: string, fill: "ok" | "almost" | "full" | null, kept = ""): TemplateResult {
    const note = fill === "almost" ? `, ${t("frames.album.almostFull")}` : fill === "full" ? `, ${t("frames.album.full")}` : "";
    return html`<div class="sec-head">
      <h2 class="section-heading">${t("frames.album.title")} <af-help topic="help.frame.album" about=${t("frames.album.title")}></af-help></h2>
      <span class="count"><span class=${fill ?? ""}>${count}${note}</span>${kept ? ` · ${kept}` : ""}</span>
    </div>`;
  }

  /** 0 on an older backend: then nothing is offered. */
  private mostKept(): number {
    return this.load.status === "ready" ? (this.load.mostKept ?? 0) : 0;
  }

  private keptNow(): number {
    return this.load.status === "ready" ? this.load.entries.filter((e) => e.kept).length : 0;
  }

  /** Only a mark in Home Assistant: the album is signed again, nobody asks the cloud. */
  private async keep(e: FrameAlbum["entries"][number], keep: boolean): Promise<void> {
    const store = this.store.value;
    try {
      await store.actions.keepOnFrame(this.deviceId, { album_id: e.album_id }, keep);
      emit(this, "af-album-changed", { marks: true });
    } catch (err) {
      store.toast(t("frames.album.keepFailed", { reason: errorReason(err).replace(/\.$/, "") }), { tone: "red" });
    }
  }

  private chose(id: string, e: FrameAlbum["entries"][number], href: string | null): void {
    if (id === "open" && href) this.dispatchEvent(new NavigateEvent(href));
    else if (id === "keep" || id === "allow") void this.keep(e, id === "keep");
    else this.deletion.open([e]);
  }

  /** On a touch screen a button on each small thumb would cover the pictures: the picture itself opens its menu. */
  private touchItem(e: FrameAlbum["entries"][number], href: string | null, cls: string, label: string, said: string, thumb: TemplateResult): TemplateResult {
    const key = (ev: KeyboardEvent): void => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      (ev.currentTarget as HTMLElement).click();
    };
    return html`<div class="item" role="listitem">
      <af-menu class="whole" .items=${this.menuItems(e, href)} label=${label} @af-select=${(ev: CustomEvent<{ id: string }>) => this.chose(ev.detail.id, e, href)}>
        <div slot="trigger" class=${cls} role="button" tabindex="0" aria-haspopup="menu" aria-expanded="false" aria-label=${said} @keydown=${key}>${thumb}</div>
      </af-menu>
    </div>`;
  }

  /** Pictures whose copy is in the trash are still on the frame: say it once under the strip, with the way to take them off. */
  private trashNotice(entries: FrameAlbum["entries"]): TemplateResult | typeof nothing {
    const trashed = entries.filter((e) => e.in_trash);
    if (!trashed.length) return nothing;
    // one that already waits for the frame needs nothing more: it is only counted when all of them do
    const open = trashed.filter((e) => !e.pending);
    const n = open.length || trashed.length;
    const key = open.length ? "frames.album.trashed" : "frames.album.trashedGoing";
    const going = trashed.filter(goes);
    return html`<af-notice class="trash-note" tone="neutral" text=${n === 1 ? t(`${key}.single`) : t(`${key}.several`, { n: formatNumber(n) })}>
      ${this.canDelete() && going.length ? html`<af-button size="sm" icon="trash" ?disabled=${this.deletion.busy} @click=${() => this.deletion.open(going)}>${t("frames.album.deleteTrashed")}</af-button>` : nothing}
    </af-notice>`;
  }

  override render(): TemplateResult | typeof nothing {
    const load = this.load;
    if (load.status === "error" && (load.code === "app_not_connected" || load.code === "app_auth_failed")) {
      // signed out and never connected: a notice in the section, the action only for those who can use it
      return load.code === "app_auth_failed"
        ? html`${this.head("", null)}<af-notice tone="warning" text=${t("frames.album.lost.title")} detail=${t("frames.album.lost.text")}
              >${this.action(t("frames.album.lost.action"), REAUTH_HREF, "external")}</af-notice
            >`
        : html`${this.head("", null)}<af-notice tone="neutral" text=${t("frames.album.connect.text")}>${this.action(t("frames.album.connect.action"), this.settingsHref)}</af-notice>`;
    }
    if (load.status === "error") {
      // the inline error's own af-retry bubbles out to the detail
      return html`${this.head("", null)}<af-inline-error
          headline=${t("frames.album.unavailable")}
          message=${t("frames.album.unavailable.text")}
          retry-label=${t("frames.album.unavailable.action")}
        ></af-inline-error>`;
    }
    if (load.status === "loading") {
      // the line only after 300 ms, then for at least 400 ms
      return html`${this.head("", null)}<af-skeleton-gate loading><af-progress-line slot="skeleton" text=${t("load.album.title")}></af-progress-line></af-skeleton-gate>`;
    }
    const { capacity } = load;
    const entries = load.entries.map((e) => this.current(e));
    const fill = albumFill(entries.length, capacity);
    const keeps = this.keptNow();
    const count = t("frames.album.count", { n: formatNumber(entries.length), max: formatNumber(capacity) });
    // pictures on their way to be kept have their places already: said, so the places taken add up
    const coming = this.mostKept() ? (this.store.value.frame(this.deviceId)?.kept?.coming?.length ?? 0) : 0;
    const keptCount = keeps || coming ? t("frames.album.keptCount", { n: formatNumber(keeps), max: formatNumber(this.mostKept()) }) : "";
    const kept = coming ? `${keptCount}, ${t("frames.album.comingCount", { n: coming })}` : keptCount;
    const can = this.canDelete();
    const touch = noHover();
    return html`${this.head(count, fill === "ok" ? null : fill, kept)}
      <div class="strip" role="list">
        ${repeat(
          entries,
          (e) => e.album_id ?? e.image_index,
          (e, i) => {
            const label = e.title ?? t("frames.album.slot", { n: i + 1 });
            const said = [
              label,
              showing(e) ? t("frames.album.showing") : "",
              e.kept ? t("frames.album.kept") : "",
              e.in_trash ? t("frames.album.inTrash") : "",
              e.pending ? t("frames.album.pending") : "",
            ]
              .filter(Boolean)
              .join(", ");
            const tip = e.image_id ? `${said}. ${t("frames.album.open")}` : said;
            const cls = `cell ${showing(e) ? "on" : ""} ${e.in_trash ? "trashed" : ""} ${e.pending ? "pending" : ""}`;
            const thumb = html`<div class="thumb">
              <af-image src=${e.proxied_thumb_url} alt="" eager></af-image>
              ${e.pending || e.in_trash ? html`<span class="mark" aria-hidden="true"><af-icon name=${e.pending ? "moon" : "trash"} size="16"></af-icon></span>` : nothing}
              ${e.kept ? html`<span class="mark pin" aria-hidden="true"><af-icon name="pin" size="16"></af-icon></span>` : nothing}
            </div>`;
            const href = e.image_id ? withFrom(imageHref(this.basePath, e.image_id), this.from) : null;
            // the link and the menu are siblings inside the list item: a button inside a link is no valid control
            const cell = href
              ? html`<a class=${cls} href=${href} aria-label=${tip} @click=${(ev: MouseEvent) => navClick(ev, this, href)}>${thumb}</a>`
              : html`<div class=${cls} tabindex="0" aria-label=${tip}>${thumb}</div>`;
            if (can && touch) return this.touchItem(e, href, cls, label, said, thumb);
            const menu = can
              ? html`<af-menu class="more" .items=${this.menuItems(e, href)} label=${t("action.more")} @af-select=${(ev: CustomEvent<{ id: string }>) => this.chose(ev.detail.id, e, href)}>
                  <af-icon-button slot="trigger" tone="on-image" size="sm" icon="more" label=${t("frames.album.more", { name: label })}></af-icon-button>
                </af-menu>`
              : nothing;
            return html`<div class="item" role="listitem"><af-tooltip text=${tip}>${cell}</af-tooltip>${menu}</div>`;
          },
        )}
      </div>
      ${this.trashNotice(entries)}
      ${
        fill === "full" && this.noApp()
          ? html`<af-notice tone="warning" text=${t("frames.album.full.title")} detail=${t("frames.album.full.text")}>${this.action(t("frames.album.full.action"), this.settingsHref)}</af-notice>`
          : nothing
      }
      ${this.gen1 ? html`<af-notice tone="neutral" text=${t("frames.album.gen1")} help="help.frame.gen1Rotation"></af-notice>` : nothing}
      ${load.unknown ? html`<af-notice class="unknown-note" tone="neutral" text=${t("frames.album.unknown", { n: load.unknown })}></af-notice>` : nothing} ${this.deletion.render(this.frameName())}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-frame-album": AfFrameAlbum;
  }
}
