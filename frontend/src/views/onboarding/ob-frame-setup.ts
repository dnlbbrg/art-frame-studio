import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { FrameEntry } from "../../api/contract";
import { frameState } from "../../data/frame-state";
import { errorReason, StoreController } from "../../data/store";
import { formatPercent, t } from "../../i18n";
import { AfElement, baseStyles } from "../../styles/base";
import { animate, DUR, EASE } from "../../styles/motion";
import { batteryIcon } from "../../components/af-icon";
import { showsBattery } from "../frames/logic";
import { orientationOf } from "../wall/geometry";
import { isUpsideDown, mountingFor, turnDegrees } from "./logic";
import "../../components/af-fields";
import { frameLook, homeLongest, SIZE_CLASSES } from "../../data/frame-specs";
import type { FrameColor, SizeClass } from "../../api/contract";
import { sizeLabel } from "../frames/frame-physical";
import "../../components/af-frame";
import "../../components/af-icon";
import "../../components/af-segmented";
import "./strings";

const NAME_DELAY_MS = 600;
const SAVED_SHOWN_MS = 2400;

/** The longest outer side among the home's frames is drawn this wide: one scale for every setup card. */
const SETUP_SLOT_PX = 168;

/**
 * One frame in the first run's first chapter: the frame drawn at its real proportions with its
 * current image, model and state, an inline name and how it hangs. Turning it plays a live
 * rotation of the preview; every change saves on its own (a quiet "Gespeichert" confirms it).
 * The upside-down and size explanations live once above the cards. The offline notice closes the card, so the field rows line up across a row of cards.
 */
@customElement("af-ob-frame-setup")
export class AfObFrameSetup extends AfElement {
  static override styles = [
    baseStyles,
    css`
      /* the rows are the parent grid's: the card takes seven of them (see the class comment) */
      :host {
        display: grid;
        grid-row: span 7;
        grid-template-rows: subgrid;
        min-width: 0;
      }
      /* one column no wider than the card: the size choices never push the stage past its border */
      article {
        display: grid;
        grid-row: 1 / -1;
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: subgrid;
        gap: var(--af-space-4);
        padding: var(--af-space-5);
        border: var(--af-border);
        border-radius: var(--af-radius-md);
        background: var(--af-surface-raised);
      }
      .stage {
        display: grid;
        place-items: center;
        height: calc(2 * var(--af-thumb-lg) + var(--af-space-6));
        margin: calc(var(--af-space-5) * -1) calc(var(--af-space-5) * -1) 0;
        border-bottom: var(--af-border);
        border-radius: var(--af-radius-md) var(--af-radius-md) 0 0;
        background: var(--af-surface-sunken);
      }
      .turn {
        transform-origin: 50% 50%;
        transition:
          opacity var(--af-dur-base) var(--af-ease-std),
          filter var(--af-dur-base) var(--af-ease-std);
      }
      .offline .turn {
        opacity: var(--af-disabled-opacity);
      }
      /* model, state and battery each on a line of their own, so every card in a row reads alike */
      .head {
        display: grid;
        gap: var(--af-space-1);
        min-width: 0;
      }
      .model {
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      /* the state line wraps inside the card: a long Gen 1 line ("Zuletzt um 1:37 von der Cloud
         gemeldet") breaks before it reaches the edge and the battery sits on its own line below */
      .state {
        display: flex;
        flex: 1 1 auto;
        flex-wrap: wrap;
        align-items: center;
        min-width: 0;
        gap: var(--af-space-1) var(--af-space-2);
        color: var(--af-text-2);
        font: var(--af-type-meta);
        font-variant-numeric: tabular-nums;
      }
      .swatch {
        flex: none;
        width: var(--af-mark);
        height: var(--af-mark);
      }
      .text {
        flex: 0 1 auto;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .line {
        display: flex;
        flex: 0 1 auto;
        align-items: flex-start;
        gap: var(--af-space-2);
        min-width: 0;
      }
      /* the swatch stays on the first line of a wrapped state */
      .line .swatch {
        margin-top: calc((1lh - var(--af-mark)) / 2);
      }
      .battery {
        display: inline-flex;
        flex: 1 0 100%;
        align-items: center;
        gap: var(--af-space-1);
      }
      .battery.low {
        color: var(--af-danger-text);
      }
      .group {
        display: grid;
        gap: var(--af-space-2);
      }
      .label {
        color: var(--af-text);
        font: var(--af-type-ui-strong);
      }
      .helper {
        margin: calc(var(--af-space-1) * -1) 0 0;
        color: var(--af-text-2);
        font: var(--af-type-caption);
        text-wrap: pretty;
      }
      .hint {
        display: flex;
        gap: var(--af-space-2);
        margin: 0;
        color: var(--af-text-2);
        font: var(--af-type-caption);
      }
      .hint af-icon {
        flex: none;
        color: var(--af-text-3);
      }
      .foot {
        display: grid;
        gap: var(--af-space-4);
      }
      .save {
        min-height: var(--af-icon-sm);
        margin: calc(var(--af-space-2) * -1) 0 0;
        color: var(--af-text-3);
        font: var(--af-type-meta);
        transition: opacity var(--af-dur-base) var(--af-ease-std);
      }
      .save.saved {
        color: var(--af-success-text);
      }
      .save.error {
        color: var(--af-danger-text);
      }
      .save.idle {
        opacity: 0;
      }
    `,
  ];

