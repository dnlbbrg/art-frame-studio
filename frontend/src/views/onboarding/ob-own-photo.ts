import { html, type TemplateResult } from "lit";
import { uploadErrorText } from "../../data/upload-errors";
import { formatPercent, t } from "../../i18n";
import "../../components/af-icon";
import "../../components/af-thumb";
import { wallPhotoProblem } from "./logic";

/** What the walls chapter says about an own wall photo that did not upload. */
export function wallPhotoError(err: unknown): { text: string; detail: string } {
  switch (wallPhotoProblem(err)) {
    case "size":
      return { text: t("ob.walls.ownPhotoSize"), detail: "" };
    case "heic":
    case "diskFull":
      return { text: uploadErrorText(err), detail: "" };
    case "unreadable":
      return { text: t("ob.walls.ownPhotoUnreadable"), detail: t("ob.walls.ownPhotoUnreadableDetail") };
    case "network":
      return { text: t("ob.walls.ownPhotoNetwork"), detail: "" };
    case "aborted":
      return { text: "", detail: "" };
    default:
      return { text: t("ob.walls.ownPhotoFailed", { reason: uploadErrorText(err).replace(/\.$/, "") }), detail: "" };
  }
}

export interface OwnPhotoTile {
  /** 0..1 while the photo uploads, else null. */
  progress: number | null;
  disabled: boolean;
  /** A file is dragged over the tile. */
  over: boolean;
  narrow: boolean;
  setOver: (over: boolean) => void;
  /** Open the file picker. */
  pick: () => void;
  take: (file: File | undefined) => void;
}

/** The fifth background choice: a dropzone for an own photo of the wall. */
export function renderOwnPhoto(tile: OwnPhotoTile): TemplateResult {
  const uploading = tile.progress !== null;
  const drag = (e: DragEvent, over: boolean): void => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    if (over) e.dataTransfer.dropEffect = "copy";
    tile.setOver(over);
  };
  return html`<div slot="extra">
    <af-thumb
      bare
      class="own ${tile.over ? "over" : ""}"
      ?disabled=${tile.disabled}
      aria-busy=${String(uploading)}
      aria-describedby="own-photo-help"
      @af-activate=${() => tile.pick()}
      @dragenter=${(e: DragEvent) => drag(e, true)}
      @dragover=${(e: DragEvent) => drag(e, true)}
      @dragleave=${(e: DragEvent) => drag(e, false)}
      @drop=${(e: DragEvent) => {
        drag(e, false);
        if (!tile.disabled) tile.take(e.dataTransfer?.files?.[0]);
      }}
    >
      <span slot="media" class="own-zone">
        ${
          uploading
            ? html`<span>${t("ob.walls.ownPhotoUploading", { percent: formatPercent((tile.progress ?? 0) * 100) })}</span><span class="progress" style="--p:${tile.progress}"><i></i></span>`
            : html`<af-icon name="upload" size="20"></af-icon><small>${tile.over ? t("ob.walls.ownPhotoDrop") : tile.narrow ? t("ob.walls.ownPhotoHintTouch") : t("ob.walls.ownPhotoHint")}</small>`
        }
      </span>
      <span slot="caption" class="own-name">${t("ob.walls.ownPhoto")}</span>
    </af-thumb>
    <input
      class="bg-file"
      type="file"
      hidden
      accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
      @change=${(e: Event) => {
        const input = e.target as HTMLInputElement;
        tile.take(input.files?.[0]);
        input.value = "";
      }}
    />
  </div>`;
}
