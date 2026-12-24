import type { FrameEntry } from "../../api/contract";
import { css, html, nothing, type TemplateResult } from "lit";
import type { PropertyValues } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { errorReason, StoreController } from "../../data/store";
import { TickController } from "../../data/ticker";
import { t } from "../../i18n";
import { AfElement, baseStyles, emit, sectionStyles } from "../../styles/base";
import type { ConditionNames } from "../schedules/conditions-logic";
import "../../components/af-button";
import "../../components/af-help";
import "../../components/af-icon";
import "../../components/af-list-item";
import "../../components/af-notice";
import "../../components/af-skeleton";
import { effectiveRotation, originText, sectionSentence, showsFor, showsIcon, showsNotices, type ShowsNotice } from "./shows-logic";
import "./shows-strings";
import { loadNames, NO_NAMES, whenWords } from "./shows-when";
import { sideBySide, stateLines } from "./shows-wait";

/**
 * The slideshow section of the frame detail: what decides which picture the frame shows, in one
 * sentence, with where it comes from, how many pictures a day and when the next change is, and at most two
 * notices for what is in the way. Admins open the editor from the row, everybody can end a manual pause.
 * Fires `af-edit` (open the editor) and `af-navigate`.
 */
@customElement("af-frame-shows")
export class AfFrameShows extends AfElement {
  static override styles = [
    baseStyles,
    sectionStyles,
    css`
      :host {
        display: block;
      }
      /* the row sits on the page like the other sections, its text starts on the heading's edge */
      af-list-item {
        margin: 0 calc(-1 * var(--af-row-inset));
      }
      .sentence {
        display: block;
        max-width: var(--af-measure);
        font: var(--af-type-body);
        color: var(--af-text);
        white-space: normal;
        text-wrap: pretty;
        transition: opacity var(--af-dur-fast) var(--af-ease-std);
      }
      .lines {
        display: grid;
      }
      .lines span {
        display: block;
        font: var(--af-type-meta);
        color: var(--af-text-2);
      }
      .lines span + span {
        margin-top: var(--af-space-0);
      }
      af-icon.lead {
        color: var(--af-text-2);
      }
      af-notice + af-notice {
        margin-top: var(--af-space-2);
      }
      .skeleton {
        display: grid;
        gap: var(--af-space-2);
        max-width: var(--af-measure);
      }
      @media (prefers-reduced-motion: reduce) {
        .sentence {
          transition: none;
        }
      }
    `,
  ];

  @property({ attribute: "device-id" }) deviceId = "";
  @property({ attribute: "base-path" }) basePath = "";
  /** Pictures on the frame's own album, null while unknown or not loaded. */
  @property({ attribute: false }) frameAlbumCount: number | null = null;

  private readonly store = new StoreController(this);
  private readonly tick = new TickController(this);
  /** What the conditions of the slideshow are called; the object ids until Home Assistant has said. */
  @state() private names: ConditionNames = NO_NAMES;
  private namesFor = "";

  protected override willUpdate(_changed: PropertyValues<this>): void {
    const store = this.store.value;
    const shows = showsFor(this.deviceId, store.state);
    const conditions = (sideBySide(shows) ?? [effectiveRotation(shows)]).flatMap((r) => r?.conditions ?? []);
    const key = store.state.isAdmin ? JSON.stringify(conditions) : "";
    if (key === this.namesFor) return;
    this.namesFor = key;
    void loadNames(store, conditions)
      .then((names) => {
        if (this.namesFor === key) this.names = names;
      })
      .catch(() => undefined);
  }

  private edit(): void {
    emit(this, "af-edit");
  }

  private go(href: string): void {
    emit(this, "af-navigate", href);
  }

  private async resume(): Promise<void> {
    const store = this.store.value;
    try {
      const rotation = effectiveRotation(showsFor(this.deviceId, store.state));
      if (rotation) await store.actions.setRotationEnabled(rotation.id, true);
    } catch (err) {
      store.toast(t("frames.commandFailed", { reason: errorReason(err) }), { tone: "red" });
    }
  }

