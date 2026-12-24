import { css, html, nothing, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../define";
import { t } from "../i18n";
import { AfElement, baseStyles, emit } from "../styles/base";
import "./af-button";
import "./af-fields";
import "./af-hold-button";
import "./af-sheet";

/**
 * The question before a final action that needs more than one line: what goes (a picture, a count, a choice) and what
 * stays. The title asks, the body answers. "Abbrechen" has default focus; the red button is held, not clicked
 * (`irreversible`: longer). `plain` is for a question that deletes nothing (leaving an unsaved form): a normal click.
 * Where the consequence fits beside the button, use `af-hold-button` alone and no question. `typed` asks for the count.
 */
@customElement("af-confirm")
export class AfConfirm extends AfElement {
  static override styles = [
    baseStyles,
    css`
      p {
        margin: 0;
        color: var(--af-text-2);
        text-wrap: pretty;
      }
      af-field {
        margin-top: var(--af-space-4);
      }
    `,
  ];

  @property({ type: Boolean }) open = false;
  @property() heading = "";
  @property() text = "";
  /** The verb on the danger button, for example "Endgültig löschen". */
  @property({ attribute: "confirm-label" }) confirmLabel = "";
  /** The label of the button that keeps things as they are; "Abbrechen" when empty. */
  @property({ attribute: "cancel-label" }) cancelLabel = "";
  /** When set, the user must type this value (a count) before the danger button works. */
  @property() typed = "";
  @property({ type: Boolean }) busy = false;
  /** Nothing brings the thing back: the hold takes longer. */
  @property({ type: Boolean }) irreversible = false;
  /** Nothing is deleted: the answer is a click. */
  @property({ type: Boolean }) plain = false;
  /** What the question is about (an id): a hold that began for something else ends. */
  @property() about = "";
  @state() private entry = "";

  private ready(): boolean {
    return !this.typed || this.entry.trim() === this.typed;
  }

  private readonly confirm = (e: Event): void => {
    e.stopPropagation();
    if (this.ready()) emit(this, "af-confirm");
  };

  override render(): TemplateResult {
    return html`<af-dialog
      heading=${this.heading}
      ?open=${this.open}
      @af-close=${(e: Event) => {
        // Escape and the scrim answer "no" here, they must not close whatever stands around this question
        e.stopPropagation();
        emit(this, "af-cancel");
      }}
    >
      ${this.text ? html`<p>${this.text}</p>` : nothing}
      <slot></slot>
      ${this.typed ? html`<af-field label=${this.typed} .value=${this.entry} @af-input=${(e: CustomEvent<string>) => (this.entry = e.detail)}></af-field>` : nothing}
      <af-button slot="footer" variant="quiet" @click=${() => emit(this, "af-cancel")} autofocus>${this.cancelLabel || t("action.cancel")}</af-button>
      ${
        this.plain
          ? html`<af-button slot="footer" variant="destructive" ?disabled=${!this.ready()} ?loading=${this.busy} @click=${this.confirm}>${this.confirmLabel}</af-button>`
          : html`<af-hold-button slot="footer" about=${this.about} ?irreversible=${this.irreversible} ?disabled=${!this.ready()} ?loading=${this.busy} @af-hold=${this.confirm}
              >${this.confirmLabel}</af-hold-button
            >`
      }
    </af-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-confirm": AfConfirm;
  }
}
