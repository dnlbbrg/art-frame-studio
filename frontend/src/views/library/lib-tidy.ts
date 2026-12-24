import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { TidyGroup, TidyStatus } from "../../api/contract";
import { SizeController } from "../../data/layout";
import { StoreController, type Store, errorReason } from "../../data/store";
import { formatNumber, t } from "../../i18n";
import { formatBytes } from "../schedules/logic";
import { AfElement, baseStyles, emit } from "../../styles/base";
import "../../components/af-button";
import "../../components/af-empty";
import "../../components/af-help";
import "../../components/af-icon";
import "../../components/af-notice";
import "../../components/af-progress-line";
import "../../components/af-sheet";
import "./tidy-strings";
import { focusButton } from "../../styles/focus";
import type { LibGrid } from "./lib-grid";
import { dupeStyles, renderDupeGroup } from "./lib-dupes";
import { tidySheetStyles } from "./lib-tidy-styles";
import {
  actionLabel,
  announceKey,
  announcement,
  failedDetail,
  groupFigures,
  opensWithCheck,
  planIsEmpty,
  progressValue,
  progressWords,
  noticeCovered,
  tidyNotice,
  type NearPair,
  type NoticeAction,
} from "./tidy-logic";

/** Send one tidy command; a call that fails says so in a toast and leaves the state as it was. */
async function tidyCall(store: Store, action: "status" | "check" | "apply" | "stop"): Promise<boolean> {
  try {
    await store.actions.tidy(action);
    return true;
  } catch (err) {
    store.toast(t("tidy.error.call", { reason: errorReason(err) }), { tone: "red" });
    return false;
  }
}

/**
 * The notices above the library grid: the one-time tidy (on the page "Alle Bilder", administrators only) and the
 * near duplicates of an upload run (on the page the run started on). Each opens its sheet.
 */
