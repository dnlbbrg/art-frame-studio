import { html, nothing, type TemplateResult } from "lit";
import { customElement } from "../../define";
import { baseStyles } from "../../styles/base";
import { t } from "../../i18n";
import "../../components/af-button";
import "../../components/af-help";
import "../../components/af-list-item";
import "../../components/af-segmented";
import "../../components/af-sheet";
import "../../components/af-skeleton";
import "../schedules/budget-meter";
import { budgetLevel, MIN_INTERVAL, minIntervalMinutes } from "../schedules/logic";
import { slideshowTitle } from "../schedules/editor-source";
import { planName, type Names } from "../schedules/sleep-logic";
import "./frame-picker";
import { costSentence, batteryRangeFor, intervalProblem, MAX_INTERVAL, PRESET_INTERVALS, presetRow } from "./shows-logic";
import { renderElsewhere } from "../schedules/editor-elsewhere";
import "../schedules/conditions-strings";
import "./shows-strings";
import { movedAway } from "./shows-record";
import { showsEditorStyles } from "./shows-editor-styles";
import { AfShowsEditorSource } from "./shows-editor-source";
import { whenValue, whenWords } from "./shows-when";

/**
 * The editor of what a frame shows: mode, source, interval and time of the frame's own setting in
 * one side sheet (a bottom sheet on a phone). Saving is explicit; the live sentence on top says what will happen.
 * Fires `af-close`.
 */
@customElement("af-shows-editor")
export class AfShowsEditor extends AfShowsEditorSource {
  static override styles = [baseStyles, showsEditorStyles];

  private renderPresets(): TemplateResult {
    const store = this.store.value;
    const battery = store.frame(this.deviceId)?.status?.battery ?? null;
    const d = this.draft;
    const floor = minIntervalMinutes(1);
    const rows = PRESET_INTERVALS.map((m) => presetRow(m, this.preview, this.deviceId, typeof battery === "number" ? battery : null, floor));
    const loaded = this.preview !== null;
    // a skeleton only while a request is in flight; a settled preview without a figure shows no meta line
    const waiting = this.previewing && !loaded;
    const radio = (key: string, selected: boolean, onPick: () => void, disabled: boolean, title: string, meta: string | null, range: string | null, detail?: TemplateResult): TemplateResult =>
      // the detail follows its row: a row that is not `expandable` never shows its detail slot
      html`<af-list-item radio density="compact" data-key=${key} ?disabled=${disabled} ?selected=${selected} @af-activate=${onPick}>
          ${title}
          <span slot="meta" class=${this.previewing && loaded ? "stale" : ""}
            ><af-skeleton-gate ?loading=${waiting && meta === null}>${meta ?? nothing}<af-skeleton slot="skeleton" class="meta-sk" line></af-skeleton></af-skeleton-gate
          ></span>
          ${range ? html`<span slot="trailing" class="range">${range}</span>` : nothing}
        </af-list-item>
        ${detail ?? nothing}`;
    const problem = intervalProblem(d.interval_minutes);
    const hours = this.unit === "h";
    const shown = this.unit === "h" ? d.interval_minutes / 60 : d.interval_minutes;
    const customCost = this.custom ? presetRow(d.interval_minutes, this.preview, this.deviceId, typeof battery === "number" ? battery : null, floor) : null;
    const customDetail = html`<div class="row2">
        <af-field
          class="interval"
          variant="value"
          chars="4"
          type="decimal"
          stepper
          .min=${hours ? 1 : MIN_INTERVAL}
          .max=${hours ? MAX_INTERVAL / 60 : MAX_INTERVAL}
          .step=${hours ? 1 : 5}
          accessible-name=${t("often.legend")}
          ?error=${problem !== null}
          .value=${Number.isFinite(shown) ? String(shown) : ""}
          @af-input=${(e: CustomEvent<string>) => {
            // left empty: nothing was entered, the field shows its last figure again
            if (e.detail === "") return;
            const n = Number(e.detail);
            const minutes = Math.round(n * (this.unit === "h" ? 60 : 1));
            if (this.unit === "h" && !Number.isInteger(n)) this.unit = "min";
            this.patch({ interval_minutes: minutes });
          }}
        ></af-field>
        <af-segmented
          label=${t("sched.ed.unit")}
          .options=${[
            { id: "min", label: t("sched.unit.min") },
            { id: "h", label: t("sched.unit.h") },
          ]}
          .value=${this.unit}
          @af-change=${(e: CustomEvent<string>) => this.setUnit(e.detail === "min" ? "min" : "h")}
        ></af-segmented>
      </div>
      ${problem ? html`<div class="helper err" role="alert">${t(`often.${problem}`)}</div>` : nothing}`;
    return html`<fieldset>
      <legend>${t("often.legend")} <af-help topic="help.schedules.minInterval" about=${t("often.legend")}></af-help></legend>
      <div class="group" role="radiogroup" aria-label=${t("often.legend")}>
        ${rows.map((r) =>
          radio(
            String(r.minutes),
            !this.custom && d.interval_minutes === r.minutes,
            () => {
              this.custom = false;
              this.unit = r.minutes % 60 === 0 ? "h" : "min";
              this.patch({ interval_minutes: r.minutes });
            },
            r.disabled,
            r.label,
            r.meta,
            r.range,
          ),
        )}
        ${radio("custom", this.custom, () => (this.custom = true), false, t("shows.preset.custom"), this.custom ? (customCost?.meta ?? null) : "", this.custom ? (customCost?.range ?? null) : null, this.custom ? customDetail : undefined)}
      </div>
    </fieldset>`;
  }

