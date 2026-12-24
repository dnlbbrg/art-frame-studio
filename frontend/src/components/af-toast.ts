import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { repeat } from "lit/directives/repeat.js";
import { StoreController, type Toast } from "../data/store";
import { t } from "../i18n";
import { AfElement, baseStyles } from "../styles/base";
import { animate, DUR, EASE, prefersReducedMotion, SHIFT } from "../styles/motion";
import "./af-button";
import { hasTopLayer, panelBox, raise, TOP_LAYER_EVENT, TOP_LAYER_MOVED, topLayers } from "./top-layer";

const SWATCH: Record<string, string> = {
  green: "var(--af-success)",
  red: "var(--af-danger)",
  yellow: "var(--af-warning)",
  blue: "var(--af-accent)",
};

/** The room between the toast stack and the sheet footer it stands above (--af-space-2). */
const TOAST_GAP = 8;

/** One toast: result of the user's own action off-screen, never delivery progress. */
@customElement("af-toast")
export class AfToast extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        pointer-events: auto;
      }
      .toast {
        display: flex;
        align-items: center;
        gap: var(--af-space-3);
        min-height: var(--af-space-12);
        max-width: var(--af-toast-max);
        margin: 0 auto;
        /* one line fills the content box exactly, so the mark's place on the first line holds for one line and six */
        padding: calc((var(--af-space-12) - 1lh) / 2) var(--af-space-4);
        border-radius: var(--af-radius-md);
        background: var(--af-surface-inverse);
        color: var(--af-text-on-inverse);
        box-shadow: var(--af-shadow-float);
        font: var(--af-type-ui);
      }
      .swatch {
        flex: none;
        align-self: flex-start;
        margin-top: calc((1lh - var(--af-mark)) / 2);
        width: var(--af-mark);
        height: var(--af-mark);
        background: var(--swatch);
      }
      .text {
        flex: 1;
        min-width: 0;
        text-wrap: pretty;
      }
      /* the one toast action: a quiet inverse button in the lifted red, with the inverse hover and
         press layers and a white focus ring; the editor's toast uses the same form */
      af-button {
        flex: none;
        /* it takes one line of the toast, however tall it is, so the line and its mark never move */
        margin: calc((1lh - var(--af-control-h)) / 2) 0;
        --af-inverse-quiet: var(--af-accent-on-inverse);
      }
    `,
  ];

  @property({ attribute: false }) toast!: Toast;
  @property({ attribute: false }) onDone: (id: number) => void = () => undefined;

  private timer = 0;
  private remaining = 0;
  private startedAt = 0;
  private leaving = false;

  override firstUpdated(): void {
    void animate(
      this,
      [
        { opacity: 0, transform: `translateY(${SHIFT.toast}px)` },
        { opacity: 1, transform: "none" },
      ],
      {
        duration: DUR.base,
        easing: EASE.out,
        fill: "backwards",
      },
    );
    this.remaining = this.toast.duration;
    this.arm();
    this.addEventListener("pointerenter", this.pause);
    this.addEventListener("pointerleave", this.arm);
    this.addEventListener("focusin", this.pause);
    this.addEventListener("focusout", this.arm);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearTimeout(this.timer);
  }

  private arm = (): void => {
    window.clearTimeout(this.timer);
    this.startedAt = Date.now();
    this.timer = window.setTimeout(() => void this.leave(), this.remaining);
  };

  private pause = (): void => {
    window.clearTimeout(this.timer);
    this.remaining = Math.max(1000, this.remaining - (Date.now() - this.startedAt));
  };

  async leave(): Promise<void> {
    if (this.leaving) return;
    this.leaving = true;
    window.clearTimeout(this.timer);
    await animate(this, [{ opacity: 1 }, { opacity: 0, transform: prefersReducedMotion() ? "none" : `translateY(${SHIFT.toast}px)` }], {
      duration: DUR.exit,
      easing: EASE.in,
    });
    this.onDone(this.toast.id);
  }

  private async runAction(): Promise<void> {
    this.toast.action?.run();
    await this.leave();
  }

  override render(): TemplateResult {
    const { text, tone, action } = this.toast;
    const swatch = SWATCH[tone];
    return html`<div class="toast">
      ${swatch ? html`<span class="swatch" style="--swatch:${swatch}"></span>` : nothing}
      <span class="text">${text}</span>
      ${action ? html`<af-button variant="quiet" inverse @click=${() => void this.runAction()}>${action.label}</af-button>` : nothing}
    </div>`;
  }
}

/**
 * Stack of up to three toasts, bottom centre (above the bottom navigation on narrow). A view with a bar of its own at the
 * bottom (the wall's phone edit bar) raises it by `--af-toast-lift` on the panel. Over an open sheet or dialog it rises
 * above the footer it would cover (`--_foot`): the way out and the second try stay free.
 */
@customElement("af-toast-host")
export class AfToastHost extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        position: absolute;
        left: 0;
        right: 0;
        bottom: calc(var(--af-toast-bottom, var(--af-space-6)) + var(--_foot, 0px) + var(--af-toast-lift, 0px));
        z-index: var(--af-z-toast);
        display: flex;
        flex-direction: column;
        gap: var(--af-space-2);
        padding: 0 var(--af-space-4);
        pointer-events: none;
      }
      /* above an open sheet: the host joins the top layer over the panel's box (top-layer.ts) */
      :host(:popover-open) {
        position: fixed;
        inset: auto auto calc(var(--_vb, 0px) + var(--af-toast-bottom, var(--af-space-6)) + var(--_foot, 0px) + var(--af-toast-lift, 0px)) var(--_vl, 0px);
        width: var(--_vw, 100%);
        height: auto;
        margin: 0;
        border: 0;
        overflow: visible;
        background: transparent;
        color: inherit;
      }
    `,
  ];

  private readonly store = new StoreController(this);

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener(TOP_LAYER_EVENT, this.lift);
    window.addEventListener(TOP_LAYER_MOVED, this.follow);
    window.addEventListener("resize", this.follow);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener(TOP_LAYER_EVENT, this.lift);
    window.removeEventListener(TOP_LAYER_MOVED, this.follow);
    window.removeEventListener("resize", this.follow);
    this.sheets.disconnect();
  }

  /** A sheet that closes no longer pushes the stack up. */
  private readonly sheets = new MutationObserver(() => void this.clearFooters());

  /** Raise the stack above the footers of the open sheets it would lie on. */
  private async clearFooters(): Promise<void> {
    const toasts = [...this.renderRoot.querySelectorAll<AfToast>("af-toast")];
    await Promise.all(toasts.map((el) => el.updateComplete));
    this.style.removeProperty("--_foot");
    this.sheets.disconnect();
    if (!toasts.length) return;
    const stack = this.getBoundingClientRect();
    const boxes = toasts.flatMap((el) => el.renderRoot.querySelector(".toast")?.getBoundingClientRect() ?? []);
    let rise = 0;
    for (const layer of topLayers) {
      const sheet = (layer.getRootNode() as ShadowRoot).host;
      this.sheets.observe(sheet, { attributeFilter: ["open"] });
      const foot = sheet.hasAttribute("open") ? layer.querySelector("footer:not([hidden])")?.getBoundingClientRect() : undefined;
      if (!foot?.height || stack.bottom <= foot.top || stack.top >= foot.bottom) continue;
      if (boxes.some((b) => b.left < foot.right && b.right > foot.left)) rise = Math.max(rise, stack.bottom - foot.top + TOAST_GAP);
    }
    if (rise) this.style.setProperty("--_foot", `${rise}px`);
  }

  /** A sheet entered the top layer: toasts go back above it while there are any. */
  private readonly lift = (): void => {
    if (!hasTopLayer(this) || !this.store.value.state.toasts.length) return;
    this.setAttribute("popover", "manual");
    this.overPanel();
    raise(this);
    void this.clearFooters();
  };

  /** The raised stack stays where it is in the top layer and takes its place again: rotation, a sheet at rest or gone. */
  private readonly follow = (): void => {
    if (!this.hasAttribute("popover")) return;
    this.overPanel();
    void this.clearFooters();
  };

  private overPanel(): void {
    const box = panelBox(this);
    this.style.setProperty("--_vl", `${box.left}px`);
    this.style.setProperty("--_vw", `${box.width}px`);
    this.style.setProperty("--_vb", `${innerHeight - box.top - box.height}px`);
  }
  private rects = new Map<number, DOMRect>();

  protected override willUpdate(_changed: PropertyValues): void {
    this.rects.clear();
    for (const el of this.renderRoot.querySelectorAll<AfToast>("af-toast")) {
      this.rects.set(el.toast.id, el.getBoundingClientRect());
    }
  }

  protected override updated(): void {
    // only while a sheet holds the top layer; the panel's own stacking order serves the rest
    if (this.store.value.state.toasts.length && topLayers.size) this.lift();
    else if (!this.store.value.state.toasts.length && this.hasAttribute("popover")) {
      if (this.matches(":popover-open")) this.hidePopover();
      this.removeAttribute("popover");
      void this.clearFooters();
    }
    if (prefersReducedMotion()) return;
    for (const el of this.renderRoot.querySelectorAll<AfToast>("af-toast")) {
      const before = this.rects.get(el.toast.id);
      if (!before) continue;
      const dy = before.top - el.getBoundingClientRect().top;
      if (Math.abs(dy) > 0.5) void animate(el, [{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: DUR.slow, easing: EASE.out });
    }
  }

  override render(): TemplateResult {
    const store = this.store.value;
    return html`<div role="status" aria-live="polite" aria-label=${t("toast.region")} style="display:contents">
      ${repeat(
        store.state.toasts,
        (x) => x.id,
        (x) => html`<af-toast .toast=${x} .onDone=${(id: number) => store.dismissToast(id)}></af-toast>`,
      )}
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-toast": AfToast;
    "af-toast-host": AfToastHost;
  }
}
