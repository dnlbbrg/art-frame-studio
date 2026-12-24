import { css, html, nothing, type TemplateResult } from "lit";
import { state } from "lit/decorators.js";
import { customElement } from "../../define";
import { SizeController } from "../../data/layout";
import { shapeOf } from "../../data/frame-specs";
import { StoreController, errorReason } from "../../data/store";
import { localName, t } from "../../i18n";
import { AfElement, baseStyles } from "../../styles/base";
import { slotPlacements, defaultBackground } from "../onboarding/logic";
import type { BackgroundEntry } from "../../api/contract";
import { heightFor, DEFAULT_SHAPE, OWN_PHOTO_MM, wallMm, type Shape } from "./geometry";
import "../../components/af-button";
import "./strings";
import "./wall-panels";
import "./wall-stage";

/** The wall the server picks first for a new household (places.DEFAULT_BACKGROUND). */
const DEFAULT_BACKGROUND = "wand-sideboard";

/** Where the eye lands on a wall photo, as photo fractions: the slots nearest to it are filled first. */
const FOCUS = { x: 0.5, y: 0.45 };

/**
 * The slots the first wall hangs its frames on: nearest to the middle of the photo first (never the
 * ceiling corners). Frames hang at their real size on the photo's width, inside its free areas.
 */
export function firstWallSlots(slots: BackgroundEntry["default_slots"]): BackgroundEntry["default_slots"] {
  const centre = (s: { x: number; y: number; width: number }) => ({ x: s.x + s.width / 2, y: s.y + heightFor(s.width, DEFAULT_SHAPE) / 2 });
  const dist = (s: { x: number; y: number; width: number }) => Math.hypot(centre(s).x - FOCUS.x, centre(s).y - FOCUS.y);
  return [...slots].sort((a, b) => dist(a) - dist(b));
}

/** The positions a first wall on `bg` gets for these frames, the preview and the created wall alike. */
export function firstWallPlacements(bg: BackgroundEntry, ids: readonly string[], shapeOf: (id: string) => Shape | undefined) {
  return slotPlacements(ids, firstWallSlots(bg.default_slots), shapeOf, bg.width_mm ?? OWN_PHOTO_MM, bg.free_areas ?? []);
}

/**
 * The first wall: the household has frames and no wall yet. On the left the statement, the choice of the
 * wall photo and the one button; on the right the result, the chosen photo with the real frames hung on the
 * positions the new wall gets (the same `slotPlacements` call the wall is created with), each with the
 * picture it shows right now. Admin only: creating a wall and uploading a photo are admin actions.
 */
