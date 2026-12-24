import { css, html, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { errorReason, StoreController } from "../../data/store";
import { ApiError } from "../../data/transport";
import { formatNumber, t } from "../../i18n";
import { AfElement, baseStyles } from "../../styles/base";
import "../../components/af-fields";
import "./strings";

/** What the SwitchBot cloud allows the whole account a day. */
export const ACCOUNT_REQUESTS = 10_000;
/** The options flow's bounds (backend const MIN_DAILY_SHARE and MAX_DAILY_SHARE). */
export const SHARE_MIN = 1000;
export const SHARE_MAX = 9500;
/** The share moves in whole hundreds (backend const SHARE_STEP); the stepper jumps by five of them. */
const SHARE_GRAIN = 100;
const SHARE_STEP = 500;
const SAVE_DELAY_MS = 450;
const SAVED_SHOWN_MS = 2000;

/** A typed share the backend takes: whole hundreds inside the options flow's bounds, else null. */
export function parseShare(text: string): number | null {
  const n = Number(text);
  return text.trim() !== "" && Number.isInteger(n) && n % SHARE_GRAIN === 0 && n >= SHARE_MIN && n <= SHARE_MAX ? n : null;
}

/** The options flow's range error in the panel's number style. */
export function shareRangeText(): string {
  return t("set.budget.shareRange", { min: formatNumber(SHARE_MIN), max: formatNumber(SHARE_MAX), limit: formatNumber(ACCOUNT_REQUESTS) });
}

/**
 * The integration's daily share of the account's requests: the sentence that explains it for everyone and, for an
 * admin, the value field that changes it in place. A change saves on Enter, on leaving the field and shortly after a
 * step or a valid figure; the line under the field says "Gespeichert" (`term.saved`), the range error or where else the share can be
 * changed.
 */
@customElement("af-budget-share")
export class AfBudgetShare extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--af-space-3);
      }
      p {
        margin: 0;
        font: var(--af-type-meta);
        color: var(--af-text-2);
        text-wrap: pretty;
      }
      .line {
        margin-top: calc(-1 * var(--af-space-2));
        color: var(--af-text-3);
      }
      .line.saved {
        color: var(--af-success-text);
      }
      .line.error {
        color: var(--af-danger-text);
      }
    `,
  ];

  @property({ type: Number }) share = 0;
  @property({ type: Boolean }) admin = false;
  /** The typed text while it differs from the saved share; null shows the share. */
  @state() private draft: string | null = null;
  @state() private status: "idle" | "saved" | "error" = "idle";
  @state() private message = "";
  private readonly store = new StoreController(this);
  private timer = 0;
  private statusTimer = 0;
  /** Enter blurs the field too: a second commit while the first is on its way does nothing. */
  private saving = false;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.timer) void this.commit();
    window.clearTimeout(this.statusTimer);
  }

  private onInput(text: string): void {
    this.draft = text;
    window.clearTimeout(this.timer);
    this.timer = 0;
    if (parseShare(text) === null) return;
    if (this.status === "error") this.status = "idle";
    this.timer = window.setTimeout(() => void this.commit(), SAVE_DELAY_MS);
  }

  private async commit(): Promise<void> {
    window.clearTimeout(this.timer);
    this.timer = 0;
    const sent = this.draft;
    if (sent === null) return;
    // an emptied entry is nothing to save: the saved share shows again, also while a save is on its way
    if (sent === "") {
      this.draft = null;
      if (this.status === "error") this.status = "idle";
      return;
    }
    if (this.saving) return;
    const share = parseShare(sent);
    if (share === null) {
      this.show("error", shareRangeText());
      return;
    }
    if (share === this.share) {
      this.draft = null;
      return;
    }
    this.saving = true;
    try {
      await this.store.value.actions.setShare(share);
      if (this.draft === sent) this.draft = null;
      this.show("saved", t("set.budget.shareSaved"));
    } catch (err) {
      this.show("error", err instanceof ApiError && err.code === "invalid_format" ? shareRangeText() : t("set.budget.shareFailed", { reason: errorReason(err) }));
    } finally {
      this.saving = false;
    }
  }

  private show(status: "saved" | "error", message: string): void {
    this.status = status;
    this.message = message;
    window.clearTimeout(this.statusTimer);
    if (status === "saved") this.statusTimer = window.setTimeout(() => (this.status = "idle"), SAVED_SHOWN_MS);
  }

  override render(): TemplateResult {
    const sentence = html`<p>${t("set.budget.account", { share: formatNumber(this.share), limit: formatNumber(ACCOUNT_REQUESTS) })}</p>`;
    if (!this.admin) return sentence;
    return html`${sentence}
      <af-field
        variant="value"
        type="number"
        stepper
        chars="5"
        label=${t("set.budget.shareLabel")}
        unit=${t("set.budget.shareUnit")}
        .min=${SHARE_MIN}
        .max=${SHARE_MAX}
        .step=${SHARE_STEP}
        .value=${this.draft ?? String(this.share)}
        ?error=${this.status === "error"}
        @af-input=${(e: CustomEvent<string>) => this.onInput(e.detail)}
        @af-commit=${() => void this.commit()}
        @focusout=${() => void this.commit()}
      ></af-field>
      <p class="line ${this.status}" role="status" aria-live="polite">${this.status === "idle" ? t("set.budget.shareElsewhere") : this.message}</p>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-budget-share": AfBudgetShare;
  }
}
