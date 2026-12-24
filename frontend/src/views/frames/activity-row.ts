import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { FINAL_PHASES, type DeliveryEntry } from "../../api/contract";
import { formatSpan, phaseLabel, phaseSwatch, phaseText, SEGMENTS, segmentOf, segmentsFor } from "../../data/delivery";
import { errorReason, StoreController } from "../../data/store";
import { formatClock, formatNumber, UNIT_GAP, t } from "../../i18n";
import { AfElement, baseStyles, swatchStyles } from "../../styles/base";
import { deepActiveElement, focusQuietly, showsFocusRing } from "../../styles/focus";
import { prefersReducedMotion } from "../../styles/motion";
import "../../components/af-button";
import "../../components/af-delivery-progress";
import "../../components/af-help";
import { deliveryHelp } from "../../data/delivery-help";
import "../../components/af-list-item";
import "../../components/af-notice";
import type { AfListItem } from "../../components/af-list-item";
import "../../components/af-image";
import { canResend, durationText, phaseSpans, sourceLabel, type PhaseSpan } from "./logic";
import { copyText } from "./ui";
import "./strings";

/**
 * One delivery as a row (Activity and the frame's "Verlauf"): time, thumb, picture title,
 * target frame, result swatch with its word, duration and source. With `expandable` a click opens
 * the phase breakdown, the error and the actions. In flight rows show the live progress bar instead.
 */
/** Steps a delivery takes only when the frame is full; the expanded row says what they did. */
const EXTRA_STEPS = new Set(["backing_up", "evicting"]);

/** A phase time: seconds with a decimal under a minute, the ticket's span format from a minute on. */
const seconds = (s: number): string => (s >= 60 ? formatSpan(s) : `${formatNumber(s, { maximumFractionDigits: 1 })}${UNIT_GAP}s`);

export interface PhaseColumn {
  /** Column name with its time, the result word in the column where the job ended, or empty. */
  label: string;
  /** Seconds spent in the column (sub-steps included), or null when the job never got there. */
  seconds: number | null;
  /** The sub-steps of a full frame inside the preparing column, with their own times. */
  sub: PhaseSpan[];
  /** The column where the job ended carries the result word. */
  result: boolean;
}

/**
 * The finished breakdown under the same four columns as the live bar: the time of each phase, the
 * sub-steps of a full frame (backing up, making room) inside preparing, the result word where the
 * job ended.
 */
export function phaseColumns(d: DeliveryEntry): PhaseColumn[] {
  const spans = phaseSpans(d);
  const segs = segmentsFor(d, null, Date.parse(d.updated_at));
  const red = segs.findIndex((s) => s.state === "red");
  const end = red >= 0 ? red : SEGMENTS.length - 1;
  return SEGMENTS.map((id, i) => {
    const mine = spans.filter((s) => segmentOf(s.id) === id);
    const total = mine.length ? mine.reduce((n, s) => n + s.seconds, 0) : null;
    const result = i === end;
    const label = result ? phaseLabel(d) : total !== null ? t(`phase.${id}.label`) : "";
    return { label, seconds: total, sub: mine.filter((s) => EXTRA_STEPS.has(s.id)), result };
  });
}

