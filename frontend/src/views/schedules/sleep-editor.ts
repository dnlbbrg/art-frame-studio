import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { FrameEntry, FrameSleep, Place, Rotation, SleepPlan } from "../../api/contract";
import "../../components/af-button";
import "../../components/af-fields";
import "../../components/af-help";
import "../../components/af-hold-button";
import "../../components/af-icon";
import "../../components/af-sheet";
import "../../components/af-weekdays";
import { t } from "../../i18n";
import { AfElement, emit } from "../../styles/base";
import { sleepEditorStyles } from "./sleep-editor-styles";
import { WEEK } from "./logic";
import { renderResult } from "./sleep-editor-result";
import { renderScope } from "./sleep-editor-scope";
import { renderFoot } from "./sleep-foot";
import { planName, type Names } from "./sleep-logic";
import { draftOf, finished, isComplete, skippedBy, WEEKEND, WORK, planOfDraft, rebased, sameTimes, win, type Draft, type SleepEditorDeps, type WindowDraft } from "./sleep-draft";
import { fieldTime, parseTime, timeHelp } from "./sleep-time";
import "./strings";

export type { SleepEditorDeps };

/** Edits apply as you type: the store is written this long after the last change. */
const APPLY_MS = 300;

/**
 * The edit sheet of one sleep plan (ruhezeiten v2 4.1). Name, per window a register of days, the times and "Ganzer
 * Tag", "Gilt für", then the result: the plan as a sentence and either its own share, the warning or the short gap.
 * An existing plan applies every edit as you make it (a typed time once its field is left) and "Fertig" only closes; a new plan is stored with "Fertig" and
 * "Abbrechen" drops it, so no half made row ever shows in the list.
 */
@customElement("af-sleep-editor")
export class AfSleepEditor extends AfElement {
  static override styles = sleepEditorStyles;

  @property({ type: Boolean }) open = false;
  /** The plan being edited, null for a new one. */
  @property({ attribute: false }) plan: SleepPlan | null = null;
  /** The starting values of a new plan ("Nachtruhe anlegen"). */
  @property({ attribute: false }) seed: Pick<SleepPlan, "name" | "windows" | "target_type" | "target_id" | "enabled"> | null = null;
  @property({ attribute: false }) frames: FrameEntry[] = [];
  @property({ attribute: false }) places: Place[] = [];
  @property({ attribute: false }) rotations: Rotation[] = [];
  /** Every plan in the store, the edited one as it is stored. */
  @property({ attribute: false }) plans: SleepPlan[] = [];
  @property({ attribute: false }) names!: Names;
  @property({ attribute: false }) deps!: SleepEditorDeps;

  @state() private draft: Draft = { name: "", windows: [], target: "home", enabled: true };
  @state() private share: number | null = null;
  @state() private previewFrames: FrameSleep[] | null = null;
  @state() private error = "";
  @state() private busy = false;
  private opened = false;
  private timer = 0;
  private pending = false;
  /** The plan the draft was begun from (null: a new one): the writes of the draft go to its id, whatever the page shows now. */
  private base: SleepPlan | null = null;
  /** Counts the drafts begun: a write of an earlier draft that resolves late must not touch the current one. */
  private drafts = 0;
  @state() private deleting = false;
  /** The draft's plan was deleted elsewhere: the sheet has said so and is closing. */
  private gone = false;
  /** The stored values the draft is compared with: what differs from them is what the person changed. */
  private known = this.draft;
  /** Writes of this draft on their way; the store is followed again once none is. */
  private writing = 0;
  /** Everything the draft holds that the store lacks has failed once to close the sheet: the next close just closes. */
  private closeFailed = false;
  private inflight: Promise<boolean> = Promise.resolve(true);

  protected override willUpdate(changed: PropertyValues<this>): void {
    const fresh = changed.has("open") && this.open && !this.opened;
    if (this.open && !fresh) this.follow();
    // deleted elsewhere (no plan handed in and none stored): that is no "new plan", the sheet closes
    if (this.open && !fresh && this.base && !this.plan && !this.deleting && !this.stored(this.base.id)) {
      if (!this.gone) this.leave();
      return;
    }
    // another row (or a new plan) chosen while the sheet is open; the store dropping the plan under a delete is no switch
    const switched = this.open && !fresh && changed.has("plan") && !(this.deleting && !this.plan) && (this.plan?.id ?? null) !== (this.base?.id ?? null);
    const last = switched ? finished(this.draft) : this.draft;
    if (switched && this.base && isComplete(this.draft) && (this.pending || !sameTimes(last, this.draft))) {
      void this.send(this.base, last).then((ok) => ok || (this.error = t("sched.sleep.saveFailed")));
    }
    if (fresh || switched) this.begin();
    if (changed.has("open")) this.opened = this.open;
  }

