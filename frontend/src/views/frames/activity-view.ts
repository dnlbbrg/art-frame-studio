import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { repeat } from "lit/directives/repeat.js";
import type { DeliveryEntry, FrameEntry } from "../../api/contract";
import { ActivityController } from "../../data/activity";
import { frameLook, homeLongest, slotScale } from "../../data/frame-specs";
import { arrivalFor, orientationFor } from "../../data/delivery";
import { SizeController } from "../../data/layout";
import { StoreController } from "../../data/store";
import { TickController } from "../../data/ticker";
import { t } from "../../i18n";
import type { ParsedRoute } from "../../nav";
import { AfElement, baseStyles, emit } from "../../styles/base";
import { SIZE } from "../../styles/sizes";
import { animate, DUR, EASE, prefersReducedMotion, SHIFT } from "../../styles/motion";
import type { AfField } from "../../components/af-fields";
import type { RegisterOption } from "../../components/af-filter-register";
import "../../components/af-button";
import "../../components/af-empty";
import "../../components/af-fields";
import "../../components/af-help";
import "../../components/af-filter-register";
import "../../components/af-filter-select";
import "../../components/af-frame";
import "../../components/af-icon-button";
import "../../components/af-page-header";
import "../../components/af-sheet";
import type { AfActivityRow } from "./activity-row";
import "./activity-row";
import { automationBlock } from "./activity-examples";
import { automationStyles } from "./activity-styles";
import { activityFact, countByResult, filterDeliveries, groupByDay, RESULT_FILTERS, resultOf, type ActivityFilter, type ResultFilter } from "./logic";
import { copyText, scrollHost } from "./ui";
import "./strings";

const COPIED_MS = 1500;
const WEEK_MS = 7 * 24 * 3600 * 1000;

/** Activity: every delivery grouped by day, filtered by result and frame, the automation examples closed at the end. */
@customElement("af-view-activity")
export class AfViewActivity extends AfElement {
  static override styles = [
    baseStyles,
    automationStyles,
    css`
      :host {
        display: block;
      }
      /* the page fills the content area, so a page empty state centres in the free area and the examples close it */
      .page {
        display: flex;
        flex-direction: column;
        min-height: var(--_fill, 0px);
      }
      .wrap {
        flex: 1;
      }
      /* empty log: the statement takes the free area, the examples stay pinned under it */
      .wrap.empty {
        display: flex;
        flex-direction: column;
      }
      .wrap.empty > af-empty {
        flex: 1;
      }
      /* wide: one calm line under the header. The search grows to a capped width, the two selects take their own
         width (the frame name ellipsizes), the reset link follows only while a filter is active. Whatever does not fit
         wraps whole, so the line never depends on how long the frame names are */
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--af-space-3) var(--af-space-4);
        margin-bottom: var(--af-space-6);
      }
      .toolbar af-field.search {
        /* the basis is the floor, so the line wraps only when even the floor does not fit, then grows to the cap */
        flex: 1 1 calc(var(--af-toolbar-field-w) * 0.75);
        min-width: calc(var(--af-toolbar-field-w) * 0.75); /* never narrower than its placeholder: wraps instead of clipping */
        max-width: calc(var(--af-toolbar-field-w) * 1.5);
      }
      /* resetting is housekeeping, not the page's action: the link reads in the secondary text colour, never the accent */
      .toolbar af-button.reset {
        --af-link-color: var(--af-text-2);
      }
      .toolbar af-filter-select {
        flex: 0 1 auto;
        max-width: min(100%, calc(var(--af-toolbar-field-w) * 1.5)); /* the value takes its own width, a long frame name ellipsizes */
      }
      af-field.search {
        display: block;
      }
      /* one rule under the whole row: the field's own underline lies on it (pulled down by the line width), so the
         line runs on under the filter button instead of stopping short of it */
      .tools {
        display: flex;
        align-items: flex-end;
        gap: var(--af-space-2);
        margin-bottom: var(--af-space-5);
        border-bottom: var(--af-border-strong);
      }
      .tools af-field.search {
        flex: 1 1 auto;
        width: auto;
        min-width: 0;
        margin-bottom: calc(-1 * var(--af-line-w));
      }
      /* narrow: the filter is an icon button, the count of active filters a badge on its corner */
      .filter-btn {
        position: relative;
        flex: none;
        /* hangs by the button's blank, so the glyph meets the content edge like the help mark and the row chevrons */
        margin-inline-end: calc((var(--af-icon-size) - var(--af-control-h)) / 2);
      }
      .badge {
        position: absolute;
        top: 0;
        right: 0;
        display: inline-grid;
        place-items: center;
        min-width: var(--af-icon-sm);
        height: var(--af-icon-sm);
        padding: 0 var(--af-space-1);
        pointer-events: none;
        background: var(--af-text);
        color: var(--af-surface-ground);
        border-radius: var(--af-radius-xs);
        font: var(--af-type-meta);
        font-weight: var(--af-weight-strong);
        font-variant-numeric: tabular-nums;
      }
      .sheet-registers {
        display: flex;
        flex-direction: column;
        gap: var(--af-space-6);
      }
      .sheet-group h3 {
        margin: 0 0 var(--af-space-2);
        font: var(--af-type-meta);
        color: var(--af-text-2);
      }
      h2.day {
        margin: var(--af-space-8) 0 var(--af-space-2);
        font: var(--af-type-section);
      }
      h2.day:first-of-type {
        margin-top: 0;
      }
      .group {
        display: block;
      }
      /* nothing sent yet: one empty state (af-empty, stacked), the frames as they show right now its object; the rows
         start on one line and every stage has the same height with its frame on the floor, so the names share a baseline */
      .showing {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        align-items: flex-start;
        gap: var(--af-space-8) var(--af-space-6);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      :host([narrow]) .showing {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--af-space-6) var(--af-space-4);
      }
      .showing li {
        display: flex;
        flex-direction: column;
        align-items: center;
        width: calc(var(--af-frame-mini) + var(--af-space-8));
        min-width: 0;
        text-align: center;
      }
      :host([narrow]) .showing li {
        width: auto;
      }
      .showing .stage {
        display: flex;
        align-items: flex-end;
        justify-content: center;
        min-height: var(--af-frame-mini);
        margin-bottom: var(--af-space-3);
      }
      .showing .name {
        font: var(--af-type-ui-strong);
        overflow-wrap: anywhere;
      }
      .showing .title {
        font: var(--af-type-meta);
        color: var(--af-text-2);
        overflow-wrap: anywhere;
      }
    `,
  ];