@customElement("lib-tidy-notices")
export class LibTidyNotices extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: contents;
      }
      /* wide: the page gutter already insets the line, so it stands on the content edge; narrow runs edge to edge */
      .line {
        padding: var(--af-space-3) 0 0;
      }
      .line[size="narrow"] {
        padding-inline: var(--af-space-4);
      }
      .line.covered {
        display: none;
      }
      /* a title or file name without a space breaks instead of widening the page */
      .line {
        overflow-wrap: anywhere;
      }
    `,
  ];

  /** The page offers the tidy ("Alle Bilder"). */
  @property({ type: Boolean }) offer = false;
  @property({ attribute: false }) near: readonly NearPair[] = [];
  @state() private sheetOpen = false;
  @state() private compareOpen = false;
  /** The `finished_at` of the finished tidy this user dismissed; undefined until read. */
  @state() private seen: string | null | undefined;
  private readonly store = new StoreController(this);
  private asked = false;

  protected override willUpdate(): void {
    const store = this.store.value;
    if (this.asked || !store.state.isAdmin) return;
    this.asked = true;
    void tidyCall(store, "status");
    void store.actions.tidySeen().then((seen) => (this.seen = seen));
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has("near") && !this.near.length) this.compareOpen = false;
  }

  /** This user saw the finished run: the notice goes and the next browser does not show it either. */
  private markSeen(finishedAt: string): void {
    this.seen = finishedAt;
    void this.store.value.actions.markTidySeen(finishedAt).catch(() => undefined);
  }

  private act(action: NoticeAction): void {
    const status = this.store.value.state.tidy;
    if (action === "resume") void tidyCall(this.store.value, "apply");
    else if (action === "dismiss" && status?.finished_at) void this.dismiss(status.finished_at);
    else this.sheetOpen = true;
  }

  /** The notice goes with its button: the focus moves on to the next notice, else to the grid. */
  private async dismiss(finishedAt: string): Promise<void> {
    const held = this.shadowRoot?.activeElement;
    this.markSeen(finishedAt);
    await this.updateComplete;
    if (!held || held.isConnected) return;
    const next = this.renderRoot.querySelector<HTMLElement>("af-notice af-button");
    if (next) focusButton(next);
    else (this.getRootNode() as ParentNode).querySelector<LibGrid>(".main:not([inert]) lib-grid")?.focusStop();
  }

  private nearNotice(): TemplateResult | typeof nothing {
    const [first] = this.near;
    if (!first) return nothing;
    const text = t("tidy.near", { n: this.near.length, title: first.image.title || t("common.untitled"), other: first.near.title || t("common.untitled") });
    return html`<af-notice class="line" data-notice="near" text=${text}>
      <af-button size="sm" @click=${() => (this.compareOpen = true)}>${t("tidy.near.compare")}</af-button>
    </af-notice>`;
  }

  override render(): TemplateResult | typeof nothing {
    const store = this.store.value;
    if (!store.state.isAdmin) return nothing;
    const notice = this.offer && this.seen !== undefined ? tidyNotice(store.state.tidy, this.seen) : null;
    return html`${
        notice
          ? html`<af-notice
              class="line ${noticeCovered(store.state.tidy, this.sheetOpen) ? "covered" : ""}"
              data-notice="tidy"
              tone=${notice.tone}
              text=${notice.text}
              detail=${notice.detail}
              help="help.library.tidy"
            >
              <af-button size="sm" data-action=${notice.action} @click=${() => this.act(notice.action)}>${actionLabel(notice.action)}</af-button>
            </af-notice>`
          : nothing
      }
      ${this.nearNotice()}
      <lib-tidy-layer
        ?open=${this.sheetOpen}
        @lib-close=${() => (this.sheetOpen = false)}
        @lib-trash=${() => (this.sheetOpen = false)}
        @lib-seen=${(e: CustomEvent<string>) => this.markSeen(e.detail)}
      ></lib-tidy-layer>
      <lib-compare-layer ?open=${this.compareOpen} .pairs=${this.near} @lib-close=${() => (this.compareOpen = false)}></lib-compare-layer>`;
  }
}

/** The sheet "Bibliothek aufräumen": the check, the preview, the run, and what it did. Closing it never stops a run. */
@customElement("lib-tidy-layer")
export class LibTidyLayer extends AfElement {
  static override styles = [baseStyles, dupeStyles, tidySheetStyles];

  @property({ type: Boolean, reflect: true }) open = false;
  /** What the hidden live region says now: the phase, then every full quarter of it. */
  @state() private said = "";
  /** The check this opening sends is on its way: the sheet shows its progress, not the finished run it opened on. */
  @state() private starting = false;
  private lastKey = "";
  private readonly store = new StoreController(this);
  private readonly size = new SizeController(this);

  private get status(): TidyStatus | null {
    return this.store.value.state.tidy;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const status = this.status;
    if (changed.has("open") && this.open && opensWithCheck(status)) void this.startCheck();
    if (!status) return;
    const key = announceKey(status);
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.said = announcement(status);
    }
  }

  /** The button of one state goes with it (Aufräumen, Anhalten): its focus moves to the heading, so the keyboard, Esc included, stays in the sheet. */
  protected override update(changed: PropertyValues<this>): void {
    const held = this.open && this.hasUpdated ? this.renderRoot.querySelector("af-sheet > :focus, af-sheet > :focus-within") : null;
    super.update(changed);
    if (held && !held.isConnected) this.renderRoot.querySelector("af-sheet")?.focusHeading();
  }

  private async startCheck(): Promise<void> {
    this.starting = true;
    try {
      await tidyCall(this.store.value, "check");
    } finally {
      this.starting = false;
    }
  }

  private readonly close = (): void => void emit(this, "lib-close");

  private async stop(close: boolean): Promise<void> {
    if ((await tidyCall(this.store.value, "stop")) && close) this.close();
  }

  private async keepApart(group: TidyGroup): Promise<void> {
    const store = this.store.value;
    try {
      for (const other of group.others) await store.actions.keepApart(group.keeper.id, other.id);
      await tidyCall(store, "status");
    } catch (err) {
      store.toast(t("tidy.error.call", { reason: errorReason(err) }), { tone: "red" });
    }
  }

  private done(status: TidyStatus): void {
    if (status.finished_at) emit(this, "lib-seen", status.finished_at);
    this.close();
  }

  private progress(status: TidyStatus | null, lead: string): TemplateResult {
    const shown = status ?? { phase: "looking", done: 0, total: 0 };
    return html`<div class="body">
      <af-progress-line .value=${progressValue(shown)} text=${progressWords(shown)}></af-progress-line>
      <p class="lead">${lead}</p>
    </div>`;
  }

  private titleRows(status: TidyStatus & { plan: NonNullable<TidyStatus["plan"]> }): TemplateResult {
    return html`<ul class="titles">
      ${status.plan.titles
        .slice(0, 5)
        .map((row) => html`<li><span class="before">${row.before || t("common.untitled")}</span><af-icon name="next" aria-hidden="true"></af-icon><span class="after">${row.after}</span></li>`)}
    </ul>`;
  }

  private preview(status: TidyStatus & { plan: NonNullable<TidyStatus["plan"]> }, narrow: boolean): TemplateResult {
    const { summary, groups } = status.plan;
    const figures = groupFigures(groups);
    return html`<div class="body">
      <section class="section">
        <h3>${t("tidy.plan.bytesHeading")}</h3>
        ${
          summary.smaller > 0
            ? html`<p>${t("tidy.plan.bytes", { before: formatBytes(summary.bytes_before), after: formatBytes(summary.bytes_after) })}</p>
                <p class="detail">${t("tidy.plan.bytesDetail", { n: summary.smaller })}</p>`
            : html`<p>${t("tidy.plan.bytesNone")}</p>`
        }
      </section>
      <section class="section">
        <h3>${t("tidy.plan.titlesHeading")}</h3>
        ${
          summary.titled > 0
            ? html`<p>${t("tidy.plan.titles", { n: summary.titled })}</p>
                ${this.titleRows(status)}
                <p class="detail">${t("tidy.plan.titlesDetail")}</p>`
            : html`<p>${t("tidy.plan.titlesNone")}</p>`
        }
      </section>
      <section class="section" data-section="groups">
        <h3>${t("tidy.plan.groupsHeading")}</h3>
        ${
          figures.n > 0
            ? html`<p>${t("tidy.plan.groups", { n: figures.n, copies: t("tidy.plan.copies", { n: figures.merged }) })}</p>
                ${groups.map((group) => {
                  const label = t("tidy.group.label", { keeper: group.keeper.title || t("common.untitled"), n: group.others.length });
                  const actions = html`<af-button size="sm" variant="link" data-action="keep-apart" aria-label=${`${label} ${t("tidy.plan.keepApart")}`} @click=${() => void this.keepApart(group)}
                    >${t("tidy.plan.keepApart")}</af-button
                  >`;
                  return renderDupeGroup(group, { narrow, actions });
                })}`
            : html`<p>${t("tidy.plan.groupsNone")}</p>`
        }
      </section>
      <section class="section">
        <h3>${t("tidy.plan.carriesHeading")}</h3>
        <p class="detail">${t("tidy.plan.carries")}</p>
      </section>
    </div>`;
  }

  private doneBody(status: TidyStatus): TemplateResult {
    const r = status.result;
    const line = (key: string, n: number): TemplateResult | typeof nothing => (n > 0 ? html`<p>${t(key, { n })}</p>` : nothing);
    // the heading and its lines are one section, at the rhythm of the preview's sections
    return html`<div class="body">
      <section class="section">
        <h3>${t("tidy.done.title")}</h3>
        ${r && r.bytes_before > 0 ? html`<p>${t("tidy.done.bytes", { before: formatBytes(r.bytes_before), after: formatBytes(r.bytes_after) })}</p>` : nothing}
        ${r ? html`${line("tidy.done.smaller", r.smaller)}${line("tidy.done.titled", r.titled)}${line("tidy.done.merged", r.merged)}${line("tidy.done.held", r.held)}${line("tidy.done.failed", r.failed)}` : nothing}
      </section>
    </div>`;
  }

  /** The body and footer of the state the tidy is in. */
  private content(status: TidyStatus | null, narrow: boolean): { body: TemplateResult; footer: TemplateResult | typeof nothing } {
    const quiet = (label: string, run: () => void, action: string): TemplateResult => html`<af-button slot="footer" variant="quiet" data-action=${action} @click=${run}>${label}</af-button>`;
    const primary = (label: string, run: () => void, action: string): TemplateResult => html`<af-button slot="footer" variant="primary" data-action=${action} @click=${run}>${label}</af-button>`;
    const state = status?.state ?? "idle";
    const plan = status?.plan ?? null;
    if (status && state === "checked" && plan) {
      const body = this.preview({ ...status, plan }, narrow);
      if (planIsEmpty(plan)) return { body: html`<div class="body"><p class="plain">${t("tidy.plan.nothing")}</p></div>`, footer: quiet(t("tidy.sheet.close"), () => this.close(), "close") };
      return { body, footer: html`${quiet(t("tidy.sheet.cancel"), () => this.close(), "cancel")}${primary(t("tidy.sheet.start"), () => void tidyCall(this.store.value, "apply"), "apply")}` };
    }
    if (status && state === "running") {
      return {
        body: this.progress(status, t("tidy.sheet.runningLead")),
        footer: html`<af-button slot="footer" data-action="stop" @click=${() => void this.stop(false)}>${t("tidy.sheet.stop")}</af-button>`,
      };
    }
    if (status && state === "paused") {
      return {
        body: html`<div class="body"><p class="plain">${t("tidy.sheet.paused", { done: formatNumber(status.done), total: formatNumber(status.total) })}</p></div>`,
        footer: html`${quiet(t("tidy.sheet.close"), () => this.close(), "close")}${primary(t("tidy.notice.resume"), () => void tidyCall(this.store.value, "apply"), "resume")}`,
      };
    }
    if (status && state === "done" && !this.starting) {
      const merged = (status.result?.merged ?? 0) > 0;
      return {
        body: this.doneBody(status),
        footer: html`${merged ? quiet(t("tidy.done.trash"), () => emit(this, "lib-trash"), "trash") : nothing}${primary(t("tidy.done.close"), () => this.done(status), "done")}`,
      };
    }
    if (status && state === "failed") {
      const again = status.plan || status.done > 0 ? "apply" : "check";
      return {
        body: html`<div class="body">
          <af-inline-error headline=${t("tidy.failed.title")} message=${failedDetail(status.error)} @af-retry=${() => void tidyCall(this.store.value, again)}></af-inline-error>
        </div>`,
        footer: nothing,
      };
    }
    // checking, or opened from idle and the check is on its way
    return {
      body: this.progress(status, t("tidy.sheet.checkingLead")),
      footer: html`<af-button slot="footer" data-action="cancel" @click=${() => void this.stop(true)}>${t("tidy.sheet.cancel")}</af-button>`,
    };
  }

  override render(): TemplateResult {
    const narrow = this.size.value === "narrow";
    const { body, footer } = this.content(this.status, narrow);
    return html`<af-sheet heading=${t("tidy.sheet.title")} focus-title detent=${narrow ? "full" : ""} ?open=${this.open} @af-close=${() => this.close()}>
      ${body}${footer}
      <div class="sr-only" role="status">${this.said}</div>
    </af-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "lib-tidy-notices": LibTidyNotices;
    "lib-tidy-layer": LibTidyLayer;
  }
}
