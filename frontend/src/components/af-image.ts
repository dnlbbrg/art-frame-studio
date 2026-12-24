import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../define";
import { AfElement, baseStyles } from "../styles/base";
import { t } from "../i18n";
import "./af-icon";

/**
 * Pictures this page has already loaded and decoded, by URL: they show at once wherever they appear
 * again (a warm page, a regrouped list), so a page enter never runs one fade per image after its
 * own fade.
 */
const decoded = new Set<string>();

/**
 * Picture from a signed URL: average colour until loaded, fade in on `load`,
 * `object-position` from the focal point, `srcset` when a thumbnail is given, an error block with
 * an `image-off` icon. No border or radius of its own.
 */
@customElement("af-image")
export class AfImage extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        position: relative;
        display: block;
        overflow: hidden;
        background: var(--_bg, var(--af-surface-sunken));
      }
      /* a thumbnail of the shared scale: width and height are one --af-thumb-* step */
      :host([size="xs"]) {
        width: var(--af-thumb-xs);
        height: var(--af-thumb-xs);
      }
      :host([size="sm"]) {
        width: var(--af-thumb-sm);
        height: var(--af-thumb-sm);
      }
      :host([size="md"]) {
        width: var(--af-thumb-md);
        height: var(--af-thumb-md);
      }
      :host([size="lg"]) {
        width: var(--af-thumb-lg);
        height: var(--af-thumb-lg);
      }
      img {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: var(--_fit, cover);
        object-position: var(--_pos, 50% 50%);
        opacity: 0;
        transition: opacity var(--af-dur-image) var(--af-ease-std);
        user-select: none;
        -webkit-user-select: none;
        -webkit-user-drag: none;
      }
      img.loaded {
        opacity: 1;
      }
      img.known {
        transition: none;
      }
      :host([edge-light]) {
        box-shadow: var(--af-ring-hairline);
      }
      :host([edge-light])::after {
        content: "";
        position: absolute;
        inset: 0;
        box-shadow: var(--af-ring-hairline);
        pointer-events: none;
      }
      .error {
        position: absolute;
        inset: 0;
        display: grid;
        place-items: center;
        background: var(--af-surface-sunken);
        color: var(--af-text-3);
      }
      @media (prefers-reduced-motion: reduce) {
        img {
          transition-duration: var(--af-dur-base);
        }
      }
    `,
  ];

  @property() src = "";
  /** Smaller rendition (about 400 px); with `src` it forms the srcset. */
  @property() thumb = "";
  @property() alt = "";
  @property({ attribute: "avg-color" }) avgColor = "";
  /** Focal point 0..1 for object-position. */
  @property({ attribute: false }) focal: [number, number] = [0.5, 0.5];
  @property({ reflect: true }) fit: "cover" | "contain" = "cover";
  /** A square thumbnail on the shared scale (`--af-thumb-xs` to `--af-thumb-lg`); empty leaves the size to the parent. */
  @property({ reflect: true }) size: "" | "xs" | "sm" | "md" | "lg" = "";
  @property() sizes = "100vw";
  @property({ type: Boolean, attribute: "edge-light", reflect: true }) edgeLight = false;
  @property({ type: Boolean }) eager = false;

  @state() private loaded = false;
  @state() private failed = false;
  /** The picture was decoded before: it shows in the first paint, without a fade. */
  private known = false;

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("src") || changed.has("thumb")) {
      this.known = decoded.has(this.src || this.thumb);
      this.loaded = this.known;
      this.failed = false;
    }
    this.style.setProperty("--_bg", this.avgColor || "var(--af-surface-sunken)");
    this.style.setProperty("--_fit", this.fit);
    this.style.setProperty("--_pos", `${(this.focal[0] * 100).toFixed(1)}% ${(this.focal[1] * 100).toFixed(1)}%`);
  }

  protected override firstUpdated(): void {
    // a cached image may already be complete before the load listener runs
    const img = this.renderRoot.querySelector("img");
    if (img?.complete && img.naturalWidth > 0) {
      decoded.add(this.src || this.thumb);
      // from the cache: there at once, a fade would only make it late
      this.known = true;
      this.loaded = true;
    }
  }

  override render(): TemplateResult {
    if (!this.src && !this.thumb) return html`<div class="error"><af-icon name="image-off"></af-icon></div>`;
    const main = this.src || this.thumb;
    const srcset = this.thumb && this.src && this.thumb !== this.src ? `${this.thumb} 400w, ${this.src} 1200w` : undefined;
    return html`<img
        class=${this.loaded ? (this.known ? "loaded known" : "loaded") : ""}
        src=${main}
        srcset=${srcset ?? nothing}
        sizes=${srcset ? this.sizes : nothing}
        alt=${this.alt}
        loading=${this.eager ? "eager" : "lazy"}
        decoding="async"
        draggable="false"
        @load=${() => {
          decoded.add(main);
          this.loaded = true;
          this.dispatchEvent(new CustomEvent("af-image-load", { bubbles: true, composed: true }));
        }}
        @error=${() => (this.failed = true)}
      />${this.failed ? html`<div class="error" role="img" aria-label=${this.alt || t("image.failed")}><af-icon name="image-off"></af-icon></div>` : nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-image": AfImage;
  }
}