  private stored(id: string): SleepPlan | undefined {
    return this.plans.find((p) => p.id === id);
  }

  /** Takes over what the store changed in the open plan (another admin, an automation); what the person changed stays. */
  private follow(): void {
    const plan = this.base && !this.writing ? this.stored(this.base.id) : undefined;
    if (!plan) return;
    this.base = plan;
    const next = draftOf(plan);
    if (JSON.stringify(next) === JSON.stringify(this.known)) return;
    this.draft = rebased(this.known, this.draft, next);
    this.known = next;
    this.queuePreview();
  }

  private leave(): void {
    window.clearTimeout(this.timer);
    this.pending = false;
    this.gone = true;
    emit(this, "af-gone");
  }

  private begin(): void {
    window.clearTimeout(this.timer);
    this.drafts += 1;
    this.base = this.plan;
    this.draft = draftOf(this.plan ?? this.seed ?? { name: null, windows: [win([...WEEK], "22:00", "07:00")], target_type: "home", target_id: null, enabled: true });
    this.known = this.draft;
    this.writing = 0;
    this.gone = false;
    this.pending = false;
    this.busy = false;
    this.deleting = false;
    this.closeFailed = false;
    this.share = null;
    this.previewFrames = null;
    this.error = "";
    this.queuePreview();
  }

  /* ------------------------------------------------------------ the draft as a plan */

  /** The plan as typed so far: what the sentences and the preview show before a field is left. */
  private asPlan(): SleepPlan {
    return { id: this.base?.id ?? "draft", ...planOfDraft(finished(this.draft), this.base) } as SleepPlan;
  }

  private patch(change: Partial<Draft>): void {
    this.draft = { ...this.draft, ...change };
    this.queuePreview();
    if (this.base && !this.deleting) this.queueSave();
  }

  private setWindow(i: number, change: Partial<WindowDraft>): void {
    this.patch({ windows: this.draft.windows.map((w, j) => (j === i ? { ...w, ...change } : w)) });
  }

  /** A time while it is typed: shown and previewed, stored only once its field is left. */
  private typeTime(i: number, change: Pick<Partial<WindowDraft>, "rawStart" | "rawEnd">): void {
    this.draft = { ...this.draft, windows: this.draft.windows.map((w, j) => (j === i ? { ...w, ...change } : w)) };
    this.closeFailed = false;
    this.queuePreview();
  }

  /** The typed times are finished (the field is left, Enter, Fertig, close): a changed one is stored. */
  private commitTimes(): void {
    const next = finished(this.draft);
    if (sameTimes(next, this.draft)) this.draft = next;
    else this.patch({ windows: next.windows });
  }

