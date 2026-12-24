import { css, html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../../define";
import { arrivalFor, orientationFor } from "../../data/delivery";
import { frameState, offlineSince } from "../../data/frame-state";
import { SizeController } from "../../data/layout";
import { StoreController, errorReason } from "../../data/store";
import { TickController } from "../../data/ticker";
import { formatPercent, formatSince, t } from "../../i18n";
import { withFrom } from "../../return-path";
import { AfElement, baseStyles, emit } from "../../styles/base";
import { batteryIcon } from "../../components/af-icon";
import "../../components/af-button";
import { frameLook, geometryOf, homeLongest } from "../../data/frame-specs";
import "../../components/af-frame";
import "../../components/af-frame-label";
import "../../components/af-icon";
import "../../components/af-icon-button";
import "../../components/af-menu";
import "../../components/af-notice";
import "../../components/af-spinner";
import "../../components/af-thumb";
import "../../components/af-ticket";
import "./strings";
import { restsUntil, type Rest } from "./model";
import { showsPhrase } from "../frames/shows-logic";
import { clockOrWhen } from "../schedules/describe";
import { holdDate } from "../schedules/sleep-logic";

/**
 * The wall line for a rest, in the schedules page's words: the open hold and a hold that ends at a time or on a date
 * (not away) read as that page names them, the away hold as "Abwesend bis {date}".
 */
export function restWords(rest: Rest): string {
  if (rest.hold === "open") return t("sched.sleep.tlHoldOpen");
  if (rest.hold === "date" && rest.away) return t("sched.sleep.awayTitle", { date: holdDate(rest.on!) });
  if (rest.hold === "time" && rest.until) return t("wall.restsUntil", { time: rest.until });
  if (rest.hold) return t("sched.sleep.holdTitle");
  return rest.until ? t("wall.restsUntil", { time: rest.until }) : t("wall.restsAllDay");
}

/**
 * The next change: "Als Nächstes 15:00" beside the slideshow's name. The name is optional, without one the time is the
 * row's value like in every other row.
 */
function nextRow(time: string, title: string | null): TemplateResult {
  const label = t("frame.next", { time: title ? time : "", title: "" }).trim();
  return html`<div class="row">
    <dt>${label}</dt>
    <dd class=${title ? "picture-title" : ""}>${title || time}</dd>
  </div>`;
}

/**
 * Quick actions for one frame (the side sheet on the wall, the bottom sheet on narrow). Reading
 * order: the frame, what it shows, what is pending, then actions. Anything the model cannot do is
 * not drawn.
 */
@customElement("af-wall-frame-detail")
export class AfWallFrameDetail extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .detail {
        display: flex;
        flex-direction: column;
        gap: var(--af-space-4);
      }
      .board {
        display: grid;
        place-items: center;
        padding: var(--af-space-6) var(--af-space-4);
        background: var(--af-surface-sunken);
        border-radius: var(--af-radius-md);
      }
      :host([narrow]) .board {
        padding: var(--af-space-4);
      }
      af-frame {
        /* the home's longest frame is two thumb-lg long; --_r is this frame's share of it */
        --af-frame-w: calc(var(--af-thumb-lg) * 2 * var(--_r, 1));
      }
      :host([narrow]) af-frame {
        --af-frame-w: calc(var(--af-thumb-lg) * 2 * var(--_r, 1) * 0.65);
      }
      .state {
        min-width: 0;
      }
      .rows {
        display: flex;
        flex-direction: column;
        margin: 0;
      }
      .row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--af-space-4);
        padding: var(--af-space-2) 0;
        border-top: var(--af-border);
        font: var(--af-type-ui);
      }
      .row dt {
        flex: none;
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      .row dd {
        margin: 0;
        min-width: 0;
        overflow: hidden;
        text-align: right;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      /* a flex box on the figure's baseline: the icon has none of its own, so it is centred and takes no part in it */
      .battery {
        display: flex;
        align-items: baseline;
        justify-content: flex-end;
        gap: var(--af-space-1);
      }
      .battery af-icon {
        align-self: center;
      }
      .battery.low {
        color: var(--af-danger-text);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--af-space-2);
      }
      .actions .grow {
        flex: 1;
      }
      .rest {
        display: inline-flex;
        align-items: center;
        gap: var(--af-space-1);
        font: var(--af-type-ui);
      }
      .nav {
        display: inline-flex;
        gap: var(--af-space-1);
      }
    `,
  ];

  @property({ attribute: "device-id" }) deviceId = "";
  @property({ attribute: "base-path" }) basePath = "";
  /** The wall's address: the frame page goes back to it. */
  @property() from = "";
  @property({ type: Boolean, reflect: true }) narrow = false;
  /** Set where "Bild wählen" is the way to change the image (no tray next to the sheet). */
  @property({ type: Boolean, attribute: "can-pick" }) canPick = false;
  /** Set where the frame hangs on the wall shown: an admin can take it off from here. */
  @property({ type: Boolean, attribute: "can-remove" }) canRemove = false;

  private readonly store = new StoreController(this);
  private readonly tick = new TickController(this);
  private readonly size = new SizeController(this);

  private async command(command: "next" | "previous" | "restore" | "recheck"): Promise<void> {
    try {
      await this.store.value.actions.frameCommand(this.deviceId, command);
    } catch (err) {
      this.store.value.toast(t("wall.commandFailed", { reason: errorReason(err) }), { tone: "red" });
    }
  }

  override render(): TemplateResult | typeof nothing {
    const store = this.store.value;
    const entry = store.frame(this.deviceId);
    if (!entry) return nothing;
    const info = entry.info;
    const page = withFrom(`${this.basePath}/frames/${encodeURIComponent(info.device_id)}`, this.from);
    const now = this.tick.now;
    const delivery = store.activeDelivery(info.device_id);
    const state = frameState({ entry, delivery, externalAt: store.state.externalChange[info.device_id], nowMs: now });
    const online = entry.status?.online;
    const imageState = !entry.status ? "loading" : online === false ? "offline" : entry.current_url ? "idle" : "empty";
    const orientation = orientationFor(info.mounting);
    const battery = entry.status?.battery;
    const shows = showsPhrase(info.device_id, this.store.value.state);
    const showBattery = info.capabilities.battery !== "unsupported" && battery !== null && battery !== undefined;
    const canStep = info.capabilities.next_previous === "supported";
    const stale = state.kind === "stale";
    // one scale for every frame: the share of the home's longest frame
    const share = geometryOf(frameLook(info)).w / homeLongest(this.store.value.state.frames);
    const resting = restsUntil(info.device_id, this.store.value.state.places, this.store.value.state.sleep.plans, this.tick.now, this.store.value.state.sleep.holds);
    return html`<div class="detail">
      <div class="board">
        <af-frame
          style=${`--_r:${share}`}
          shadow
          orientation=${orientation}
          gen=${frameLook(info).gen}
          size=${frameLook(info).size}
          color=${frameLook(info).color}
          src=${entry.current_url ?? ""}
          avg-color=${entry.avg_color ?? ""}
          alt=${entry.current_title ?? ""}
          .mat=${info.mat_percent}
          state=${imageState}
          .arrival=${arrivalFor(store.lastDelivery(info.device_id), entry.confirm_stats, now)}
        ></af-frame>
      </div>
      <af-frame-label class="state" device-id=${info.device_id}></af-frame-label>
      ${delivery ? html`<af-ticket narrow static no-status .delivery=${delivery}></af-ticket>` : nothing}
      ${online === false && entry.status ? html`<af-notice tone="danger" text=${t("wall.offlineNote", { frame: info.name, time: formatSince(offlineSince(entry.status)) })}></af-notice>` : nothing}
      <dl class="rows">
        ${
          entry.current_url
            ? html`<div class="row">
                <dt>${t("wall.showingNow")}</dt>
                <dd class=${entry.current_title ? "picture-title" : ""}>${entry.current_title ?? t("common.untitled")}</dd>
              </div>`
            : nothing
        }
        ${
          resting
            ? html`<div class="row">
                <dt>
                  <span class="rest"><af-icon name="moon" size="16"></af-icon>${restWords(resting)}</span>
                </dt>
                <dd></dd>
              </div>`
            : entry.next_change
              ? nextRow(clockOrWhen(new Date(entry.next_change.at), new Date(now)), entry.next_change.title)
              : nothing
        }
        ${
          shows
            ? html`<div class="row">
                <dt>${t("shows.title")}</dt>
                <dd>${shows}</dd>
              </div>`
            : nothing
        }
        ${
          showBattery
            ? html`<div class="row">
                <dt>${t("wall.battery")}</dt>
                <dd>
                  <span class="battery ${battery < 15 ? "low" : ""}"><af-icon name=${batteryIcon(battery)} size="16"></af-icon>${formatPercent(battery)}</span>
                </dd>
              </div>`
            : nothing
        }
      </dl>
      <div class="actions">
        ${
          this.canPick
            ? html`<af-button class="grow" variant="primary" icon="library" @click=${() => emit(this, "wall-pick", { deviceId: info.device_id })}>${t("frame.pickImage")}</af-button>`
            : nothing
        }
        ${entry.temporary ? html`<af-button icon="restore" @click=${() => void this.command("restore")}>${t("wall.restore")}</af-button>` : nothing}
        ${stale ? html`<af-button @click=${() => void this.command("recheck")}>${t("wall.recheck")}</af-button>` : nothing}
        ${
          canStep
            ? html`<span class="nav">
                <af-icon-button icon="previous" label=${t("wall.prevImage")} @click=${() => void this.command("previous")}></af-icon-button>
                <af-icon-button icon="next" label=${t("wall.nextImage")} @click=${() => void this.command("next")}></af-icon-button>
              </span>`
            : nothing
        }
        <af-button
          variant="quiet"
          href=${page}
          @click=${(e: MouseEvent) => {
            e.preventDefault();
            emit(this, "af-navigate", page);
          }}
          >${t("wall.openFrame")}</af-button
        >
      </div>
      ${
        this.canRemove && store.state.isAdmin
          ? html`<div class="remove">
              <af-button variant="destructive-quiet" size="sm" icon="trash" @click=${() => emit(this, "wall-action", { action: "remove", id: info.device_id })}>${t("wall.removeFromPlace")}</af-button>
            </div>`
          : nothing
      }
    </div>`;
  }
}

export { AfWallBackgrounds } from "./wall-backgrounds";

declare global {
  interface HTMLElementTagNameMap {
    "af-wall-frame-detail": AfWallFrameDetail;
  }
}
