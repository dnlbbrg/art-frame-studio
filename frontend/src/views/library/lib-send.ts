import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { FrameEntry, ImageEntry } from "../../api/contract";
import { SizeController } from "../../data/layout";
import { StoreController } from "../../data/store";
import { allOfflineSince } from "../../data/frame-state";
import { currentLanguage, budgetExhaustedText, formatClock, formatSince, t } from "../../i18n";
import { AfElement, baseStyles, emit } from "../../styles/base";
import "../../components/af-button";
import "../../components/af-notice";
import "../../components/af-help";
import "../../components/af-checkbox";
import "../frames/strings";
import { houseOf, plainName } from "../../data/house";
import "../../components/af-segmented";
import "../../components/af-list-item";
import "../../components/af-sheet";
import { cropBox, cropStyles } from "./lib-crop";
import { fitWord, innerAspect, isTransferring, orientationOfMounting, planSend, secondsUntilMidnight, sendLabel, sendableFrames, trueAspect } from "./logic";

const DURATIONS = [
  { id: "900", label: "lib.send.d15" },
  { id: "3600", label: "lib.send.d60" },
  { id: "10800", label: "lib.send.d180" },
  { id: "midnight", label: "lib.send.dMidnight" },
] as const;

/**
 * "Senden": one surface with no popover. The left column shows the picture as it will land and how it is shown
 * (Füllen or Einpassen), the right column lists every frame as a checkbox row with a small preview of this picture
 * on it, then the temporary show. Several pictures list their pairings instead of one preview. Closes at once on
 * submit; the dock shows the tickets.
 */
