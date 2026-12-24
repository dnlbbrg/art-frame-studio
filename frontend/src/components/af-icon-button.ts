import { css, html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { AfElement, baseStyles } from "../styles/base";
import "./af-icon";
import "./af-tooltip";

/**
 * Icon button. `label` is required: it is the aria-label and the tooltip.
 * `pressed` makes it a toggle; `tone="on-image"` is the 36 px square for use on pictures.
 */
@customElement("af-icon-button")
export class AfIconButton extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-flex;
        vertical-align: middle;
      }
      button {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--af-icon-button-w, var(--af-control-h));
        height: var(--af-icon-button-h, var(--af-control-h));
        padding: 0;
        border: 0;
        border-radius: var(--af-control-radius, var(--af-radius-sm));
        background-color: transparent;
        color: var(--af-icon-rest);
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
        transition: var(--af-state-transition);
      }
      :host([size="sm"]) button {
        width: var(--af-icon-button-w, var(--af-control-h-sm));
        height: var(--af-icon-button-h, var(--af-control-h-sm));
      }
      button::after {
        /* keeps a 44 px hit area on touch pointers */
        content: "";
        position: absolute;
        inset: 50% auto auto 50%;
        width: max(100%, var(--af-icon-button-hit, var(--af-target-min)));
        height: max(100%, var(--af-icon-button-hit, var(--af-target-min)));
        transform: translate(-50%, -50%);
      }
      af-icon {
        transition: transform var(--af-dur-state) var(--af-ease-state);
      }
      /* reduced motion: the transforms jump, colour and opacity still ease */
      @media (prefers-reduced-motion: reduce) {
        af-icon {
          transition: none;
        }
      }
      @media (hover: hover) {
        /* the same state layer as a quiet button: the square answers the pointer, the ink stays (one hover cue) */
        :host(:not([tone="on-image"])) button:hover:not([aria-disabled="true"], [aria-pressed="true"]):not(:active) {
          background-color: var(--af-layer-hover);
        }
        button[aria-pressed="true"]:hover:not([aria-disabled="true"]) {
          background-color: var(--af-selected-hover);
        }
        :host([tone="on-image"]) button:hover:not([aria-disabled="true"]) {
          background-color: var(--af-on-image-scrim-hover);
        }
      }
      :host(:not([tone="on-image"])) button:active:not([aria-disabled="true"], [aria-pressed="true"]) {
        background-color: var(--af-layer-pressed);
      }
      /* the icon settles, the square stays put (no layout shift) */
      button:active:not([aria-disabled="true"]) af-icon {
        transform: scale(var(--af-press-scale));
      }
      button[aria-pressed="true"] {
        background-color: var(--af-selected);
        color: var(--af-text-on-selected);
      }
      button[aria-pressed="true"]:active:not([aria-disabled="true"]) {
        background-color: var(--af-strong-pressed);
      }
      /* The button of the page being shown is a route, not a toggle: no filled square but the same
         2 px red rule the section tabs carry, drawn by a pseudo-element so the square never shifts.
         It is always there at opacity 0 and only fades (state layer rule: opacity, 120 ms). A bar
         that holds the button sets --af-current-rule-bottom so the rule sits on its bottom edge like
         the section tabs' rule (af-toolbar); elsewhere it sits 4 px inside the square. */
      button::before {
        content: "";
        position: absolute;
        left: 50%;
        bottom: var(--af-current-rule-bottom, var(--af-space-1));
        width: var(--af-icon-size);
        height: var(--af-rule-w);
        margin-left: calc(-1 * var(--af-icon-size) / 2);
        border-radius: var(--af-radius-xs);
        background: var(--af-selected-rule);
        opacity: 0;
        pointer-events: none;
        transition: opacity var(--af-dur-state) var(--af-ease-state);
      }
      button[aria-current="page"] {
        color: var(--af-text);
      }
      button[aria-current="page"]::before {
        opacity: 1;
      }
      button[aria-disabled="true"] {
        opacity: var(--af-disabled-opacity);
        cursor: not-allowed;
      }
      :host([tone="on-image"]) button {
        background-color: var(--af-on-image-scrim);
        color: var(--af-on-image);
        border-radius: var(--af-icon-button-radius, var(--af-radius-sm));
      }
      :host([tone="on-image"]) button:active:not([aria-disabled="true"]) {
        background-color: var(--af-on-image-scrim-hover);
      }
    `,
  ];

  @property() icon = "";
  @property() label = "";
  @property({ type: Boolean, reflect: true }) pressed = false;
  @property({ attribute: "toggle", type: Boolean }) toggle = false;
  /** Marks the button that leads to the page being shown (aria-current); it never looks pressed. */
  @property({ type: Boolean, reflect: true }) current = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property({ reflect: true }) size: "md" | "sm" = "md";
  @property({ reflect: true }) tone: "default" | "on-image" = "default";
  /** Optional keyboard shortcut shown in the tooltip. */
  @property() shortcut = "";
  /** Not a tab stop: a control that a group reaches through its own stop (the enlarge button of a tray tile). */
  @property({ type: Boolean, attribute: "no-tab" }) noTab = false;

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("click", this.guard as EventListener, true);
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener("click", this.guard as EventListener, true);
  }
  private readonly guard = (e: MouseEvent): void => {
    if (this.disabled) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  override render(): TemplateResult {
    return html`<af-tooltip text=${this.label} shortcut=${this.shortcut}>
      <button
        type="button"
        aria-label=${this.label}
        aria-pressed=${this.toggle || this.pressed ? String(this.pressed) : nothing}
        aria-current=${this.current ? "page" : nothing}
        aria-disabled=${this.disabled ? "true" : "false"}
        tabindex=${this.noTab ? "-1" : nothing}
      >
        <af-icon name=${this.icon}></af-icon>
      </button>
    </af-tooltip>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-icon-button": AfIconButton;
  }
}
