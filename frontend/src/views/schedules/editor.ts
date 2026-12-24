import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { ApiError } from "../../data/transport";
import { errorReason } from "../../data/store";
import type { Album, ConditionCandidates, FrameEntry, Home, Place, Rotation, RotationCondition, Usage } from "../../api/contract";
import "../../components/af-button";
import "../../components/af-fields";
import "../../components/af-help";
import "../../components/af-icon";
import "../../components/af-sheet";
import { EMPTY_HOME } from "../../data/house";
import { SizeController } from "../../data/layout";
import { t } from "../../i18n";
import { AfElement, emit } from "../../styles/base";
import { haToday } from "../../data/store-rules";
import { intervalProblem, showsSentence, sourceWords } from "../frames/shows-logic";
import { conditionNames, NO_NAMES, whenWords } from "../frames/shows-when";
import "./conditions-section";
import { conditionProblem } from "./conditions-section";
import { type EditorDeps, sleepFirstNote } from "./editor-deps";
import { rebase, renderElsewhere, signature } from "./editor-elsewhere";
import { OwnDaysGuard } from "../fitting/own-days-guard";
import { renderSource, slideshowTitle, targetExists, targetPick, withoutDeleted } from "./editor-source";
import { renderBattery } from "./editor-battery";
import { renderFittingFor, renderOrder } from "./editor-order";
import { renderTargets } from "./editor-targets";
import { costOf, costRefusal, renderCost, renderOver } from "./editor-cost";
import { EditorLeave } from "./editor-leave";
import { endsNow, statusLine } from "./editor-status";
import { EditorPreview } from "./editor-preview";
import { editorStyles } from "./editor-styles";
import "./often-section";
import "./when-section";
import { ruleProblems } from "./rule-draft";
import { blankRotation, type EditorBudget, editorBudget, type EditorBudgetInput, firstTarget, minIntervalMinutes, targetFrameIds, validationProblem } from "./logic";
import "./strings";

/**
 * The slideshow editor: a side sheet on wide, a full sheet on narrow. The sentence on top says what the draft does and
 * the sections run name, target, pictures, how often, when, only when and the battery; the request budget sits above the
 * footer and follows the draft (debounced through `EditorPreview`). Leaving with changes asks first (`EditorLeave`).
 */
@customElement("af-schedule-editor")
export class AfScheduleEditor extends AfElement {
  static override styles = editorStyles;

  @property({ type: Boolean }) open = false;
  /** The rotation to edit; null for a new one. */
  @property({ attribute: false }) rotation: Rotation | null = null;
  /** The slideshow was deleted elsewhere; `rotation` is the last one that was known. */
  @property({ type: Boolean }) gone = false;
  @property({ attribute: false }) frames: FrameEntry[] = [];
  @property({ attribute: false }) places: Place[] = [];
  /** Rooms and floors from Home Assistant, to group the frames the way every picker does. */
  @property({ attribute: false }) home: Home = EMPTY_HOME;
  @property({ attribute: false }) albums: Album[] = [];
  @property({ attribute: false }) rotations: Rotation[] = [];
  @property({ attribute: false }) usage!: Usage;
  @property({ attribute: false }) deps!: EditorDeps;
  /** Target a new schedule starts with; null picks the first place or frame. */
  @property({ attribute: false }) target: { type: Rotation["target_type"]; id: string } | null = null;

