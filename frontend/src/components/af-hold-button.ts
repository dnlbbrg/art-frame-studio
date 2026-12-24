import { css, html, nothing, type CSSResult, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../define";
import { t } from "../i18n";
import { emit } from "../styles/base";
import { DUR } from "../styles/motion";
import { AfButton } from "./af-button";
import { hold } from "./hold";

/**
 * Button for a final action (deleting): held, not clicked. Holding fills it (900 ms, `irreversible` 1400 ms), letting go
 * empties it twice as fast, a short tap says "Gedrückt halten". Enter and Space are held the same way. A screen reader
 * that can only click gets two steps: the first click asks to press again, the second one confirms.
 * At the end it runs `action` ("Erledigt" once that answers true) and fires `af-hold`; no click ever reaches the host.
 * What goes away stands beside the button or in the question around it: the hold replaces the second question, not the words.
 */
@customElement("af-hold-button")
export class AfHoldButton extends AfButton {
  static override styles: CSSResult[] = [
    ...AfButton.styles,
    css`
      .btn {
        touch-action: manipulation;
        -webkit-touch-callout: none;
      }
      .fill {
        position: absolute;
        inset: calc(-1 * var(--af-line-w));
        border-radius: inherit;
        overflow: hidden;
        pointer-events: none;
      }
      /* the words stand over the fill */
      .face {
        position: relative;
      }
      .fill i {
        position: absolute;
        inset: 0;
        background: var(--af-hold-fill);
        transform: scaleX(0);
        transform-origin: left center;
      }
      :host(:not([variant="destructive"])) .fill i {
        background: var(--af-hold-fill-quiet);
      }
      /* every word the button can say lies in one cell, so it is wide enough from the start */
      .words {
        display: inline-grid;
        justify-items: center;
      }
      /* beside an icon the words start at it, not in the middle of the room they reserve */
      .lead + .label .words {
        justify-items: start;
      }
      .words > * {
        grid-area: 1 / 1;
      }
      .words > .room {
        visibility: hidden;
      }
      /* a row of its own with a long label: the words wrap and the button grows, nothing is cut */
      :host([wrap]) {
        min-width: 0;
        max-width: 100%;
      }
      :host([wrap]) .btn {
        height: auto;
        min-height: var(--af-control-h);
        padding-block: var(--af-space-1);
        text-align: start;
        white-space: normal;
      }
    `,
  ];

  /** Nothing brings the thing back: the hold takes longer. */
  @property({ type: Boolean }) irreversible = false;
  /** The label may take several lines (a row in an action sheet). */
  @property({ type: Boolean, reflect: true }) wrap = false;
  /** What it is about (an id): a hold that began for something else never acts on this. */
  @property() about = "";
  @state() private armed = false;

  constructor() {
    super();
    this.variant = "destructive";
  }

  private readonly confirmed = (): void => {
    this.tell(null);
    emit(this, "af-hold");
    void this.run();
  };

  private readonly asked = (armed: boolean): void => {
    this.armed = armed;
    // the words stay for as long as the second click is awaited
    this.tell(armed ? { text: t("hold.again"), tone: "hint" } : null, DUR.holdArmed);
  };

  protected override doneWord(): string {
    return t("hold.done");
  }

  protected override onClick(e: MouseEvent): void {
    // the hold decides; only what is off or at work is stopped before it
    if (!this.blocked) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  protected override renderLabel(busy: boolean): TemplateResult {
    const room = [t("hold.hint"), t("hold.again")];
    return html`<span class="words"><span>${super.renderLabel(busy)}</span>${room.map((w) => html`<span class="room" aria-hidden="true">${w}</span>`)}</span>`;
  }

  protected override renderUnder(): TemplateResult {
    return html`<span class="fill" aria-hidden="true"><i></i></span>`;
  }

  protected override renderButton(content: TemplateResult, title: string | typeof nothing): TemplateResult {
    const press = hold({
      duration: this.irreversible ? DUR.holdLong : DUR.holdFill,
      fill: () => this.renderRoot.querySelector<HTMLElement>(".fill i"),
      done: this.confirmed,
      tap: () => this.tell({ text: t("hold.hint"), tone: "hint" }),
      arm: this.asked,
      off: this.blocked,
      about: this.about,
    });
    return html`<button
        class="btn"
        type="button"
        aria-disabled=${this.blocked ? "true" : "false"}
        aria-busy=${this.loading || this.working ? "true" : "false"}
        aria-describedby="how"
        title=${title}
        ${press}
      >
        ${content}</button
      ><span class="sr-only" id="how">${this.armed ? t("hold.again") : t("hold.say")}</span>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-hold-button": AfHoldButton;
  }
}
