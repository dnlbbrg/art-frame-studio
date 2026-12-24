/** Template pieces of the library tray: a tile, the mini frame mark and the upload control. No state of their own. */
import { html, nothing, type TemplateResult } from "lit";
import type { FrameEntry, ImageEntry } from "../../api/contract";
import { frameLook, geometryOf } from "../../data/frame-specs";
import { noHover } from "../../data/hover";
import type { Store } from "../../data/store";
import { t } from "../../i18n";
import "../../components/af-button";
import "../../components/af-filter-register";
import "../../components/af-icon-button";
import "../../components/af-frame";
import "../../components/af-skeleton";
import "../../components/af-thumb";
import { framesShowing, RECENT, trayLine } from "./tray-logic";
import "./strings";

/** The long side of the mini frame in a tile's "on this frame" mark, as in the library grid. */
const MARK_FRAME_PX = 16;

function miniFrame(frame: FrameEntry): TemplateResult {
  const look = frameLook(frame.info);
  const g = geometryOf(look);
  return html`<af-frame
    aria-hidden="true"
    gen=${look.gen}
    size=${look.size}
    color=${look.color}
    orientation=${look.orientation}
    .scale=${MARK_FRAME_PX / Math.max(g.w, g.h)}
    .sweep=${false}
  ></af-frame>`;
}

export interface TileInput {
  image: ImageEntry;
  ratio: { css: string; value: number };
  budget: boolean;
  now: number;
  store: Store;
  armed: boolean;
  /** The tab stop of the tray: the only tile (and enlarge button) a Tab reaches. */
  stop: boolean;
  onDown: (e: PointerEvent) => void;
  onKey: (e: KeyboardEvent) => void;
  onArm: () => void;
  onEnlarge: () => void;
}

export function trayTile(i: TileInput): TemplateResult {
  const { image, store } = i;
  const line = trayLine(image, store.state.albums, (id) => (store.frame(id) ? store.frameName(id) : null), i.now);
  const showing = framesShowing(image, store.state.frames);
  const names = showing.map((f) => store.frameName(f.info.device_id));
  // the label names the picture the way its caption does: never the untitled word
  const own = line.titled ? line.text : t("frames.tray.picture", { line: line.text });
  const name = [own, names.length ? t("frames.tray.onFrames", { list: names.join(", ") }) : ""].filter(Boolean).join(", ");
  return html`<div class="cell" data-id=${image.id}>
    <af-thumb
      class="tile"
      pressed
      ?selected=${i.armed}
      ?disabled=${i.budget}
      ?no-tab=${!i.stop}
      ratio=${i.ratio.css}
      .image=${image}
      label=${t("frames.tray.send", { title: name })}
      @pointerdown=${i.onDown}
      @click=${i.onArm}
      @keydown=${{ handleEvent: i.onKey, capture: true }}
      @dragstart=${(e: Event) => e.preventDefault()}
    >
      <span slot="caption" class="line ${line.titled ? "titled" : ""}" data-title=${line.text}>${line.text}</span>
    </af-thumb>
    <af-icon-button
      class="enlarge"
      tone="on-image"
      size="sm"
      ?no-tab=${!i.stop}
      icon="fullscreen"
      label=${t("frames.tray.enlarge", { title: own })}
      @click=${(e: Event) => {
        e.stopPropagation();
        i.onEnlarge();
      }}
      @pointerdown=${(e: Event) => e.stopPropagation()}
    ></af-icon-button>
    ${
      showing.length
        ? html`<span class="on" aria-hidden="true"
            ><span class="mark">${miniFrame(showing[0]!)}<span class="who">${names[0]}</span>${names.length > 1 ? html` <span>+${names.length - 1}</span>` : nothing}</span></span
          >`
        : nothing
    }
  </div>`;
}

/** The upload button (admins only) and its hidden file input; `pick` opens the chooser, `onFiles` gets the chosen files. */
export function trayUpload(admin: boolean, uploaded: number | null, pick: () => void, onFiles: (files: File[]) => void): TemplateResult {
  return html`${
      admin
        ? html`<af-button class="upload" variant="secondary" size="sm" icon="upload" ?loading=${uploaded !== null} .progress=${uploaded} loading-label=${t("picker.uploading")} @click=${pick}
            >${t("frames.tray.empty.action")}</af-button
          >`
        : nothing
    }
    <input
      type="file"
      multiple
      hidden
      accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
      @change=${(e: Event) => {
        const input = e.target as HTMLInputElement;
        onFiles([...(input.files ?? [])]);
        input.value = "";
      }}
    />`;
}

/** The grid of tiles while the library is read: their places at once, the skeletons in them once the wait is worth a sign. */
export function trayLoading(ratio: string, tiles: number, shown: boolean): TemplateResult {
  return html`<div class="body" aria-busy="true">
    <div class="grid" style="--_ratio:${ratio}">
      ${Array.from({ length: tiles }, () => html`<div class="cell sk" aria-hidden="true" style=${shown ? nothing : "visibility:hidden"}><af-skeleton></af-skeleton><af-skeleton line></af-skeleton></div>`)}
    </div>
  </div>`;
}

export function trayFailed(retry: () => void): TemplateResult {
  return html`<div class="state">
    <af-inline-error headline=${t("frames.tray.failed.title")} message=${t("frames.tray.failed.text")} retry-label=${t("frames.tray.failed.action")} @af-retry=${retry}></af-inline-error>
  </div>`;
}

/** The line under the tray's heading: how a picture gets onto a frame with this pointer, or that the budget is used up. */
export function trayHint(budget: boolean): string {
  return t(budget ? "banner.exhausted.short" : noHover() ? "frames.tray.hintTouch" : "frames.tray.hint");
}

/** Nothing answers the search, worded as in "Bild wählen". The search stays inside the chosen album, so that is named. */
export function trayNoMatch(query: string, album: string | undefined, clear: () => void): TemplateResult {
  return html`<div class="state">
    <af-empty tier="section" headline=${album ? t("frames.tray.noMatchAlbum", { query, album }) : t("frames.picker.empty.title", { query })}></af-empty>
    <af-button class="upload" size="sm" icon="close" @click=${clear}>${t("frames.picker.empty.action")}</af-button>
  </div>`;
}

/** The "Senden an" dialog of the library for one picture. No toast on sent: the dock's ticket carries the delivery. */
export function traySendDialog(image: ImageEntry | null, close: () => void, schedule: () => void): TemplateResult {
  return html`<lib-send ?open=${!!image} .images=${image ? [image] : []} .preselect=${[]} @lib-close=${close} @lib-sent=${close} @lib-schedule=${schedule}></lib-send>`;
}

/** The register of the tray: the whole library (newest first) or one album, each with its count. */
export function trayRegister(store: Store, album: string, total: number | null, onChange: (album: string) => void): TemplateResult {
  const all = album === RECENT ? total : (store.library({ view: "all" })?.total ?? null);
  const options = [{ id: RECENT, label: t("frames.tray.recent"), ...(all != null ? { count: all } : {}) }, ...store.state.albums.map((a) => ({ id: a.id, label: a.name, count: a.image_ids.length }))];
  return html`<af-filter-register label=${t("frames.picker.albums")} hide-legend .options=${options} value=${album} @af-change=${(e: CustomEvent<string>) => onChange(e.detail)}></af-filter-register>`;
}
