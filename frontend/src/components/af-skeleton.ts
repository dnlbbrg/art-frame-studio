import { css, html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { t } from "../i18n";
import { AfElement, baseStyles, shimmerStyles } from "../styles/base";
import { DUR } from "../styles/motion";
import { PendingController } from "./pending";

/**
 * Skeleton block: `--af-surface-sunken` with a travelling highlight. It appears only if
 * loading lasts longer than 300 ms and stays at least 400 ms once shown (`af-skeleton-gate` around it). Under reduced motion the shimmer becomes a slow opacity pulse.
 */
@customElement("af-skeleton")
export class AfSkeleton extends AfElement {
  static override styles = [
    baseStyles,
    shimmerStyles,
    css`
      :host {
        display: block;
        background: var(--af-surface-sunken);
        border-radius: var(--af-skeleton-radius, var(--af-radius-xs));
        width: var(--af-skeleton-w, 100%);
        height: var(--af-skeleton-h, var(--af-space-4));
        aspect-ratio: var(--af-skeleton-ratio, auto);
      }
      :host([line]) {
        height: var(--af-skeleton-line);
        margin: var(--af-space-1) 0;
      }
    `,
  ];

  /** Text line: one text line tall (`--af-skeleton-line`). */
  @property({ type: Boolean, reflect: true }) line = false;

  override connectedCallback(): void {
    super.connectedCallback();
    this.toggleAttribute("shimmer", true);
  }

  override render(): TemplateResult {
    return html``;
  }
}

/**
 * Wraps a loading region: `aria-busy`, a visually hidden "Lädt", and the one timing rule of every wait (`pending.ts`):
 * the skeleton shows only after 300 ms and then stays at least 400 ms. The content takes over in a cross-fade of 360 ms
 * with both layers in one grid cell, so nothing jumps and the ground never shows between them; content that was there
 * before a skeleton showed appears at once. Without content to hand over to, the skeleton simply goes,
 * unless its owner fades the gate itself (`keep`).
 */
@customElement("af-skeleton-gate")
export class AfSkeletonGate extends AfElement {
  static override styles = [
    baseStyles,
    css`
      /* margins of the content stay inside at rest as they do in the handover, so its end moves nothing */
      :host {
        display: flow-root;
      }
      /* at rest the layers are no boxes: what is slotted lays itself out as if the gate were not there */
      .cell,
      .layer {
        display: contents;
      }
      :host([handover]) {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
      }
      :host([handover]) .layer {
        display: block;
        grid-area: 1 / 1;
        min-width: 0;
      }
      :host([handover]) .skeleton {
        pointer-events: none;
        animation: gate-out var(--af-dur-handover) var(--af-ease-std) both;
      }
      :host([handover]) .content {
        animation: gate-in var(--af-dur-handover) var(--af-ease-std);
      }
      @keyframes gate-in {
        from {
          opacity: 0;
        }
      }
      @keyframes gate-out {
        to {
          opacity: 0;
        }
      }
    `,
  ];

  @property({ type: Boolean }) loading = false;
  /** Milliseconds before the skeleton may appear. */
  @property({ type: Number }) delay: number = DUR.wait;
  @property({ type: Number, attribute: "min-visible" }) minVisible: number = DUR.waitMin;

  /** The owner puts the content beside the gate, fades both and takes the gate away: the last skeleton stays until then. */
  @property({ type: Boolean }) keep = false;

  private readonly pending = new PendingController(this, () => ({ wait: this.delay, min: this.minVisible }));
  /** The skeleton fades over the content that took its place. */
  private handover = false;
  private handoverTimer = 0;
  /** The skeleton was drawn at the last render. */
  private drawn = false;
  private waiting: (() => void)[] = [];

  protected override willUpdate(): void {
    const shown = this.pending.sync(this.loading);
    if (this.loading) this.endHandover();
    else if (this.drawn && !shown && !this.handover && this.hasContent()) {
      this.handover = true;
      this.handoverTimer = window.setTimeout(() => {
        this.endHandover();
        this.drawn = false;
        this.requestUpdate();
      }, DUR.handover);
    }
    this.toggleAttribute("handover", this.handover);
  }

  private endHandover(): void {
    window.clearTimeout(this.handoverTimer);
    this.handover = false;
  }

  private hasContent(): boolean {
    // a bare line of text is content too
    return [...this.childNodes].some((n) => (n instanceof Element ? n.slot !== "skeleton" : n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim()));
  }

  /** Resolves once the skeleton gives way (at once if none ever appeared, else after its minimum). */
  released(): Promise<void> {
    if (!this.pending.shown && !this.loading) return Promise.resolve();
    return new Promise((ok) => this.waiting.push(ok));
  }

  private settle(): void {
    const done = this.waiting;
    this.waiting = [];
    for (const ok of done) ok();
  }

  protected override updated(): void {
    if (!this.pending.shown && !this.loading) this.settle();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.endHandover();
    this.settle();
  }

  override render(): TemplateResult {
    const shown = this.pending.shown;
    const busy = this.loading || shown;
    const skeleton = shown || this.handover || (this.keep && this.drawn);
    this.drawn = skeleton;
    return html`${busy && shown ? html`<span class="sr-only">${t("common.loading")}</span>` : nothing}
      <div class="cell" aria-busy=${busy ? "true" : "false"}>
        ${busy ? nothing : html`<div class="layer content"><slot></slot></div>`} ${skeleton ? html`<div class="layer skeleton" aria-hidden="true"><slot name="skeleton"></slot></div>` : nothing}
      </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-skeleton": AfSkeleton;
    "af-skeleton-gate": AfSkeletonGate;
  }
}
