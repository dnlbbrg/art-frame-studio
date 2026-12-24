import { html, nothing, type TemplateResult } from "lit";
import type { Album } from "../../api/contract";
import { frameState } from "../../data/frame-state";
import { dateLocale, formatNumber, listFormat, t } from "../../i18n";
import "../../components/af-button";
import "../../components/af-disclosure";
import "../../components/af-empty";
import "../../components/af-help";
import "../../components/af-icon";
import "../../components/af-image";
import "../../components/af-list-item";
import "../../components/af-notice";
import "../../components/af-segmented";
import { frameShape } from "../schedules/suggestion-logic";
import { renderFitting } from "../fitting/fitting-slot";
import { slideshowConflict } from "./logic";
import { FRAME_ALBUM_LIMIT, missingAlbumIds, showsSentence, sourcePool } from "./shows-logic";
import "./shows-strings";
import { whenWords } from "./shows-when";
import { AfShowsEditorDraft, MAX_PAGE, type Draft, type ModeId } from "./shows-editor-draft";

/** How long the line that says the mode switched stays (ms). */
const SWITCHED_MS = 4000;

/** The mode and source pieces of the shows editor sheet (live sentence, mode, picture, albums, source). */
export class AfShowsEditorSource extends AfShowsEditorDraft {
  private setMode(id: ModeId): void {
    if (id === "static") this.patch({ mode: "static" });
    else this.patch({ mode: "rotate", order: id });
  }

  private setSource(source: Draft["source"]): void {
    if (source === "frame") {
      const was = this.draft.mode === "rotate" && this.draft.order !== "sequential";
      this.patch({ source, order: "sequential" });
      if (was) this.flagSwitched();
      return;
    }
    this.patch({ source });
  }

  private flagSwitched(): void {
    this.switched = true;
    window.clearTimeout(this.switchedTimer);
    this.switchedTimer = window.setTimeout(() => (this.switched = false), SWITCHED_MS);
  }

  private toggleAlbum(id: string): void {
    const ids = this.draft.album_ids.includes(id) ? this.draft.album_ids.filter((x) => x !== id) : [...this.draft.album_ids, id];
    this.patch({ album_ids: ids, album_id: ids[0] ?? "" });
  }

  private removeAlbum(id: string): void {
    const ids = this.draft.album_ids.filter((x) => x !== id);
    this.patch({ album_ids: ids, album_id: ids[0] ?? "" });
  }

  protected renderLive(): TemplateResult {
    const store = this.store.value;
    const entry = store.frame(this.deviceId);
    const sentence = showsSentence(this.draft, this.albums(), !!entry?.reported_may_lag, whenWords(store.state.timeZone, Date.now(), this.names, store.state.rotationStatus[this.liveId() ?? ""]));
    const name = store.frameName(this.deviceId);
    const shows = this.origin.shows;
    const inherit =
      shows.kind === "wall" && this.origin.before.length === 0
        ? html`<af-notice tone="neutral" text=${t("shows.ed.inherit", { frame: name, wall: shows.places.map((p) => p.name).join(", ") })}></af-notice>`
        : shows.kind === "several"
          ? html`<af-notice tone="neutral" text=${t("shows.ed.replaceSeveral", { n: shows.rotations.length, frame: name })}></af-notice>`
          : nothing;
    return html`<p class="live" aria-live="polite">${sentence}</p>
      ${inherit}`;
  }

  protected renderMode(): TemplateResult {
    const frameSource = this.draft.source === "frame";
    const entry = this.store.value.frame(this.deviceId);
    const slideshow = !!entry && slideshowConflict(entry);
    return html`<fieldset>
      <legend>${t("shows.ed.mode")} <af-help topic="help.schedules" about=${t("shows.ed.mode")}></af-help></legend>
      <af-segmented
        class="mode"
        pairs
        label=${t("shows.ed.mode")}
        .options=${[
          { id: "static", label: t("shows.mode.static"), icon: "still" },
          {
            id: "shuffle",
            label: t("shows.mode.shuffle"),
            icon: "shuffle",
            disabled: frameSource,
            disabledReason: frameSource ? t("shows.mode.shuffleFrameOff") : "",
          },
          { id: "sequential", label: t("shows.mode.sequential"), icon: "ordered" },
          { id: "fitting", label: t("shows.mode.fitting"), icon: "fitting", disabled: frameSource, disabledReason: frameSource ? t("shows.mode.shuffleFrameOff") : "" },
        ]}
        .value=${this.modeId()}
        @af-change=${(e: CustomEvent<string>) => this.setMode(e.detail as ModeId)}
      ></af-segmented>
      <div class="helper" aria-live="polite">${t(`shows.mode.${this.modeId()}Meta`)}</div>
      ${this.switched ? html`<div class="helper" role="status">${t("shows.modeSwitched")}</div>` : nothing}
      ${slideshow ? html`<af-notice tone="warning" text=${t("shows.state.ownSlideshow")}></af-notice>` : nothing}
    </fieldset>`;
  }

