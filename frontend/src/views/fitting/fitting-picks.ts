import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { FittingPreview, ImageEntry, RotationDraft } from "../../api/contract";
import { errorReason, StoreController } from "../../data/store";
import { haToday } from "../../data/store-rules";
import { t } from "../../i18n";
import { AfElement } from "../../styles/base";
import { formStyles } from "../schedules/editor-form-styles";
import { countLine, hourKey, isSouth, type Look, type LookId, looks } from "./look-ahead";
import { reasonWords } from "./reasons";
import "../../components/af-empty";
import "../../components/af-image";
import "../../components/af-segmented";
import "../../components/af-skeleton";

const DEBOUNCE_MS = 250;
const PICKS = 6;
const CLOCK_MS = 30_000;

/**
 * What a fitting slideshow would show: the best six pictures in the shape of the frame, the first one large, each with
 * the reason below it. A control looks ahead to this evening, Christmas Eve and midsummer. The answer always comes from
 * the backend, the panel only words it.
 */
@customElement("af-fitting-picks")
export class AfFittingPicks extends AfElement {
  static override styles = [
    ...formStyles,
    css`
      .count {
        /* holds the hidden loading words: outside a positioned box they would stretch the sheet */
        position: relative;
        margin: var(--af-space-3) 0 var(--af-space-4);
        max-width: var(--af-measure);
        font: var(--af-type-body);
        overflow-wrap: anywhere;
        text-wrap: pretty;
      }
      .picks {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        /* a long caption below the large picture grows the second row only, the two beside it stay together */
        grid-template-rows: auto 1fr;
        gap: var(--af-space-3);
        margin: 0;
        padding: 0;
        list-style: none;
        transition: opacity var(--af-dur-base) var(--af-ease-std);
      }
      .picks[aria-busy="true"] {
        opacity: var(--af-dim-stale);
      }
      li {
        min-width: 0;
      }
      li:first-child {
        grid-area: span 2 / span 2;
      }
      .pic {
        aspect-ratio: 3 / 4;
        overflow: hidden;
        border-radius: var(--af-radius-xs);
        background: var(--af-surface-sunken);
      }
      :host([landscape]) .pic {
        aspect-ratio: 4 / 3;
      }
      .why {
        margin: var(--af-space-1) 0 0;
        font: var(--af-type-meta);
        color: var(--af-text-2);
        overflow-wrap: anywhere;
        hyphens: auto;
        text-wrap: balance;
      }
      li:first-child .why {
        margin-top: var(--af-space-2);
        font: var(--af-type-ui-strong);
        color: var(--af-text);
      }
      .name {
        margin: 0;
        font: var(--af-type-meta);
        color: var(--af-text-2);
        overflow-wrap: anywhere;
      }
      .pic af-skeleton,
      .pic af-image {
        display: block;
        width: 100%;
        height: 100%;
      }
      @media (prefers-reduced-motion: reduce) {
        .picks {
          transition: none;
        }
      }
    `,
  ];

  /** The draft as it would be saved. */
  @property({ attribute: false }) rotation!: RotationDraft;
  /** The frame the preview stands for, "" when none is known: it decides the shape of the pictures the backend prefers. */
  @property({ attribute: "device-id" }) deviceId = "";
  /** The frame hangs sideways. */
  @property({ type: Boolean, reflect: true }) landscape = false;

  private readonly store = new StoreController(this);
  @state() private look: LookId = "now";
  @state() private preview: FittingPreview | null = null;
  /** The look the shown preview answers; its heading and words change together with the pictures. */
  @state() private shown: Look | null = null;
  @state() private pictures: Record<string, ImageEntry | null> = {};
  @state() private busy = true;
  @state() private error = "";
  private south = false;
  private asked = "";
  /** The whole draft of the last question: after a refusal any change to it is worth asking again. */
  private askedDraft = "";
  private seq = 0;
  private timer = 0;
  private clock = 0;

  private looks(): Look[] {
    return looks(this.store.value.state.timeZone, this.store.value.now(), this.south);
  }

  /** The shown look is at today's date, as "this evening" is. */
  private isToday(look: Look): boolean {
    return look.day === haToday(this.store.value.state.timeZone, this.store.value.now());
  }

  /** The source is albums and none is chosen: there is nothing to ask, the backend refuses such a draft. */
  private noAlbum(): boolean {
    const { source = "albums", album_ids, album_id } = this.rotation;
    return source === "albums" && (album_ids ?? [album_id]).filter(Boolean).length === 0;
  }

