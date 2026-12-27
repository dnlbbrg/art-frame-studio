import { css, html, nothing, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../define";
import type { HassLike } from "../api/contract";
import { answerHint, hintAnswered, shouldShowThemeHint, themeLoaded } from "../data/theme-hint";
import { t } from "../i18n";
import type { ParsedRoute } from "../nav";
import { AfElement, baseStyles, emit } from "../styles/base";
import { copyText } from "../views/frames/ui";
import "./af-button";
import "./af-icon";
import "./af-icon-button";
import "./af-sheet";

const PROFILE = "/profile/general";

/** Fired on window to open the theme dialog from elsewhere (a row in Einstellungen), also after the hint was dismissed. */
export const THEME_SETUP_EVENT = "af-theme-setup";

/** Opens the theme dialog of the panel's hint, whether or not the hint line is still shown. */
export function openThemeSetup(): void {
  window.dispatchEvent(new Event(THEME_SETUP_EVENT));
}

/**
 * Pages the hint line may appear on: never in a focused mode (the image editor, the library
 * viewer, a frame detail, the first run) nor while a view hides the chrome (wall edit mode,
 * selection mode). Pure.
 */
export function hintAllowedOn(route: ParsedRoute, chromeHidden: boolean): boolean {
  if (chromeHidden) return false;
  if (route.section === "onboarding") return false;
  if (route.section === "frames" && route.params[0]) return false;
  if (route.section === "library" && route.params[0] === "image" && route.params[1]) return false;
  return true;
}

/**
 * Copy with `backticks` around file names and config lines: those parts are set as code. The
 * punctuation right after a snippet travels with it in one unbreakable box, so a sentence never
 * ends with its period alone on a line.
 */
export const withCode = (text: string): TemplateResult => {
  const parts = text.split("`");
  const out: (TemplateResult | string)[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i] ?? "";
    if (i % 2 === 0) {
      // the leading punctuation of a text part went into the snippet before it
      out.push(i > 0 ? part.replace(/^[.,;:!?)»“”]+/, "") : part);
      continue;
    }
    const tail = /^[.,;:!?)»“”]+/.exec(parts[i + 1] ?? "")?.[0] ?? "";
    out.push(html`<span class="snip"><code>${part}</code>${tail}</span>`);
  }
  return html`${out}`;
};

/**
 * The one-time hint "Die Seitenleiste ist noch blau". Home Assistant has no
 * public API for an integration to install a theme, so "Thema übernehmen" opens a dialog with the
 * shipped YAML and two steps (or one, when the theme is already loaded and only needs picking).
 */
