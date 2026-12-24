import { css, html, nothing, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { arrivalFor, hairlineFor, orientationFor } from "../../data/delivery";
import { errorReason, StoreController } from "../../data/store";
import { frameState } from "../../data/frame-state";
import { TickController } from "../../data/ticker";
import type { BatteryRuntime } from "../../api/contract";
import { currentLanguage, formatPercent, t } from "../../i18n";
import { AfElement, baseStyles, emit } from "../../styles/base";
import { batteryIcon } from "../../components/af-icon";
import "../../components/af-button";
import "../../components/af-frame";
import "../../components/af-icon";
import "../../components/af-icon-button";
import "../../components/af-tool-group";
import { frameTokens } from "./frames-styles";
import { unitFactStyles } from "./frame-unit-styles";
import { frameLook } from "../../data/frame-specs";
import { frameRef, longRef } from "../../data/house";
import { isSoon, short } from "./battery";
import { batteryLevel, factOf, frameUnits, keepCompounds, offers, showsBattery, SLOT_UNITS, stateWord } from "./logic";
import { fitTitles, fitTitlesInFrame } from "../library/fit-title";
import { navClick } from "./ui";
import "./strings";

/**
 * One frame item of the Rahmen page: the drawn frame in its slot, then the name with the state word
 * (only when something is going on), the picture title and one fact by priority, then a fixed action line with
 * "Bild wählen" and the stepping buttons (always visible, inside the row). The whole unit opens the
 * frame detail. While a library picture is armed or dragged over it, the unit is a
 * target: a tap emits `af-unit-choose` instead of navigating.
 */
@customElement("af-frame-unit")
export class AfFrameUnit extends AfElement {
  static override styles = [
    baseStyles,
    frameTokens,
    unitFactStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        /* the drawn frame's long side by the page width: 60, 80 and 96 px on the scale */
        --_fl: calc(var(--af-space-16) - var(--af-space-1));
      }
      :host([size="medium"]) {
        --_fl: calc(var(--af-space-16) + var(--af-space-4));
      }
      :host([size="wide"]) {
        --_fl: var(--af-thumb-lg);
      }
      /* one item: the drawn frame in its square slot, then the text (name and state, picture, one fact) */
      .unit {
        position: relative;
        display: grid;
        grid-template-columns: var(--_fl) minmax(0, 1fr);
        align-items: center;
        gap: var(--af-space-3);
        padding: var(--af-space-2) 0;
        isolation: isolate;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      /* the row's quiet hover layer: it reaches one space step past the content, under the picture and the text */
      .unit::before {
        content: "";
        position: absolute;
        inset: 0 calc(-1 * var(--af-space-2));
        z-index: var(--af-z-base);
        border-radius: var(--af-radius-sm);
        pointer-events: none;
        transition: var(--af-state-transition);
      }
      :host([size="medium"]) .unit,
      :host([size="wide"]) .unit {
        gap: var(--af-space-4);
        padding: var(--af-space-3) 0;
      }
      .stage {
        position: relative;
        z-index: var(--af-z-raised);
        display: flex;
        align-items: center;
        /* the drawn frame stands on the page's left edge, wherever its size leaves room */
        justify-content: flex-start;
        width: var(--_fl);
        height: var(--_fl);
      }
      .hang {
        position: relative;
        display: block;
        width: calc(var(--fw) / ${SLOT_UNITS} * var(--_fl));
        color: inherit;
        transition: transform var(--af-dur-base) var(--af-ease-out);
      }
      .hang:focus-visible {
        outline: none;
      }
      /* focus and the drop target on a picture are neutral: the red ink never sits against a picture */
      .hang:focus-visible af-frame {
        border-radius: var(--af-radius-xs);
        box-shadow: var(--af-picture-focus-ring);
      }
      af-frame {
        --af-frame-w: 100%;
      }
      @media (hover: hover) {
        .unit:hover::before {
          background-color: var(--af-layer-hover);
        }
      }
      .unit:active .hang {
        transform: translateY(var(--af-lift-press));
        transition-duration: var(--af-dur-press);
      }
      /* the text: every line in its own row */
      .label {
        position: relative;
        z-index: var(--af-z-raised);
        display: grid;
        gap: var(--af-space-0);
        min-width: 0;
        color: inherit;
        text-decoration: none;
      }
      /* the fixed action line: always there, part of the row height, wraps under the text on a phone */
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--af-space-2) var(--af-space-3);
        margin-top: var(--af-space-2);
      }
      :host([target]) .actions {
        display: none;
      }
      /* name left, state right; the state wraps under the name when the line is too short */
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        justify-content: space-between;
        gap: 0 var(--af-space-3);
        min-width: 0;
      }
      /* nothing on the label is cut mid-fact: the rest wraps */
      .sub,
      .line > span {
        min-width: 0;
        overflow-wrap: anywhere;
      }
      /* the frame's name heads every item (never the picture title on one item and the name on the
         next); it breaks between whole words only, a longer one ends on its last whole word plus an
         ellipsis (fitTitles), never cut inside a word or at a hyphen */
      .art {
        min-width: 0;
        max-height: 2lh;
        overflow: hidden;
        font: var(--af-type-ui-strong);
        text-wrap: balance;
        overflow-wrap: break-word;
        hyphens: manual;
      }
      /* the picture title, second: two lines at most, whole words (fitTitles). A frame without a known
         picture has no line here at all */
      .sub {
        max-height: 2lh;
        overflow: hidden;
        font: var(--af-type-ui);
        font-weight: var(--af-weight-regular);
        color: var(--af-text-2);
        text-wrap: balance;
        overflow-wrap: break-word;
      }
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--af-space-2) var(--af-space-3);
        min-width: 0;
        font: var(--af-type-meta);
        color: var(--af-text-3);
        font-variant-numeric: tabular-nums;
      }
      .target {
        display: none;
        color: var(--af-accent-text, var(--af-text));
        font-weight: var(--af-weight-strong);
      }
      /* armed or dragged over: a ring marks the target, the label says what happens */
      :host([target]) .fact {
        display: none;
      }
      :host([target]) .target {
        display: flex;
      }
      :host([drop]) .hang::before {
        content: "";
        position: absolute;
        inset: calc(-1 * var(--af-space-2));
        z-index: var(--af-z-local-1);
        border: var(--af-border-select);
        pointer-events: none;
      }
      @media (prefers-reduced-motion: reduce) {
        .hang {
          transition: none;
        }
        .unit:active .hang {
          transform: none;
        }
      }
    `,
  ];

  @property({ attribute: "device-id" }) deviceId = "";
  @property() href = "";
  /** A library picture is armed: a tap chooses this frame instead of opening it. */
  @property({ type: Boolean, reflect: true }) target = false;
  /** A dragged picture hovers over this frame. */
  @property({ type: Boolean, reflect: true }) drop = false;
  /** The page width class: sets the drawn frame's long side (60, 80, 96 px). */
  @property({ reflect: true }) size: "narrow" | "medium" | "wide" = "wide";
  /** Shown inside its room's group: equal names are told apart by the device id only. */
  @property({ type: Boolean, attribute: "in-room" }) inRoom = false;
  /**
   * The frame's battery forecast (`battery_runtime`), null when there is none; `now` is the time it was read at.
   * Undefined while the page still reads it: the runtime line keeps its place, so the frames below never move.
   */
  @property({ attribute: false }) runtime: BatteryRuntime | null | undefined = null;
  @property({ type: Number }) now = 0;
  @state() private busy = false;

  private readonly store = new StoreController(this);
  private readonly tick = new TickController(this);
  /** Refits the headline when the wall's unit changes the plate's width. */
  private readonly resize = new ResizeObserver(() => fitTitles(this.renderRoot));

  override connectedCallback(): void {
    super.connectedCallback();
    this.resize.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resize.disconnect();
  }

  protected override updated(): void {
    fitTitlesInFrame(this.renderRoot);
  }

  private onClick(e: MouseEvent): void {
    if (this.target) {
      e.preventDefault();
      emit(this, "af-unit-choose", { deviceId: this.deviceId });
      return;
    }
    if (this.href) navClick(e, this, this.href);
  }

  private async step(command: "previous" | "next"): Promise<void> {
    this.busy = true;
    try {
      await this.store.value.actions.frameCommand(this.deviceId, command);
    } catch (err) {
      this.store.value.toast(t("frames.commandFailed", { reason: errorReason(err) }), { tone: "red" });
    } finally {
      this.busy = false;
    }
  }

  override render(): TemplateResult | typeof nothing {
    const store = this.store.value;
    const entry = store.frame(this.deviceId);
    if (!entry) return nothing;
    const info = entry.info;
    const now = this.tick.now;
    const delivery = store.activeDelivery(info.device_id);
    const hairline = hairlineFor(delivery, entry.confirm_stats, now);
    const st = frameState({ entry, delivery, externalAt: store.state.externalChange[info.device_id], nowMs: now });
    const online = entry.status?.online;
    const imageState = !entry.status ? "loading" : online === false ? "offline" : entry.current_url ? "idle" : "empty";
    const orientation = orientationFor(info.mounting);
    const look = frameLook(info);
    const title = entry.current_title;
    // the frame's name always heads the item, the picture title follows when it is known. Where an
    // unknown picture came from (the SwitchBot app, nearly always) is said in the detail only
    const name = frameRef(entry, store.state.frames, store.state.home, currentLanguage(), this.inRoom ? "room" : undefined);
    const head = keepCompounds(name);
    const word = stateWord(st, store.lastDelivery(info.device_id)?.phase === "failed");
    const fact = factOf(entry, now);
    const href = this.href || `#${info.device_id}`;
    const stop = (e: Event): void => {
      e.preventDefault();
      e.stopPropagation();
    };
    const pick = (): void => void emit(this, "af-pick-image", { deviceId: info.device_id });
    const canPick = offers(info, "upload");
    // offline the stepping pair stays in sight, disabled
    const canStep = offers(info, "next_previous");
    const stepOff = this.busy || online === false;
    const factLine =
      fact.kind === "next"
        ? html`<span class="line fact next"
            ><af-icon name="clock" size="16"></af-icon><span><b>${fact.when}</b>${fact.schedule ? html` ${fact.schedule}` : nothing}</span></span
          >`
        : fact.kind === "battery"
          ? html`<span class="line fact battery"><af-icon name=${batteryIcon(entry.status?.battery ?? 0)} size="16"></af-icon><span>${fact.text}</span></span>`
          : html`<span class="line fact ${fact.kind}"><span>${fact.text}</span></span>`;
    const battery = entry.status?.battery;
    const shows = online !== false && !!entry.status?.reported && showsBattery(entry) && typeof battery === "number";
    const forecast = shows && this.runtime ? this.runtime : null;
    const level = typeof battery === "number" ? batteryLevel(battery) : "ok";
    // shortcut: a frame whose forecast comes back empty gives the kept line back (one move), keep the line for good if that shows
    const reserved =
      shows && this.runtime === undefined && fact.kind !== "battery"
        ? html`<span class="line runtime pending" aria-hidden="true"><af-icon name=${batteryIcon(battery as number)} size="16"></af-icon><span>${formatPercent(battery as number)}</span></span>`
        : nothing;
    const runtimeLine = forecast
      ? html`<span class="line runtime ${isSoon(forecast) && level === "ok" ? "warn" : level === "ok" ? "" : level}"
          ><af-icon name=${batteryIcon(battery as number)} size="16"></af-icon
          ><span>${formatPercent(battery as number)}${isSoon(forecast) ? html` <i class="sq"></i>` : nothing} ${short(forecast, entry.info.generation)}</span></span
        >`
      : reserved;
    return html`<article class="unit" style="--fw:${frameUnits(entry, store.state.frames).toFixed(3)}" @click=${this.onClick}>
      <div class="stage">
        <a class="hang" href=${href} aria-label=${[t("frames.label.open", { name: longRef(entry, store.state.home) }), title, word?.text].filter(Boolean).join(", ")}>
          <af-frame
            shadow
            orientation=${orientation}
            gen=${look.gen}
            size=${look.size}
            color=${look.color}
            src=${entry.current_url ?? ""}
            avg-color=${entry.avg_color ?? ""}
            alt=${title ?? ""}
            .mat=${info.mat_percent}
            state=${imageState}
            hairline=${hairline?.color ?? ""}
            hairline-fill=${hairline?.fill ?? 1}
            .arrival=${arrivalFor(store.lastDelivery(info.device_id), entry.confirm_stats, now)}
          ></af-frame>
        </a>
      </div>
      <div class="label">
        <div class="head">
          <span class="art" data-title=${head}></span>
          ${
            word
              ? html`<span class="state ${word.kind === "offline" ? "offline" : ""} ${word.kind === "delivering" && delivery?.phase === "queued" ? "waiting" : ""}" style="--state-color:${word.color}">
                  ${word.icon ? html`<af-icon name=${word.icon} size="14"></af-icon>` : html`<i class="sq" style="--swatch:${word.swatch}"></i>`}<span>${word.text}</span>
                </span>`
              : nothing
          }
        </div>
        ${title ? html`<span class="sub" title=${title} data-title=${keepCompounds(title)}></span>` : nothing} ${forecast && fact.kind === "battery" ? nothing : factLine}${runtimeLine}
        <span class="line target"><span>${this.drop ? t("frames.drop.release") : t("frames.arm.here")}</span></span>
        ${
          canPick || canStep
            ? html`<div class="actions" role="toolbar" aria-label=${t("frames.control", { name })} @click=${stop}>
                ${canPick ? html`<af-button variant="quiet" size="sm" icon="library" @click=${pick}>${t("frame.pickImage")}</af-button>` : nothing}
                ${
                  canStep
                    ? html`<af-tool-group label=${t("frames.row.step")}>
                        <af-icon-button size="sm" icon="previous" label=${t("frames.row.previous")} ?disabled=${stepOff} @click=${() => void this.step("previous")}></af-icon-button>
                        <af-icon-button size="sm" icon="next" label=${t("frames.row.next")} ?disabled=${stepOff} @click=${() => void this.step("next")}></af-icon-button>
                      </af-tool-group>`
                    : nothing
                }
              </div>`
            : nothing
        }
      </div>
    </article>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-frame-unit": AfFrameUnit;
  }
}
