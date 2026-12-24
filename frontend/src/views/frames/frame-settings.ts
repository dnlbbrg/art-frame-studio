import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { customElement } from "../../define";
import type { ConditionCandidate } from "../../api/contract";
import { errorReason, StoreController } from "../../data/store";
import { formatPercent, t } from "../../i18n";
import { orientationFor } from "../../data/delivery";
import { AfElement, baseStyles, emit } from "../../styles/base";
import "../../components/af-button";
import "../../components/af-empty";
import "../../components/af-fields";
import "../../components/af-help";
import "../../components/af-icon";
import "../../components/af-list-item";
import "../../components/af-segmented";
import "../../components/af-sheet";
import { whoText } from "./nobody-home-sheet";
import "./nobody-home-strings";
import "./strings";
import { navClick } from "./ui";

const SAVE_DELAY_MS = 450;
const SAVED_SHOWN_MS = 2000;
const BACKGROUNDS = ["blur", "black", "white"];
const ORIENTATIONS = ["portrait", "landscape"] as const;

/** The orientation choice, the same in the detail and in the settings sheet: portrait first, full names. */
export function orientationOptions(): { id: string; label: string; icon: string }[] {
  return ORIENTATIONS.map((o) => ({ id: o, label: t(`frames.orientation.${o}`), icon: o }));
}

/** The same orientation hung the other way round: 0 and 180 (portrait), 270 and 90 (landscape). */
export function flipped(mounting: number): number {
  return (mounting + 180) % 360;
}

/**
 * Frame settings (admin): name, orientation (portrait or landscape, plus "mounted upside down"), the
 * digital white border and the background used when a picture is fitted. Size and frame sit on the
 * detail page itself (af-frame-physical).
 * Every change saves on its own; the sheet says "Gespeichert" (`term.saved`) afterwards. The mat slider previews
 * live on the frame behind it through `af-preview`.
 */
@customElement("af-frame-settings")
export class AfFrameSettings extends AfElement {
  static override styles = [
    baseStyles,
    css`
      .form {
        display: flex;
        flex-direction: column;
        gap: var(--af-space-6);
      }
      .group {
        display: flex;
        flex-direction: column;
        gap: var(--af-space-2);
      }
      .label {
        font: var(--af-type-ui-strong);
      }
      .helper {
        font: var(--af-type-meta);
        color: var(--af-text-2);
      }
      .rooms {
        display: flex;
        flex-direction: column;
      }
      .floor {
        padding: var(--af-space-2) var(--af-space-4) 0;
        font: var(--af-type-meta);
        color: var(--af-text-3);
      }
      /* the last line of a scrolling form: it sticks to the sheet's lower edge, so a save is seen where it was made */
      .status {
        position: sticky;
        bottom: calc(-1 * var(--af-sheet-inset));
        margin-bottom: calc(-1 * var(--af-sheet-inset));
        padding: var(--af-space-2) 0 var(--af-sheet-inset);
        z-index: var(--af-z-sticky);
        pointer-events: none;
        display: inline-flex;
        align-items: center;
        gap: var(--af-space-2);
        min-height: var(--af-icon-lg);
        font: var(--af-type-meta);
        color: var(--af-text-2);
        opacity: 0;
        transform: translateY(var(--af-space-0));
        transition:
          opacity var(--af-dur-fast) var(--af-ease-out),
          transform var(--af-dur-fast) var(--af-ease-out);
      }
      .status.on {
        background: var(--af-surface-raised);
        opacity: 1;
        transform: none;
      }
      .status.error {
        color: var(--af-danger-text);
      }
      .status .swatch {
        width: var(--af-mark);
        height: var(--af-mark);
        background: var(--af-success);
      }
      .status.error .swatch {
        background: var(--af-danger);
      }
    `,
  ];