  /** What fits now, who looks at the pictures and the household's days: only in the mode "Passend". */
  protected renderFits(): TemplateResult | typeof nothing {
    const entry = this.store.value.frame(this.draftDevice || this.deviceId);
    if (this.modeId() !== "fitting" || !entry) return nothing;
    return renderFitting(this.payload(), entry.info.device_id, frameShape(entry.info).orientation === "landscape");
  }

  protected renderPicture(): TemplateResult {
    const store = this.store.value;
    const entry = store.frame(this.deviceId);
    if (!entry) return html``;
    const st = frameState({ entry, delivery: store.activeDelivery(this.deviceId), externalAt: store.state.externalChange[this.deviceId], nowMs: Date.now() });
    return html`<fieldset>
      <legend>${t("shows.ed.picture")}</legend>
      <div class="group">
        <af-list-item static>
          ${entry.current_url ? html`<af-image class="picture" slot="leading" src=${entry.current_url} avg-color=${entry.avg_color ?? ""} alt="" eager></af-image>` : html`<span class="picture" slot="leading"></span>`}
          ${entry.current_title ?? t("shows.ed.pictureUnknown")}
          <span slot="meta">${st.text}</span>
        </af-list-item>
      </div>
      <af-button class="send" variant="secondary" icon="send" @click=${() => (this.pickerOpen = true)}>${t("shows.ed.sendOther")}</af-button>
      <div class="helper">${t("shows.ed.sendOtherHelp")}</div>
    </fieldset>`;
  }

  protected renderCover(album: Album): TemplateResult {
    const img = this.coverOf(album);
    return img ? html`<af-image class="cover" slot="leading" thumb=${img.thumb_url} avg-color=${img.avg_color} edge-light eager></af-image>` : html`<span class="cover" slot="leading"></span>`;
  }

  protected async albumFromAll(): Promise<boolean | void> {
    const store = this.store.value;
    if (this.creatingAlbum) return;
    this.creatingAlbum = true;
    try {
      store.invalidateLibrary({});
      let cache = await store.loadLibrary({}, false, MAX_PAGE);
      while (!cache.done && !cache.error && !cache.loading) cache = await store.loadLibrary({}, true, MAX_PAGE);
      if (!cache.done) throw new Error(cache.error ?? "library incomplete");
      const album = await store.actions.createAlbum(
        t("sched.ed.albumAllName"),
        cache.images.map((i) => i.id),
      );
      this.patch({ album_ids: [album.id], album_id: album.id });
    } catch {
      this.error = t("sched.ed.albumFromAllFailed");
      return false;
    } finally {
      this.creatingAlbum = false;
    }
  }

  protected renderAlbums(): TemplateResult {
    const store = this.store.value;
    const albums = this.albums();
    const ids = this.draft.album_ids;
    const missing = missingAlbumIds(this.draft, albums);
    if (albums.length === 0 && missing.length === 0) {
      const total = store.library({})?.total ?? 0;
      return html`<div class="albums-empty">
        <af-empty tier="section" headline=${t("shows.album.none")}>
          ${
            total > 0
              ? html`<af-button icon="plus" ?loading=${this.creatingAlbum} .action=${() => this.albumFromAll()}>${t("shows.album.fromAll")}</af-button>`
              : html`<af-button icon="upload" @click=${() => this.leaveTo(`${this.basePath}/library`)}>${t("shows.album.upload")}</af-button>`
          }
        </af-empty>
      </div>`;
    }
    const numbered = ids.length >= 2 && this.draft.order === "sequential" && this.draft.mode === "rotate";
    return html`<fieldset class="albums">
      <legend>${t("shows.source.pick")}</legend>
      <div class="group">
        ${albums.map((a) => {
          const checked = ids.includes(a.id);
          const n = a.image_ids.length;
          return html`<af-list-item checkable .checked=${checked} @af-toggle=${() => this.toggleAlbum(a.id)}>
            ${this.renderCover(a)}${a.name}
            <span slot="meta" class=${n === 0 ? "empty" : ""}>${n === 0 ? t("shows.album.empty") : t("shows.album.count", { n })}</span>
            ${checked && numbered ? html`<span slot="trailing" class="order">${ids.indexOf(a.id) + 1}</span>` : nothing}
          </af-list-item>`;
        })}
        ${missing.map((id) => html`<af-list-item checkable checked @af-toggle=${() => this.removeAlbum(id)}> <span class="cover" slot="leading"></span>${t("shows.album.deleted")} </af-list-item>`)}
      </div>
      ${missing.length > 0 ? html`<div class="helper">${t("shows.album.dropped")}</div>` : nothing}
    </fieldset>`;
  }

