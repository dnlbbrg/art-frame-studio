import { css, html, nothing, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { BackgroundEntry, FrameEntry, Place } from "../../api/contract";
import { StoreController } from "../../data/store";
import { offlineSince } from "../../data/frame-state";
import { formatSince, t } from "../../i18n";
import { AfElement, baseStyles, emit } from "../../styles/base";
import { animate, DUR, EASE, prefersReducedMotion } from "../../styles/motion";
import { wallScale } from "./geometry";
import "../../components/af-icon-button";
import "./strings";
import "./wall-stage";

/** The controls fade out after this long without pointer movement. */
export const IDLE_MS = 2500;

/**
 * Presentation mode: the wall photo fits the screen on the near black surround, labels hidden,
 * state only as the hairline on each bezel. Portrait screens crop to the frames. Arrow keys and
 * swipes change places, Esc or F leaves. Holds a screen wake lock while open.
 */
@customElement("af-wall-present")
export class AfWallPresent extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        position: fixed;
        inset: 0;
        z-index: var(--af-z-present);
        display: block;
        background: var(--af-surface-present);
        color: var(--af-text-on-present);
        touch-action: pan-y;
      }
      :host(.idle) {
        cursor: none;
      }
      .surface {
        position: absolute;
        inset: 0;
        padding: var(--af-space-4);
        padding-top: max(var(--af-space-4), var(--af-safe-top, 0px));
      }
      :host([portrait]) .surface {
        padding: 0;
      }
      af-wall-stage {
        width: 100%;
        height: 100%;
        --stage-radius: var(--af-radius-md);
      }
      /* no image reaches this wall: its frames hang on the black of the presentation, no photo, no floor */
      af-wall-stage.bare {
        --stage-plain: var(--af-surface-present);
        --stage-floor-fill: transparent;
        --stage-floor-line: transparent;
      }
      :host([portrait]) af-wall-stage {
        --stage-radius: 0px;
      }
      .chrome {
        position: absolute;
        inset: 0;
        pointer-events: none;
        transition: opacity var(--af-dur-base) var(--af-ease-std);
      }
      :host(.idle) .chrome {
        opacity: 0;
      }
      .chrome > * {
        pointer-events: auto;
      }
      :host(.idle) .chrome > * {
        pointer-events: none;
      }
      .chip {
        position: absolute;
        left: var(--af-space-4);
        bottom: max(var(--af-space-4), var(--af-safe-bottom, 0px));
        display: flex;
        align-items: baseline;
        gap: var(--af-space-3);
        padding: var(--af-space-2) var(--af-space-3);
        border-radius: var(--af-radius-sm);
        /* An opaque chip of the presentation surround: no frosted glass over the picture (Look v3). */
        background: var(--af-surface-present);
        font: var(--af-type-ui-strong);
      }
      .chip .count {
        font: var(--af-type-meta);
        color: var(--af-text-on-present-2);
      }
      .side {
        position: absolute;
        top: 50%;
        transform: translateY(-50%);
      }
      .side.prev {
        left: var(--af-space-3);
      }
      .side.next {
        right: var(--af-space-3);
      }
      /* no frame of this wall shows an image: the statement stands top left on the black, never centred */
      .none {
        position: absolute;
        top: max(var(--af-space-8), var(--af-safe-top, 0px));
        /* on the edge of the wall's name below: the chip's place plus its padding */
        left: calc(var(--af-space-4) + var(--af-space-3));
        max-width: var(--af-statement-max);
      }
      .none h2 {
        margin: 0 0 var(--af-space-2);
        font: var(--af-type-page);
        text-wrap: balance;
      }
      .none p {
        margin: 0;
        font: var(--af-type-body);
        color: var(--af-text-on-present-2);
      }
      :host([portrait]) .none {
        top: max(var(--af-space-12), var(--af-safe-top, 0px));
        right: var(--af-space-4);
      }
      .exit {
        position: absolute;
        top: max(var(--af-space-3), var(--af-safe-top, 0px));
        right: var(--af-space-3);
      }
    `,
  ];

  @property({ attribute: false }) places: Place[] = [];
  @property({ attribute: false }) backgrounds: BackgroundEntry[] = [];
  @property({ type: Number }) index = 0;
  @property({ type: Boolean, reflect: true }) portrait = false;

  @state() private shown = 0;
  @state() private aspect = 16 / 9;
  @query("af-wall-stage") private stageEl?: HTMLElement;

  private readonly store = new StoreController(this);
  private idleTimer = 0;
  private wake?: { release(): Promise<void> };
  private observer?: ResizeObserver;
  private swipe?: { x: number; y: number };
  private switching = false;

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute("role", "dialog");
    this.setAttribute("aria-modal", "true");
    this.setAttribute("aria-label", t("wall.present"));
    this.tabIndex = -1;
    this.observer = new ResizeObserver(() => this.measure());
    this.observer.observe(this);
    this.addEventListener("pointermove", this.wakeUi);
    this.addEventListener("pointerdown", this.onDown);
    this.addEventListener("pointerup", this.onUp);
    window.addEventListener("keydown", this.onKey, true);
    document.addEventListener("visibilitychange", this.onVisibility);
    this.shown = this.index;
    this.wakeUi();
    void this.holdWake();
    animate(this, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.base, easing: EASE.out, fill: "backwards" });
    queueMicrotask(() => this.focus({ preventScroll: true }));
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.observer?.disconnect();
    window.clearTimeout(this.idleTimer);
    this.removeEventListener("pointermove", this.wakeUi);
    this.removeEventListener("pointerdown", this.onDown);
    this.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("keydown", this.onKey, true);
    document.removeEventListener("visibilitychange", this.onVisibility);
    void this.wake?.release().catch(() => undefined);
    this.wake = undefined;
  }

  private measure(): void {
    const w = this.clientWidth;
    const h = this.clientHeight;
    if (!w || !h) return;
    this.aspect = w / h;
    this.portrait = h > w;
  }

  private async holdWake(): Promise<void> {
    try {
      const lock = (navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock;
      this.wake = await lock?.request("screen");
    } catch {
      /* no wake lock here (insecure context or denied): the screen may sleep */
    }
  }

  private onVisibility = (): void => {
    if (document.visibilityState === "visible" && this.isConnected) void this.holdWake();
  };

  private wakeUi = (): void => {
    this.classList.remove("idle");
    window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => this.classList.add("idle"), IDLE_MS);
  };

  private onDown = (e: PointerEvent): void => {
    this.wakeUi();
    if (e.pointerType === "touch") this.swipe = { x: e.clientX, y: e.clientY };
  };

  private onUp = (e: PointerEvent): void => {
    const s = this.swipe;
    this.swipe = undefined;
    if (!s) return;
    const dx = e.clientX - s.x;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(e.clientY - s.y) * 1.5) void this.go(dx < 0 ? 1 : -1);
  };

  private onKey = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowRight") void this.go(1);
    else if (e.key === "ArrowLeft") void this.go(-1);
    else if (e.key === "Escape" || e.key === "f" || e.key === "F") emit(this, "wall-present-exit");
    else return;
    e.preventDefault();
    e.stopPropagation();
    this.wakeUi();
  };

  /** Step to the next or previous place; the stage cross-fades (cut under reduced motion). */
  async go(dir: 1 | -1): Promise<void> {
    const n = this.places.length;
    if (n < 2 || this.switching) return;
    this.switching = true;
    const next = (this.shown + dir + n) % n;
    const el = this.stageEl;
    if (el && !prefersReducedMotion()) {
      await animate(el, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.fadeOut, easing: EASE.in });
      this.shown = next;
      await this.updateComplete;
      await animate(el, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.fast, easing: EASE.out });
    } else this.shown = next;
    this.switching = false;
    emit(this, "wall-present-change", { index: next });
  }

  /** One line per frame of the place when none of them shows a new image, else null. */
  private noneLines(place: Place): string[] | null {
    const store = this.store.value;
    const entries = place.placements.map((p) => store.frame(p.device_id)).filter((e): e is FrameEntry => !!e);
    if (entries.length === 0 || entries.some((e) => e.status?.online !== false && e.current_url)) return null;
    return entries.map((e) =>
      e.status?.online === false ? t("wall.presentNoneOffline", { frame: e.info.name, time: formatSince(offlineSince(e.status)) }) : t("wall.presentNoneYet", { frame: e.info.name }),
    );
  }

  override render(): TemplateResult {
    const place = this.places[this.shown] ?? this.places[0];
    if (!place) return html``;
    const none = this.noneLines(place);
    const bg = this.backgrounds.find((b) => b.id === place.background_id);
    const many = this.places.length > 1;
    return html`<div class="surface">
        <af-wall-stage
          fill
          .crop=${this.portrait && !none}
          .aspect=${this.aspect}
          .labels=${false}
          .interactive=${false}
          background=${none ? "" : (bg?.url ?? "")}
          place-name=${place.name}
          .placements=${place.placements}
          .wallMm=${wallScale(place, bg)}
          class=${none ? "bare" : ""}
        ></af-wall-stage>
        ${
          none
            ? html`<div class="none" role="status">
                <h2 data-headline>${t("wall.presentNone")}</h2>
                ${none.map((line) => html`<p>${line}</p>`)}
              </div>`
            : nothing
        }
      </div>
      <div class="chrome">
        <div class="chip"><span>${place.name}</span>${many ? html`<span class="count">${t("wall.presentCount", { n: this.shown + 1, total: this.places.length })}</span>` : nothing}</div>
        ${
          many
            ? html`<af-icon-button class="side prev" tone="on-image" icon="previous" label=${t("wall.prevPlace")} @click=${() => void this.go(-1)}></af-icon-button>
                <af-icon-button class="side next" tone="on-image" icon="next" label=${t("wall.nextPlace")} @click=${() => void this.go(1)}></af-icon-button>`
            : nothing
        }
        <af-icon-button class="exit" tone="on-image" icon="fullscreen-exit" label=${t("wall.exitPresent")} shortcut="Esc" @click=${() => emit(this, "wall-present-exit")}></af-icon-button>
      </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-wall-present": AfWallPresent;
  }
}