  private queueSave(): void {
    this.pending = true;
    this.closeFailed = false;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), APPLY_MS);
  }

  private async send(base: SleepPlan, draft: Draft): Promise<boolean> {
    // deleted elsewhere: a write with its id would store it again
    if (!this.stored(base.id)) return true;
    const drafts = this.drafts;
    const plan = planOfDraft(draft, base);
    this.writing += 1;
    try {
      await this.deps.save(plan);
      if (drafts === this.drafts) this.known = draftOf(plan);
      return true;
    } catch {
      return false;
    } finally {
      if (drafts === this.drafts) {
        this.writing -= 1;
        // at once, not with the next render: a write waiting for this one is built right after
        this.follow();
      }
    }
  }

  /**
   * Writes the pending edit of an existing plan to the store, after a write already on its way. Resolves true when
   * nothing is left unstored: a draft that does not parse counts as nothing to store (it waits for the next edit),
   * a failed write stays pending and says so.
   */
  private async flush(): Promise<boolean> {
    window.clearTimeout(this.timer);
    // two calls can wait for the same write: the first then starts the next one, which the second must wait for too
    for (let seen: Promise<boolean> | null = null; seen !== this.inflight;) {
      seen = this.inflight;
      await seen;
    }
    const { base, draft } = this;
    if (!base || !isComplete(this.draft)) return true;
    // a failed write of this draft has put pending back; what an earlier draft's write did is not this draft's to report
    if (!this.pending) return true;
    this.pending = false;
    const drafts = this.drafts;
    const run = this.send(base, draft).then((ok) => {
      if (drafts === this.drafts) {
        this.error = ok ? "" : t("sched.sleep.saveFailed");
        if (!ok) this.pending = true;
      }
      return ok;
    });
    this.inflight = run;
    return run;
  }

  private previewTimer = 0;
  private queuePreview(): void {
    window.clearTimeout(this.previewTimer);
    this.previewTimer = window.setTimeout(() => void this.runPreview(), APPLY_MS);
  }

  /** The figures as if the plan were stored: its own share is the difference with the plan switched off. */
  private async runPreview(): Promise<void> {
    if (!this.open || !isComplete(this.draft)) return;
    const drafts = this.drafts;
    const draft = finished(this.draft);
    try {
      const [on, off] = await Promise.all([this.deps.preview(planOfDraft(draft, this.base, true)), this.deps.preview(planOfDraft(draft, this.base, false))]);
      if (drafts !== this.drafts) return;
      this.previewFrames = on.frames;
      this.share = Math.max(0, skippedBy(on.frames) - skippedBy(off.frames));
    } catch {
      this.share = null;
    }
  }

  /* ------------------------------------------------------------ actions */

  /** "Fertig": stores what is left and closes; a failed write keeps the sheet open with the reason, and Fertig tries again. */
  private async done(): Promise<boolean | void> {
    if (this.busy) return;
    this.busy = true;
    this.commitTimes();
    const drafts = this.drafts;
    try {
      let stored = true;
      if (this.base) stored = await this.flush();
      else if (isComplete(this.draft)) {
        const saved = await this.deps.save(planOfDraft(this.draft, null));
        if (drafts === this.drafts) emit(this, "af-saved", { id: saved.id });
      } else return;
      if (drafts !== this.drafts) return;
      this.closeFailed = !stored;
      if (!stored) return false;
      emit(this, "af-close");
    } catch {
      if (drafts !== this.drafts) return;
      this.error = t("sched.sleep.saveFailed");
      return false;
    } finally {
      if (drafts === this.drafts) this.busy = false;
    }
  }

  /** The sheet's own close (cross, Escape, backdrop): the same as Fertig, but a second try after a failure just closes. */
  private async close(): Promise<void> {
    this.commitTimes();
    if (this.closeFailed || (await this.flush())) emit(this, "af-close");
    else this.closeFailed = true;
  }

  private async deletePlan(): Promise<void> {
    if (!this.base || this.deleting) return;
    // the store drops the plan before remove() resolves, and with it this.plan: keep the id, and drop the pending edit,
    // which would store the plan again
    const id = this.base.id;
    const drafts = this.drafts;
    this.deleting = true;
    window.clearTimeout(this.timer);
    this.pending = false;
    this.error = "";
    try {
      await this.inflight;
      await this.deps.remove(id);
      emit(this, "af-deleted", { id });
      if (drafts === this.drafts) emit(this, "af-close");
    } catch {
      if (drafts !== this.drafts) return;
      this.deleting = false;
      this.error = t("sched.sleep.deleteFailed");
    }
  }

  private setWhole(i: number, whole: boolean): void {
    const { days } = this.draft.windows[i]!;
    this.setWindow(i, whole ? win(days, "00:00", "00:00") : win(days, "22:00", "07:00"));
  }

  /* ------------------------------------------------------------ pieces */

  private renderWindow(w: WindowDraft, i: number): TemplateResult {
    const whole = w.whole;
    const badStart = parseTime(w.rawStart) === null;
    const badEnd = parseTime(w.rawEnd) === null;
    const crossing = !whole && !badStart && !badEnd && (parseTime(w.rawStart) ?? "") > (parseTime(w.rawEnd) ?? "");
    return html`<div class="win" role="group" aria-label=${t("sched.sleep.windowN", { n: i + 1 })}>
      ${
        this.draft.windows.length > 1
          ? html`<div class="win-head">
              ${t("sched.sleep.windowN", { n: i + 1 })}
              <af-button variant="quiet" size="sm" @click=${() => this.patch({ windows: this.draft.windows.filter((_, j) => j !== i) })}>${t("sched.sleep.removeWindow")}</af-button>
            </div>`
          : nothing
      }
      <div>
        <div class="label">${t("sched.sleep.edDays")}</div>
        <af-weekdays
          label=${t("sched.sleep.edDays")}
          .days=${w.days}
          error=${w.days.length ? "" : t("sched.sleep.noDays")}
          @af-change=${(e: CustomEvent<number[]>) => this.setWindow(i, { days: e.detail })}
        ></af-weekdays>
      </div>
      <div class="quick">
        <af-button variant="quiet" size="sm" @click=${() => this.setWindow(i, { days: [...WEEK] })}>${t("sched.sleep.edEvery")}</af-button>
        <af-button variant="quiet" size="sm" @click=${() => this.setWindow(i, { days: WORK })}>${t("sched.sleep.edWork")}</af-button>
        <af-button variant="quiet" size="sm" @click=${() => this.setWindow(i, { days: WEEKEND })}>${t("sched.sleep.edWeekend")}</af-button>
      </div>
      <div class="times" @focusout=${() => this.commitTimes()} @keydown=${(e: KeyboardEvent) => e.key === "Enter" && this.commitTimes()}>
        <af-field
          label=${t("sched.sleep.edFrom")}
          placeholder=${fieldTime("22:00")}
          ?disabled=${whole}
          ?error=${badStart}
          .value=${w.rawStart}
          @af-input=${(e: CustomEvent<string>) => this.typeTime(i, { rawStart: e.detail })}
        ></af-field>
        <af-field
          label=${t("sched.sleep.edTo")}
          placeholder=${fieldTime("07:00")}
          ?disabled=${whole}
          ?error=${badEnd}
          .value=${w.rawEnd}
          @af-input=${(e: CustomEvent<string>) => this.typeTime(i, { rawEnd: e.detail })}
        ></af-field>
      </div>
      <af-checkbox .checked=${whole} @af-change=${(e: CustomEvent<boolean>) => this.setWhole(i, e.detail)}>${t("sched.sleep.edAllDay")}</af-checkbox>
      <p class="help ${badStart || badEnd ? "err" : ""}">
        ${timeHelp(badStart || badEnd, crossing)}${crossing && !(badStart || badEnd) ? html` <af-help topic="help.sleep.midnight"></af-help>` : nothing}
      </p>
    </div>`;
  }

  override render(): TemplateResult {
    const d = this.draft;
    const heading = this.base ? t("sched.sleep.editTitle") : t("sched.sleep.newTitle");
    return html`<af-sheet ?open=${this.open} heading=${heading} @af-close=${() => void this.close()}>
      <af-help slot="header-actions" topic="help.sleep.new" about=${t("sched.sleep.newTitle")}></af-help>
      <div class="form">
        <af-field
          label=${t("sched.sleep.edName")}
          helper=${t("sched.sleep.edNameHint")}
          placeholder=${planName(this.asPlan(), this.names, this.places)}
          .value=${d.name}
          @af-input=${(e: CustomEvent<string>) => this.patch({ name: e.detail })}
        ></af-field>
        ${d.windows.map((w, i) => this.renderWindow(w, i))}
        <af-button variant="quiet" size="sm" icon="plus" @click=${() => this.patch({ windows: [...d.windows, win([...WEEK], "12:00", "14:00")] })}>${t("sched.sleep.addWindow")}</af-button>
        ${renderScope(this.draft.target, this.places, this.frames, this.names, (target) => this.patch({ target }))}
        ${
          isComplete(d)
            ? renderResult({
                plan: this.asPlan(),
                plans: this.plans,
                frameIds: this.frames.map((f) => f.info.device_id),
                previewFrames: this.previewFrames,
                share: this.share,
                rotations: this.rotations,
                places: this.places,
                names: this.names,
                setWindow: (i, change) => this.setWindow(i, change),
              })
            : nothing
        }
        ${
          this.base
            ? html`<af-hold-button class="delete" variant="destructive-quiet" icon="trash" irreversible about=${this.base.id} ?loading=${this.deleting} @af-hold=${() => void this.deletePlan()}
                >${t("sched.sleep.del")}</af-hold-button
              >`
            : nothing
        }
      </div>
      ${renderFoot(
        this.error,
        html`${this.base ? nothing : html`<af-button @click=${() => emit(this, "af-close")}>${t("action.cancel")}</af-button>`}
          <af-button variant=${this.base ? "secondary" : "primary"} ?disabled=${!isComplete(this.draft)} ?loading=${this.busy} .action=${() => this.done()}>${t("sched.sleep.done")}</af-button>`,
      )}
    </af-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-sleep-editor": AfSleepEditor;
  }
}