  /** "Wann": the slideshow's times in words, with the way to change them. They are edited in the slideshow editor only. */
  private renderWhen(): TemplateResult {
    const store = this.store.value;
    const sleep = store.state.sleep.frames.find((f) => f.device_id === this.deviceId);
    const plans = store.state.sleep.plans.filter((p) => p.enabled && sleep?.plan_ids.includes(p.id));
    const names: Names = {
      frame: (id) => store.frameName(id),
      place: (id) => store.state.places.find((p) => p.id === id)?.name ?? "",
      rotation: (id) => {
        const r = store.state.rotations.find((x) => x.id === id);
        return r ? slideshowTitle(r, store.state.albums) : "";
      },
    };
    const id = this.liveId();
    const never = !!id && !!sleep?.dead_rotation_ids.includes(id);
    const href = id ? `${this.basePath}/schedules/${id}` : "";
    const when = whenWords(store.state.timeZone, Date.now(), this.names);
    return html`<fieldset class="when">
      <legend>${t("shows.whenRow")} <af-help topic="help.schedules.when" about=${t("shows.whenRow")}></af-help></legend>
      <div class="group">
        <af-list-item static wrap data-key="when"><span class="when-value">${whenValue(this.draft.rules, when)}</span></af-list-item>
      </div>
      ${href ? html`<af-button class="when-edit" variant="link" @click=${() => this.leaveTo(href)}>${t("shows.whenEdit")}</af-button>` : nothing}
      ${plans.map((p) => html`<div class="helper">${t("shows.time.sleep", { plan: t("shows.quote", { name: planName(p, names, store.state.places) }) })}</div>`)}
      ${never ? html`<div class="helper warn">${t("shows.time.never")}</div>` : nothing}
    </fieldset>`;
  }

