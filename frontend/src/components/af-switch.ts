import { html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { t } from "../i18n";
import { AfElement, baseStyles, emit } from "../styles/base";
import { DUR, EASE, play, SCALE } from "../styles/motion";
import { switchStyles } from "./af-switch-styles";
import { PendingController } from "./pending";
import "./af-spinner";

/**
 * Switch: a setting that takes effect the moment it flips and stays. A 36 x 20 outlined track with a square knob (look
 * in af-switch-styles), label on the left, the whole row is the hit area. A person's flip deforms the knob: it stretches
 * while pressed and squashes on its way across; a value set from outside only glides. `busy`: the change is being saved,
 * input is ignored and, once that lasts longer than 300 ms, a spinner takes the knob's place. `error`: the last change was not saved, the track edge turns red and
 * "Nicht gespeichert" is added to the description; the next click clears it.
 */
@customElement("af-switch")
export class AfSwitch extends AfElement {
  static override styles = [baseStyles, switchStyles];

  @property({ type: Boolean, reflect: true }) checked = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property() label = "";
  /** A second line under the label, in the meta style. */
  @property() description = "";

  /** The change is being saved: clicks are ignored, a spinner replaces the knob. */
  @property({ type: Boolean, reflect: true }) busy = false;
  /** The last change was not saved. */
  @property({ type: Boolean, reflect: true }) error = false;

  private readonly saving = new PendingController(this);

  protected override willUpdate(): void {
    this.saving.sync(this.busy);
  }

  private toggle(): void {
    if (this.disabled || this.busy) return;
    this.travel();
    this.error = false;
    this.checked = !this.checked;
    emit(this, "af-change", this.checked);
    this.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  }

  /** The knob on its way after a person's flip: from where it is (stretched, or still travelling) to the other side. */
  private travel(): void {
    const knob = this.renderRoot.querySelector<HTMLElement>(".knob");
    if (!knob || typeof knob.animate !== "function") return;
    const from = getComputedStyle(knob).transform;
    const half = "calc(var(--af-switch-travel) / 2)";
    play(
      knob,
      [
        { transform: from },
        { transform: `translateX(${half}) scale(${SCALE.knobLong}, ${SCALE.knobFlat})` },
        { transform: this.checked ? "translateX(0) scale(1, 1)" : "translateX(var(--af-switch-travel)) scale(1, 1)" },
      ],
      { duration: DUR.knobTravel, easing: EASE.inout },
    );
  }

  override render(): TemplateResult {
    const described = this.description !== "" || this.error;
    return html`<button
      type="button"
      role="switch"
      part="control"
      aria-checked=${String(this.checked)}
      aria-disabled=${this.disabled ? "true" : "false"}
      aria-busy=${this.busy ? "true" : nothing}
      aria-describedby=${described ? "d" : nothing}
      @click=${this.toggle}
    >
      <span class="text">${this.label}<slot></slot></span>
      <span class="track" aria-hidden="true">${this.saving.shown ? html`<af-spinner class="spin"></af-spinner>` : html`<span class="knob"></span>`}</span>
      ${described ? html`<span class="desc" id="d">${this.description}${this.error ? html`<span class="sr-only">${t("switch.notSaved")}</span>` : nothing}</span>` : nothing}
    </button>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-switch": AfSwitch;
  }
}