@customElement("af-activity-row")
export class AfActivityRow extends AfElement {
  static override styles = [
    baseStyles,
    swatchStyles,
    css`
      :host {
        display: block;
        container-type: inline-size;
        border-top: var(--af-border);
      }
      :host(:first-child) {
        border-top-color: transparent;
      }
      /* the row hangs by its inset: its picture and words start on the page edge, its hover fill reaches past it */
      af-list-item {
        margin-inline: calc(-1 * var(--af-row-inset));
      }
      .thumb {
        display: block;
        width: var(--af-thumb-xs);
        aspect-ratio: 3 / 4;
        background: var(--af-surface-sunken);
        border-radius: var(--af-radius-xs);
        overflow: hidden;
      }
      .thumb af-image {
        width: 100%;
        height: 100%;
      }
      .title {
        font: var(--af-type-picture);
      }
      .title.plain {
        font: var(--af-type-ui);
        color: var(--af-text-2);
      }
      .status {
        display: flex;
        align-items: center;
        gap: var(--af-space-2);
        font: var(--af-type-ui);
      }
      .line {
        display: block;
        color: var(--af-text-2);
        font: var(--af-type-meta);
        font-variant-numeric: tabular-nums;
      }
      .detail {
        padding-bottom: var(--af-space-3);
      }
      .inner {
        display: flex;
        flex-direction: column;
        gap: var(--af-space-4);
      }
      /* the finished breakdown: the same four columns as the live bar, so every row lines up */
      .cols {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--af-space-0);
        margin-top: var(--af-space-1);
        font: var(--af-type-meta);
        color: var(--af-text-2);
      }
      .cols > span {
        min-width: 0;
        padding-right: var(--af-space-2);
      }
      .cols b {
        font-weight: var(--af-weight-strong);
        color: var(--af-text);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .cols .sub {
        display: block;
        color: var(--af-text-3);
      }
      .cols .ends {
        color: var(--af-text);
        font-weight: var(--af-weight-strong);
      }
      /* too narrow for four columns of words: the bar keeps its columns, the times read as one line */
      @container (width < 480px) {
        .cols {
          display: flex;
          flex-wrap: wrap;
          gap: var(--af-space-1) var(--af-space-4);
        }
        .cols > span {
          padding-right: 0;
        }
        .cols > span:empty {
          display: none;
        }
        .cols .sub {
          display: inline;
        }
      }
      .reason {
        font: var(--af-type-ui);
        color: var(--af-text-2);
        margin: 0;
      }
      .steps {
        margin: var(--af-space-2) 0 0;
        font: var(--af-type-meta);
        color: var(--af-text-2);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--af-space-2);
      }
    `,
  ];

  @property({ attribute: false }) delivery!: DeliveryEntry;
  @property({ type: Boolean, reflect: true }) expandable = false;
  @property({ type: Boolean, reflect: true }) compact = false;
  /** Frame name in the meta line (hidden on a frame's own page). */
  @property({ type: Boolean, attribute: "show-frame" }) showFrame = false;
  /** Open the breakdown from the start (a ticket's Details leads here); a click toggles it as usual. */
  @property({ type: Boolean }) open = false;
  @state() private resending = false;
  private readonly store = new StoreController(this);