  private renderCost(): TemplateResult {
    const store = this.store.value;
    const d = this.draft;
    const usage = store.state.usage;
    const cost = this.costOf();
    const shape = this.preview;
    const sentence = costSentence({
      mode: d.mode,
      source: d.source,
      deviceId: this.deviceId,
      cost: d.mode === "static" ? null : cost,
      callsPerChange: shape?.calls_per_change ?? 0,
      share: usage.share,
      batteryRange: batteryRangeFor(shape?.battery[this.deviceId], d.interval_minutes),
    });
    const exhausted = store.budgetExhausted();
    const mine = d.mode === "static" ? 0 : (cost?.requests_per_day ?? 0);
    const projected = cost?.projected ?? usage.used_today;
    const limit = shape?.limit ?? usage.share;
    const level = exhausted ? "over" : budgetLevel(projected, limit);
    return html`<div class="costs">
      ${sentence ? html`<p class="cost ${this.previewing ? "stale" : ""}" aria-live="polite">${sentence}</p>` : nothing}
      <af-budget-meter
        compact
        .used=${usage.used_today}
        .others=${Math.max(0, projected - usage.used_today - mine)}
        .mine=${mine}
        .share=${usage.share}
        .projected=${null}
        level=${level}
        ?stale=${this.previewing}
      ></af-budget-meter>
    </div>`;
  }

  /** "Wieder wie die Wand": a section of its own at the end of the form that says what it deletes. */
  private renderBack(): TemplateResult | typeof nothing {
    const store = this.store.value;
    const walls = this.origin.shows.kind === "own" ? this.origin.shows.replacesWalls : [];
    if (walls.length === 0 || this.origin.before.length === 0 || this.gone()) return nothing;
    const wall = walls.map((p) => p.name).join(", ");
    return html`<fieldset class="back">
      <af-button variant="destructive-quiet" icon="trash" ?disabled=${this.saving} @click=${() => void this.backToWall()}>${t("shows.ed.backToWall", { wall })}</af-button>
      <div class="helper">${t("shows.ed.backToWallHelp", { frame: store.frameName(this.deviceId), wall })}</div>
    </fieldset>`;
  }

  private renderFooter(blockedBy: string): TemplateResult {
    const gone = this.gone();
    return html`<div slot="footer" class="footer">
      ${gone && movedAway(this.store.value.state.rotations, this.origin.ownId, this.draftDevice) ? html`<af-notice class="elsewhere" role="alert" tone="warning" text=${t("shows.ed.moved")}></af-notice>` : renderElsewhere(gone, this.off)}
      ${this.error || this.day.message ? html`<p class="err" role="alert">${this.error || this.day.message}</p>` : nothing}
      <div class="actions">
        <span class="spacer"></span>
        <af-button @click=${() => this.cancel()}>${t("action.cancel")}</af-button>
        <af-button variant="primary" ?loading=${this.saving} loading-label=${t("action.saving")} disabled-reason=${blockedBy} ?disabled=${blockedBy !== ""} .action=${() => this.save()}
          >${t(gone ? "elsewhere.create" : "action.save")}</af-button
        >
      </div>
    </div>`;
  }

  override render(): TemplateResult {
    const store = this.store.value;
    const entry = store.frame(this.deviceId);
    if (!entry) return html``;
    const d = this.draft;
    const blockedBy = this.blocked();
    const rotates = d.mode === "rotate";
    return html`<af-sheet
        ?open=${this.open}
        focus-title
        heading=${t("shows.ed.title", { frame: store.frameName(this.draftDevice || this.deviceId) })}
        @af-close=${(e: Event) => {
          e.stopPropagation();
          this.cancel();
        }}
      >
        <div class="form">
          ${this.renderLive()} ${this.renderMode()} ${rotates ? html`${this.renderSource()} ${this.renderFits()} ${this.renderPresets()} ${this.renderWhen()}` : this.renderPicture()}
          ${this.renderCost()} ${this.renderBack()}
        </div>
        ${this.renderFooter(blockedBy)}
      </af-sheet>
      ${this.leave.render()}
      <af-frame-picker
        device-id=${this.deviceId}
        ?open=${this.pickerOpen}
        @af-close=${(e: Event) => {
          e.stopPropagation();
          this.pickerOpen = false;
        }}
      ></af-frame-picker>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-shows-editor": AfShowsEditor;
  }
}
