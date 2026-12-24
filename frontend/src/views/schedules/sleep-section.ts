import { slideshowTitle } from "./editor-source";
import { css, html, nothing, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { SleepPlan } from "../../api/contract";
import "../../components/af-button";
import "../../components/af-empty";
import "../../components/af-help";
import "../../components/af-icon";
import "../../components/af-list-item";
import { StoreController } from "../../data/store";
import { SizeController } from "../../data/layout";
import { dateLocale, formatClock, listFormat, t } from "../../i18n";
import { AfElement, baseStyles } from "../../styles/base";
import { copyText } from "../frames/ui";
import "./day-line";
import { type SleepEditorDeps } from "./sleep-editor";
import "./sleep-editor";
import "./sleep-away";
import "./sleep-automation";
import "./sleep-plan-row";
import { planStatus } from "./sleep-next";
import { SaveMarks } from "./save-marks";
import { awayHold, holdDate, batteryLines, dayLineRows, gapBefore, neverWarning, openHold, planName, planSentence, sleepMode, suggestNight, summaryLine, type Names } from "./sleep-logic";
import "./strings";
import { clockMin, clockOf } from "./sleep-time";
import { clockText, WEEK } from "./logic";

type Sheet = { kind: "edit"; id: string } | { kind: "new"; seed: SleepPlan | null } | { kind: "away" } | { kind: "auto" };

/** The 22:00 to 7:00 night of the empty state. */
const nightSeed = (name: string): SleepPlan => ({
  id: "",
  name,
  origin_rotation_id: null,
  target_type: "home",
  target_id: null,
  windows: [{ days: [...WEEK], start: "22:00", end: "07:00" }],
  enabled: true,
});

/**
 * The sleep half of the schedules page (ruhezeiten v2 2.1): the banner while away or on hold, the day line with its
 * summary, the schedules (slotted in by the page), the sleep plans, the away and automation rows, and the three
 * sheets. One page, one column, at every width.
 */
@customElement("af-sleep-section")
export class AfSleepSection extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      section {
        margin-top: var(--af-section-gap);
      }
      .banner {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: var(--af-space-2) var(--af-space-4);
        margin-bottom: var(--af-section-gap);
        padding: var(--af-space-4) 0;
        border-top: var(--af-border);
        border-bottom: var(--af-border);
      }
      .banner .title {
        display: flex;
        align-items: center;
        gap: var(--af-space-2);
        margin: 0;
        font: var(--af-type-subhead);
      }
      .banner .meta {
        margin: var(--af-space-1) 0 0;
        font: var(--af-type-meta);
        color: var(--af-text-2);
        max-width: var(--af-measure);
      }
      :host([narrow]) .banner {
        grid-template-columns: minmax(0, 1fr);
      }
      :host([narrow]) .banner af-button {
        justify-self: start;
      }
      .head {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: var(--af-space-2) var(--af-space-4);
        margin-bottom: var(--af-space-2);
      }
      h2 {
        margin: 0;
        font: var(--af-type-section);
      }
      .list {
        border-top: var(--af-border);
      }
      .row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        column-gap: var(--af-space-4);
        min-height: var(--af-space-16);
        border-bottom: var(--af-border);
      }
      .row > af-list-item {
        min-width: 0;
        margin-inline-start: calc(-1 * var(--af-row-inset));
      }
      .strip {
        max-width: var(--af-measure);
        margin: var(--af-space-4) 0;
      }
      /* Empty: the same heading as with plans, then one sentence and the main action; no rule of its own, so it never
         doubles the schedules list's bottom rule. */
      af-empty {
        padding-block: var(--af-space-2) 0;
        justify-content: start;
      }
      .suggest {
        margin: var(--af-space-3) 0 0;
        font: var(--af-type-meta);
        color: var(--af-text-2);
        max-width: var(--af-measure);
        text-wrap: pretty;
      }
    `,
  ];

  @property({ attribute: false }) now = new Date();
  /** The schedules slot already shows a suggestion that covers the day and quiet time, so the empty day line and sleep section stay out. */
  @property({ type: Boolean }) suggested = false;
  /** The page states the next change itself, so the day line keeps quiet while it has nothing to draw. */
  @property({ type: Boolean }) announced = false;

  private readonly store = new StoreController(this);
  private readonly size = new SizeController(this);
  private readonly marks = new SaveMarks(this);
  @state() private sheet: Sheet | null = null;

  private get names(): Names {
    const s = this.store.value;
    return {
      frame: (id) => s.frameName(id),
      place: (id) => s.place(id)?.name ?? "",
      rotation: (id) => {
        const r = s.state.rotations.find((x) => x.id === id);
        return r ? slideshowTitle(r, s.state.albums) : "";
      },
    };
  }

  private get deps(): SleepEditorDeps {
    const a = this.store.value.actions;
    return { save: async (plan) => (await a.upsertSleepPlan(plan)).plan, remove: (id) => a.deleteSleepPlan(id), preview: (plan) => a.previewSleepPlan(plan) };
  }

  protected override updated(): void {
    this.toggleAttribute("narrow", this.size.value === "narrow");
  }

  private toast(key: string, tone?: "red"): void {
    this.store.value.toast(t(key), tone ? { tone } : undefined);
  }

  /* ------------------------------------------------------------ actions */

  private async wake(): Promise<void> {
    try {
      await this.store.value.actions.wake();
      await this.focusHeading();
    } catch {
      this.toast("sched.sleep.wakeFailed", "red");
    }
  }

  private async endAway(): Promise<void> {
    try {
      await this.store.value.actions.setAway(null);
      await this.focusHeading();
    } catch {
      this.toast("sched.sleep.endAwayFailed", "red");
    }
  }

  /** The banner leaves with its button: the focus goes on to the sleep times' heading instead of the page body. */
  private async focusHeading(): Promise<void> {
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>("h2[tabindex]")?.focus();
  }

  private async toggle(plan: SleepPlan, enabled: boolean): Promise<void> {
    const saved = await this.marks.run(plan.id, () => this.store.value.actions.setSleepPlanEnabled(plan.id, enabled));
    if (!saved) this.toast("sched.sleep.toggleFailed", "red");
  }

  private async rewrite(plan: SleepPlan, windowIndex: number, change: Partial<SleepPlan["windows"][number]>): Promise<void> {
    const windows = plan.windows.map((w, i) => (i === windowIndex ? { ...w, ...change } : w));
    try {
      await this.store.value.actions.upsertSleepPlan({ ...plan, windows });
    } catch {
      this.toast("sched.sleep.saveFailed", "red");
    }
  }

  private async copy(text: string): Promise<void> {
    if (await copyText(text)) this.toast("sched.sleep.copied");
    else this.toast("sched.sleep.copyFailed", "red");
  }

  /* ------------------------------------------------------------ pieces */

  private renderBanner(mode: "hold" | "away"): TemplateResult {
    const sleep = this.store.value.state.sleep;
    if (mode === "hold") {
      const hold = openHold(sleep, this.now)!;
      return html`<div class="banner" role="status">
        <div>
          <p class="title"><af-icon name="moon" size="16"></af-icon>${t("sched.sleep.holdTitle")}</p>
          <p class="meta">${t("sched.sleep.holdMeta", { time: formatClock(hold.created_at) })} <af-help topic="help.sleep.hold" about=${t("sched.sleep.holdTitle")}></af-help></p>
        </div>
        <af-button variant="primary" @click=${() => void this.wake()}>${t("sched.sleep.wake")}</af-button>
      </div>`;
    }
    const until = new Date(awayHold(sleep, this.now)!.until ?? this.now);
    const date = holdDate(until);
    return html`<div class="banner" role="status">
      <div>
        <p class="title"><af-icon name="moon" size="16"></af-icon>${t("sched.sleep.awayTitle", { date })}</p>
        <p class="meta">${t("sched.sleep.awayRowMeta")} <af-help topic="help.sleep.away" about=${t("sched.sleep.away")}></af-help></p>
      </div>
      <af-button variant="primary" @click=${() => void this.endAway()}>${t("sched.sleep.endNow")}</af-button>
    </div>`;
  }

  private renderPlan(plan: SleepPlan, warn: ReturnType<typeof neverWarning>): TemplateResult {
    const s = this.store.value;
    const names = this.names;
    const sleep = s.state.sleep;
    const frameIds = s.state.frames.map((f) => f.info.device_id);
    const index = plan.windows.findIndex((_, i) => gapBefore(plan, i, sleep.plans, s.state.rotations, s.state.places, frameIds));
    const gap = index >= 0 ? gapBefore(plan, index, sleep.plans, s.state.rotations, s.state.places, frameIds) : null;
    const status = planStatus(plan, sleep, this.now);
    const mine = warn?.planId === plan.id ? warn : null;
    const rotation = mine ? s.state.rotations.find((r) => r.id === mine.rotationId) : undefined;
    const editing = this.sheet?.kind === "edit" && this.sheet.id === plan.id;
    return html`<af-sleep-plan-row
      data-id=${plan.id}
      ?admin=${s.state.isAdmin}
      ?narrow=${this.size.value === "narrow"}
      .enabled=${plan.enabled}
      ?busy=${this.marks.busy(plan.id)}
      ?failed=${this.marks.failed(plan.id)}
      ?active=${status.active}
      ?suppress=${editing}
      name=${planName(plan, names, s.state.places)}
      sentence=${planSentence(plan, names)}
      status=${status.text}
      .gap=${gap ? { text: `${t("sched.sleep.gapMany", { from: clockMin(gap.from), to: clockMin(gap.to), frames: listFormat(dateLocale(), { style: "long", type: "conjunction" }).format(gap.deviceIds.map((id) => names.frame(id))) })} ${t("sched.sleep.gapCost", { n: gap.cost })}`, fix: t("sched.sleep.gapFix", { time: clockMin(gap.from) }) } : null}
      .warning=${
        mine
          ? {
              text: t("sched.sleep.edNever", { name: rotation?.name || names.rotation(mine.rotationId) }),
              fix: mine.fix ? t("sched.sleep.edNeverFix", { time: clockOf(mine.fix.end) }) : null,
            }
          : null
      }
      @af-edit=${() => (this.sheet = { kind: "edit", id: plan.id })}
      @af-toggle=${(e: CustomEvent<boolean>) => void this.toggle(plan, e.detail)}
      @af-gap-fix=${() => gap && void this.rewrite(plan, index, { start: clockText(gap.from) })}
      @af-warning-fix=${() => mine?.fix && void this.rewrite(plan, mine.fix.windowIndex, { end: mine.fix.end })}
    ></af-sleep-plan-row>`;
  }

  private renderEmpty(): TemplateResult {
    const s = this.store.value;
    const admin = s.state.isAdmin;
    const narrow = this.size.value === "narrow";
    const suggest = suggestNight(s.state.frames, s.state.rotations, s.state.places);
    return html`<section>
      <div class="head"><h2 tabindex="-1">${t("sched.sleep.sleepTitle")}</h2></div>
      <af-empty tier="section" headline=${t("sched.sleep.emptyTitle")}>
        ${
          admin
            ? html`<af-button ?block=${narrow} @click=${() => (this.sheet = { kind: "new", seed: nightSeed(t("sched.sleep.nightName")) })}>${t("sched.sleep.emptyNight")}</af-button>
                <af-button variant="quiet" ?block=${narrow} @click=${() => (this.sheet = { kind: "new", seed: null })}>${t("sched.sleep.emptyOther")}</af-button>
                <af-button variant="quiet" ?block=${narrow} @click=${() => (this.sheet = { kind: "away" })}>${t("sched.sleep.away")}</af-button>`
            : nothing
        }
        <af-help slot="help" text topic="help.sleep" about=${t("sched.sleep.sleepTitle")}></af-help>
      </af-empty>
      ${suggest ? html`<p class="suggest">${t("sched.sleep.emptySuggest", { from: clockOf("22:00"), to: clockOf("07:00"), skipped: suggest.skipped, planned: suggest.planned })}</p>` : nothing}
    </section>`;
  }

  private renderSheets(): TemplateResult {
    const s = this.store.value;
    const state = s.state;
    const sheet = this.sheet;
    const plan = sheet?.kind === "edit" ? (state.sleep.plans.find((p) => p.id === sheet.id) ?? null) : null;
    // the plan sheet only writes (plan_upsert, plan_preview and plan_delete need admin), so a reader never gets it
    return html`<af-sleep-editor
        ?open=${state.isAdmin && (sheet?.kind === "edit" || sheet?.kind === "new")}
        .plan=${plan}
        .seed=${sheet?.kind === "new" ? sheet.seed : null}
        .frames=${state.frames}
        .places=${state.places}
        .rotations=${state.rotations}
        .plans=${state.sleep.plans}
        .names=${this.names}
        .deps=${this.deps}
        @af-close=${() => (this.sheet = null)}
        @af-gone=${() => {
          this.sheet = null;
          this.toast("sched.sleep.deletedElsewhere");
        }}
      ></af-sleep-editor>
      <af-sleep-away
        ?open=${sheet?.kind === "away"}
        .names=${this.names}
        .frames=${state.frames}
        .places=${state.places}
        .rotations=${state.rotations}
        .now=${this.now}
        .save=${async (until: string) => void (await s.actions.setAway(until))}
        @af-close=${() => (this.sheet = null)}
      ></af-sleep-away>
      <af-sleep-automation
        ?open=${sheet?.kind === "auto"}
        .frames=${state.frames}
        .plans=${state.sleep.plans}
        .places=${state.places}
        .names=${this.names}
        .copy=${(text: string) => void this.copy(text)}
        .load=${() => this.store.value.actions.sleepEntityIds()}
        @af-close=${() => (this.sheet = null)}
      ></af-sleep-automation>`;
  }

  override render(): TemplateResult {
    const s = this.store.value;
    const state = s.state;
    const sleep = state.sleep;
    const mode = sleepMode(sleep, this.now);
    const rows = dayLineRows({ frames: state.frames, rotations: state.rotations, places: state.places, sleep, names: this.names, now: this.now, status: state.rotationStatus });
    const warn = neverWarning(sleep, state.rotations, state.places);
    const admin = state.isAdmin;
    return html`${mode === "hold" || mode === "away" ? this.renderBanner(mode) : nothing}
      ${
        mode === "empty" && this.suggested
          ? nothing
          : html`<af-sleep-day-line
              .rows=${rows}
              mode=${mode}
              .now=${this.now}
              ?announced=${this.announced}
              summary=${mode === "empty" ? "" : summaryLine(mode, rows, sleep, this.now)}
              .battery=${mode === "plans" ? batteryLines(rows, sleep, state.frames, this.now) : []}
              holdSince=${mode === "hold" ? formatClock(openHold(sleep, this.now)!.created_at) : ""}
            ></af-sleep-day-line>`
      }
      <slot name="schedules"></slot>
      ${
        mode === "empty"
          ? this.suggested
            ? nothing
            : this.renderEmpty()
          : html`<section>
              <div class="head">
                <h2 tabindex="-1">${t("sched.sleep.sleepTitle")} <af-help topic="help.sleep" about=${t("sched.sleep.sleepTitle")}></af-help></h2>
                ${admin ? html`<af-button size="sm" icon="plus" @click=${() => (this.sheet = { kind: "new", seed: null })}>${t("sched.sleep.addSleep")}</af-button>` : nothing}
              </div>
              <div class="list" role="list" aria-label=${t("sched.sleep.sleepTitle")}>
                ${sleep.plans.map((p) => this.renderPlan(p, warn))}
                ${
                  mode !== "away" && admin
                    ? html`<div class="row" role="listitem">
                        <af-list-item static
                          ><b>${t("sched.sleep.away")}</b><span slot="meta">${t("sched.sleep.awayRowMeta")} <af-help topic="help.sleep.away" about=${t("sched.sleep.away")}></af-help></span
                        ></af-list-item>
                        <af-button @click=${() => (this.sheet = { kind: "away" })}>${t("sched.sleep.awayRowBtn")}</af-button>
                      </div>`
                    : nothing
                }
                <div class="row plain" role="listitem">
                  <af-list-item @af-activate=${() => (this.sheet = { kind: "auto" })}>
                    <b>${t("sched.sleep.autoTitle")}</b><span slot="meta">${t("sched.sleep.autoMeta")}</span><af-icon slot="trailing" name="next"></af-icon>
                  </af-list-item>
                </div>
              </div>
            </section>`
      }
      ${this.renderSheets()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-sleep-section": AfSleepSection;
  }
}