  @property({ attribute: false }) route!: ParsedRoute;
  @property() basePath = "";
  @state() private result: ResultFilter = "all";
  @state() private frame = "all";
  @state() private search = "";
  @state() private filtersOpen = false;
  @state() private copied = "";
  @query("af-field.search") private searchField?: AfField;
  private readonly store = new StoreController(this);
  private readonly size = new SizeController(this);
  private readonly tick = new TickController(this);
  private seen = new Set<string>();
  private first = true;
  private routeFrame = "";
  /** A page left by back or a link does not keep its filter sheet open for the way back. */
  private readonly activity = new ActivityController(this, { deactivate: () => (this.filtersOpen = false) });

  private fillObserver?: ResizeObserver;

  override connectedCallback(): void {
    super.connectedCallback();
    this.watchFill();
    this.addEventListener("af-shortcut", this.onShortcut as EventListener);
    this.addEventListener("af-reveal", this.onReveal);
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.fillObserver?.disconnect();
    this.fillObserver = undefined;
    this.removeEventListener("af-shortcut", this.onShortcut as EventListener);
    this.removeEventListener("af-reveal", this.onReveal);
  }

  /** Keep `--_fill` at the height of the content area inside the column, so a page empty state centres in the free area. */
  private watchFill(): void {
    const main = this.fillObserver ? null : scrollHost(this);
    if (!main) return;
    this.fillObserver = new ResizeObserver(() => {
      const column = this.parentElement ? getComputedStyle(this.parentElement) : null;
      const pad = column ? (parseFloat(column.paddingTop) || 0) + (parseFloat(column.paddingBottom) || 0) : 0;
      this.style.setProperty("--_fill", `${Math.max(0, main.clientHeight - pad)}px`);
    });
    this.fillObserver.observe(main);
  }

  private onShortcut = (e: CustomEvent<string>): void => {
    if (e.detail === "/") this.searchField?.focus();
  };