  private async resend(): Promise<boolean | void> {
    const d = this.delivery;
    this.resending = true;
    try {
      await this.store.value.actions.send({ image_ids: [d.image_id], targets: [d.device_id], fit: d.fit, temporary_seconds: d.temporary_seconds });
      return true;
    } catch (err) {
      this.store.value.toast(t("frames.sendFailed", { reason: errorReason(err) }), { tone: "red" });
      return false;
    } finally {
      this.resending = false;
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    // a ticket's Details opens this row from outside: bring it into view, wherever the page was scrolled to
    if (changed.has("open") && this.open) this.scrollIntoView?.({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }

  /** The keyboard follows a reveal onto the row's button; a live delivery has none, its row takes the focus itself. */
  async focusRevealed(): Promise<void> {
    await this.updateComplete;
    const item = this.renderRoot.querySelector<AfListItem>("af-list-item");
    await item?.updateComplete;
    const button = item?.shadowRoot?.querySelector<HTMLElement>("button.row");
    if (!button) this.tabIndex = -1;
    const target: HTMLElement = button ?? this;
    // a ring only when the person came by keyboard (the dock's bar, which held the focus, wears one then)
    const from = deepActiveElement();
    if (from && from.style.outline !== "none" && showsFocusRing(from)) target.focus({ preventScroll: true });
    else focusQuietly(target);
  }

  private async copyId(): Promise<void> {
    const ok = await copyText(this.delivery.id);
    this.store.value.toast(ok ? t("activity.idCopied") : t("activity.copyFailed"), { tone: ok ? "green" : "red" });
  }

  private breakdown(d: DeliveryEntry): TemplateResult | typeof nothing {
    if (!FINAL_PHASES.has(d.phase)) {
      const stats = this.store.value.frame(d.device_id)?.confirm_stats ?? null;
      return html`<af-delivery-progress .delivery=${d} .stats=${stats}></af-delivery-progress>`;
    }
    if (!phaseSpans(d).length) return nothing;
    const cols = phaseColumns(d);
    // the guide link follows the last step sentence inline; without steps it is the closing line under the columns
    const steps = cols.flatMap((c) => c.sub);
    const guide = html`<af-help text topic="help.send.phases"></af-help>`;
    return html`<div>
      <af-delivery-progress no-labels .delivery=${d}></af-delivery-progress>
      <div class="cols">
        ${cols.map(
          (c) =>
            html`<span class=${c.result ? "ends" : ""}
              >${c.label}${c.seconds !== null ? html` <b>${seconds(c.seconds)}</b>` : nothing}${c.sub.map(
                (s) => html` <span class="sub">${t(`phase.${s.id}.label`)} ${seconds(s.seconds)}</span>`,
              )}</span
            >`,
        )}
      </div>
      ${steps.map((s, i) => html`<p class="steps">${t(`phase.${s.id}.label`)}: ${t(`phase.${s.id}.done`)}${i === steps.length - 1 ? html` ${guide}` : nothing}</p>`)}
      ${steps.length ? nothing : html`<p class="steps">${guide}</p>`}
    </div>`;
  }

  /** Why a finished delivery did not end on the frame, in one line; nothing for a shown one. */
  private reason(d: DeliveryEntry): TemplateResult | typeof nothing {
    if (!FINAL_PHASES.has(d.phase) || d.phase === "shown") return nothing;
    const store = this.store.value;
    const frame = store.frame(d.device_id);
    const text = phaseText(d, {
      frameName: store.frameName(d.device_id),
      frameOnline: frame?.status?.online ?? null,
      stats: frame?.confirm_stats ?? null,
      nowMs: Date.now(),
      clock: formatClock,
    });
    const topic = deliveryHelp(d.phase, d.error);
    // a failure is the one real error: the shared notice carries the danger marker, its sentence stays in the text token
    if (d.phase === "failed") return html`<af-notice class="reason error" tone="danger" text=${text} help=${topic}></af-notice>`;
    return html`<p class="reason">${text} <af-help topic=${topic}></af-help></p>`;
  }

  override render(): TemplateResult | typeof nothing {
    const d = this.delivery;
    if (!d) return nothing;
    const store = this.store.value;
    const live = !FINAL_PHASES.has(d.phase);
    const duration = durationText(d);
    const result = phaseLabel(d);
    const source = sourceLabel(d.source);
    // the second line names the room too: "an Sofa, Wohnzimmer"
    const frame = this.showFrame ? t("delivery.to", { frame: store.frameRef(d.device_id) }) : "";
    const time = formatClock(d.created_at);
    const expanded = this.expandable && (this.open || live);
    // while the live bar is open its bold segment label names the phase; the word is not repeated
    const barNamesPhase = expanded && live && d.phase !== "queued";
    const thumb = html`<span slot="leading" class="thumb"><af-image src=${d.image_thumb_url ?? ""} avg-color=${d.image_avg_color ?? ""} alt="" eager></af-image></span>`;
    const title = html`<span class="title ${d.image_title ? "" : "plain"}">${d.image_title ?? t("common.untitled")}</span>`;
    const facts = [time, this.compact ? "" : source, duration].filter(Boolean).join(" · ");
    const meta = html`<span slot="meta">
      ${barNamesPhase ? nothing : html`<span class="status" style="--swatch:${phaseSwatch(d)}"><span class="swatch"></span><span>${result}</span></span>`}
      ${frame && !this.compact ? html`<span class="line">${frame}</span>` : nothing}
      <span class="line">${facts}</span>
    </span>`;
    if (!this.expandable) {
      return html`<af-list-item static density=${this.compact ? "compact" : "default"}>${thumb}${title}${meta}</af-list-item>`;
    }
    // a live delivery stays open, its bar is the row's own status: no button and no chevron that would do nothing
    return html`<af-list-item
      expandable
      ?static=${live}
      .expanded=${expanded}
      density=${this.compact ? "compact" : "default"}
      @af-expand=${(e: CustomEvent<{ expanded: boolean }>) => {
        // a live delivery stays open: its bar is the row's own status
        this.open = e.detail.expanded;
        (e.target as AfListItem).expanded = this.open || live;
      }}
    >
      ${thumb}${title}${meta}
      <div slot="detail" class="detail">
        <div class="inner">
          ${this.breakdown(d)} ${this.reason(d)}
          <div class="actions" ?hidden=${live}>
            ${canResend(d) ? html`<af-button size="sm" ?loading=${this.resending} .action=${() => this.resend()}>${t("action.resend")}</af-button>` : nothing}
            <af-button size="sm" variant="quiet" icon="copy" @click=${() => void this.copyId()}>${t("activity.copyId")}</af-button>
          </div>
        </div>
      </div>
    </af-list-item>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-activity-row": AfActivityRow;
  }
}
