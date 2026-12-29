import { css, html, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { helpPage, helpUrl, type HelpKey } from "../data/help";
import { t } from "../i18n";
import { AfElement, baseStyles } from "../styles/base";
import "./af-icon";
import "./af-tooltip";

/** Whether a text node's trailing space follows a word: its own, or the bound text before a bare space of a template. */
function endsAWord(node: ChildNode): boolean {
  const text = node.textContent ?? "";
  if (/\S\s+$/.test(text)) return true;
  if (!/^[^\S\n]+$/.test(text)) return false; // a line break marks markup indentation
  let prev = node.previousSibling;
  while (prev?.nodeType === Node.COMMENT_NODE) prev = prev.previousSibling;
  return prev?.nodeType === Node.TEXT_NODE && /\S$/.test(prev.textContent ?? "");
}

/**
 * Help link: opens the guide of one topic in a new tab, German on alles-automatisch.de, every
 * other language in the English guide. Without text it is the quiet question mark icon with a tooltip; with text in
 * the default slot it is a text link in the meta ink. `about` names the topic for the accessible name (the guide
 * page's name when empty), so a screen reader hears where the link goes; a text link keeps its visible words first.
 */
@customElement("af-help")
export class AfHelp extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-flex;
        vertical-align: middle;
      }
      /* the text link is part of its sentence: inline, after the last word, in the sentence's own type (font inherits, no block of its own) */
      :host([text]) {
        display: inline;
        vertical-align: baseline;
      }
      :host([text]) a {
        display: inline;
      }
      /* the whole label and the icon are one unit: a line break never splits "Mehr dazu" or leaves the icon alone.
         shortcut: a very long custom label cannot wrap, so keep labels to a few words or move to last-word nowrap */
      :host([text]) .label {
        white-space: nowrap;
      }
      :host([text]) af-icon {
        display: inline-block;
        vertical-align: middle;
        margin-inline-start: var(--af-space-1);
      }
      /* the icon sits on the middle of the capitals beside it, in running text and in a baseline-aligned row alike:
         the host is one cap high and stands on the baseline, the 28 px target hangs centred over it, so it neither
         rides high nor pushes the line apart */
      :host(:not([text])) {
        position: relative;
        display: inline-block;
        width: var(--af-control-h-sm);
        height: 1cap;
        vertical-align: baseline;
      }
      :host(:not([text])) af-tooltip {
        position: absolute;
        inset-inline-start: 0;
        top: 50%;
        translate: 0 -50%;
      }
      a {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: var(--af-space-1);
        color: var(--af-text-2);
        font: inherit;
        text-decoration: underline var(--af-line-w) transparent;
        text-underline-offset: var(--af-underline-offset);
        transition: var(--af-state-transition);
        -webkit-tap-highlight-color: transparent;
      }
      a.icon {
        justify-content: center;
        width: var(--af-control-h-sm);
        height: var(--af-control-h-sm);
        border-radius: var(--af-radius-sm);
        color: var(--af-help-rest);
      }
      /* keeps a 44 px hit area on touch pointers */
      a::after {
        content: "";
        position: absolute;
        inset: 50% auto auto 50%;
        width: max(100%, var(--af-target-min));
        height: max(100%, var(--af-target-min));
        transform: translate(-50%, -50%);
      }
      a:active {
        opacity: var(--af-press-opacity);
      }
      @media (hover: hover) {
        /* one cue: the text link underlines, the icon darkens */
        a:not(.icon):hover {
          text-decoration-color: currentColor;
        }
        a.icon:hover {
          color: var(--af-text);
        }
      }
    `,
  ];

  @property() topic: HelpKey = "help.home";
  @property() about = "";
  /** Text link instead of the icon; the label is the element's own text. */
  @property({ type: Boolean, reflect: true }) text = false;

  // the label is the host's own text, rendered here so its last word can hold the icon (a slot cannot split a word off)
  private readonly observer = new MutationObserver(() => this.requestUpdate());

  override connectedCallback(): void {
    super.connectedCallback();
    // the icon is glued to the last word: the space before it becomes a no-break space, so it never wraps onto a line of its own.
    // shortcut: only a text node right before the icon is changed, a space that a later binding rewrites breaks again, upgrade to a wrapper around the last word
    // markup indentation between two elements is no word: in a flex or grid box a no-break space there became an item of
    // its own (in the Bildstudio's phone title it added an empty 24 px row), so only a space after a word gets the glue,
    // in the same text node or in a template's own space right after a bound text (lit's comment markers skipped)
    const before = this.previousSibling;
    if (!this.text && before?.nodeType === Node.TEXT_NODE && endsAWord(before)) before.textContent = (before.textContent ?? "").replace(/\s+$/, "\u00a0");
    this.observer.observe(this, { childList: true, characterData: true, subtree: true });
  }

  override disconnectedCallback(): void {
    this.observer.disconnect();
    super.disconnectedCallback();
  }

  /** "Guide: <topic>", the tooltip and the first part of the accessible name. */
  private label(): string {
    return t("help.tip", { topic: this.about || t(`help.page.${helpPage(this.topic) || "home"}`) });
  }

  override render(): TemplateResult {
    const label = this.label();
    const name = t("help.aria", { label });
    const href = helpUrl(this.topic);
    if (this.text) {
      // the visible words lead the accessible name, the topic and the new tab follow for screen readers
      const words = (this.textContent ?? "").trim() || t("help.more");
      return html`<a href=${href} target="_blank" rel="noopener noreferrer"
        ><span class="label">${words}<af-icon name="external" size="16"></af-icon></span><span class="sr-only">, ${name}</span></a
      >`;
    }
    return html`<af-tooltip text=${label}>
      <a class="icon" href=${href} target="_blank" rel="noopener noreferrer" aria-label=${name}><af-icon name="question" size="16"></af-icon></a>
    </af-tooltip>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-help": AfHelp;
  }
}
