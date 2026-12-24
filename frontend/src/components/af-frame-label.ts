import { css, html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import type { DeliveryEntry, FrameEntry } from "../api/contract";
import { frameState } from "../data/frame-state";
import { StoreController } from "../data/store";
import { TickController } from "../data/ticker";
import { AfElement, baseStyles, swatchStyles } from "../styles/base";
import "./af-icon";

/**
 * Frame label: name at weight 600, a second line with a square state
 * swatch and the honest state text. Reads the store by `device-id`, or takes `entry`, `delivery`
 * and `externalAt` directly (used where no store applies).
 */
@customElement("af-frame-label")
export class AfFrameLabel extends AfElement {
  static override styles = [
    baseStyles,
    swatchStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .name {
        overflow: hidden;
        font: var(--af-type-ui-strong);
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .state {
        display: flex;
        align-items: flex-start;
        gap: var(--af-space-2);
        min-width: 0;
        font: var(--af-type-meta);
        color: var(--state-color, var(--af-text-2));
      }
      /* the state wraps: its time is the news, and a finger has no tooltip to read a cut line by */
      .state span.text {
        min-width: 0;
        overflow-wrap: break-word;
        text-wrap: balance;
      }
      .state af-icon {
        --af-icon-px: var(--af-icon-xs);
        flex: none;
        margin-top: calc((1lh - var(--af-icon-xs)) / 2);
      }
      .state .swatch {
        margin-top: calc((1lh - var(--af-mark)) / 2);
      }
    `,
  ];

  @property({ attribute: "device-id" }) deviceId = "";
  @property({ attribute: false }) entry?: FrameEntry;
  @property({ attribute: false }) delivery?: DeliveryEntry;
  @property({ type: Number, attribute: false }) externalAt?: number;

  private readonly store = new StoreController(this);
  private readonly tick = new TickController(this);

  override render(): TemplateResult | typeof nothing {
    const store = this.entry ? undefined : this.store.value;
    const entry = this.entry ?? store?.frame(this.deviceId);
    if (!entry) return nothing;
    const delivery = this.entry ? this.delivery : store?.activeDelivery(entry.info.device_id);
    const externalAt = this.entry ? this.externalAt : store?.state.externalChange[entry.info.device_id];
    const state = frameState({ entry, delivery, externalAt, nowMs: this.tick.now });
    return html`<div class="name" title=${entry.info.name}>${entry.info.name}</div>
      <div class="state" style="--state-color:${state.color};--swatch:${state.swatch}">
        ${state.icon ? html`<af-icon name=${state.icon}></af-icon>` : html`<span class="swatch"></span>`}
        <span class="text" title=${state.text}>${state.text}</span>
      </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-frame-label": AfFrameLabel;
  }
}