  @property({ attribute: "device-id" }) deviceId = "";
  @property({ type: Boolean, reflect: true }) open = false;
  @state() private name = "";
  @state() private mat = 0;
  @state() private status: "idle" | "saved" | "error" = "idle";
  @state() private message = "";
  private readonly store = new StoreController(this);
  private timer = 0;
  private statusTimer = 0;
  private pending: Record<string, string | number | boolean | null> = {};
  /** The frame the pending patch was typed for: a switch to another frame still sends it there. */
  private pendingFor = "";
  /** How often each field was queued: the answer to an earlier save leaves a later one of the same field alone. */
  private queued: Record<string, number> = {};
  /** The persons Home Assistant offers, null until known (or when it could not say). */
  @state() private persons: ConditionCandidate[] | null = null;
  /** The pause switch: the value being saved (null while idle) and the failure of the last save. */
  @state() private nobody: { wanted: boolean | null; failure: string } = { wanted: null, failure: "" };
  @state() private whoOpen = false;
  /** The choices whose save is running: a control shows them only until the save has answered, so a refusal puts it back. */
  @state() private wanted: Record<string, string | number | boolean | null> = {};

  protected override willUpdate(changed: PropertyValues<this>): void {
    const switched = changed.has("deviceId") && changed.get("deviceId") !== undefined;
    // the sheet stays open while the page switches frames: what was typed goes to its own frame, then the fields reload
    if (switched) {
      this.flushNow();
      this.wanted = {};
      this.nobody = { wanted: null, failure: "" };
    }
    if (changed.has("open") && this.open) void this.loadPersons();
    if ((changed.has("open") && this.open) || switched) {
      const info = this.store.value.frame(this.deviceId)?.info;
      this.name = info?.name ?? "";
      this.mat = info?.mat_percent ?? 0;
      this.status = "idle";
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.flushNow();
    window.clearTimeout(this.statusTimer);
  }

  /** Send what waits now, without waiting for the timer. */
  private flushNow(): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
    void this.flush();
  }

