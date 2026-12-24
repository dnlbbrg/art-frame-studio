import { html, nothing, type TemplateResult } from "lit";
import type { Album } from "../../api/contract";
import { t } from "../../i18n";
import { nameTaken } from "../wall/model";

/** The open rename dialog: the album and the name the field started from. */
export interface AlbumRename {
  id: string;
  from: string;
}

/**
 * A change made elsewhere while the dialog is open: an untouched field follows the album's new name (saving it would
 * write the old one back unseen), a typed one stays. `open` is null once the album is gone.
 */
export function followRename(open: AlbumRename, typed: string, albums: readonly Album[]): { open: AlbumRename | null; typed: string } {
  const name = albums.find((a) => a.id === open.id)?.name;
  if (name === open.from) return { open, typed };
  if (name === undefined) return { open: null, typed };
  return { open: { id: open.id, from: name }, typed: typed === open.from ? name : typed };
}

export function renderRenameAlbum(args: {
  open: AlbumRename | null;
  typed: string;
  albums: readonly Album[];
  busy: boolean;
  type: (value: string) => void;
  close: () => void;
  save: () => Promise<boolean | void>;
}): TemplateResult {
  const { open, typed } = args;
  const taken = !!open && nameTaken(typed, args.albums, open.id);
  const ok = typed.trim() !== "" && !taken && typed.trim() !== open?.from;
  return html`<af-dialog heading=${t("lib.album.renameTitle")} ?open=${!!open} @af-close=${args.close}>
    ${
      open
        ? html`<af-field
            autofocus
            label=${t("lib.album.newName")}
            maxlength="60"
            .value=${typed}
            ?error=${taken}
            helper=${taken ? t("lib.album.nameTaken") : ""}
            @af-input=${(e: CustomEvent<string>) => args.type(e.detail)}
            @keydown=${(e: KeyboardEvent) => e.key === "Enter" && void args.save()}
          ></af-field>`
        : nothing
    }
    <af-button slot="footer" variant="quiet" @click=${args.close}>${t("action.cancel")}</af-button>
    <af-button slot="footer" variant="primary" data-action="rename-album" ?disabled=${!ok} ?loading=${args.busy} .action=${args.save}>${t("action.save")}</af-button>
  </af-dialog>`;
}
