import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { FrameEntry, ImageEntry } from "../../api/contract";
import { SizeController } from "../../data/layout";
import { errorReason, StoreController } from "../../data/store";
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
import { fullReason, keeps, keepsNoMore } from "./kept";
import { leftPage } from "./selection-entries";
import { sendStyles } from "./lib-send-styles";
import "./note-strings";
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
  static override styles = [baseStyles, cropStyles, sendStyles];

  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) images: ImageEntry[] = [];
  @property({ attribute: false }) preselect: string[] = [];
  @property({ attribute: false }) defaultFit: "cover" | "contain" = "cover";
  @state() private picked: string[] = [];
  @state() private fit: "cover" | "contain" = "cover";
  @state() private temporary = false;
  /** The pictures stay on their frames: nothing else makes room with them. */
  @state() private keep = false;
  @state() private duration = "3600";
  @state() private busy = false;
  /** Pictures already queued by a send that failed part way; they leave the dialog. A new set per opening. */
  @state() private sent: ReadonlySet<string> = new Set();
  /** Pictures that left the library while the dialog was open (trashed or deleted elsewhere): the backend refuses them. */
  @state() private gone: ReadonlySet<string> = new Set();
  private readonly store = new StoreController(this);
  private readonly size = new SizeController(this);

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("open") && this.open) {
      const frames = this.sendable();
      this.picked = this.preselect.length ? this.preselect : frames.length === 1 ? [frames[0]!.info.device_id] : [];
      this.fit = this.defaultFit;
      this.temporary = false;
      this.keep = false;
      this.busy = false;
      this.sent = new Set();
      this.gone = new Set();
    }
    if (this.open) this.dropGone();
  }

  /**
   * Takes the pictures that left the library out of the dialog, each with the frame it was paired with. A frame that
   * was to get no picture loses its tick too: with one picture left it would now receive it.
   */
  private dropGone(): void {
    const { fates } = this.store.value.state;
    const before = this.pictures();
    const left = before
      .filter((i) => {
        const held = this.store.value.image(i.id);
        return leftPage(i.id, fates, held) || !!(held ?? i).trashed_at;
      })
      .map((i) => i.id);
    if (!left.length) return;
    if (before.length > 1) {
      const plan = planSend(
        before.map((i) => i.id),
        this.orderedTargets(),
      );
      // with fewer frames than pictures nothing was paired yet: every tick stays
      if (plan.ok) this.picked = plan.pairs.filter((p) => !left.includes(p.imageId)).map((p) => p.deviceId);
    }
    this.gone = new Set([...this.gone, ...left]);
  }

  /** The pictures still to send: what the dialog shows. */
  private pictures(): ImageEntry[] {
    return this.images.filter((i) => !this.sent.has(i.id) && !this.gone.has(i.id));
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

  private async submit(): Promise<boolean | void> {
    const images = this.pictures();
    const plan = planSend(
      images.map((i) => i.id),
      this.orderedTargets(),
    );
    if (!plan.ok || this.busy) return;
    const store = this.store.value;
    const temporarySeconds = this.temporary ? (this.duration === "midnight" ? secondsUntilMidnight(new Date()) : Number(this.duration)) : null;
    const fit = this.fit;
    const choice = this.keepChoice(plan.pairs);
    // the choice is named both ways: an open "keep" of an earlier send of the same picture ends with an empty box
    const keep = choice && !choice.already ? { keep: this.keep && !choice.reason } : {};
    // One picture goes to all its frames in one command. Several go one pair each: the command sends every picture to every target.
    const commands = images.length === 1 ? [{ image_ids: [images[0]!.id], targets: plan.pairs.map((p) => p.deviceId) }] : plan.pairs.map((p) => ({ image_ids: [p.imageId], targets: [p.deviceId] }));
    const opening = this.sent;
    let queued = 0;
    this.busy = true;
    try {
      for (const command of commands) {
        await store.actions.send({ ...command, fit, temporary_seconds: temporarySeconds, ...keep });
        queued += 1;
      }
      emit(this, "lib-sent", { count: plan.pairs.length });
    } catch (err) {
      this.busy = false;
      // what went out leaves the dialog with its frame, so a second press sends only the rest
      if (queued && this.sent === opening) {
        this.sent = new Set(
          plan.pairs
            .slice(0, queued)
            .map((p) => p.imageId)
            .concat([...opening]),
        );
        this.picked = plan.pairs.slice(queued).map((p) => p.deviceId);
      }
      store.toast((err as { code?: string }).code === "budget_exhausted" ? budgetExhaustedText() : t("lib.send.failed", { reason: errorReason(err) }), { tone: "red" });
      return false;
    }
  }

  /** What the box "keep" can do for these pairs; null hides it: not an administrator, or a frame that can keep nothing. */
  private keepChoice(pairs: readonly { imageId: string; deviceId: string }[]): { already: boolean; reason: string } | null {
    const all = pairs.map((p) => ({ ...p, frame: this.store.value.frame(p.deviceId) }));
    if (!all.length || !this.store.value.state.isAdmin || all.some((p) => !p.frame?.kept?.most)) return null;
    const open = all.filter((p) => !keeps(p.frame!, p.imageId));
    const full = open.find((p) => keepsNoMore(p.frame!));
    return { already: !open.length, reason: full ? fullReason(full.frame!) : "" };
  }

  private renderKeep(pairs: readonly { imageId: string; deviceId: string }[]): TemplateResult | typeof nothing {
    const choice = this.keepChoice(pairs);
    if (!choice) return nothing;
    const note = choice.already ? t("lib.send.keepAlready") : choice.reason || t("lib.send.keepNote");
    return html`<div class="block">
      <af-checkbox
        class="keep"
        label=${t("lib.send.keep", { n: pairs.length })}
        description=${note}
        ?checked=${choice.already || (this.keep && !choice.reason)}
        ?disabled=${choice.already || !!choice.reason}
        @af-change=${(e: CustomEvent<boolean>) => (this.keep = e.detail)}
      ></af-checkbox>
    </div>`;
  }

  private toggle(id: string, on: boolean): void {
    this.picked = on ? [...this.picked.filter((x) => x !== id), id] : this.picked.filter((x) => x !== id);
  }

  /**
   * The row's line: how this picture shows on the frame with the current fit (Einpassen always shows it whole), then
   * the frame's own notes: offline, when it wakes, that the send replaces the running job.
   */
  private rowMeta(f: FrameEntry, image: ImageEntry | undefined): string {
    // ticked, but the pictures run out before this frame: it gets none, so nothing else is true of it
    if (!image && this.pictures().length > 1 && this.picked.includes(f.info.device_id) && this.pictures().length <= this.orderedTargets().length) return t("lib.send.noPicture");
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
    const image = this.pictures().length === 1 ? this.pictures()[0] : pairs.get(id);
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
    const images = this.pictures();
    if (images.length > 1) {
      const title = (i: ImageEntry | undefined): string => i?.title?.trim() || t("common.untitled");
      return plan.ok
        ? html`<ul class="pairs" aria-label=${t("lib.send.pairs")}>
            ${plan.pairs.map((p) => {
              const image = images.find((i) => i.id === p.imageId);
              return html`<li>
                ${image ? cropBox(image, 1) : nothing}<span><b>${title(image)}</b> ${t("lib.send.pairTo", { frame: this.store.value.frameName(p.deviceId) })}</span>
              </li>`;
            })}
          </ul>`
        : html`<div class="thumbs">${images.map((i) => cropBox(i, 1, { label: title(i) }))}</div>`;
    }
    const image = images[0];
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
    const images = this.pictures();
    const count = images.length;
    const targets = this.orderedTargets();
    const plan = planSend(
      images.map((i) => i.id),
      targets,
    );
    const chosen = frames.filter((f) => targets.includes(f.info.device_id));
    const first = images[0];
    const sub = count === 1 ? first?.title?.trim() || t("count.images", { n: 1 }) : count ? t("count.images", { n: count }) : "";
    const gone = this.gone.size ? html`<af-notice class="gone" tone="warning" text=${t("lib.send.gone", { n: this.gone.size })}></af-notice>` : nothing;
    // every picture left: nothing is left to choose or to send
    const nothingLeft = !count && this.gone.size > 0;
    const schedule = html`<af-button class="link" variant="link" @click=${() => emit(this, "lib-schedule")}>${t("lib.send.schedule")}</af-button>`;
    // More pictures than frames can never pair: say so from the start instead of asking to pick frames.
    // Only the picked frames count, so the note stays quiet until a frame is chosen.
    // the frames that get a picture: with fewer pictures than ticked frames, the button names only these
    const receiving = plan.pairs.length ? chosen.filter((f) => plan.pairs.some((p) => p.deviceId === f.info.device_id)) : chosen;
    const assumed = receiving.filter((f) => !f.info.size_class_set).length;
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
      const image = images.find((i) => i.id === p.imageId);
      if (image) pairs.set(p.deviceId, image);
    }
    const label = sendLabel(
      receiving.map((f) => plainName(f)),
      false,
    );
    const busyLabel = sendLabel(
      receiving.map((f) => plainName(f)),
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
        <p class="hint fit-note">${t(this.fit === "cover" ? "lib.send.fitCover" : "lib.send.fitContain", { n: count })}</p>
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
        nothingLeft
          ? gone
          : frames.length === 0
            ? html`${gone}
                <p class="empty">${t("lib.send.noFrames")}</p>`
            : html`${gone}${allOffline ? this.renderAllOffline(frames) : nothing}
                <div class="cols ${narrow ? "narrow" : ""}">
                  ${picture}
                  <div class="col">${list}${this.renderKeep(plan.pairs)}${temporary}</div>
                </div>`
      }
      ${helper && !nothingLeft ? html`<div slot="footer" class="grow ${narrow ? "alone" : ""}">${helper}</div>` : nothing}
      <af-button slot="footer" variant="quiet" @click=${() => emit(this, "lib-close")}>${t(nothingLeft ? "action.close" : "action.cancel")}</af-button>
      ${
        nothingLeft
          ? nothing
          : html`<span slot="footer" class="send ${narrow ? "narrow" : ""}">
              <af-button class="submit" variant="primary" ?loading=${this.busy} loading-label=${busyLabel} ?disabled=${!plan.ok} disabled-reason=${plan.ok ? "" : reason} .action=${() => this.submit()}
                >${label}</af-button
              >
            </span>`
      }
    </af-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "lib-send": LibSend;
  }
}