  private queue(patch: Record<string, string | number | boolean | null>, delay: number): void {
    this.pending = { ...this.pending, ...patch };
    for (const key of Object.keys(patch)) this.queued[key] = (this.queued[key] ?? 0) + 1;
    this.pendingFor = this.deviceId;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), delay);
  }

  /** A choice of a control saves at once and stays shown until the save has answered. */
  private choose(patch: Record<string, string | number | boolean | null>): void {
    this.wanted = { ...this.wanted, ...patch };
    this.queue(patch, 0);
  }

  /** "Upside down" flips what the sheet shows: a second tap before the save answered takes the first one back. */
  private turnOver(stored: number): void {
    const shown = Number(this.wanted.mounting ?? stored);
    const flippedShown = shown === 90 || shown === 180;
    const landscape = (this.wanted.orientation ?? orientationFor(shown)) === "landscape";
    const upright = landscape ? 270 : 0;
    this.choose({ mounting: flippedShown ? upright : flipped(upright) });
  }

  /** An emptied field sends nothing: drop the earlier keystroke, and the timer when nothing else waits. */
  private unqueue(field: string): void {
    const { [field]: _dropped, ...rest } = this.pending;
    this.pending = rest;
    if (Object.keys(rest).length) return;
    window.clearTimeout(this.timer);
    this.timer = 0;
  }

  private async flush(): Promise<void> {
    const patch = this.pending;
    const id = this.pendingFor;
    this.pending = {};
    if (!Object.keys(patch).length) return;
    const sent = { ...this.queued };
    const latest = (key: string): boolean => key in patch && this.queued[key] === sent[key];
    const store = this.store.value;
    let failure = "";
    try {
      await store.actions.updateFrame(id, patch);
    } catch (err) {
      failure = t("frames.settings.failed", { reason: errorReason(err) });
    }
    // the sheet already shows another frame or is gone: a refusal still reaches the user, a success needs no word
    if (id !== this.deviceId || !this.isConnected) {
      if (failure) store.toast(failure, { tone: "red" });
      return;
    }
    const next = { ...this.wanted };
    // a refused white border puts the slider and the preview back, unless it was dragged on meanwhile
    if (failure && latest("mat_percent")) {
      this.mat = store.frame(id)?.info.mat_percent ?? 0;
      emit(this, "af-preview", null);
    }
    // a later choice of the same control is still on its way: it stays shown
    for (const key of Object.keys(patch)) if (latest(key)) delete next[key];
    this.wanted = next;
    this.status = failure ? "error" : "saved";
    this.message = failure || t("frames.settings.saved");
    window.clearTimeout(this.statusTimer);
    if (this.status === "saved") this.statusTimer = window.setTimeout(() => (this.status = "idle"), SAVED_SHOWN_MS);
  }

  private async loadPersons(): Promise<void> {
    try {
      this.persons = (await this.store.value.actions.conditionCandidates([], true)).persons;
    } catch {
      this.persons = null;
    }
  }

  /** Add or remove this frame from the ones that pause while nobody is home; the switch shows the wish until the save answers. */
  private async setNobody(on: boolean): Promise<void> {
    const id = this.deviceId;
    const store = this.store.value;
    const others = (store.state.sleep.nobody_home?.device_ids ?? []).filter((d) => d !== id);
    this.nobody = { wanted: on, failure: "" };
    let failure = "";
    try {
      await store.actions.setNobodyHome({ device_ids: on ? [...others, id] : others });
    } catch (err) {
      failure = t("frames.settings.failed", { reason: errorReason(err) });
    }
    if (id === this.deviceId) this.nobody = { wanted: null, failure };
    else if (failure) store.toast(failure, { tone: "red" });
  }

  /** "Pausieren, wenn niemand zu Hause ist": the switch, who counts and what it saved. */
  private renderNobodyHome(id: string): TemplateResult {
    const record = this.store.value.state.sleep.nobody_home;
    const stored = record?.device_ids.includes(id) ?? false;
    const on = this.nobody.wanted ?? stored;
    // a switch that is on can always be turned off; one that is off needs a person who can be away
    const noTracker = !stored && this.persons !== null && !this.persons.some((p) => p.tracked);
    const skipped = record?.skipped_30d[id] ?? 0;
    return html`<div class="group">
      <af-switch
        label=${t("nobody.switch")}
        description=${noTracker ? t("nobody.noTracker") : ""}
        ?disabled=${noTracker}
        ?busy=${this.nobody.wanted !== null}
        ?error=${this.nobody.failure !== ""}
        .checked=${live(on)}
        @af-change=${(e: CustomEvent<boolean>) => void this.setNobody(e.detail)}
      ></af-switch>
      ${
        noTracker
          ? html`<af-button variant="link" trailing-icon="external" href="/config/person" @click=${(e: MouseEvent) => navClick(e, this, "/config/person")}>${t("nobody.personsLink")}</af-button>`
          : nothing
      }
      <span class="helper">${t("nobody.helper")}</span>
      ${this.nobody.failure ? html`<af-inline-error message=${this.nobody.failure} retry-label=""></af-inline-error>` : nothing}
      ${
        on
          ? html`<span class="helper"
              >${t("nobody.who", { who: whoText(record?.persons ?? [], this.persons ?? []) })} <af-button variant="link" @click=${() => (this.whoOpen = true)}>${t("nobody.change")}</af-button></span
            >`
          : nothing
      }
      ${skipped > 0 ? html`<span class="helper">${t("nobody.skipped", { n: skipped })}</span>` : nothing}
    </div>`;
  }

  private close(): void {
    this.flushNow();
    emit(this, "af-preview", null);
    emit(this, "af-close");
  }

  /** The frame's room in Home Assistant: "Kein Raum", then the areas grouped by floor in HA's order. */
  private renderRoomPicker(current: string | null): TemplateResult | typeof nothing {
    const home = this.store.value.state.home;
    if (home.areas.length === 0) return nothing;
    const row = (id: string | null, name: string): TemplateResult =>
      html`<af-list-item radio density="compact" ?selected=${current === id} @af-activate=${() => this.queue({ area_id: id }, 0)}>${name}</af-list-item>`;
    const floorIds = new Set(home.floors.map((f) => f.floor_id));
    const groups = [
      ...home.floors.map((f) => ({ name: f.name, areas: home.areas.filter((a) => a.floor_id === f.floor_id) })),
      { name: "", areas: home.areas.filter((a) => !a.floor_id || !floorIds.has(a.floor_id)) },
    ].filter((g) => g.areas.length > 0);
    return html`<div class="group">
      <span class="label">${t("frames.settings.room")}</span>
      <div class="rooms" role="radiogroup" aria-label=${t("frames.settings.room")}>
        ${row(null, t("frames.settings.noRoom"))} ${groups.map((g) => html`${g.name ? html`<span class="floor">${g.name}</span>` : nothing}${g.areas.map((a) => row(a.area_id, a.name))}`)}
      </div>
    </div>`;
  }

  override render(): TemplateResult | typeof nothing {
    const info = this.store.value.frame(this.deviceId)?.info;
    if (!info) return nothing;
    return html`<af-sheet
      ?open=${this.open}
      heading=${t("frames.settings.title")}
      @af-close=${(e: Event) => {
        e.stopPropagation();
        this.close();
      }}
    >
      <af-help slot="header-actions" topic="help.frame.settings" about=${t("frames.settings.title")}></af-help>
      <div class="form">
        <af-field
          label=${t("frames.settings.name")}
          placeholder=${info.name}
          helper=${t("frames.settings.nameHelper")}
          maxlength="64"
          .value=${this.name}
          @af-input=${(e: CustomEvent<string>) => {
            this.name = e.detail;
            if (e.detail.trim()) this.queue({ name: e.detail.trim() }, SAVE_DELAY_MS);
            else this.unqueue("name");
          }}
        ></af-field>
        ${this.renderRoomPicker(info.area_id ?? null)}
        <div class="group">
          <span class="label">${t("frames.orientation")}</span>
          <af-segmented
            label=${t("frames.orientation")}
            .options=${orientationOptions()}
            .value=${live(String(this.wanted.orientation ?? orientationFor(info.mounting)))}
            @af-change=${(e: CustomEvent<string>) => this.choose({ orientation: e.detail })}
          ></af-segmented>
          <span class="helper">${t("frames.orientation.helper")}</span>
        </div>
        <div class="group">
          <af-switch
            label=${t("frames.settings.flipped")}
            .checked=${live(this.wanted.mounting === undefined ? info.mounting === 90 || info.mounting === 180 : this.wanted.mounting === 90 || this.wanted.mounting === 180)}
            @af-change=${() => this.turnOver(info.mounting)}
          ></af-switch>
          <span class="helper">${t("frames.settings.flippedHelper")} <af-help topic="help.frame.upsideDown" about=${t("frames.settings.flipped")}></af-help></span>
        </div>
        ${this.renderNobodyHome(info.device_id)}
        <af-slider
          label=${t("frames.settings.mat")}
          min="0"
          max="20"
          step="1"
          default-value="0"
          .value=${this.mat}
          .format=${(v: number) => formatPercent(v)}
          @af-input=${(e: CustomEvent<number>) => {
            this.mat = e.detail;
            emit(this, "af-preview", { mat: e.detail });
            this.queue({ mat_percent: e.detail }, SAVE_DELAY_MS);
          }}
        ></af-slider>
        <div class="group">
          <span class="label">${t("frames.settings.background")}</span>
          <af-segmented
            label=${t("frames.settings.background")}
            .options=${BACKGROUNDS.map((b) => ({ id: b, label: t(`frames.settings.background.${b}`) }))}
            .value=${live(String(this.wanted.contain_background ?? (BACKGROUNDS.includes(info.contain_background) ? info.contain_background : "blur")))}
            @af-change=${(e: CustomEvent<string>) => this.choose({ contain_background: e.detail })}
          ></af-segmented>
          <span class="helper">${t("frames.settings.backgroundHelper")}</span>
        </div>
        <div class="status ${this.status === "idle" ? "" : "on"} ${this.status === "error" ? "error" : ""}" role="status" aria-live="polite">
          ${this.status === "idle" ? nothing : html`<span class="swatch"></span><span>${this.message}</span>`}
        </div>
      </div>
      <af-who-counts ?open=${this.whoOpen} @af-done=${() => (this.whoOpen = false)}></af-who-counts>
    </af-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-frame-settings": AfFrameSettings;
  }
}