  private readonly size = new SizeController(this);
  private readonly pv = new EditorPreview(
    this,
    () => this.deps,
    () => this.identified(),
  );
  private readonly day = new OwnDaysGuard(this);
  private readonly leave = new EditorLeave(this, () => this.effective(), this.day);
  /** The stored record the draft stands on: what differs from it is what the person changed. */
  private base: Omit<Rotation, "id"> = blankRotation("");
  /** It was switched off elsewhere while the editor was open. */
  private off = false;
  /** Narrow: the budget block is one line until tapped. */
  @state() private budgetOpen = false;
  @state() private draft: Omit<Rotation, "id"> = blankRotation("");
  /** "Immer" is chosen while the draft still has rules: they are kept until saving, which drops them. */
  @state() private rulesOff = false;
  @state() private saving = false;
  @state() private error = "";
  @state() private cands: ConditionCandidates | null = null;
  @state() private candState: "loading" | "ready" | "failed" = "loading";
  /** The rotation the draft was begun for (null: a new one), undefined while closed. A live update of it keeps what was changed. */
  private draftFor: string | null | undefined;
  /** Counts the drafts begun: a save of an earlier draft that resolves late must not touch the current one. */
  private drafts = 0;

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!this.open) this.draftFor = undefined;
    else if (changed.has("open") || this.draftFor !== (this.rotation?.id ?? null)) {
      const src = this.rotation;
      this.draftFor = src?.id ?? null;
      this.drafts += 1;
      this.draft = src ? stored(src) : blankRotation(this.albums[0]?.id ?? "", this.target ?? firstTarget(this.places, this.frames));
      this.base = this.draft;
      this.off = false;
      this.rulesOff = false;
      this.error = "";
      this.saving = false;
      this.budgetOpen = false;
      this.cands = null;
      this.pv.reset(this.today().slice(0, 7));
      this.pv.queue(true);
      this.leave.mark();
      void this.loadCandidates();
    } else if (changed.has("rotation") && this.rotation) this.follow(stored(this.rotation));
  }

  /** The stored record changed elsewhere: what the person did not touch follows it. */
  private follow(now: Omit<Rotation, "id">): void {
    if (signature(now) === signature(this.base)) return;
    this.off = now.enabled === false && (this.off || this.base.enabled !== false);
    const [draft, rulesOff] = [rebase(this.base, this.draft, now), this.rulesOff];
    // compared with the record as it opens: "Immer" chosen here stays a change
    [this.draft, this.base, this.rulesOff] = [now, now, false];
    this.leave.rebase(this.effective());
    [this.draft, this.rulesOff] = [draft, rulesOff];
    this.pv.queue();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.pv.stop();
  }

  /** Home Assistant's date: the preview's, else the clock's in its zone. */
  private today(): string {
    return this.pv.rules?.today ?? haToday(this.deps.timeZone, this.deps.now?.() ?? Date.now());
  }

  /** The draft as it would be saved: no rules while "Immer" is chosen, no albums of rules for the frame's own pictures, an own source outside only when a rule has its own album. */
  private effective(): Omit<Rotation, "id"> {
    const d = this.draft;
    const kept = this.rulesOff ? [] : d.rules;
    const rules = d.source === "frame" ? kept.map((r) => ({ ...r, album_id: "" })) : kept;
    return { ...d, rules, outside: d.source !== "frame" && rules.some((r) => r.album_id !== "") ? d.outside : "hold" };
  }

  /** What is judged and sent: albums deleted meanwhile are left out. */
  private savable(): Omit<Rotation, "id"> {
    return withoutDeleted(this.effective(), this.albums);
  }

  /** The same with the id of the slideshow it edits: the backend finds the pictures that had their turn by it. */
  private identified(): Omit<Rotation, "id"> & { id?: string } {
    return { ...this.savable(), ...(this.rotation ? { id: this.rotation.id } : {}) };
  }

  private patch(change: Partial<Omit<Rotation, "id">>, immediate = false): void {
    // the album of an albums source is the first of its list: a changed album keeps both in step
    const albums = "album_id" in change && !("album_ids" in change) && this.draft.source === "albums" ? { album_ids: change.album_id ? [change.album_id] : [] } : {};
    this.draft = { ...this.draft, ...change, ...albums };
    this.error = "";
    this.pv.queue(immediate);
  }

  private async loadCandidates(refresh = false): Promise<void> {
    const draft = this.drafts;
    this.candState = "loading";
    const include = (this.rotation?.conditions ?? []).flatMap((c) => (c.entity_id ? [c.entity_id] : []));
    try {
      const got = (await this.deps.candidates?.(include, refresh)) ?? null;
      if (draft === this.drafts) [this.cands, this.candState] = [got, "ready"];
    } catch {
      if (draft === this.drafts) this.candState = "failed";
    }
  }

  private frameCount(): number {
    return Math.max(1, targetFrameIds(this.draft, this.places, this.rotations).length);
  }

  private floor(): number {
    return minIntervalMinutes(this.frameCount());
  }

  private album(id: string): Album | undefined {
    return this.albums.find((a) => a.id === id);
  }

  private budgetInput(): EditorBudgetInput {
    return { usage: this.usage, rotations: this.rotations, places: this.places, draft: this.savable(), editing: this.gone ? null : this.rotation, preview: this.pv.usage };
  }

  /** The one day total the figure, the meter and Save all read. */
  private budget(): EditorBudget {
    return editorBudget(this.budgetInput(), new Date());
  }

  /* ---------------------------------------------------------------- pieces */

  private async createAlbumFromAll(): Promise<boolean | void> {
    if (!this.deps.albumFromAll) return;
    try {
      const album = await this.deps.albumFromAll();
      this.patch({ album_id: album.id });
    } catch {
      this.error = t("sched.ed.albumFromAllFailed");
      return false;
    }
  }

  private async save(): Promise<boolean | void> {
    const reason = this.blocked();
    if (reason || this.saving) return;
    this.saving = true;
    this.error = "";
    const draft = this.drafts;
    const done = await this.day.commit();
    if (draft !== this.drafts) return;
    if (!done) {
      this.saving = false;
      return false;
    }
    try {
      const { name, ...rest } = this.savable();
      // a new setting of one frame decides alone; an existing one keeps what it had
      const replaces = rest.target_type === "frame" ? (this.rotation ? rest.replaces_place : true) : false;
      const saved = await this.deps.save({ ...rest, replaces_place: replaces, ...(name?.trim() ? { name: name.trim() } : {}), ...(this.rotation ? { id: this.rotation.id } : {}) });
      if (draft === this.drafts) {
        this.leave.mark();
        emit<{ id: string; created: boolean }>(this, "af-saved", { id: saved.id, created: !this.rotation || this.gone });
      }
    } catch (e) {
      if (draft !== this.drafts) return;
      this.error = e instanceof ApiError ? t("sched.ed.saveFailedWhy", { reason: errorReason(e) }) : t("sched.ed.saveFailed");
      this.saving = false;
      return false;
    }
  }

  /** Conditions Home Assistant no longer knows: the stored ones its status calls broken, and the ones its list lacks. */
  private brokenConditions(): number[] {
    const stored = this.rotation?.conditions ?? [];
    return (this.draft.conditions ?? []).flatMap((c, i) => {
      if (c.kind !== "entity" || !c.entity_id) return [];
      const same = stored[i]?.entity_id === c.entity_id && this.deps.status?.conditions.some((s) => s.index === i && s.broken);
      return same || (this.cands && !this.cands.switches.some((s) => s.entity_id === c.entity_id)) ? [i] : [];
    });
  }

  /** Why Save is off, as text, or "" when it is on. */
  private blocked(): string {
    const d = this.savable();
    if (!targetExists(d, this.places, this.frames)) return t("sched.ed.block.target");
    // a slideshow that is off changes nothing: only its target must be there, the rest waits
    if (d.mode === "static") return "";
    const problem = validationProblem(d, 0);
    if (problem) return t(`sched.ed.block.${problem}`);
    const range = intervalProblem(d.interval_minutes);
    if (range) return t(`often.${range}`);
    if (d.interval_minutes < this.floor()) return t("sched.ed.block.interval");
    const ids = new Set(d.rules.map((r) => r.id));
    if (d.rules.some((r) => ruleProblems(r, this.today()).length > 0) || this.pv.rules?.errors.some((e) => ids.has(e.rule_id))) return t("rule.block");
    const cond = conditionProblem(d.conditions ?? [], this.cands ? this.cands.persons.length : null, this.brokenConditions());
    if (cond) return t(`cond.block.${cond}`);
    return this.budget().blocked ? t("sched.ed.block.budget") : "";
  }

  private sentence(): string {
    const d = this.savable();
    if (d.mode === "static") return showsSentence(d, this.albums);
    const noSource = d.source === "albums" && !d.album_id && d.album_ids.length === 0;
    if (noSource) return t("sched.ed.albumNone.text");
    const names = this.cands ? conditionNames(this.cands) : NO_NAMES;
    return showsSentence(d, this.albums, false, whenWords(this.deps.timeZone, this.deps.now?.() ?? Date.now(), names, this.deps.status));
  }

  /** A slideshow that is off starts: its settings appear below the sentence, which takes the focus of the button that goes. */
  private async start(): Promise<void> {
    this.patch({ mode: "rotate", enabled: true }, true);
    await this.updateComplete;
    this.shadowRoot?.querySelector<HTMLElement>(".sentence")?.focus();
  }

  /** The draft differs from the one the editor opened with or last saved. */
  isDirty(): boolean {
    return this.leave.isDirty();
  }

  /** The page leaves on its own (a link, the browser's back): true when nothing is lost or the discard was confirmed. */
  requestLeave(): Promise<boolean> {
    return this.leave.ask();
  }

  private toSleep(): void {
    this.leave.request(() => requestAnimationFrame(() => (this.getRootNode() as ShadowRoot).querySelector("af-sleep-section")?.scrollIntoView({ block: "start" })));
  }

  /** Everything that only a running slideshow has: its pictures, how often, when, only when and the battery. */
  private renderPlan(frames: string[], peak: boolean, note: string): TemplateResult {
    const d = this.draft;
    return html`<fieldset>
        <legend>${t("sched.ed.pictures")} <af-help topic="help.schedules.order" about=${t("sched.ed.order")}></af-help></legend>
        ${renderSource({
          draft: d,
          albums: this.albums,
          frames: this.frames,
          libraryTotal: this.deps.libraryTotal?.() ?? 0,
          cover: this.deps.cover,
          pick: (change) => this.patch(change),
          albumFromAll: this.deps.albumFromAll ? () => this.createAlbumFromAll() : null,
        })}
        ${renderOrder(d, (order) => this.patch({ order }))}
      </fieldset>
      ${renderFittingFor(this.identified(), frames, this.frames)}
      <af-schedule-often
        .minutes=${d.interval_minutes}
        .frames=${this.frameCount()}
        .floor=${this.floor()}
        .epoch=${this.drafts}
        .preview=${this.pv.usage}
        ?previewing=${this.pv.pending}
        ?peak=${peak}
        device-id=${frames.length === 1 && d.target_type === "frame" ? frames[0]! : ""}
        @af-change=${(e: CustomEvent<{ minutes: number }>) => this.patch({ interval_minutes: e.detail.minutes })}
        >${renderOver(this.budgetInput(), this.budget(), this.floor(), (minutes) => this.patch({ interval_minutes: minutes }))}</af-schedule-often
      >
      <af-schedule-when
        .rules=${d.rules}
        ?off=${this.rulesOff}
        .outside=${d.outside}
        .source=${d.source}
        source-words=${sourceWords(d, this.albums)}
        .preview=${this.pv.rules}
        .state=${this.pv.rulesState}
        today=${this.today()}
        .albums=${this.albums}
        .choices=${d.source === "frame" ? null : this.albums}
        month=${this.pv.month}
        zone=${this.deps.timeZone ?? ""}
        note=${note}
        ?ends-now=${endsNow(this.rotation, this.deps.now?.() ?? Date.now(), this.pv.rules)}
        .epoch=${this.drafts}
        @af-rules=${(e: CustomEvent<{ rules: Rotation["rules"]; outside: Rotation["outside"]; immediate: boolean }>) => this.patch({ rules: e.detail.rules, outside: e.detail.outside }, e.detail.immediate)}
        @af-when=${(e: CustomEvent<{ off: boolean }>) => {
          this.rulesOff = e.detail.off;
          this.pv.queue();
        }}
        @af-month-change=${(e: CustomEvent<{ month: string }>) => {
          this.pv.month = e.detail.month;
          this.pv.queue(true);
        }}
        @af-retry=${() => this.pv.queue(true)}
        @af-sleep-link=${() => this.toSleep()}
      ></af-schedule-when>
      <af-schedule-conditions
        .conditions=${d.conditions ?? []}
        .candidates=${this.cands}
        .state=${this.candState}
        .broken=${this.brokenConditions()}
        @af-conditions=${(e: CustomEvent<{ conditions: RotationCondition[] }>) => this.patch({ conditions: e.detail.conditions })}
        @af-retry=${() => void this.loadCandidates(true)}
      ></af-schedule-conditions>
      ${renderBattery({ draft: d, places: this.places, rotations: this.rotations, frames: this.frames, forecast: this.pv.usage?.battery ?? {} })} `;
  }

  /** The request budget above the footer's buttons. */
  private renderFigure(reason: string, rules: number): TemplateResult {
    const d = this.draft;
    const b = this.budget();
    const costRow = this.pv.usage?.per_interval?.find((c) => c.minutes === d.interval_minutes);
    return html`${renderCost(
      {
        budget: b,
        ...costOf(d, rules, costRow, b.mine),
        narrow: this.size.value === "narrow",
        open: this.budgetOpen,
        previewing: this.pv.pending,
        // no figure from the backend and a reason the form names: that reason stands in for the cost
        ...costRefusal(reason, this.pv.usage === null, d.interval_minutes),
        onToggle: (open) => (this.budgetOpen = open),
      },
      this.usage.share,
    )}`;
  }

  override render(): TemplateResult {
    const d = this.draft;
    const reason = this.blocked();
    const error = this.error || this.day.message;
    const eff = this.effective();
    const heading = this.rotation ? slideshowTitle(this.rotation, this.albums) || t("sched.ed.edit") : t("sched.ed.new");
    const still = d.mode === "static";
    const sentence = this.sentence();
    const status = statusLine(this.pv.rules, eff.rules.length > 0, !!this.rotation, this.brokenConditions().length > 0);
    const frames = targetFrameIds(d, this.places, this.rotations);
    const note = sleepFirstNote(this.deps, this.places, frames, this.deps.now?.() ?? Date.now());
    return html`<af-sheet ?open=${this.open} detent="full" heading=${heading} @af-close=${(e: Event) => this.leave.onClose(e)}>
        <af-help slot="header-actions" topic="help.schedules.new" about=${t("sched.ed.new")}></af-help>
        <div class="form">
          <div>
            <p class="sentence" tabindex="-1" aria-live="polite">${sentence}</p>
            ${still ? html`<af-button class="start" icon="play" @click=${() => void this.start()}>${t("sched.ed.start")}</af-button>` : nothing}
            ${status && !still ? html`<p class="helper">${status}</p>` : nothing}
          </div>
          <af-field
            label=${t("sched.ed.name")}
            placeholder=${slideshowTitle({ ...d, name: "" }, this.albums)}
            .value=${d.name ?? ""}
            @af-input=${(e: CustomEvent<string>) => (this.draft = { ...this.draft, name: e.detail })}
          ></af-field>
          ${renderTargets({ draft: d, places: this.places, frames: this.frames, home: this.home, rotations: this.rotations, albums: this.albums, editingId: this.rotation?.id ?? null, pick: (type, id) => this.patch(targetPick(d, type, id, this.frames, this.albums)) })}
          ${still ? nothing : this.renderPlan(frames, eff.rules.length > 0, note?.text ?? "")}
        </div>
        <div slot="footer" class="footer">
          ${renderElsewhere(this.gone, this.off && d.enabled === false)} ${this.renderFigure(reason, eff.rules.length)}
          <div class="actions">
            ${error ? html`<p class="err" role="alert">${error} <af-help topic="help.schedules.saveFails"></af-help></p>` : nothing}
            <af-button @click=${() => this.leave.request()}>${t("action.cancel")}</af-button>
            <af-button variant="primary" ?loading=${this.saving} loading-label=${t("action.saving")} disabled-reason=${reason} ?disabled=${reason !== ""} .action=${() => this.save()}
              >${t(this.gone ? "elsewhere.create" : "action.save")}</af-button
            >
          </div>
        </div>
      </af-sheet>
      ${this.leave.render()}`;
  }
}

const stored = (r: Rotation): Omit<Rotation, "id"> => structuredClone({ ...r, id: undefined } as Omit<Rotation, "id">);

declare global {
  interface HTMLElementTagNameMap {
    "af-schedule-editor": AfScheduleEditor;
  }
}