@customElement("af-wall-first")
export class AfWallFirst extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-height: 100%;
      }
      .first {
        display: grid;
        grid-template-columns: minmax(0, var(--af-statement-max)) minmax(0, 1fr);
        grid-template-areas:
          "head head"
          "pick preview";
        align-items: start;
        column-gap: var(--af-object-gap);
        min-height: 100%;
        padding: var(--af-space-6) var(--_inline, var(--af-gutter));
        box-sizing: border-box;
      }
      :host([size="medium"]) .first,
      :host([size="narrow"]) .first {
        grid-template-columns: minmax(0, 1fr);
        grid-template-areas: "preview" "head" "pick";
        align-content: start;
      }
      :host([size="narrow"]) .first {
        padding: 0 0 var(--af-space-8);
      }
      .head {
        grid-area: head;
        min-width: 0;
      }
      .pick {
        grid-area: pick;
        min-width: 0;
      }
      :host([size="narrow"]) .pick,
      :host([size="narrow"]) .head {
        padding-inline: var(--af-gutter);
      }
      h2 {
        margin: 0 0 var(--af-space-2);
        font: var(--af-type-page);
        text-wrap: balance;
      }
      .lead {
        margin: 0 0 var(--af-space-6);
        font: var(--af-type-body);
        color: var(--af-text-2);
        text-wrap: pretty;
      }
      .group-label {
        display: block;
        margin-bottom: var(--af-space-3);
        font: var(--af-type-ui-strong);
      }
      .go {
        margin-top: var(--af-space-6);
      }
      .preview {
        grid-area: preview;
        display: flex;
        flex-direction: column;
        gap: var(--af-space-3);
        min-width: 0;
      }
      .caption {
        margin: 0;
        font: var(--af-type-meta);
        color: var(--af-text-2);
        text-wrap: pretty;
      }
      /* medium and narrow stack the preview above the statement: the gap under it is its own */
      :host([size="medium"]) .preview,
      :host([size="narrow"]) .preview {
        margin-bottom: var(--af-space-8);
      }
      :host([size="narrow"]) .caption,
      :host([size="narrow"]) .tag {
        padding-inline: var(--af-gutter);
      }
      .tag {
        font: var(--af-type-ui-strong);
        color: var(--af-text-2);
      }
    `,
  ];

  @state() private chosen = "";
  @state() private busy = false;

  private readonly store = new StoreController(this);
  private readonly size = new SizeController(this);

  private readonly shapeById = (id: string): Shape | undefined => {
    const info = this.store.value.frame(id)?.info;
    return info ? shapeOf(info) : undefined;
  };

  /** The chosen photo, or the one the server would pick for this many frames. */
  private background() {
    const { backgrounds, frames } = this.store.value.state;
    return backgrounds.find((b) => b.id === this.chosen) ?? defaultBackground(backgrounds, DEFAULT_BACKGROUND, frames.length);
  }

  private async create(): Promise<boolean | void> {
    const bg = this.background();
    if (!bg || this.busy || !this.store.value.state.isAdmin) return;
    const actions = this.store.value.actions;
    const ids = this.store.value.state.frames.map((f) => f.info.device_id);
    this.busy = true;
    try {
      // the wall is created with its frames already hung, as the preview shows: one request, so a failure leaves no empty wall
      await actions.createPlace(t("wall.first.placeName"), bg.id, firstWallPlacements(bg, ids, this.shapeById));
    } catch (err) {
      this.store.value.toast(t("wall.placeError", { reason: errorReason(err) }), { tone: "red" });
      return false;
    } finally {
      this.busy = false;
    }
  }

  override render(): TemplateResult | typeof nothing {
    const { frames, backgrounds } = this.store.value.state;
    const bg = this.background();
    if (!bg) return nothing;
    this.setAttribute("size", this.size.value);
    const narrow = this.size.value === "narrow";
    const n = frames.length;
    const admin = this.store.value.state.isAdmin;
    const slots = firstWallSlots(bg.default_slots);
    const placements = firstWallPlacements(
      bg,
      frames.map((f) => f.info.device_id),
      this.shapeById,
    );
    return html`<div class="first">
      <header class="head">
        <h2 id="first-head" data-headline>${t("wall.emptyTitle")}</h2>
        <p class="lead">${t("wall.first.lead", { n })}</p>
      </header>
      <section class="pick" aria-labelledby="first-head">
        <span class="group-label" id="first-photo" aria-hidden="true">${t("wall.photoLabel")}</span>
        <af-wall-backgrounds
          label=${t("wall.photoLabel")}
          ?compact=${!narrow}
          ?manage=${admin}
          .backgrounds=${backgrounds}
          value=${bg.id}
          @af-change=${(e: CustomEvent<string>) => (this.chosen = e.detail)}
        ></af-wall-backgrounds>
        ${admin ? html`<af-button class="go" variant="primary" icon="plus" ?loading=${this.busy} .action=${() => this.create()}>${t("wall.createPlace")}</af-button>` : nothing}
      </section>
      <section class="preview" aria-label=${t("wall.first.preview")}>
        <span class="tag">${t("wall.first.preview")}</span>
        <div>
          <af-wall-stage
            .crop=${narrow}
            .aspect=${4 / 3}
            .labels=${false}
            .progress=${false}
            .slots=${slots}
            .placements=${placements}
            .wallMm=${wallMm(placements, this.shapeById)}
            .interactive=${false}
            background=${bg.url}
            place-name=${t("wall.first.placeName")}
          ></af-wall-stage>
        </div>
        <p class="caption">${t("wall.first.caption", { n, photo: localName(bg.name) })}</p>
      </section>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-wall-first": AfWallFirst;
  }
}