  @property({ attribute: false }) entry!: FrameEntry;
  @property({ type: Boolean }) disabled = false;

  @state() private name = "";
  @state() private save: "idle" | "saving" | "saved" | "error" = "idle";
  @state() private saveError = "";
  @query(".turn") private turnEl?: HTMLElement;
  private readonly store = new StoreController(this);
  private nameTimer = 0;
  private savedTimer = 0;
  private lastMounting: number | null = null;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    // a name typed just before leaving the chapter still counts
    if (this.nameTimer) {
      window.clearTimeout(this.nameTimer);
      void this.saveName();
    }
    window.clearTimeout(this.savedTimer);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("entry") && !this.nameTimer && this.save !== "saving") this.name = this.entry.info.name;
  }

  protected override updated(): void {
    const mounting = this.entry.info.mounting;
    const before = this.lastMounting;
    this.lastMounting = mounting;
    if (before === null || before === mounting || !this.turnEl) return;
    // the preview turns the short way from how it hung to how it hangs now
    const deg = turnDegrees(before, mounting);
    void animate(this.turnEl, [{ transform: `rotate(${-deg}deg)` }, { transform: "rotate(0deg)" }], { duration: DUR.slow, easing: EASE.out, fill: "none" });
  }

  private async run(patch: { name?: string; mounting?: number; size_class?: SizeClass; frame_color?: FrameColor }): Promise<void> {
    this.save = "saving";
    window.clearTimeout(this.savedTimer);
    try {
      await this.store.value.actions.updateFrame(this.entry.info.device_id, patch);
      this.save = "saved";
      this.savedTimer = window.setTimeout(() => (this.save = "idle"), SAVED_SHOWN_MS);
    } catch (err) {
      this.save = "error";
      this.saveError = errorReason(err);
    }
  }

  private async saveName(): Promise<void> {
    this.nameTimer = 0;
    const name = this.name.trim();
    if (!name || name === this.entry.info.name) return;
    await this.run({ name });
  }

  private onName(value: string): void {
    this.name = value;
    window.clearTimeout(this.nameTimer);
    this.nameTimer = window.setTimeout(() => void this.saveName(), NAME_DELAY_MS);
  }

  private setMounting(orientation: "portrait" | "landscape", upsideDown: boolean): void {
    const mounting = mountingFor(orientation, upsideDown);
    if (mounting !== this.entry.info.mounting) void this.run({ mounting });
  }

  override render(): TemplateResult {
    const { info, status } = this.entry;
    // the same state line the wall and the frame cards show, so every chapter tells the same story
    const state = frameState({ entry: this.entry, nowMs: Date.now() });
    const offline = state.kind === "offline";
    const look = frameLook(info);
    const orientation = orientationOf(info.mounting);
    const upside = isUpsideDown(info.mounting);
    const model = info.generation === 1 ? t("ob.frames.gen1") : info.generation === 2 ? t("ob.frames.gen2") : info.model;
    const battery = showsBattery(this.entry) ? (status?.battery ?? null) : null;
    const imageState = offline ? "offline" : this.entry.current_url ? "idle" : "empty";
    const saveText = this.save === "saving" ? t("ob.saving") : this.save === "saved" ? t("ob.saved") : this.save === "error" ? t("ob.saveFailed", { reason: this.saveError }) : "";
    return html`<article class=${offline ? "offline" : ""} aria-label=${info.name}>
      <div class="stage">
        <div class="turn ${orientation}">
          <af-frame
            shadow
            orientation=${orientation}
            gen=${look.gen}
            size=${look.size}
            color=${look.color}
            .scale=${SETUP_SLOT_PX / homeLongest(this.store.value.state.frames)}
            src=${this.entry.current_url ?? ""}
            avg-color=${this.entry.avg_color ?? ""}
            alt=${this.entry.current_title ?? ""}
            .mat=${info.mat_percent}
            state=${imageState}
          ></af-frame>
        </div>
      </div>
      <div class="head">
        <span class="model">${model}</span>
        <span class="state" style="color:${state.color}"
          ><span class="line"><span class="swatch" aria-hidden="true" style="background:${state.swatch}"></span><span class="text">${state.text}</span></span
          >${
            battery !== null
              ? html`<span class="battery ${battery < 15 ? "low" : ""}" aria-label=${t("ob.frames.battery", { percent: formatPercent(battery) })}
                  ><af-icon name=${batteryIcon(battery)} size="16"></af-icon>${formatPercent(battery)}</span
                >`
              : nothing
          }</span
        >
      </div>
      <af-field
        label=${t("ob.frames.name")}
        helper=${t("ob.frames.nameHelper")}
        .value=${this.name}
        ?disabled=${this.disabled}
        ?error=${this.save === "error"}
        @af-input=${(e: CustomEvent<string>) => this.onName(e.detail)}
        @focusout=${() => !this.name.trim() && (this.name = info.name)}
      ></af-field>
      <div class="group">
        <span class="label">${t("ob.frames.hang")}</span>
        <af-segmented
          label=${t("ob.frames.hang")}
          .options=${[
            { id: "portrait", label: t("ob.frames.portrait") },
            { id: "landscape", label: t("ob.frames.landscape") },
          ]}
          value=${orientation}
          @af-change=${(e: CustomEvent<string>) => this.setMounting(e.detail as "portrait" | "landscape", upside)}
        ></af-segmented>
      </div>
      <af-switch label=${t("ob.frames.upsideDown")} ?checked=${upside} ?disabled=${this.disabled} @af-change=${(e: CustomEvent<boolean>) => this.setMounting(orientation, e.detail)}></af-switch>
      <div class="group">
        <span class="label">${t("frames.size")}</span>
        <af-segmented
          label=${t("frames.size")}
          .options=${SIZE_CLASSES[look.gen].map((z) => ({ id: z, label: sizeLabel(z) }))}
          value=${look.size}
          @af-change=${(e: CustomEvent<SizeClass>) => void this.run({ size_class: e.detail })}
        ></af-segmented>
        <p class="helper">${t("ob.frames.sizeHelper")}</p>
      </div>
      <div class="foot">
        <p class="save ${this.save}" role="status" aria-live="polite">${saveText}</p>
        ${offline ? html`<p class="hint"><af-icon name="offline" size="16"></af-icon><span>${t("ob.frames.offlineHint")}</span></p>` : nothing}
      </div>
    </article>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-ob-frame-setup": AfObFrameSetup;
  }
}