@customElement("lib-send")
export class LibSend extends AfElement {
  static override styles = [
    baseStyles,
    cropStyles,
    css`
      :host {
        display: contents;
      }
      /* wide: the picture on the left (about 40 %), the frames on the right; both start on one line */
      .cols {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
        gap: var(--af-space-6);
        align-items: start;
        padding: var(--af-space-4) var(--af-sheet-inset) var(--af-space-6);
      }
      .cols.narrow {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--af-space-6);
      }
      .col {
        display: grid;
        gap: var(--af-space-6);
        align-content: start;
        min-width: 0;
      }
      .block {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--af-space-2);
        align-content: start;
      }
      .label {
        font: var(--af-type-ui-strong);
      }
      /* the preview is as high as its share of the dialog allows and never wider than its column */
      .stage {
        --_h: calc(var(--af-thumb-lg) * 3);
        display: grid;
        justify-items: start;
        gap: var(--af-space-2);
      }
      .stage.narrow {
        --_h: calc(100dvh / 3);
      }
      .stage .crop {
        width: min(100%, calc(var(--_h) * var(--_ar)));
      }
      .caption,
      .hint {
        margin: 0;
        color: var(--af-text-2);
        font: var(--af-type-meta);
        text-wrap: pretty;
      }
      .thumbs {
        display: flex;
        flex-wrap: wrap;
        gap: var(--af-space-2);
      }
      .thumbs .crop {
        width: var(--af-thumb-md);
      }
      .pairs {
        display: grid;
        gap: var(--af-space-2);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .pairs li {
        display: flex;
        align-items: center;
        gap: var(--af-space-3);
        min-width: 0;
      }
      .pairs .crop {
        flex: none;
        width: var(--af-thumb-sm);
      }
      .pairs span {
        min-width: 0;
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      .pairs b {
        color: var(--af-text);
        font: var(--af-type-ui);
      }
      .room {
        margin: var(--af-space-3) 0 var(--af-space-1);
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      .room:first-child {
        margin-top: 0;
      }
      /* the rows hang by their own inset, so the checkbox, the labels and the notes share the column's left edge */
      .list {
        margin-inline: calc(-1 * var(--af-row-inset));
      }
      .room {
        margin-inline-start: var(--af-row-inset);
      }
      af-list-item {
        display: block;
      }
      /* every preview tile shares one height and sits centred in a lead box as wide as the widest, so every frame
         name starts at one x whether the frame hangs portrait or landscape */
      .lead {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        inline-size: var(--af-thumb-md);
        block-size: var(--af-space-10);
      }
      .lead .crop {
        block-size: 100%;
      }
      .assumed {
        margin: var(--af-space-3) 0 0;
        font: var(--af-type-meta);
        color: var(--af-text-2);
        text-wrap: pretty;
      }
      /* the wrapper takes the sheet footer's row; the button fills it like the cancel beside or above it */
      .send {
        display: inline-flex;
      }
      .send af-button {
        flex: 1;
      }
      /* on a phone the two actions are equal halves, like every sheet footer */
      .send.narrow {
        flex: 1 1 calc((100% - var(--af-space-3)) / 2);
        min-width: fit-content;
      }
      af-notice.offline {
        margin: var(--af-space-2) var(--af-sheet-inset) 0;
      }
      .empty {
        margin: 0;
        padding: var(--af-space-6) var(--af-sheet-inset);
        color: var(--af-text-2);
      }
      .reveal {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--af-space-2);
        animation: reveal var(--af-dur-base) var(--af-ease-out) both;
      }
      @keyframes reveal {
        from {
          opacity: 0;
          transform: translateY(calc(-1 * var(--af-space-1)));
        }
      }
      .problem {
        color: var(--af-danger-text);
        font: var(--af-type-meta);
      }
      .grow {
        flex: 1;
        min-width: 0;
      }
      /* narrow: the helper takes its own line above the buttons */
      .grow.alone {
        flex-basis: 100%;
      }
      @media (prefers-reduced-motion: reduce) {
        .reveal {
          animation: none;
        }
      }
    `,
  ];

  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) images: ImageEntry[] = [];
  @property({ attribute: false }) preselect: string[] = [];
  @property({ attribute: false }) defaultFit: "cover" | "contain" = "cover";
  @state() private picked: string[] = [];
  @state() private fit: "cover" | "contain" = "cover";
  @state() private temporary = false;
  @state() private duration = "3600";
  @state() private busy = false;
  private readonly store = new StoreController(this);
  private readonly size = new SizeController(this);

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("open") && this.open) {
      const frames = this.sendable();
      this.picked = this.preselect.length ? this.preselect : frames.length === 1 ? [frames[0]!.info.device_id] : [];
      this.fit = this.defaultFit;
      this.temporary = false;
      this.busy = false;
    }
  }

  /** Frames that can take an upload; frames without that capability are not offered. */
  private sendable(): FrameEntry[] {
    return sendableFrames(this.store.value.state.frames);
  }

  /** A picture is on its way to this frame right now, so sending replaces it. */
  private transferring(f: FrameEntry): boolean {
    const active = this.store.value.activeDelivery(f.info.device_id);
    return f.status?.online !== false && !!active && isTransferring(active.phase);
  }

  /** Sendable frames in the house's one order (rooms from Home Assistant, then loose frames), with the room each one hangs in. */
  private groups(): { room: string; frames: FrameEntry[] }[] {
    const frames = this.sendable();
    const house = houseOf(frames, this.store.value.state.home, currentLanguage());
    if (!house.hasRooms) return [{ room: "", frames: house.flat }];
    return house.sections.flatMap((section) => (section.kind === "noroom" ? [{ room: "", frames: section.frames }] : section.rooms.map((r) => ({ room: r.area.name, frames: r.frames }))));
  }

  /** Sendable frames in the house's one order. */
  private ordered(): FrameEntry[] {
    return this.groups().flatMap((g) => g.frames);
  }

  /** Targets in list order (the order that pairs several pictures with frames). */
  private orderedTargets(): string[] {
    const order = this.ordered().map((f) => f.info.device_id);
    return order.filter((id) => this.picked.includes(id));
  }

  private async submit(): Promise<void> {
    const plan = planSend(
      this.images.map((i) => i.id),
      this.orderedTargets(),
    );
    if (!plan.ok || this.busy) return;
    const store = this.store.value;
    const temporarySeconds = this.temporary ? (this.duration === "midnight" ? secondsUntilMidnight(new Date()) : Number(this.duration)) : null;
    const targets = this.images.length === 1 ? this.orderedTargets() : plan.pairs.map((p) => p.deviceId);
    this.busy = true;
    try {
      await store.actions.send({ image_ids: this.images.map((i) => i.id), targets, fit: this.fit, temporary_seconds: temporarySeconds });
      emit(this, "lib-sent", { count: plan.pairs.length });
    } catch (err) {
      this.busy = false;
      const code = (err as { code?: string }).code;
      store.toast(code === "budget_exhausted" ? budgetExhaustedText() : t("lib.send.failed", { reason: err instanceof Error ? err.message : String(err) }), { tone: "red" });
    }
  }

  private toggle(id: string, on: boolean): void {
    this.picked = on ? [...this.picked.filter((x) => x !== id), id] : this.picked.filter((x) => x !== id);
  }

  /**
   * The row's line: how this picture shows on the frame with the current fit (Einpassen always shows it whole), then
   * the frame's own notes: offline, when it wakes, that the send replaces the running job.
   */
  private rowMeta(f: FrameEntry, image: ImageEntry | undefined): string {
    const offline = f.status?.online === false;
    const fit = image ? (this.fit === "contain" ? t("lib.fit.whole") : fitWord(trueAspect(image), orientationOfMounting(f.info.mounting))) : "";
    const wake = this.wakeAt(f);
    const note = offline ? t("lib.send.offlineNote") : this.transferring(f) ? t("lib.send.replacesRow") : "";
    return [fit, wake ? t("lib.send.asleepNote", { t: wake }) : "", note].filter(Boolean).join(" · ");
  }

  private renderRow(f: FrameEntry, pairs: ReadonlyMap<string, ImageEntry>): TemplateResult {
    const id = f.info.device_id;
    const orientation = orientationOfMounting(f.info.mounting);
    // One picture: its crop on every frame. Several: the picture paired with this frame, once it is chosen.
    const image = this.images.length === 1 ? this.images[0] : pairs.get(id);
    const meta = this.rowMeta(f, image);
    return html`<af-list-item checkable ?checked=${this.picked.includes(id)} data-id=${id} @af-toggle=${(e: CustomEvent<{ checked: boolean }>) => this.toggle(id, e.detail.checked)}>
      <span slot="leading" class="lead">${image ? cropBox(image, innerAspect(orientation, f.info.mat_percent), { fit: this.fit }) : nothing}</span>
      ${plainName(f)} ${meta ? html`<span slot="meta">${meta}</span>` : nothing}
    </af-list-item>`;
  }

  /** Every frame that can take an upload is offline: the statement sits above the rows. Sending to one stays possible, the job waits. */
  private renderAllOffline(frames: FrameEntry[]): TemplateResult {
    return html`<af-notice class="offline" tone="warning" text=${t("lib.send.noFrames")} detail=${t("lib.send.noFramesText", { n: frames.length, time: formatSince(allOfflineSince(frames)) })}>
      <af-button variant="quiet" icon="rotate" @click=${() => void this.store.value.bootstrap()}>${t("lib.send.noFramesAction")}</af-button>
    </af-notice>`;
  }

  /**
   * The local wake time of an asleep frame ("7:00"), or "" when it is awake or sleeps with no end (an open hold has no time to name).
   */
  private wakeAt(f: FrameEntry): string {
    const s = this.store.value.state.sleep.frames.find((x) => x.device_id === f.info.device_id);
    return s?.asleep && s.until ? formatClock(s.until) : "";
  }

  /** The picture: one chosen frame shows it cropped the way that frame will, anything else the whole picture. Several pictures list their pairings. */
  private renderPicture(chosen: FrameEntry[], plan: ReturnType<typeof planSend>, narrow: boolean): TemplateResult {
    const count = this.images.length;
    if (count > 1) {
      const title = (i: ImageEntry | undefined): string => i?.title?.trim() || t("common.untitled");
      return plan.ok
        ? html`<ul class="pairs" aria-label=${t("lib.send.pairs")}>
            ${plan.pairs.map((p) => {
              const image = this.images.find((i) => i.id === p.imageId);
              return html`<li>
                ${image ? cropBox(image, 1) : nothing}<span><b>${title(image)}</b> ${t("lib.send.pairTo", { frame: this.store.value.frameName(p.deviceId) })}</span>
              </li>`;
            })}
          </ul>`
        : html`<div class="thumbs">${this.images.map((i) => cropBox(i, 1, { label: title(i) }))}</div>`;
    }
    const image = this.images[0];
    if (!image) return html`${nothing}`;
    const only = chosen.length === 1 ? chosen[0] : undefined;
    const aspect = only ? innerAspect(orientationOfMounting(only.info.mounting), only.info.mat_percent) : trueAspect(image);
    return html`<div class="stage ${narrow ? "narrow" : ""}" style="--_ar:${aspect}">
      ${cropBox(image, aspect, { fit: this.fit, label: image.title?.trim() || t("lib.send.title") })}
      ${only ? html`<p class="caption">${t("lib.send.landsOn", { frame: plainName(only) })}</p>` : nothing}
    </div>`;
  }

  override render(): TemplateResult {
    const narrow = this.size.value === "narrow";
    const groups = this.groups();
    const frames = groups.flatMap((g) => g.frames);
    const count = this.images.length;
    const targets = this.orderedTargets();
    const plan = planSend(
      this.images.map((i) => i.id),
      targets,
    );
    const chosen = frames.filter((f) => targets.includes(f.info.device_id));
    const first = this.images[0];
    const sub = count === 1 ? first?.title?.trim() || t("count.images", { n: 1 }) : t("count.images", { n: count });
    const schedule = html`<af-button class="link" variant="link" @click=${() => emit(this, "lib-schedule")}>${t("lib.send.schedule")}</af-button>`;
    // More pictures than frames can never pair: say so from the start instead of asking to pick frames.
    // Only the picked frames count, so the note stays quiet until a frame is chosen.
    const assumed = chosen.filter((f) => !f.info.size_class_set).length;
    const tooMany = frames.length > 0 && count > frames.length;
    const allOffline = frames.length > 0 && frames.every((f) => f.status?.online === false);
    const reason = tooMany
      ? t("lib.send.tooManyFrames", { images: count, n: frames.length })
      : plan.reason === "too-many-images"
        ? t("lib.send.tooMany", { images: count, frames: targets.length })
        : plan.reason === "no-targets" && frames.length
          ? t("lib.send.pickHint")
          : "";
    const helper = tooMany || plan.reason === "too-many-images" ? html`<span class="problem">${reason}</span> ${schedule}` : reason ? html`<span class="hint">${reason}</span>` : null;
    const pairs = new Map<string, ImageEntry>();
    for (const p of plan.pairs) {
      const image = this.images.find((i) => i.id === p.imageId);
      if (image) pairs.set(p.deviceId, image);
    }
    const label = sendLabel(
      chosen.map((f) => plainName(f)),
      false,
    );
    const busyLabel = sendLabel(
      chosen.map((f) => plainName(f)),
      true,
    );
    const picture = html`<div class="col">
      ${this.renderPicture(chosen, plan, narrow)}
      <div class="block">
        <div class="label" id="fit-label">${t("lib.send.fit")}</div>
        <af-segmented
          label=${t("lib.send.fit")}
          .options=${[
            { id: "cover", label: t("term.fit.cover") },
            { id: "contain", label: t("term.fit.contain") },
          ]}
          value=${this.fit}
          @af-change=${(e: CustomEvent<string>) => (this.fit = e.detail as "cover" | "contain")}
        ></af-segmented>
        <p class="hint fit-note">${t(this.fit === "cover" ? "lib.send.fitCover" : "lib.send.fitContain")}</p>
      </div>
    </div>`;
    const list = html`<div class="block">
      <div class="label">${t("lib.send.frames")}</div>
      <div class="list" role="group" aria-label=${t("lib.send.frames")}>
        ${groups.map((g) => html`${g.room ? html`<div class="room">${g.room}</div>` : nothing}${g.frames.map((f) => this.renderRow(f, pairs))}`)}
      </div>
      ${assumed ? html`<p class="assumed">${t(this.store.value.state.isAdmin ? "frames.assumed" : "frames.assumedViewer", { n: assumed })}</p>` : nothing}
    </div>`;
    const temporary = html`<div class="block">
      <af-checkbox description=${t("lib.send.temporaryNote")} ?checked=${this.temporary} @af-change=${(e: CustomEvent<boolean>) => (this.temporary = e.detail)}>${t("term.temporary")}</af-checkbox>
      ${
        this.temporary
          ? html`<div class="reveal">
              <af-segmented
                label=${t("term.temporary")}
                .options=${DURATIONS.map((d) => ({ id: d.id, label: t(d.label) }))}
                value=${this.duration}
                @af-change=${(e: CustomEvent<string>) => (this.duration = e.detail)}
              ></af-segmented>
            </div>`
          : nothing
      }
    </div>`;
    return html`<af-dialog size="lg" detent=${allOffline || frames.length === 0 ? "fit" : ""} ?open=${this.open} heading=${t("lib.send.title")} sub=${sub} @af-close=${() => emit(this, "lib-close")}>
      <af-help slot="header-actions" topic="help.send" about=${t("lib.send.title")}></af-help>
      ${
        frames.length === 0
          ? html`<p class="empty">${t("lib.send.noFrames")}</p>`
          : html`${allOffline ? this.renderAllOffline(frames) : nothing}
              <div class="cols ${narrow ? "narrow" : ""}">
                ${picture}
                <div class="col">${list}${temporary}</div>
              </div>`
      }
      ${helper ? html`<div slot="footer" class="grow ${narrow ? "alone" : ""}">${helper}</div>` : nothing}
      <af-button slot="footer" variant="quiet" @click=${() => emit(this, "lib-close")}>${t("action.cancel")}</af-button>
      <span slot="footer" class="send ${narrow ? "narrow" : ""}">
        <af-button class="submit" variant="primary" ?loading=${this.busy} loading-label=${busyLabel} ?disabled=${!plan.ok} disabled-reason=${plan.ok ? "" : reason} @click=${() => void this.submit()}
          >${label}</af-button
        >
      </span>
    </af-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "lib-send": LibSend;
  }
}
