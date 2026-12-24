import { css, html, nothing, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../define";
import { FINAL_PHASES, type DeliveryEntry } from "../api/contract";
import { canCancel, deliveryLabel, elapsedSeconds, expectedMaxS, formatSpan, isStuck, isSuperseded, phaseText, waitsForWake } from "../data/delivery";
import { RECEIPT_MS, StoreController, errorReason } from "../data/store";
import { TickController } from "../data/ticker";
import { formatClock, formatNumber, t } from "../i18n";
import { AfElement, baseStyles, emit, swatchStyles } from "../styles/base";
import { phaseSwatch } from "../data/delivery";
import { animate, DUR, EASE, SHIFT } from "../styles/motion";
import { registerStrings } from "../views/mobile/m-common";
import { fitTitles } from "../views/library/fit-title";
import "./af-button";
import "./af-delivery-progress";
import "./af-icon-button";
import "./af-image";

registerStrings({
  "delivery.elapsed": ["seit {time}", "for {time}"],
  "delivery.took": ["Dauer {time}", "took {time}"],
});

/**
 * The elapsed time of a job, marked as a span so it never reads as a clock time or a countdown:
 * `seit 32 s`, `seit 2 Min.` while it runs, `Dauer 32 s` once it ended. From an hour on the
 * span is spelled out in hours and minutes (`seit 2 Std. 19 Min.`): `2:19:19 h` read like a clock.
 * `bare` drops the "seit" of a running job: the compact bar has no room for it.
 */
export function formatElapsed(d: DeliveryEntry, nowMs: number, bare = false): string {
  const time = formatSpan(elapsedSeconds(d, nowMs));
  return bare && !FINAL_PHASES.has(d.phase) ? time : t(FINAL_PHASES.has(d.phase) ? "delivery.took" : "delivery.elapsed", { time });
}

const COLLAPSE_AFTER_MS = 4000;

/**
 * Job ticket: one delivery with picture, title, target frame, running timer,
 * the phase-aware progress bar, one line of plain explanation and the actions that fit the phase.
 * A shown delivery collapses into a one line receipt after 4 s and leaves after 10 s; hovering or
 * focusing pauses both timers. Failed, unconfirmed, replaced and expired tickets stay until dismissed.
 */
@customElement("af-ticket")
export class AfTicket extends AfElement {
  static override styles = [
    baseStyles,
    swatchStyles,
    css`
      :host {
        display: block;
        width: var(--af-ticket-w);
        max-width: 100%;
      }
      :host([narrow]),
      :host([flat]) {
        width: 100%;
      }
      /* inside the dock popover: the popover is the surface, tickets are rows on it */
      :host([flat]) .ticket {
        border-radius: 0;
        box-shadow: none;
      }
      .ticket {
        display: flex;
        flex-direction: column;
        gap: var(--af-space-3);
        padding: var(--af-space-3) var(--af-space-4);
        background: var(--af-surface-raised);
        border-radius: var(--af-radius-md);
        box-shadow: var(--af-shadow-float);
        container-type: inline-size;
      }
      .top {
        display: flex;
        gap: var(--af-space-3);
        align-items: flex-start;
      }
      .thumb {
        flex: none;
        width: var(--af-ticket-thumb-w);
        height: var(--af-ticket-thumb-h);
        border-radius: var(--af-radius-xs);
      }
      .who {
        flex: 1;
        min-width: 0;
      }
      /* the picture title takes up to two balanced lines and breaks between whole words; a longer one
         ends on its last whole word plus an ellipsis (fitTitles); only a single word wider than the line is cut, with an ellipsis */
      .title {
        max-height: 2lh;
        overflow: hidden;
        font: var(--af-type-picture);
        text-wrap: balance;
        overflow-wrap: normal;
        hyphens: manual;
      }
      /* only the range under the timer is capped; the stuck line below the top row takes the full width */
      :host([narrow]) .time .usually {
        max-width: var(--af-ticket-usually-max);
        white-space: normal;
      }
      .to {
        overflow: hidden;
        color: var(--af-text-2);
        font: var(--af-type-meta);
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      /* the elapsed figure keeps one tabular width (it never jitters or wraps as digits change) that fits a ticket at 390 */
      .time {
        flex: none;
        text-align: right;
      }
      .figure {
        font: var(--af-type-figure);
        font-variant-numeric: tabular-nums;
        min-width: var(--af-ticket-figure-min);
        white-space: nowrap;
        letter-spacing: var(--af-track-figure);
      }
      .usually.stuck,
      .figure.stuck {
        color: var(--af-warning-text);
      }
      .usually {
        color: var(--af-text-2);
        font: var(--af-type-meta);
        text-wrap: pretty;
      }
      /* the expected range sits under the timer (4.9); the sentence below never repeats it */
      .time .usually {
        white-space: nowrap;
      }
      .foot {
        display: flex;
        align-items: center;
        gap: var(--af-space-3);
        min-height: var(--af-control-h-sm);
      }
      .explain {
        flex: 1;
        min-width: 0;
        color: var(--af-text-2);
        font: var(--af-type-meta);
        text-wrap: pretty;
      }
      .actions {
        display: flex;
        flex: none;
        gap: var(--af-space-1);
      }
      /* narrow ticket: the sentence takes the full width, the actions sit on their own line below it */
      @container (width < 480px) {
        /* the timer drops to its own row under the title, so a long span never squeezes the title */
        .top {
          flex-wrap: wrap;
        }
        .time {
          display: flex;
          flex-basis: 100%;
          align-items: baseline;
          gap: var(--af-space-2);
          text-align: left;
        }
        .figure {
          min-width: 0;
        }
        .foot {
          flex-wrap: wrap;
          row-gap: var(--af-space-2);
        }
        .explain {
          flex-basis: 100%;
        }
        .actions {
          margin-left: auto;
        }
        .actions:not(:has(*)) {
          display: none;
        }
      }
      /* receipt: one line */
      .receipt {
        display: flex;
        align-items: center;
        gap: var(--af-space-3);
        height: var(--af-receipt-h);
        padding: 0 var(--af-space-3);
        background: var(--af-surface-raised);
        border-radius: var(--af-radius-md);
        box-shadow: var(--af-shadow-float);
      }
      .receipt .thumb {
        width: var(--af-space-6);
        height: var(--af-thumb-xs);
      }
      .receipt .line {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        font: var(--af-type-ui);
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .receipt .line .result {
        color: var(--af-text-2);
      }
      .receipt .swatch {
        margin-right: var(--af-space-2);
      }
    `,
  ];

  @property({ attribute: false }) delivery!: DeliveryEntry;
  @property({ type: Boolean, reflect: true }) narrow = false;
  /** Force the receipt form (kit gallery); normally derived from time. */
  @property({ type: Boolean }) receipt = false;
  /** Disable the self-collapse timers (kit gallery). */
  @property({ type: Boolean }) static = false;
  /** On the frame's own page: the "an Büro links" line would repeat the page title. */
  @property({ type: Boolean, attribute: "no-frame" }) noFrame = false;
  /** Beside a frame label that already says "Dauert zu lang": the ticket does not repeat it. */
  @property({ type: Boolean, attribute: "no-status" }) noStatus = false;
  @state() private hovered = false;

  private readonly store = new StoreController(this);
  private readonly tick = new TickController(this);
  private held = 0;
  private hoverSince = 0;
  private busy = false;

  override connectedCallback(): void {
    super.connectedCallback();
    const on = (): void => {
      if (!this.hovered) {
        this.hovered = true;
        this.hoverSince = Date.now();
        emit(this, "af-ticket-pin", { id: this.delivery.id, pinned: true });
      }
    };
    const off = (): void => {
      if (this.hovered) {
        this.held += Date.now() - this.hoverSince;
        this.hovered = false;
        emit(this, "af-ticket-pin", { id: this.delivery.id, pinned: false });
      }
    };
    this.addEventListener("pointerenter", on);
    this.addEventListener("pointerleave", off);
    this.addEventListener("focusin", on);
    this.addEventListener("focusout", off);
  }

  override firstUpdated(): void {
    // the dock stack animates new tickets in; nothing re-enters on update
    void animate(
      this,
      [
        { opacity: 0, transform: `translateY(${SHIFT.sibling}px)` },
        { opacity: 1, transform: "none" },
      ],
      {
        duration: DUR.base,
        easing: EASE.out,
        fill: "backwards",
      },
    );
  }

  protected override updated(): void {
    fitTitles(this.renderRoot);
  }

  /** Milliseconds since the delivery ended, paused while hovered. */
  private sinceFinal(): number {
    const raw = this.tick.now - Date.parse(this.delivery.updated_at);
    return raw - this.held - (this.hovered ? Date.now() - this.hoverSince : 0);
  }

  private get autoLeaves(): boolean {
    return this.delivery.phase === "shown" || this.delivery.phase === "cancelled";
  }

  private async act(fn: () => Promise<unknown>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await fn();
    } catch (err) {
      this.store.value.toast(errorReason(err), { tone: "red" });
    } finally {
      this.busy = false;
      this.requestUpdate();
    }
  }

  private resend = (): Promise<void> =>
    this.act(async () => {
      const d = this.delivery;
      // the same job again: a temporary show stays temporary
      await this.store.value.actions.send({ image_ids: [d.image_id], targets: [d.device_id], fit: d.fit, temporary_seconds: d.temporary_seconds });
      this.store.value.dismissDelivery(d.id);
    });

  private actions(): TemplateResult | typeof nothing {
    const d = this.delivery;
    const store = this.store.value;
    // cancel exactly while the backend can still stop the job: once the upload went out it refuses
    if (canCancel(d)) {
      return html`<af-button variant="quiet" size="sm" @click=${() => this.act(() => store.actions.cancelDelivery(d.id))}>${t("action.cancel")}</af-button>`;
    }
    switch (d.phase) {
      case "failed":
        return html`<af-button variant="primary" icon="send" size="sm" @click=${this.resend}>${t("action.resend")}</af-button
          ><af-button variant="quiet" size="sm" @click=${() => emit(this, "af-delivery-details", { id: d.id })}>${t("action.details")}</af-button>`;
      case "unconfirmed":
        return html`<af-button variant="secondary" icon="rotate" size="sm" @click=${() => this.act(() => store.actions.frameCommand(d.device_id, "recheck"))}>${t("action.recheck")}</af-button>`;
      case "expired":
        return html`<af-button variant="primary" icon="send" size="sm" @click=${this.resend}>${t("action.resend")}</af-button>`;
      case "replaced":
        return html`<af-button variant="secondary" icon="send" size="sm" @click=${this.resend}>${t("action.resend")}</af-button>`;
      default:
        return nothing;
    }
  }

  override render(): TemplateResult | typeof nothing {
    const d = this.delivery;
    if (!d) return nothing;
    const store = this.store.value;
    const frame = store.frame(d.device_id);
    const frameName = frame?.info.name ?? d.device_id;
    const final = FINAL_PHASES.has(d.phase);
    const title = d.image_title ?? t("common.untitled");
    const seconds = elapsedSeconds(d, this.tick.now);

    if (!this.static && final && this.autoLeaves) {
      const since = this.sinceFinal();
      if (since > RECEIPT_MS) queueMicrotask(() => store.dismissDelivery(d.id));
    }
    const asReceipt = this.receipt || (!this.static && final && this.autoLeaves && this.sinceFinal() > COLLAPSE_AFTER_MS);

    if (asReceipt) {
      return html`<div class="receipt" role="group" aria-label=${title}>
        <af-image class="thumb" src=${d.image_thumb_url ?? ""} avg-color=${d.image_avg_color ?? ""} alt="" eager></af-image>
        <div class="line">
          <span class="swatch" style="--swatch:${phaseSwatch(d)}"></span>${title}
          <span class="result">
            ${d.phase === "shown" ? t("delivery.receipt", { frame: frameName, seconds: formatNumber(seconds) }) : deliveryLabel(d, frame?.confirm_stats ?? null, this.tick.now)}</span
          >
        </div>
      </div>`;
    }

    const text = phaseText(d, {
      frameName,
      frameOnline: frame?.status?.online ?? null,
      stats: frame?.confirm_stats ?? null,
      nowMs: this.tick.now,
      clock: formatClock,
    });
    const stats = frame?.confirm_stats;
    const stuck = isStuck(d, stats ?? null, this.tick.now);
    const dismissable = final && !this.autoLeaves;
    // waiting for an offline frame: the bar's notice says where, since when and until when, the sentence would repeat it
    const waitsOffline = d.phase === "queued" && frame?.status?.online === false;
    return html`<div class="ticket" role="group" aria-label=${`${title}, ${t("delivery.to", { frame: frameName })}`}>
      <div class="top">
        <af-image class="thumb" src=${d.image_thumb_url ?? ""} avg-color=${d.image_avg_color ?? ""} alt="" eager></af-image>
        <div class="who">
          <div class="title" title=${title} data-title=${title}></div>
          ${this.noFrame ? nothing : html`<div class="to">${t("delivery.to", { frame: frameName })}</div>`}
        </div>
        <div class="time">
          <div class="figure ${stuck ? "stuck" : ""}">${formatElapsed(d, this.tick.now)}</div>
          ${
            !stuck && !final && d.phase !== "queued" && !isSuperseded(d) && !waitsForWake(d, stats ?? null, this.tick.now)
              ? html`<div class="usually">${t("delivery.usually", { min: 10, max: expectedMaxS(stats ?? null) })}</div>`
              : nothing
          }
        </div>
      </div>
      ${stuck && !this.noStatus ? html`<div class="usually stuck">${t("delivery.stuck")}</div>` : nothing}
      <af-delivery-progress .delivery=${d} .stats=${stats ?? null}></af-delivery-progress>
      <div class="foot">
        <div class="explain">${waitsOffline ? nothing : text}</div>
        <div class="actions">
          ${this.actions()} ${dismissable ? html`<af-icon-button size="sm" icon="close" label=${t("action.dismiss")} @click=${() => store.dismissDelivery(d.id)}></af-icon-button>` : nothing}
        </div>
      </div>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-ticket": AfTicket;
  }
}