  /** What the answer depends on: the slideshow whose round it is, the frame, the pictures of the draft (a time rule can bring its own album), the moment and what is known about them, never the interval. */
  private question(): string {
    const { id, source, album_ids, target_id, rules, outside } = this.rotation;
    const { entity_id, state: reader, read, days } = this.store.value.state.insights;
    // while the reader works, every tenth picture is worth a new look
    const { timeZone } = this.store.value.state;
    const moment = this.looks().find((l) => l.id === this.look)?.at || hourKey(timeZone, this.store.value.now());
    return JSON.stringify([id, this.deviceId, source, album_ids, target_id, rules, outside, this.look, moment, entity_id, reader, Math.floor(read / 10), days]);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const options = this.looks();
    // "this evening" became "tomorrow morning" while it was chosen
    if (!options.some((l) => l.id === this.look)) this.look = "now";
    const question = this.question();
    const mended = this.error !== "" && JSON.stringify(this.rotation) !== this.askedDraft;
    if (question === this.asked && !mended) return;
    const typing = this.asked !== "" && changed.has("rotation");
    this.asked = question;
    this.ask(typing ? DEBOUNCE_MS : 0);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // "now" moves on while the editor stays open
    this.clock = window.setInterval(() => this.requestUpdate(), CLOCK_MS);
    this.requestUpdate(); // back in the page: what was dropped on the way out is asked again
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.clock);
    window.clearTimeout(this.timer);
    this.seq += 1;
    this.asked = "";
  }

  private ask(wait: number): void {
    window.clearTimeout(this.timer);
    this.askedDraft = JSON.stringify(this.rotation);
    const seq = ++this.seq;
    if (this.noAlbum()) {
      this.preview = null;
      this.shown = null;
      this.error = "";
      this.busy = false;
      return;
    }
    this.busy = true;
    this.timer = window.setTimeout(() => void this.load(seq), wait);
  }

  private async load(seq: number): Promise<void> {
    const look = this.looks().find((l) => l.id === this.look)!;
    const store = this.store.value;
    try {
      const preview = await store.actions.previewFitting(this.rotation, this.deviceId, look.at);
      if (seq !== this.seq) return;
      this.south = isSouth(preview.moment.season, look.day);
      // the first answer told that midsummer is in December here: this one is about midwinter
      if (this.looks().find((l) => l.id === look.id)?.at !== look.at) {
        this.requestUpdate();
        return;
      }
      const pictures = await Promise.all(preview.picks.map(async (p) => [p.image_id, store.image(p.image_id) ?? (await store.fetchImage(p.image_id).catch(() => null))] as const));
      if (seq !== this.seq) return;
      this.pictures = Object.fromEntries(pictures);
      this.preview = preview;
      this.shown = look;
      this.error = "";
    } catch (err) {
      if (seq !== this.seq) return;
      this.error = errorReason(err);
    }
    this.busy = false;
  }

  private renderPicture(pick: FittingPreview["picks"][number], first: boolean, words: boolean): TemplateResult {
    const image = this.pictures[pick.image_id];
    const title = image?.title || t("fit.untitled");
    const why = words ? reasonWords(pick.reason, this.shown!.day, this.isToday(this.shown!)) : "";
    return html`<li>
      <div class="pic">
        <af-image src=${image?.thumb_url ?? ""} alt=${title} avg-color=${image?.avg_color ?? ""} .focal=${image?.focal ?? [0.5, 0.5]} eager></af-image>
      </div>
      ${why ? html`<p class="why">${why}</p>` : nothing} ${first && image?.title ? html`<p class=${why ? "name" : "why"}>${image.title}</p>` : nothing}
    </li>`;
  }

  private renderBody(): TemplateResult {
    const p = this.preview;
    if (this.noAlbum()) return html`<p class="count" role="status">${t("fit.pickAlbum")}</p>`;
    if (this.error) return html`<af-inline-error headline=${t("fit.failed")} message=${this.error} retry-label=${t("fit.retry")} @af-retry=${() => this.ask(0)}></af-inline-error>`;
    const ready = p && this.shown ? this.renderPicks(p, this.shown) : nothing;
    return html`<af-skeleton-gate ?loading=${ready === nothing}>
      <div slot="skeleton">
        <p class="count"><af-skeleton line></af-skeleton></p>
        <ol class="picks">
          ${Array.from(
            { length: PICKS },
            () =>
              html`<li>
                <div class="pic"><af-skeleton></af-skeleton></div>
              </li>`,
          )}
        </ol>
      </div>
      ${ready}
    </af-skeleton-gate>`;
  }

  private renderPicks(p: NonNullable<typeof this.preview>, shown: Look): TemplateResult {
    // one of the household's days: one reason for all, said once under the large picture; two days on a date name theirs each
    const once = p.picks.every((x) => x.reason.kind === "own_day" && x.reason.value === p.picks[0]!.reason.value);
    return html`<p class="count" aria-live="polite">${countLine(p, shown.id === "now", (id) => this.store.value.album(id), this.isToday(shown))}</p>
      ${
        p.picks.length > 0
          ? html`<ol class="picks" aria-label=${t("fit.picks")} aria-busy=${String(this.busy)}>
              ${p.picks.map((x, i) => this.renderPicture(x, i === 0, i === 0 || !once))}
            </ol>`
          : nothing
      }`;
  }

  override render(): TemplateResult {
    return html`<fieldset>
      <legend>${t(`fit.head.${this.shown?.id ?? this.look}`)}</legend>
      <af-segmented
        pairs
        label=${t("fit.look")}
        .options=${this.looks().map((l) => ({ id: l.id, label: t(`fit.look.${l.id}`) }))}
        .value=${this.look}
        @af-change=${(e: CustomEvent<LookId>) => (this.look = e.detail)}
      ></af-segmented>
      ${this.renderBody()}
    </fieldset>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-fitting-picks": AfFittingPicks;
  }
}
