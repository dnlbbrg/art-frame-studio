import { css, html, nothing, svg, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { t } from "../i18n";
import { AfElement, baseStyles, emit } from "../styles/base";
import "./af-icon";
import "./af-tooltip";
import { busyLine, busyLineStyles } from "./busy-line";
import { PendingController } from "./pending";

export interface SendTarget {
  id: string;
  name: string;
  orientation: "portrait" | "landscape";
}

/** The glyph of the ticked frames: one bezel per target shape. */
export type SendGlyph = "portrait" | "landscape" | "portraits" | "landscapes" | "mixed";

export function glyphOf(targets: readonly SendTarget[]): SendGlyph {
  const portrait = targets.filter((x) => x.orientation === "portrait").length;
  const landscape = targets.length - portrait;
  if (portrait && landscape) return "mixed";
  if (portrait) return portrait > 1 ? "portraits" : "portrait";
  return landscape > 1 ? "landscapes" : "landscape";
}

/**
 * The split send action: `[ glyph "An Büro links senden" │ ⌄ ]`. The main door sends, the
 * chevron door opens the "Senden an" list. The one filled button of a surface. The target is part of its
 * label and stays named while busy (a line runs along the button once that takes longer than 300 ms). When the room runs out the label takes a
 * second line; a name (or, on the narrowest button, the fixed words) too long for its line is cut.
 * `targets` are the ticked frames. Fires `af-send` and `af-pick`; a blocked door swallows its click and
 * explains itself through `disabledReason` (tooltip, and `aria-describedby` for assistive tech).
 * `--af-send-door-w` sets the chevron door's width; by default it is as wide as the control is tall.
 */
@customElement("af-send-button")
export class AfSendButton extends AfElement {
  static override styles = [
    baseStyles,
    busyLineStyles,
    css`
      :host {
        display: inline-flex;
        vertical-align: middle;
      }
      /* a disabled reason wraps the split in its tooltip: the tooltip takes the host's width, so a block send button
         still fills its column up to the content edge */
      af-tooltip {
        display: flex;
        flex: 1;
        min-width: 0;
      }
      .split {
        display: inline-flex;
        align-items: stretch;
        min-width: 0;
        width: 100%;
        height: var(--af-control-h);
        border-radius: var(--af-control-radius, var(--af-radius-sm));
        background-color: var(--af-primary);
        color: var(--af-text-on-primary);
      }
      .split:has(:focus-visible) {
        box-shadow: var(--af-focus-ring);
      }
      button {
        position: relative;
        display: inline-flex;
        align-items: center;
        border: 0;
        background-color: transparent;
        color: inherit;
        font: var(--af-type-ui);
        cursor: pointer;
        white-space: nowrap;
        transition: var(--af-state-transition);
        -webkit-tap-highlight-color: transparent;
      }
      button:focus-visible {
        outline: none;
        box-shadow: inset 0 0 0 var(--af-rule-w) var(--af-surface-raised);
      }
      @media (pointer: coarse) {
        /* both doors reach the 44 px target, upwards and downwards only */
        button::after {
          content: "";
          position: absolute;
          inset: 50% 0 auto;
          height: max(100%, var(--af-target-min));
          transform: translateY(-50%);
        }
      }
      .main {
        flex: 1;
        min-width: 0;
        gap: var(--af-space-2);
        padding: 0 var(--af-button-pad-x);
        border-radius: var(--af-control-radius, var(--af-radius-sm)) 0 0 var(--af-control-radius, var(--af-radius-sm));
      }
      :host([single]) .main {
        border-radius: var(--af-control-radius, var(--af-radius-sm));
      }
      .door {
        justify-content: center;
        width: var(--af-send-door-w, var(--af-control-h));
        border-radius: 0 var(--af-control-radius, var(--af-radius-sm)) var(--af-control-radius, var(--af-radius-sm)) 0;
      }
      /* the divider, inset from top and bottom */
      .door::before {
        content: "";
        position: absolute;
        inset: var(--af-space-2) auto var(--af-space-2) 0;
        width: var(--af-line-w);
        background: var(--af-primary-divider);
      }
      .door af-icon {
        transition: transform var(--af-dur-fast) var(--af-ease-out);
      }
      :host([expanded]) .door af-icon {
        transform: rotate(180deg);
      }
      /* reduced motion: the transforms jump, colour and opacity still ease */
      @media (prefers-reduced-motion: reduce) {
        .door af-icon {
          transition: none;
        }
      }
      @media (hover: hover) {
        button:hover:not([aria-disabled="true"]) {
          background-color: var(--af-primary-hover);
        }
      }
      button:active:not([aria-disabled="true"]) {
        background-color: var(--af-primary-pressed);
      }
      .main:active:not([aria-disabled="true"]) .cell {
        transform: translateY(var(--af-press-shift));
      }
      button[aria-disabled="true"] {
        cursor: not-allowed;
      }
      :host([disabled]) .split {
        opacity: var(--af-disabled-opacity);
        filter: grayscale(1);
      }
      /* the resting and the busy label share one grid cell, so busy never changes the width or the height */
      .cell {
        display: inline-grid;
        grid-template-columns: minmax(0, 1fr);
        min-width: 0;
      }
      /* two lines at most: the name keeps one of the fixed words beside it ("An Büro links" over "senden", "Send to"
         over "Büro links"), and what is too long for its line is cut. Two lines fit the control's height */
      .cell > span {
        grid-area: 1 / 1;
        align-self: center;
        min-width: 0;
        text-align: center;
        white-space: normal;
        line-height: calc(var(--af-lh-tight) * 1.2);
      }
      .cell > [data-off] {
        visibility: hidden;
      }
      /* a line of fixed words never leaves the button: where not even they fit, they are cut like the name */
      .cell > span > .words {
        display: inline-block;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        vertical-align: top;
        white-space: nowrap;
      }
      .head {
        display: inline-flex;
        max-width: 100%;
        vertical-align: top;
        white-space: nowrap;
      }
      .name {
        min-width: var(--af-space-4);
        overflow: hidden;
        text-overflow: ellipsis;
      }
      /* the fixed words never shrink: only the name gives way, so "An" cannot be overprinted by it */
      .head > .words {
        flex: none;
        white-space: pre;
      }
      .lead {
        display: grid;
        place-items: center;
        flex: none;
        width: var(--af-icon-size);
      }
      .glyph {
        width: var(--af-icon-size);
        height: var(--af-icon-sm);
      }
      /* narrow: the glyph goes, the chevron stays */
      :host([narrow]) .lead {
        display: none;
      }
      .bezel {
        fill: none;
        stroke: currentColor;
        stroke-width: 1.5;
      }
      .pic {
        fill: currentColor;
        stroke: none;
        opacity: var(--af-glyph-picture);
      }
      .cover {
        fill: var(--af-primary);
      }
      .sr {
        position: absolute;
        width: var(--af-line-w);
        height: var(--af-line-w);
        overflow: hidden;
        clip-path: inset(50%);
      }
    `,
  ];

  /** The ticked frames. */
  @property({ attribute: false }) targets: SendTarget[] = [];
  @property({ type: Boolean, reflect: true }) busy = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property({ attribute: "disabled-reason" }) disabledReason = "";
  /** The "Senden an" list is open: the chevron turns. */
  @property({ type: Boolean, reflect: true }) expanded = false;
  /** Narrow screens hide the glyph; the chevron door stays (the label carries the target). */
  @property({ type: Boolean, reflect: true }) narrow = false;
  /** The bare word on the button ("Senden"); the accessible name still carries the target. For a bar with no room for a name. */
  @property({ type: Boolean, reflect: true }) compact = false;
  /** One fixed target and no list to open: the chevron door is not drawn and the main door takes the whole width. */
  @property({ type: Boolean, reflect: true }) single = false;

  private readonly pending = new PendingController(this);

  protected override willUpdate(): void {
    this.pending.sync(this.busy);
  }

  private words(busy: boolean): { before: string; name: string; after: string } | string {
    const n = this.targets.length;
    if (n > 1) return t(busy ? "send.busyMany" : "send.many", { n });
    const name = this.targets[0]?.name ?? "";
    return { before: t(busy ? "send.busy.before" : "send.one.before"), name, after: t(busy ? "send.busy.after" : "send.one.after") };
  }

  private flat(busy: boolean): string {
    const w = this.words(busy);
    return typeof w === "string" ? w : `${w.before}${w.name}${w.after}`;
  }

  private layer(busy: boolean): TemplateResult {
    const w = this.compact ? t(busy ? "send.busyShort" : "send.short") : this.words(busy);
    const off = busy !== this.pending.shown;
    return html`<span ?data-off=${off} aria-hidden=${off ? "true" : nothing}>${typeof w === "string" ? w : this.label(w)}</span>`;
  }

  /**
   * The name and its neighbour that stay on one line: a closing word ("senden") takes the second line, so the words
   * before the name stay with it; without one ("Send to Büro links", "Sendet an Büro links …") the opening words do.
   * A closing mark without a word (" …") is cut together with the name, so a cut name never reads "Wohnzim… …".
   */
  private label(w: { before: string; name: string; after: string }): TemplateResult {
    const word = /\p{L}/u.test(w.after);
    const words = (s: string): TemplateResult => html`<span class="words">${s}</span>`;
    // The space between the two lines stands outside the nowrap words, or the line cannot break there. Inside .head
    // the words keep theirs (white-space: pre), with no whitespace between the parts.
    const name = html`<span class="name">${word ? w.name : `${w.name}${w.after}`}</span>`;
    return word ? html`<span class="head">${words(w.before)}${name}</span> ${words(w.after.trimStart())}` : html`${words(w.before.trimEnd())} <span class="head">${name}</span>`;
  }

  /** 20 by 16 drawn in the ink; the front bezel of a pair is filled with the button colour so it covers the back one. */
  private glyph(): TemplateResult {
    const portrait = (x: number, y: number, cover = false): TemplateResult =>
      svg`${cover ? svg`<rect class="cover" x=${x} y=${y} width="9" height="12" rx="1" />` : nothing}<rect class="pic" x=${x} y=${y} width="9" height="12" rx="1" /><rect class="bezel" x=${x} y=${y} width="9" height="12" rx="1" />`;
    const landscape = (x: number, y: number, cover = false): TemplateResult =>
      svg`${cover ? svg`<rect class="cover" x=${x} y=${y} width="12" height="9" rx="1" />` : nothing}<rect class="pic" x=${x} y=${y} width="12" height="9" rx="1" /><rect class="bezel" x=${x} y=${y} width="12" height="9" rx="1" />`;
    const kind = glyphOf(this.targets);
    const shapes = {
      portrait: portrait(5.5, 2),
      landscape: landscape(4, 3.5),
      portraits: svg`${portrait(2.5, 1.5)}${portrait(8.5, 2.5, true)}`,
      landscapes: svg`${landscape(1.5, 1.5)}${landscape(6.5, 5.5, true)}`,
      mixed: svg`${portrait(2.5, 1.5)}${landscape(7, 6, true)}`,
    }[kind];
    return html`<svg class="glyph" viewBox="0 0 20 16" aria-hidden="true" focusable="false" data-glyph=${kind}>${shapes}</svg>`;
  }

  private swallow(e: Event): boolean {
    if (!this.disabled && !this.busy) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    return true;
  }

  /** Alt and the down arrow open the list from either door, as in the editor. */
  private onKey(e: KeyboardEvent): void {
    if (e.altKey && e.key === "ArrowDown" && !this.swallow(e)) {
      e.preventDefault();
      emit(this, "af-pick");
    }
  }

  override render(): TemplateResult {
    const inert = this.disabled || this.busy;
    const reason = this.disabled ? this.disabledReason : "";
    const split = html`<div class="split" role="group" aria-label=${this.flat(false)} @keydown=${this.onKey}>
      <button
        class="main"
        type="button"
        aria-label=${this.flat(false)}
        aria-busy=${this.busy ? "true" : "false"}
        aria-disabled=${inert ? "true" : "false"}
        aria-describedby=${reason ? "reason" : nothing}
        @click=${(e: Event) => (this.swallow(e) ? undefined : emit(this, "af-send"))}
      >
        <span class="lead">${this.glyph()}</span>
        <span class="cell">${this.layer(false)}${this.layer(true)}</span>
        ${busyLine(this.pending.shown)}
      </button>
      ${
        this.single
          ? nothing
          : html`<button
              class="door"
              type="button"
              aria-label=${t("send.chooseFrames")}
              aria-haspopup="dialog"
              aria-expanded=${this.expanded ? "true" : "false"}
              aria-disabled=${inert ? "true" : "false"}
              aria-describedby=${reason ? "reason" : nothing}
              @click=${(e: Event) => (this.swallow(e) ? undefined : emit(this, "af-pick"))}
            >
              <af-icon name="chevron-down"></af-icon>
            </button>`
      }
      ${reason ? html`<span class="sr" id="reason">${reason}</span>` : nothing}
    </div>`;
    return reason ? html`<af-tooltip text=${reason}>${split}</af-tooltip>` : split;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-send-button": AfSendButton;
  }
}
