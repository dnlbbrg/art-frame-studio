import { css, html, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { customElement } from "../../define";
import type { ImageEntry } from "../../api/contract";
import { SizeController } from "../../data/layout";
import { StoreController, errorReason } from "../../data/store";
import { t } from "../../i18n";
import { AfElement, baseStyles, emit } from "../../styles/base";
import "../../components/af-button";
import "../../components/af-chip";
import "../../components/af-sheet";
import "../../components/af-thumb";
import "./tidy-strings";
import { isEdited, keeperFirst, type NearPair } from "./tidy-logic";

/** The versions of one image: the one that stays first, then the copies that would go to the trash. */
export interface DupeGroup {
  keeper: ImageEntry;
  others: readonly ImageEntry[];
}

export interface DupeOptions {
  /** Narrow panel: two tiles of equal width per row instead of fixed width tiles. */
  narrow?: boolean;
  /** Buttons under the group. */
  actions?: TemplateResult;
}

/** Styles for `renderDupeGroup`; add them to the host's `static styles`. */
export const dupeStyles = css`
  .group {
    margin-top: var(--af-space-4);
  }
  .versions {
    /* one version of a group: 120 px wide on a wide panel */
    --dupe-tile: calc(var(--af-thumb-lg) + var(--af-space-6));
    display: flex;
    flex-wrap: wrap;
    gap: var(--af-space-3);
  }
  /* a title without a space breaks inside its own column instead of printing over the next one */
  .version {
    width: var(--dupe-tile);
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .group.narrow .versions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .group.narrow .version {
    width: auto;
  }
  .group .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--af-space-2);
    margin-top: var(--af-space-2);
  }
`;

const title = (image: ImageEntry): string => image.title || t("common.untitled");

/** One version as the picture's meta line shows it: its size, and where it came from. */
function meta(image: ImageEntry): string {
  const parts = [`${image.width} × ${image.height}`];
  if (image.source === "frame_import") parts.push(t("tidy.group.fromFrame"));
  if (isEdited(image)) parts.push(t("tidy.group.edited"));
  return parts.join(", ");
}

function version(image: ImageEntry, keeps: boolean): TemplateResult {
  return html`<div class="version">
    <af-thumb still .image=${image} ratio="3/4" label=${title(image)}>
      <af-chip slot="overlay" on-image tone=${keeps ? "success" : "neutral"}>${t(keeps ? "tidy.group.keeps" : "tidy.group.trash")}</af-chip>
      <span slot="caption">${title(image)}</span>
      <span slot="meta">${meta(image)}</span>
    </af-thumb>
  </div>`;
}

/** A group of duplicates for the tidy preview and the compare sheet: a row of tiles, the keeper first, with an optional action row. */
export function renderDupeGroup(group: DupeGroup, options: DupeOptions = {}): TemplateResult {
  const label = t("tidy.group.label", { keeper: title(group.keeper), n: group.others.length });
  return html`<div class="group ${options.narrow ? "narrow" : ""}" role="group" aria-label=${label}>
    <div class="versions">${version(group.keeper, true)}${group.others.map((image) => version(image, false))}</div>
    ${options.actions ? html`<div class="actions">${options.actions}</div>` : ""}
  </div>`;
}

/**
 * The near duplicates of an upload run, one pair each: merge them or keep both. A decided pair leaves the list (`lib-near`
 * carries the pairs left); a merge says what went to the trash and offers to undo it. Closes through `lib-close`.
 */
@customElement("lib-compare-layer")
export class LibCompareLayer extends AfElement {
  static override styles = [
    baseStyles,
    dupeStyles,
    css`
      /* the sheet's own body is inset once: the text and the pairs stand on the heading's edge */
      .lead {
        margin: 0;
        font: var(--af-type-body);
        color: var(--af-text-2);
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) pairs: readonly NearPair[] = [];
  @state() private busy = "";
  private readonly store = new StoreController(this);
  private readonly size = new SizeController(this);

  private decided(pair: NearPair): void {
    emit(
      this,
      "lib-near",
      this.pairs.filter((p) => p !== pair),
    );
  }

  private failed(err: unknown): void {
    this.store.value.toast(t("tidy.error.call", { reason: errorReason(err) }), { tone: "red" });
  }

  private async merge(pair: NearPair): Promise<boolean | void> {
    const store = this.store.value;
    const [keeper, other] = keeperFirst(pair.image, pair.near);
    this.busy = pair.image.id;
    try {
      const res = await store.actions.mergePictures([keeper.id, other.id]);
      const gone = res.trashed_ids[0];
      if (gone === undefined) {
        // a delivery holds the picture: nothing changed, the pair stays to try again later
        store.toast(t("tidy.done.held", { n: res.held_ids.length || 1 }));
        return;
      }
      const title = [keeper, other].find((i) => i.id === gone)?.title || t("common.untitled");
      this.decided(pair);
      const undo = (): void => void store.actions.restoreImages([gone]).catch((err: unknown) => this.failed(err));
      store.toast(t("tidy.compare.merged", { title }), { action: { label: t("tidy.compare.undo"), run: undo } });
    } catch (err) {
      this.failed(err);
      return false;
    } finally {
      this.busy = "";
    }
  }

  private async keepBoth(pair: NearPair): Promise<void> {
    this.busy = pair.image.id;
    try {
      await this.store.value.actions.keepApart(pair.image.id, pair.near.id);
      this.decided(pair);
    } catch (err) {
      this.failed(err);
    } finally {
      this.busy = "";
    }
  }

  override render(): TemplateResult {
    const narrow = this.size.value === "narrow";
    return html`<af-sheet heading=${t("tidy.compare.title")} focus-title detent=${narrow ? "full" : ""} ?open=${this.open} @af-close=${() => emit(this, "lib-close")}>
      <p class="lead">${t("tidy.compare.lead")}</p>
      ${repeat(
        this.pairs,
        (p) => `${p.image.id} ${p.near.id}`,
        (pair) => {
          const [keeper, other] = keeperFirst(pair.image, pair.near);
          const wait = this.busy === pair.image.id;
          const actions = html`<af-button size="sm" variant="primary" data-action="merge" ?loading=${wait} ?disabled=${!!this.busy && !wait} .action=${() => this.merge(pair)}
              >${t("tidy.compare.merge")}</af-button
            >
            <af-button size="sm" variant="quiet" data-action="keep-both" ?disabled=${!!this.busy} @click=${() => void this.keepBoth(pair)}>${t("tidy.compare.keepBoth")}</af-button>`;
          return html`${renderDupeGroup({ keeper, others: [other] }, { narrow, actions })}`;
        },
      )}
    </af-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "lib-compare-layer": LibCompareLayer;
  }
}