  protected renderPool(): TemplateResult | typeof nothing {
    const store = this.store.value;
    const d = this.draft;
    if (d.source !== "albums") return nothing;
    const shape = frameShape(store.frame(this.deviceId)!.info);
    const pool = sourcePool(d, this.albums(), store.library({})?.images ?? [], store.library({})?.total ?? null, this.frameAlbumCount, shape.orientation);
    if (!pool.total) return nothing;
    const frame = store.frameName(this.deviceId);
    const base =
      pool.fit !== null ? t("shows.poolFit", { n: pool.total, fit: formatNumber(pool.fit), orientation: t(`shows.orientation.${shape.orientation}`), frame }) : t("shows.pool", { n: pool.total });
    const names = d.album_ids.flatMap((id) => this.albums().find((a) => a.id === id)?.name ?? []).map((n) => t("shows.quote", { name: n }));
    const order =
      d.mode === "rotate" && d.order === "sequential" && names.length >= 2
        ? ` ${t("shows.poolOrder", { first: names[0]!, rest: listFormat(dateLocale(), { style: "long", type: "conjunction" }).format(names.slice(1)) })}`
        : "";
    return html`<div class="helper">${base}${order}</div>`;
  }

  protected renderSource(): TemplateResult {
    const store = this.store.value;
    const entry = store.frame(this.deviceId);
    const d = this.draft;
    const albums = this.albums();
    const chosen = d.album_ids.filter((id) => albums.some((a) => a.id === id));
    const pictures = new Set(chosen.flatMap((id) => albums.find((a) => a.id === id)?.image_ids ?? [])).size;
    const libraryTotal = store.library({})?.total ?? null;
    const frameOffered = entry?.info.capabilities.next_previous === "supported";
    const gen1 = entry?.info.capabilities.upload_joins_rotation === "unsupported";
    const row = (id: Draft["source"], icon: string, title: string, meta: string | TemplateResult): TemplateResult =>
      html`<af-list-item radio ?selected=${d.source === id} @af-activate=${() => this.setSource(id)}>
        <af-icon slot="leading" name=${icon} size="20" aria-hidden="true"></af-icon>${title}<span slot="meta">${meta}</span>
        ${d.source === id ? html`<af-icon slot="trailing" name="check" aria-hidden="true"></af-icon>` : nothing}
      </af-list-item>`;
    return html`<fieldset>
      <legend>${t("shows.ed.source")} <af-help topic="help.schedules.order" about=${t("shows.ed.source")}></af-help></legend>
      <div class="group" role="radiogroup" aria-label=${t("shows.ed.source")}>
        ${row("albums", "album", t("shows.source.albums"), chosen.length === 0 ? t(d.source === "albums" ? "shows.source.albumsNone" : "shows.source.albumsIdle") : t("shows.source.albumsMeta", { n: chosen.length, pictures: formatNumber(pictures) }))}
        ${row("library", "library", t("shows.source.library"), libraryTotal === null ? "…" : t("shows.source.libraryMeta", { n: libraryTotal }))}
        ${
          frameOffered
            ? row(
                "frame",
                "frames",
                t("shows.source.frame"),
                this.frameAlbumCount === null ? t("shows.source.frameMetaUnknown") : t("shows.source.frameMeta", { n: this.frameAlbumCount, max: FRAME_ALBUM_LIMIT }),
              )
            : nothing
        }
      </div>
      ${d.source === "albums" ? this.renderAlbums() : nothing} ${this.renderPool()} ${d.source === "frame" && gen1 ? html`<div class="helper">${t("shows.state.gen1")}</div>` : nothing}
    </fieldset>`;
  }
}
