import { type PropertyValues, html, nothing, type CSSResult, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../define";
import { t } from "../i18n";
import { AfElement, baseStyles } from "../styles/base";
import { DUR } from "../styles/motion";
import { buttonStyles } from "./af-button-styles";
import { busyLine, busyLineStyles } from "./busy-line";
import { PendingController } from "./pending";
import "./af-icon";

/** `send` is an alias of `primary` and `danger` and `danger-quiet` of the destructive pair, kept for one release. */
export type ButtonVariant = "primary" | "secondary" | "quiet" | "destructive" | "destructive-quiet" | "send" | "danger" | "danger-quiet" | "link" | "on-image";

/** What a button tells after its work, over its own label. */
export interface Told {
  text: string;
  icon?: string;
  /** Said to a screen reader as well. */
  tone: "done" | "error" | "hint";
}

/** The work behind a button: true is told as done, false (or a throw) as failed, nothing puts the button back to rest. */
export type ButtonAction = () => unknown;

/**
 * Button. The label goes in the default slot. Work is either the host's (`loading`) or the button's own: `action` runs
 * once per click, a second click while it runs does nothing, and its answer is told on the button for 1.6 s
 * (`done-label`, `failed-label`). Work shows only after 300 ms, as a line along the bottom edge: a travelling segment,
 * or a bar when `progress` (0 to 1) is known; a `loading-label` ("Speichert …") replaces the label then. None of it
 * changes the button's width, and a working button is never `disabled`, so the focus stays on it.
 */
@customElement("af-button")
export class AfButton extends AfElement {
  static override styles: CSSResult[] = [baseStyles, buttonStyles, busyLineStyles];

  @property({ reflect: true }) variant: ButtonVariant = "secondary";
  @property({ reflect: true }) size: "md" | "sm" = "md";
  @property() icon = "";
  @property({ attribute: "trailing-icon" }) trailingIcon = "";
  @property({ type: Boolean, reflect: true }) loading = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property({ type: Boolean, reflect: true }) block = false;
  /** On an inverse surface (the selection bar): the inverse ink and tints. */
  @property({ type: Boolean, reflect: true }) inverse = false;
  /** A toggle: `aria-pressed` on the real button. `pressed` is its state; a toggle that is off still needs `toggle`. */
  @property({ type: Boolean, reflect: true }) pressed = false;
  @property({ type: Boolean }) toggle = false;
  /** A button that opens or closes something (a "Warum?" link): `aria-expanded` on the real button. */
  @property({ reflect: true }) expanded: "" | "true" | "false" = "";
  @property({ attribute: "loading-label" }) loadingLabel = "";
  /** Renders a link instead of a button. */
  @property() href = "";
  @property() type: "button" | "submit" = "button";
  /** The reason a disabled button is disabled; shown as its title (desktop tooltip). */
  @property({ attribute: "disabled-reason" }) disabledReason = "";

  /** The button's own work; see `ButtonAction`. */
  @property({ attribute: false }) action?: ButtonAction;
  /** Known progress of the running work, 0 to 1; null while it is not known. */
  @property({ type: Number }) progress: number | null = null;
  @property({ attribute: "done-label" }) doneLabel = "";
  @property({ attribute: "failed-label" }) failedLabel = "";

  @state() protected working = false;
  @state() private told: Told | null = null;
  private toldTimer = 0;
  /** Counts the runs of `action`: an answer that comes after the host let go and a new run began belongs to nobody. */
  private runs = 0;
  private readonly pending = new PendingController(this);

  /** Off, or at work for the host or for itself. */
  protected get blocked(): boolean {
    return this.disabled || this.loading || this.working;
  }

  /** Lay a few words over the label for a moment. */
  protected tell(told: Told | null, ms: number = DUR.told): void {
    window.clearTimeout(this.toldTimer);
    this.told = told;
    if (told) this.toldTimer = window.setTimeout(() => (this.told = null), ms);
  }

  protected doneWord(): string {
    return t("action.done");
  }

  protected async run(): Promise<void> {
    if (!this.action || this.working) return;
    this.tell(null);
    this.working = true;
    const run = ++this.runs;
    let answer: unknown = false;
    try {
      answer = await this.action();
    } catch (err) {
      // the button tells that it failed, the console tells why
      globalThis.reportError?.(err);
    }
    if (run !== this.runs) return;
    this.working = false;
    if (!this.isConnected) return;
    if (answer === true) this.tell({ text: this.doneLabel || this.doneWord(), icon: "check", tone: "done" });
    else if (answer === false) this.tell({ text: this.failedLabel || t("action.failed"), icon: "alert", tone: "error" });
  }

  protected onClick(e: MouseEvent): void {
    // the second half of a double click, after quick work, would start it again
    if (this.blocked || (this.told && e.detail > 1)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (this.action) void this.run();
  }

  private readonly guard = (e: Event): void => this.onClick(e as MouseEvent);

  override connectedCallback(): void {
    super.connectedCallback();
    // Capture so a click on a disabled or loading button never reaches host listeners.
    this.addEventListener("click", this.guard, true);
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.tell(null);
    this.removeEventListener("click", this.guard, true);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    // the host drives `loading` beside the action and ended it: a dialog that opened again must not wait for old work
    if (changed.get("loading") === true && !this.loading) this.working = false;
    this.pending.sync(this.loading || this.working);
  }

  /** The label; the busy words share its grid cell, so the wider of the two sets the width from the start. */
  protected renderLabel(busy: boolean): TemplateResult {
    if (!this.loadingLabel) return html`<slot></slot>`;
    return html`<span class="swap"
      ><span class=${busy ? "off" : ""}><slot></slot></span><span class=${busy ? "" : "off"}>${this.loadingLabel}</span></span
    >`;
  }

  /** A layer behind the content (the fill of a held button). */
  protected renderUnder(): TemplateResult | typeof nothing {
    return nothing;
  }

  private renderFace(busy: boolean): TemplateResult {
    const told = this.told;
    return html`${this.renderUnder()}<span class="face ${told ? "away" : ""}"
        >${this.icon ? html`<span class="lead"><af-icon name=${this.icon}></af-icon></span>` : nothing}<span class="label">${this.renderLabel(busy)}</span>${
          this.trailingIcon ? html`<af-icon class="trail" name=${this.trailingIcon}></af-icon>` : nothing
        }</span
      >${told ? html`<span class="told" aria-hidden="true">${told.icon ? html`<af-icon name=${told.icon}></af-icon>` : nothing}<span class="told-text">${told.text}</span></span>` : nothing}${busyLine(busy, this.progress)}`;
  }

  /** What the real button carries beside the shared attributes (the hold of a held button). */
  protected renderButton(content: TemplateResult, title: string | typeof nothing): TemplateResult {
    return html`<button
      class="btn"
      type=${this.type}
      aria-disabled=${this.blocked ? "true" : "false"}
      aria-busy=${this.loading || this.working ? "true" : "false"}
      aria-expanded=${this.expanded || nothing}
      aria-pressed=${this.toggle || this.pressed ? String(this.pressed) : nothing}
      title=${title}
    >
      ${content}
    </button>`;
  }

  override render(): TemplateResult {
    const content = this.renderFace(this.pending.shown);
    const title = this.disabled && this.disabledReason ? this.disabledReason : nothing;
    if (this.href && !this.blocked) return html`<a class="btn" href=${this.href} title=${title}>${content}</a>`;
    // the live region stands before there is something to say, or a screen reader misses the first words
    return html`${this.renderButton(content, title)}${this.action || this.told ? html`<span class="sr-only" role="status">${this.told?.text ?? ""}</span>` : nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-button": AfButton;
  }
}