@customElement("af-theme-hint")
export class AfThemeHint extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: contents;
      }
      /* one compact line on its own raised surface with a hairline, never page ground; it never
         grows to two lines: the sentence gives way first */
      .line {
        display: flex;
        align-items: center;
        gap: var(--af-space-3);
        min-height: var(--af-space-10);
        padding: 0 var(--af-space-2) 0 var(--af-gutter);
        background: var(--af-surface-raised);
        border-bottom: var(--af-border);
        font: var(--af-type-ui);
      }
      .line > af-icon {
        flex: none;
        color: var(--af-text-2);
      }
      .text {
        flex: 1 1 auto;
        min-width: 0;
        overflow: hidden;
        color: var(--af-text-2);
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .take {
        position: relative;
        flex: none;
        padding: var(--af-space-1) var(--af-space-1);
        border: 0;
        border-radius: var(--af-radius-xs);
        background: none;
        color: var(--af-text);
        font: var(--af-type-ui-strong);
        text-decoration: underline;
        text-decoration-thickness: var(--af-line-w);
        text-underline-offset: var(--af-space-1);
        cursor: pointer;
        transition: var(--af-state-transition);
      }
      .take:active {
        background-color: var(--af-layer-pressed);
      }
      @media (hover: hover) {
        .take:hover {
          background-color: var(--af-layer-hover);
        }
      }
      .line > af-icon-button {
        flex: none;
      }
      :host([size="narrow"]) .line {
        gap: var(--af-space-2);
      }
      /* the decided sentence stays whole on a phone: it sits on one line from 390 px, on a narrower screen it
         takes a second line rather than ending in an ellipsis */
      :host([size="narrow"]) .text {
        padding-block: var(--af-space-2);
        font: var(--af-type-meta);
        overflow: visible;
        text-overflow: clip;
        white-space: normal;
      }
      :host([size="narrow"]) .take {
        padding-inline: 0;
      }
      /* the link stays text sized; on touch its hit area reaches the 44 px target (as af-button's link variant) */
      @media (pointer: coarse) {
        .take::after {
          content: "";
          position: absolute;
          inset: 50% calc(-1 * var(--af-space-2)) auto;
          height: max(100%, var(--af-target-min));
          transform: translateY(-50%);
        }
      }
      .pad {
        padding: var(--af-space-2) var(--af-space-6) 0;
      }
      :host([size="narrow"]) .pad {
        padding-inline: var(--af-space-4);
      }
      p {
        margin: 0 0 var(--af-space-4);
        color: var(--af-text-2);
        font: var(--af-type-body);
        text-wrap: pretty;
      }
      ol {
        display: grid;
        gap: var(--af-space-5);
        margin: 0;
        padding: 0;
        list-style: none;
        counter-reset: step;
      }
      li {
        display: grid;
        grid-template-columns: var(--af-space-8) minmax(0, 1fr);
        gap: var(--af-space-1) var(--af-space-3);
        counter-increment: step;
      }
      li::before {
        content: counter(step);
        grid-row: span 3;
        color: var(--af-accent-text);
        font: var(--af-type-feature);
        line-height: var(--af-space-6);
      }
      li span {
        font: var(--af-type-body);
        text-wrap: pretty;
      }
      /* a block per snippet and its trailing period: a long config line wraps inside its own box,
         never across the sentence */
      .snip {
        display: inline-block;
        max-width: 100%;
      }
      code {
        -webkit-box-decoration-break: clone;
        box-decoration-break: clone;
        padding: 0 var(--af-space-1);
        border-radius: var(--af-radius-xs);
        background: var(--af-surface-sunken);
        color: var(--af-text);
        font: var(--af-type-code);
        overflow-wrap: anywhere;
      }
      pre {
        max-height: var(--af-popover-min);
        margin: var(--af-space-2) 0 0;
        padding: var(--af-space-3);
        overflow: auto;
        border: var(--af-border);
        border-radius: var(--af-radius-sm);
        background: var(--af-surface-sunken);
        color: var(--af-text);
        font: var(--af-type-code);
        white-space: pre;
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        gap: var(--af-space-2);
        margin-top: var(--af-space-2);
      }
    `,
  ];

  @property({ attribute: false }) hass?: HassLike;
  /** The panel runs on mock data (lab, harness). */
  @property({ type: Boolean }) mock = false;
  @property({ reflect: true }) size = "wide";
  /** The page on screen keeps the line away (hintAllowedOn); the dialog still opens on request. */
  @property({ type: Boolean }) suppressed = false;
  @state() private answered = hintAnswered(globalThis.localStorage);
  @state() private sheetOpen = false;
  @state() private copied = false;
  /** The theme file, loaded when the dialog opens (it stays out of the shell chunk). */
  @state() private yaml = "";

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener(THEME_SETUP_EVENT, this.onSetup);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener(THEME_SETUP_EVENT, this.onSetup);
  }

  private onSetup = (): void => this.take();

  private answer(value: "taken" | "later"): void {
    answerHint(globalThis.localStorage, value);
    this.answered = true;
  }

  private take(): void {
    this.sheetOpen = true;
    if (!this.yaml) void import("../../../custom_components/artframe_studio/themes/artframe_studio.yaml?raw").then((m: { default: string }) => (this.yaml = m.default));
  }

  private async copy(): Promise<void> {
    this.copied = await copyText(this.yaml);
  }

  private closeSheet(): void {
    this.sheetOpen = false;
    this.answer("taken");
  }

  private profile(): void {
    this.closeSheet();
    emit(this, "af-navigate", PROFILE);
  }

  private steps(): TemplateResult {
    if (themeLoaded(this.hass)) {
      return html`<ol>
        <li>
          <span>${t("theme.stepPick")}</span>
          <div class="row"><af-button @click=${() => this.profile()}>${t("theme.profile")}</af-button></div>
        </li>
      </ol>`;
    }
    return html`<ol>
      <li>
        <span>${withCode(t("theme.stepFile"))}</span>
        <pre tabindex="0" role="group" aria-label=${t("theme.fileLabel")}>${this.yaml}</pre>
        <div class="row">
          <af-button icon="copy" @click=${() => void this.copy()}>${this.copied ? t("theme.copied") : t("theme.copy")}</af-button>
        </div>
      </li>
      <li>
        <span>${t("theme.stepReload")}</span>
        <div class="row"><af-button @click=${() => this.profile()}>${t("theme.profile")}</af-button></div>
      </li>
    </ol>`;
  }

  override render(): TemplateResult {
    const show = !this.suppressed && !this.sheetOpen && shouldShowThemeHint({ hass: this.hass, mock: this.mock, search: globalThis.location?.search ?? "", answered: this.answered });
    // a phone has room for the action and a short sentence only, never an ellipsis
    const narrow = this.size === "narrow";
    return html`${
        show
          ? html`<div class="line" role="status">
              ${narrow ? nothing : html`<af-icon name="info" size="18"></af-icon>`}
              <span class="text">${t(narrow ? "theme.hintShort" : "theme.hint")}</span>
              <button class="take" type="button" @click=${() => this.take()}>${t("theme.take")}</button>
              <af-icon-button size="sm" icon="close" label=${t("theme.later")} @click=${() => this.answer("later")}></af-icon-button>
            </div>`
          : nothing
      }
      <af-sheet variant="dialog" size="md" heading=${t("theme.title")} ?open=${this.sheetOpen} @af-close=${() => this.closeSheet()}>
        <div class="pad">
          <p>${themeLoaded(this.hass) ? t("theme.introLoaded") : t("theme.intro")}</p>
          ${this.sheetOpen ? this.steps() : nothing}
        </div>
        <af-button slot="footer" variant="primary" @click=${() => this.closeSheet()}>${t("theme.done")}</af-button>
      </af-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-theme-hint": AfThemeHint;
  }
}