  /** The job the address names (a ticket's Details) must show: filters that would hide it are cleared. */
  private unfilter(): void {
    const id = this.route?.query.delivery;
    const job = this.store.value.state.deliveries.find((d) => d.id === id);
    if (!job || filterDeliveries([job], { result: this.result, frame: this.frame, query: this.search }).length) return;
    this.result = "all";
    this.search = "";
    this.frame = job.device_id === this.routeFrame ? this.routeFrame : "all";
  }

  /** Details pressed again for an address this page already has: the route does not change, so the shell says so. */
  private onReveal = async (): Promise<void> => {
    this.unfilter();
    await this.updateComplete;
    const rows = [...this.renderRoot.querySelectorAll<AfActivityRow>("af-activity-row")];
    const row = rows.find((r) => r.dataset.id === this.route?.query.delivery);
    if (!row) return;
    // opening scrolls the row into view by itself; an open one only needs the scroll
    if (row.open) row.scrollIntoView?.({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    else row.open = true;
    await row.focusRevealed();
  };

  protected override willUpdate(changed: PropertyValues<this>): void {
    // `/activity/<device id>` opens the log filtered to that frame (link "Alle anzeigen" on the frame detail).
    const wanted = this.route?.params[0] ?? "";
    if (changed.has("route") && wanted !== this.routeFrame) {
      this.routeFrame = wanted;
      this.frame = wanted && this.store.value.frame(wanted) ? wanted : "all";
    }
    if (changed.has("route")) this.unfilter();
  }

  protected override updated(): void {
    const rows = [...this.renderRoot.querySelectorAll<HTMLElement>("af-activity-row")];
    const fresh = rows.filter((r) => !this.seen.has(r.dataset.id ?? ""));
    for (const r of rows) this.seen.add(r.dataset.id ?? "");
    // the first rows arrive with the page, never one by one
    if (this.first && rows.length) {
      this.first = false;
    } else if (!this.first) {
      // a live delivery arrives at the top of its day: it unfolds and fades in
      for (const r of fresh) {
        void animate(
          r,
          [
            { opacity: 0, transform: `translateY(${-SHIFT.under}px)` },
            { opacity: 1, transform: "none" },
          ],
          { duration: DUR.slow, easing: EASE.out, fill: "backwards" },
        );
      }
    }
  }

  private async copy(id: string, text: string): Promise<void> {
    if (!(await copyText(text))) {
      this.store.value.toast(t("activity.copyFailed"), { tone: "red" });
      return;
    }
    this.copied = id;
    window.setTimeout(() => (this.copied = this.copied === id ? "" : this.copied), COPIED_MS);
  }

  private resultOptions(counts: Record<ResultFilter, number>): RegisterOption[] {
    return RESULT_FILTERS.map((id) => ({ id, label: id === "all" ? t("activity.filter.all") : id === "active" ? t("activity.filter.active") : t(`phase.${id}.label`), count: counts[id] }));
  }

  private frameOptions(): RegisterOption[] {
    const store = this.store.value;
    return [{ id: "all", label: t("activity.filter.all") }, ...store.house().flat.map((f) => ({ id: f.info.device_id, label: store.frameName(f.info.device_id) }))];
  }

  /** Narrow: the registers as lists, each named by the sheet heading above it. */
  private registers(counts: Record<ResultFilter, number>): TemplateResult {
    const group = (label: string, register: TemplateResult): TemplateResult =>
      html`<div class="sheet-group">
        <h3 aria-hidden="true">${label}</h3>
        ${register}
      </div>`;
    return html`${group(
      t("activity.filter.result"),
      html`<af-filter-register
        variant="list"
        hide-legend
        label=${t("activity.filter.result")}
        .options=${this.resultOptions(counts)}
        value=${this.result}
        @af-change=${(e: CustomEvent<string>) => (this.result = e.detail as ResultFilter)}
      ></af-filter-register>`,
    )}
    ${
      this.store.value.house().flat.length > 1
        ? group(
            t("activity.filter.frame"),
            html`<af-filter-register
              variant="list"
              hide-legend
              label=${t("activity.filter.frame")}
              .options=${this.frameOptions()}
              value=${this.frame}
              @af-change=${(e: CustomEvent<string>) => (this.frame = e.detail)}
            ></af-filter-register>`,
          )
        : nothing
    }`;
  }

  /** Wide: the labelled selects and, while any filter or search is active, the quiet reset link. */
  private toolbar(search: TemplateResult, counts: Record<ResultFilter, number>): TemplateResult {
    const dirty = this.result !== "all" || this.frame !== "all" || this.search.trim() !== "";
    return html`<div class="toolbar">
      ${search}
      <af-filter-select
        label=${t("activity.filter.result")}
        .options=${this.resultOptions(counts)}
        .value=${this.result}
        @af-change=${(e: CustomEvent<string>) => (this.result = e.detail as ResultFilter)}
      ></af-filter-select>
      ${
        this.store.value.house().flat.length > 1
          ? html`<af-filter-select
              class="frame"
              label=${t("activity.filter.frame")}
              .options=${this.frameOptions()}
              .value=${this.frame}
              @af-change=${(e: CustomEvent<string>) => (this.frame = e.detail)}
            ></af-filter-select>`
          : nothing
      }
      ${dirty ? html`<af-button class="reset" variant="link" @click=${() => this.resetFromToolbar()}>${t("activity.reset")}</af-button>` : nothing}
    </div>`;
  }

  /** The reset link disappears with the filters it clears, so the focus moves on to the search instead of the body. */
  private resetFromToolbar(): void {
    this.reset();
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>("af-field.search")?.focus());
  }

  private reset(): void {
    this.result = "all";
    this.frame = "all";
    this.search = "";
  }

  /** The statement for a filter without a hit: good news for "failed", else the filtered frame with its last image. */
  private noMatch(forFrame: readonly DeliveryEntry[], counts: Record<ResultFilter, number>, now: number): TemplateResult {
    const store = this.store.value;
    const reset = html`<af-button variant="secondary" @click=${() => this.reset()}>${t("activity.reset")}</af-button>`;
    const week = forFrame.filter((d) => Date.parse(d.created_at) >= now - WEEK_MS);
    // the claim is "all arrived": only shown and replaced jobs count, any other job of the period withdraws it
    const arrived = week.every((d) => ["shown", "replaced"].includes(resultOf(d)));
    if (this.result === "failed" && counts.failed === 0 && !this.search.trim() && week.length > 0 && arrived) {
      return html`<af-empty headline=${t("activity.noMatch.failed.title")} text=${t("activity.noMatch.failed.text", { count: week.length })}>${reset}</af-empty>`;
    }
    const entry = this.frame === "all" ? undefined : store.frame(this.frame);
    // the claim "no image went there" holds only when the frame had no job in the period
    const text = entry && week.length === 0 ? t("activity.noMatch.text", { frame: store.frameName(this.frame) }) : "";
    return html`<af-empty headline=${t("activity.noMatch.title")} text=${text}> ${entry?.current_url ? this.lastImage(entry) : nothing}${reset} </af-empty>`;
  }

  /** The filtered frame as it is, still showing its last image (real content for the object slot). */
  private lastImage(entry: FrameEntry): TemplateResult {
    const { frames } = this.store.value.state;
    const look = frameLook(entry.info);
    return html`<af-frame
      slot="object"
      shadow
      orientation=${orientationFor(entry.info.mounting)}
      .scale=${slotScale(look, SIZE.frameMini, homeLongest(frames))}
      gen=${look.gen}
      size=${look.size}
      color=${look.color}
      src=${entry.current_url ?? ""}
      avg-color=${entry.avg_color ?? ""}
      alt=${entry.current_title ?? ""}
      .mat=${entry.info.mat_percent}
      state="idle"
      .arrival=${arrivalFor(this.store.value.lastDelivery(entry.info.device_id), entry.confirm_stats, this.tick.now)}
    ></af-frame>`;
  }

  /**
   * Nothing was ever sent: one page empty state, stacked. The frames with the image they report are its object, the
   * send action (admins only) the one primary, the note on where those images came from its `after` line.
   */
  private firstSend(): TemplateResult {
    const { frames, isAdmin } = this.store.value.state;
    const n = frames.length;
    const longest = homeLongest(frames);
    return html`<af-empty stack headline=${t("activity.empty.title")} text=${t("activity.empty.text")}>
      <ul slot="object" class="showing" aria-label=${t(n === 1 ? "activity.now.one" : "activity.now.many", { n })}>
        ${frames.map((f) => {
          const look = frameLook(f.info);
          return html`<li>
            <div class="stage">
              <af-frame
                shadow
                orientation=${orientationFor(f.info.mounting)}
                .scale=${slotScale(look, SIZE.frameMini, longest)}
                gen=${look.gen}
                size=${look.size}
                color=${look.color}
                src=${f.current_url ?? ""}
                avg-color=${f.avg_color ?? ""}
                alt=${f.current_title ?? ""}
                .mat=${f.info.mat_percent}
                state=${!f.status ? "loading" : f.status.online === false ? "offline" : f.current_url ? "idle" : "empty"}
              ></af-frame>
            </div>
            <span class="name">${f.info.name}</span>
            ${f.current_title ? html`<span class="title">${f.current_title}</span>` : nothing}
          </li>`;
        })}
      </ul>
      ${isAdmin ? html`<af-button variant="primary" icon="send" @click=${() => emit(this, "af-navigate", `${this.basePath}/frames`)}>${t("activity.empty.send")}</af-button>` : nothing}
      <span slot="after">${t("activity.now.sub")}</span>
    </af-empty>`;
  }

  override render(): TemplateResult {
    const store = this.store.value;
    const all = store.state.deliveries;
    const now = this.tick.now;
    const narrow = this.size.value === "narrow";
    this.toggleAttribute("narrow", narrow);
    const filter: ActivityFilter = { result: this.result, frame: this.frame, query: this.search };
    const forFrame = filterDeliveries(all, { ...filter, result: "all", query: "" });
    const shown = filterDeliveries(all, filter);
    const groups = groupByDay(shown, now);
    const fact = activityFact(all, now);
    const active = (this.result !== "all" ? 1 : 0) + (this.frame !== "all" ? 1 : 0);
    const counts = countByResult(forFrame);

    const search = html`<af-field
      class="search"
      variant="search"
      label=${t("activity.search")}
      placeholder=${t("activity.search")}
      .value=${this.search}
      @af-input=${(e: CustomEvent<string>) => (this.search = e.detail)}
    ></af-field>`;
    // narrow: the search takes the line, the filter is an icon button with the count of active filters; the registers sit in a sheet
    const filters = narrow
      ? html`<div class="tools">
            ${search}
            <span class="filter-btn">
              <af-icon-button icon="sliders" label=${active ? t("activity.filterActive", { n: active }) : t("activity.filter")} @click=${() => (this.filtersOpen = true)}></af-icon-button>
              ${active ? html`<span class="badge" aria-hidden="true">${active}</span>` : nothing}
            </span>
          </div>
          <af-sheet ?open=${this.filtersOpen} heading=${t("activity.filter")} @af-close=${() => (this.filtersOpen = false)}>
            <div class="sheet-registers">${this.registers(counts)}</div>
            <af-button slot="footer" variant="quiet" @click=${() => this.reset()}>${t("activity.reset")}</af-button>
            <af-button slot="footer" variant="primary" @click=${() => (this.filtersOpen = false)}>${t("activity.show", { n: shown.length })}</af-button>
          </af-sheet>`
      : nothing;

    return html`<div class="page">
      <af-page-header heading=${t("nav.activity")} fact=${fact.text} ?problem=${fact.problem}><af-help slot="help" topic="help.activity" about=${t("nav.activity")}></af-help></af-page-header>
      <div class="wrap ${all.length === 0 ? "empty" : ""}">
        ${
          all.length === 0 && this.store.value.state.frames.length > 0
            ? this.firstSend()
            : all.length === 0
              ? html`<af-empty headline=${t("activity.empty.title")} text=${t("activity.empty.text")}>
                  <af-button variant="primary" @click=${() => emit(this, "af-navigate", `${this.basePath}/frames`)}>${t("activity.empty.action")}</af-button>
                  <af-help slot="help" text topic="help.send"></af-help>
                </af-empty>`
              : html`${filters} ${narrow ? nothing : this.toolbar(search, counts)}
                ${
                  groups.length === 0
                    ? this.noMatch(forFrame, counts, now)
                    : groups.map(
                        (g) =>
                          html`<h2 class="day">${g.label}</h2>
                            <div class="group">
                              ${repeat(
                                g.items,
                                (d) => d.id,
                                (d) => html`<af-activity-row data-id=${d.id} expandable show-frame ?open=${d.id === this.route?.query.delivery} .delivery=${d}></af-activity-row>`,
                              )}
                            </div>`,
                      )
                }`
        }
        ${automationBlock(this.store.value.state, this.frame, this.copied, (id, yaml) => void this.copy(id, yaml))}
      </div>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-view-activity": AfViewActivity;
  }
}
