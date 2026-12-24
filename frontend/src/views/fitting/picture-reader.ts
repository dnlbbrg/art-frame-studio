import { css, html, nothing, type TemplateResult } from "lit";
import { state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { InsightsState } from "../../api/contract";
import { errorReason, StoreController } from "../../data/store";
import { formatClock, formatNumber, t } from "../../i18n";
import { AfElement } from "../../styles/base";
import { formStyles } from "../schedules/editor-form-styles";
import "./fitting-strings";
import "../../components/af-button";
import "../../components/af-fields";
import "../../components/af-filter-select";
import "../../components/af-help";
import "../../components/af-progress-line";

/** The name of who receives the pictures; an entity that is gone has none left, its id still says who it was. */
const receiver = (s: InsightsState): string => s.entity_name ?? s.entity_id ?? "";

const progress = (s: InsightsState): string => t("read.progress", { n: s.total, read: formatNumber(s.read), total: formatNumber(s.total) });

/** What the reader is up to, in a sentence; "" while the progress line says it all. */
function progressWords(s: InsightsState): string {
  const name = receiver(s);
  if (s.state === "paused") return s.resumes_at ? t("read.paused", { name, time: formatClock(s.resumes_at) }) : t("read.pausedOpen", { name });
  if (s.state === "limit") return t("read.limit");
  if (s.total === 0) return t("read.fresh");
  if (s.state !== "done") return "";
  return s.failed > 0 ? `${progress(s)}.` : t("read.done", { n: s.total, total: formatNumber(s.total) });
}

/**
 * Who looks at the pictures. Switching it on, or changing who does, first says what leaves for whom and waits for a yes;
 * nothing is sent before. It applies at once and to every fitting slideshow, unlike the draft around it.
 */
@customElement("af-picture-reader")
export class AfPictureReader extends AfElement {
  static override styles = [
    ...formStyles,
    css`
      af-switch {
        padding: var(--af-space-3) var(--af-row-inset);
      }
      .detail {
        display: flex;
        flex-direction: column;
        gap: var(--af-space-3);
        border-top: var(--af-border);
        border-bottom: 0;
      }
      .detail p {
        margin: 0;
        max-width: var(--af-measure);
        font: var(--af-type-meta);
        color: var(--af-text-2);
        overflow-wrap: anywhere;
      }
      .detail p.ask {
        font: var(--af-type-body);
        color: var(--af-text);
      }
      .text {
        max-width: var(--af-measure);
        margin: 0 0 var(--af-space-2);
        font: var(--af-type-body);
      }
    `,
  ];

  private readonly store = new StoreController(this);
  /** The entity a yes is asked for, "" while nothing is asked. */
  @state() private asking = "";
  @state() private busy = false;
  @state() private error = "";

  private async configure(entityId: string | null): Promise<boolean | void> {
    this.busy = true;
    this.error = "";
    try {
      await this.store.value.actions.configureInsights(entityId);
      this.asking = "";
    } catch (err) {
      this.error = errorReason(err);
    }
    this.busy = false;
    await this.updateComplete;
    // the buttons of the question are gone, the switch stands for the answer
    if (this.error) return false;
    if (!this.asking) this.focusSwitch();
  }

  private focusSwitch(): void {
    this.renderRoot.querySelector("af-switch")?.shadowRoot?.querySelector("button")?.focus();
  }

  /** A no: nothing is sent, and the focus does not fall out of the sheet with the button that had it. */
  private async dismiss(): Promise<void> {
    this.asking = "";
    await this.updateComplete;
    this.focusSwitch();
  }

  private toggle(on: boolean): void {
    this.error = "";
    if (on) this.asking = this.store.value.state.insights.candidates[0]?.entity_id ?? "";
    else if (this.asking && !this.store.value.state.insights.entity_id) this.asking = "";
    else {
      this.asking = "";
      void this.configure(null);
    }
  }

  private renderWho(s: InsightsState, chosen: string): TemplateResult | typeof nothing {
    const listed = (id: string): boolean => s.candidates.some((c) => c.entity_id === id);
    // the one that runs stays a choice while another is asked about, also when it is gone from Home Assistant
    const extra = [...new Set([chosen, s.entity_id ?? chosen])].filter((id) => !listed(id));
    const known = [...extra.map((id) => ({ entity_id: id, name: id === s.entity_id ? receiver(s) : id })), ...s.candidates];
    if (known.length < 2 && listed(chosen)) return nothing;
    return html`<af-filter-select
      label=${t("read.who")}
      .options=${known.map((c) => ({ id: c.entity_id, label: c.name }))}
      .value=${chosen}
      @af-change=${(e: CustomEvent<string>) => (this.asking = e.detail === s.entity_id ? "" : e.detail)}
    ></af-filter-select>`;
  }

  private renderAsk(s: InsightsState): TemplateResult {
    const name = s.candidates.find((c) => c.entity_id === this.asking)?.name ?? "";
    return html`<p class="ask" aria-live="polite">${t("read.ask", { name })}</p>
      <div class="actions">
        <af-button class="agree" ?loading=${this.busy} .action=${() => this.configure(this.asking)}>${t("read.agree")}</af-button>
        <af-button class="no" variant="quiet" ?disabled=${this.busy} @click=${() => void this.dismiss()}>${t("action.cancel")}</af-button>
      </div>`;
  }

  private renderRunning(s: InsightsState): TemplateResult {
    // pictures without a usable answer are told in every state, not only at the end
    const failed = s.failed > 0 ? t("read.failedPictures", { n: s.failed, failed: formatNumber(s.failed) }) : "";
    const words = [progressWords(s), failed].filter(Boolean).join(" ");
    const open = s.total > 0 && s.state !== "done";
    return html`<p>${t("read.sent", { name: receiver(s) })}</p>
      ${open ? html`<af-progress-line text=${progress(s)} .value=${s.read / s.total}></af-progress-line>` : nothing} ${words ? html`<p class="state" role="status">${words}</p>` : nothing}`;
  }

  /** The question and the running reader share one block, so the choice of the AI is one element through both and keeps its focus. */
  private renderDetail(s: InsightsState): TemplateResult {
    return html`<div class="detail" role=${this.asking ? "group" : nothing} aria-label=${this.asking ? t("read.switch") : nothing}>
      ${this.renderWho(s, this.asking || (s.entity_id ?? ""))} ${this.asking ? this.renderAsk(s) : this.renderRunning(s)}
    </div>`;
  }

  override render(): TemplateResult {
    const s = this.store.value.state.insights;
    const on = s.entity_id !== null;
    const legend = html`<legend>${t("read.legend")} <af-help topic="help.schedules.fitting" about=${t("read.legend")}></af-help></legend>`;
    if (!on && s.candidates.length === 0) {
      return html`<fieldset>
        ${legend}
        <p class="text">${t("read.off")} ${t("read.none")}</p>
        <af-button variant="link" trailing-icon="external" href="/config/integrations/dashboard">${t("read.none.link")}</af-button>
      </fieldset>`;
    }
    return html`<fieldset>
      ${legend}
      <div class="group">
        <af-switch
          .checked=${on || this.asking !== ""}
          label=${t("read.switch")}
          description=${t(on || this.asking ? "read.on" : "read.off")}
          ?busy=${this.busy}
          @af-change=${(e: CustomEvent<boolean>) => this.toggle(e.detail)}
        ></af-switch>
        ${this.asking || on ? this.renderDetail(s) : nothing}
      </div>
      ${this.error ? html`<p class="helper err" role="alert">${t("read.failed", { reason: this.error })}</p>` : nothing}
    </fieldset>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-picture-reader": AfPictureReader;
  }
}