  private action(notice: ShowsNotice): TemplateResult | typeof nothing {
    switch (notice.action) {
      case "resume":
        return html`<af-button size="sm" variant="secondary" @click=${() => void this.resume()}>${t("shows.resume")}</af-button>`;
      case "change":
        return html`<af-button size="sm" variant="secondary" @click=${() => this.edit()}>${t("shows.edit")}</af-button>`;
      case "add":
        return html`<af-button size="sm" variant="secondary" @click=${() => this.go(`${this.basePath}/library`)}>${t("shows.state.addPictures")}</af-button>`;
      case "sleep":
        return html`<af-button size="sm" variant="secondary" @click=${() => this.go(`${this.basePath}/schedules`)}>${t("shows.state.neverAction")}</af-button>`;
      default:
        return nothing;
    }
  }

  override render(): TemplateResult {
    const store = this.store.value;
    const { state } = store;
    const entry = store.frame(this.deviceId);
    // No slideshow set up (static or none): the admin's button invites to set one up, else it changes the running one.
    const setup =
      state.status === "ready" &&
      (() => {
        const shows = showsFor(this.deviceId, state);
        return shows.kind !== "several" && effectiveRotation(shows)?.mode !== "rotate";
      })();
    const head = html`<div class="sec-head">
      <h2 class="section-heading">${t("shows.title")} <af-help topic="help.schedules" about=${t("shows.title")}></af-help></h2>
      ${state.isAdmin && state.status === "ready" ? html`<af-button class="more-link" variant="link" @click=${() => this.edit()}>${t(setup ? "shows.setup" : "shows.edit")}</af-button>` : nothing}
    </div>`;
    const ready = entry && state.status === "ready" ? this.renderShows(entry) : nothing;
    return html`<section class="sec">
      ${head}
      <af-skeleton-gate ?loading=${ready === nothing}>
        <div slot="skeleton" class="skeleton"><af-skeleton line></af-skeleton><af-skeleton line style="--af-skeleton-w: 60%"></af-skeleton></div>
        ${ready}
      </af-skeleton-gate>
    </section>`;
  }

  private renderShows(entry: FrameEntry): TemplateResult {
    const store = this.store.value;
    const { state } = store;
    const now = new Date(this.tick.now);
    const shows = showsFor(this.deviceId, state);
    const rotation = effectiveRotation(shows);
    const sentence = sectionSentence(shows, state.albums, entry, whenWords(state.timeZone, this.tick.now, this.names, state.rotationStatus[rotation?.id ?? ""]));
    const sleep = state.sleep.frames.find((f) => f.device_id === this.deviceId);
    const lines = stateLines({ shows, deviceId: this.deviceId, ctx: { store, now, names: this.names }, albums: state.albums, sleep, nextAt: entry.next_change?.at ?? null });
    // several slideshows side by side each have their line, which names them
    const origin = shows.kind === "several" ? "" : originText(shows);
    const notices = showsNotices({
      shows,
      albums: state.albums,
      entry,
      frameName: store.frameName(this.deviceId),
      sleep,
      budgetExhausted: store.budgetExhausted(),
      isAdmin: state.isAdmin,
      now,
      libraryTotal: store.library({})?.total ?? null,
      frameAlbumCount: this.frameAlbumCount,
      status: state.rotationStatus[rotation?.id ?? ""],
    });
    const icon = showsIcon(shows.kind === "several" ? null : rotation);
    const href = shows.kind === "several" && state.isAdmin ? `${this.basePath}/schedules` : "";
    const body = html`<af-icon class="lead" slot="leading" name=${icon} size="20" aria-hidden="true"></af-icon>
      <span class="sentence">${sentence}</span>
      <span slot="meta" class="lines">${lines.map((line) => html`<span>${line}</span>`)}${origin ? html`<span>${origin}</span>` : nothing}</span>
      ${state.isAdmin ? html`<af-icon slot="trailing" name="next" size="18" aria-hidden="true"></af-icon>` : nothing}`;
    const row = state.isAdmin ? html`<af-list-item href=${href} @click=${(e: MouseEvent) => this.rowClick(e, href)}>${body}</af-list-item>` : html`<af-list-item static>${body}</af-list-item>`;
    return html`${row} ${notices.map((n) => html`<af-notice tone=${n.tone} text=${n.text}>${this.action(n)}${n.help ? html`<af-help topic=${n.help}></af-help>` : nothing}</af-notice>`)}`;
  }

  private rowClick(e: MouseEvent, href: string): void {
    if (!href) {
      this.edit();
      return;
    }
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    this.go(href);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-frame-shows": AfFrameShows;
  }
}
