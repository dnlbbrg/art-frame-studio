import { html, nothing, type TemplateResult } from "lit";
import { arrivalFor } from "../../data/delivery";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { ActivityController } from "../../data/activity";
import "../../components/af-button";
import "../../components/af-empty";
import { frameLook, homeLongest, slotScale } from "../../data/frame-specs";
import "../../components/af-frame";
import "../../components/af-help";
import "../../components/af-icon";
import "../../components/af-icon-button";
import "../../components/af-list-item";
import "../../components/af-menu";
import "../../components/af-page-header";
import "../../components/af-rolling-number";
import "../../components/af-skeleton";
import type { AppConnectionState, FrameEntry, Usage } from "../../api/contract";
import { SizeController } from "../../data/layout";
import { StoreController } from "../../data/store";
import { formatAge, formatClock, formatNumber, formatPercent, homeMinutes, t } from "../../i18n";
import { REAUTH_HREF, type ParsedRoute } from "../../nav";
import type { HelpKey } from "../../data/help";
import { AfElement, emit } from "../../styles/base";
import { DUR, EASE, FirstSightController, play, STAGGER } from "../../styles/motion";
import { offers } from "../frames/logic";
import { copyText } from "../frames/ui";
import { dominantKind, KIND_COLOUR, type CallKind } from "./budget-meter";
import { budgetRestText, frameText, localDay, ScrubController, shareText, storageText, type FrameUse, type StoragePart } from "./chart-readout";
import { untilNewDay, untilNewDaySpelled } from "./describe";
import { budgetLevel, formatBytes, OPTIONS_URL, perFrameCalls, pollTier, projection } from "./logic";
import "./budget-share";
import { settingsViewStyles } from "./settings-view-styles";
import { settingsViewStylesMore } from "./settings-view-styles-more";
import "./strings";
import { guideRow, renderAbout } from "./settings-about";

/** Below this the server raises the repair `storage_low` (backend const `STORAGE_WARN_FREE_BYTES`). */
export const STORAGE_WARN_FREE_BYTES = 5_000_000_000;
const TIERS = [
  { id: "active", minutes: 5 },
  { id: "calm", minutes: 15 },
  { id: "tight", minutes: 30 },
] as const;

/**
 * The frame row's second line: generation, online state and battery as one short list
 * ("1. Generation, Online, Akku 50 %"), never the name again and never a middle-dot string.
 * The state and battery words are the shared frame vocabulary (frame.online, frame.offline, frame.battery).
 */
export function frameFacts(f: FrameEntry): string {
  const online = offers(f.info, "online_status") ? f.status?.online : null;
  const battery = offers(f.info, "battery") ? f.status?.battery : null;
  return [
    f.info.generation ? t("set.frames.gen", { n: f.info.generation }) : "",
    online === true ? t("frame.online") : online === false ? t("frame.offline") : "",
    // An offline frame's last battery reading is stale, so it is left out.
    typeof battery === "number" && online !== false ? t("frame.battery", { percent: formatPercent(battery) }) : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/** The longest outer side among the home's frames is drawn this wide: in the per-frame usage list and in the frame rows. */
const PER_FRAME_SLOT_PX = 24;
const FRAME_ROW_SLOT_PX = 40; // shortcut: mirrors --af-thumb-sm as a number for the frame scale, move to SIZE when sizes.ts gains thumbSm

/**
 * Settings and usage. The main column (760 px) holds the connection
 * summary in one line and the request budget instrument; storage, frames and about sit beside it
 * on wide containers and below it otherwise. The same view serves narrow: groups run
 * edge to edge. Numbers the backend does not send are not shown, never invented.
 */
@customElement("af-view-settings")
export class AfViewSettings extends AfElement {
  static override styles = [...settingsViewStyles, ...settingsViewStylesMore];

  @property({ attribute: false }) route!: ParsedRoute;
  @property() basePath = "";

  private readonly store = new StoreController(this);
  private readonly size = new SizeController(this);
  @state() private tick = Date.now();
  private timer = 0;
  /** The store's clock (the wall clock in the panel, the fixture's time in tests), so the hour and the data agree. */
  private clock(): number {
    try {
      return this.store.value.now();
    } catch {
      return Date.now();
    }
  }
  /* the 30 s clock runs only while the page is on screen */
  private readonly activity = new ActivityController(this, {
    activate: () => {
      this.tick = this.clock();
      this.timer = window.setInterval(() => (this.tick = this.clock()), 30_000);
    },
    deactivate: () => window.clearInterval(this.timer),
  });

  /** The frame read out in the per-frame rows. */
  private readonly pfScrub = new ScrubController(
    this,
    () => this.perFrame().rows.length,
    () => 0,
    () => [this.renderRoot.querySelector(".pfs")],
  );
  /** The storage part read out in the storage register. */
  private readonly storeScrub = new ScrubController(
    this,
    () => this.storageParts().length,
    () => 0,
    () => [this.renderRoot.querySelector(".store-scrub")],
  );
  /** The part of the budget read out: a register row or its meter segment. */
  private readonly regScrub = new ScrubController(
    this,
    () => this.registerParts().length,
    () => 0,
    () => [this.renderRoot.querySelector("af-budget-meter"), this.renderRoot.querySelector(".register")],
  );
  /** The per-frame bars grow in once, one after the other, when the rows first show. */
  private readonly pfSight = new FirstSightController(
    this,
    () => this.store.value.state.status === "ready" && this.perFrame().rows.length > 0,
    () => this.renderRoot.querySelector(".pfs"),
    () =>
      this.renderRoot.querySelectorAll<HTMLElement>(".pfs .bar i").forEach((el, i) => {
        play(el, [{ transform: "scaleX(0)" }, { transform: el.style.transform || "none" }], { duration: DUR.slow, easing: EASE.out, delay: i * STAGGER.list, fill: "backwards" });
      }),
  );
  private lastAnswer(): number | null {
    const times = this.store.value.state.frames.flatMap((f) => (f.status ? [Date.parse(f.status.observed_at)] : []));
    return times.length ? Math.max(...times) : null;
  }

  /** The connection in one line, details on demand. */
  private renderConnection(): TemplateResult {
    const s = this.store.value.state;
    const lost = !s.connected;
    const appFailed = s.isAdmin && s.appConnection === "needs_login";
    const ok = !lost && !appFailed;
    const summary = lost ? t("set.conn.lostShort") : appFailed ? t("set.conn.appFailed") : t("set.conn.ok");
    const answer = this.lastAnswer();
    return html`<section aria-label=${t("set.conn.title")}>
      ${lost && answer ? html`<af-empty tier="section" headline=${t("set.conn.lost.text", { time: formatClock(answer) })}></af-empty>` : nothing}
      <div class="group">
        <af-list-item expandable wrap>
          <span slot="leading" class="swatch" style="--swatch:var(${ok ? "--af-success" : "--af-warning"})"></span>
          <b>${summary}</b>
          <span slot="trailing">${t("action.details")}</span>
          <div slot="detail">
            <div class="fact">
              <span>${t("set.conn.cloud")}</span>
              <span class="r"
                >${lost ? t("set.conn.lostShort") : answer ? t("set.conn.lastAnswer", { age: formatAge(Math.max(0, this.tick - answer)) }) : t("set.conn.connected")}${lost ? html`<af-help topic="help.error.cannotConnect" about=${t("set.conn.cloud")}></af-help>` : nothing}</span
              >
            </div>
            ${this.renderReachable()} ${s.isAdmin ? this.renderAppAccount(s.appConnection) : nothing}
          </div>
        </af-list-item>
      </div>
    </section>`;
  }

  /** The app account row, for admins only: the backend sends every other reader "none", which says nothing about the account. */
  private renderAppAccount(state: AppConnectionState): TemplateResult {
    const value =
      state === "needs_login"
        ? html`${t("set.conn.signedOut")} <a href=${REAUTH_HREF}>${t("banner.appAuthAction")}</a>`
        : state === "none"
          ? html`${t("set.conn.appNone")} <a href=${OPTIONS_URL}>${t("set.conn.appConnect")}</a>`
          : t("set.conn.connected");
    const topic: HelpKey = state === "needs_login" ? "help.error.appLoginExpired" : state === "none" ? "help.setup.appAccount" : "help.options.app";
    return html`<div class="fact">
      <span>${t("set.conn.app")}</span>
      <span class="r ${state === "needs_login" ? "warn" : ""}"><span>${value}</span><af-help topic=${topic} about=${t("set.conn.app")}></af-help></span>
    </div>`;
  }

  /** How many of the frames that report their online state answered the cloud last; nothing when none reports it. */
  private renderReachable(): TemplateResult | typeof nothing {
    const reporting = this.store.value.state.frames.filter((f) => offers(f.info, "online_status") && typeof f.status?.online === "boolean");
    if (!reporting.length) return nothing;
    const online = reporting.filter((f) => f.status?.online === true).length;
    return html`<div class="fact">
      <span>${t("set.conn.frames")}</span>
      <span class="r ${online < reporting.length ? "warn" : ""}">${t("set.conn.framesOf", { n: formatNumber(online), total: formatNumber(reporting.length) })}</span>
    </div>`;
  }

  private perFrame(): ReturnType<typeof perFrameCalls> {
    const { usage, rotations, places, frames } = this.store.value.state;
    return perFrameCalls(usage, rotations, places, frames);
  }

  /** The register's parts in order, each named by its meter segment ("used", "confirm", "command", "reserve"); the app account has none. */
  private registerParts(): (string | null)[] {
    const { usage } = this.store.value.state;
    return [...(usage.by_kind ? ["used", "confirm", "command"] : ["used"]), "reserve", ...(usage.app_calls !== undefined ? [null] : [])];
  }

  /** The meter names the part under the pointer, the finger or the focus; the register marks the same row. */
  private onMeterRead(e: CustomEvent<string | null>): void {
    const i = e.detail === null ? -1 : this.registerParts().indexOf(e.detail);
    this.regScrub.set(i < 0 ? null : i);
  }

  /**
   * The readout line under the meter: the part under the pointer, the finger or the focus (meter segment or register
   * row) with its count, its share of the day and what it is; at rest how many requests are left before the reserve.
   * It is a line of its own, never a floating tip, so it covers neither the figure above nor the register below.
   */
  private budgetReadout(usage: Usage): string {
    const active = this.regScrub.active;
    if (active === null) return budgetRestText(usage.used_today, usage.share, usage.reserve);
    const part = this.registerParts()[active];
    const k = usage.by_kind;
    if (part === undefined) return "";
    if (part === null) return t("set.read.app", { label: t("set.reg.appLabel"), n: formatNumber(usage.app_calls ?? 0), hint: t("set.reg.app") });
    const figures: Record<string, [string, number, string]> = {
      used: [k ? "budget.seg.used" : "set.budget.used", k ? k.status : usage.used_today, "set.reg.status"],
      confirm: ["budget.seg.confirm", k?.confirm ?? 0, "set.reg.confirm"],
      command: ["budget.seg.command", k?.command ?? 0, "set.reg.command"],
      reserve: ["set.budget.reserve", usage.reserve, "set.reg.reserve"],
    };
    const [label, n, hint] = figures[part] ?? ["", 0, ""];
    return t("set.reg.tip", { label: t(label), n: formatNumber(n), hint: t(hint) });
  }

  /** The legend of the meter as a register: one line per kind with its absolute count right aligned. The reserve is headroom and the app account has its own limit, so both read as apart. */
  private renderRegister(usage: Usage): TemplateResult {
    const k = usage.by_kind;
    const active = this.regScrub.active;
    let index = 0;
    const row = (swatch: TemplateResult, label: string, hint: string, n: number, cls = "", help?: HelpKey): TemplateResult => {
      const i = index++;
      return html`<li
        class="${cls} ${i === active ? "on" : ""}"
        @pointerenter=${(e: PointerEvent) => this.regScrub.pointer(e, i)}
        @pointerdown=${(e: PointerEvent) => this.regScrub.pointer(e, i)}
        @pointerleave=${(e: PointerEvent) => this.regScrub.leave(e)}
      >
        ${swatch}<span class="lab"><span>${label}${help ? html`<af-help topic=${help} about=${label}></af-help>` : nothing}</span>${hint ? html`<small>${hint}</small>` : nothing}</span
        ><b>${formatNumber(n)}</b>
      </li>`;
    };
    const sw = (kind: CallKind): TemplateResult => html`<span class="swatch ${kind}" style="--swatch:var(${KIND_COLOUR[kind]})"></span>`;
    return html`<ul class="register ${active === null ? "" : "reading"}" aria-label=${t("set.budget.legend")}>
      ${
        k
          ? html`${row(sw("status"), t("budget.seg.used"), t("set.reg.status"), k.status, "", "help.budget.counts")}${row(sw("confirm"), t("budget.seg.confirm"), t("set.reg.confirm"), k.confirm)}${row(sw("command"), t("budget.seg.command"), t("set.reg.command"), k.command)}`
          : row(sw("status"), t("set.budget.used"), "", usage.used_today, "", "help.budget.counts")
      }
      ${row(html`<span class="swatch reserve"></span>`, t("set.budget.reserve"), t("set.reg.reserveRow"), usage.reserve, "apart", "help.budget.share")}
      ${usage.app_calls !== undefined ? row(html`<span class="swatch own"></span>`, t("set.reg.appLabel"), t("set.reg.app"), usage.app_calls, "apart") : nothing}
    </ul>`;
  }

  private renderBudget(): TemplateResult {
    const store = this.store.value;
    const { usage, isAdmin } = store.state;
    if (usage.share <= 0) {
      return html`<section class="budget">
        <h2>${t("set.budget.title")}</h2>
        <af-inline-error headline=${t("set.budget.unavailable")} message=${t("set.budget.unavailable.text")} @af-retry=${() => void store.retry()}></af-inline-error>
      </section>`;
    }
    const now = new Date(this.tick);
    const fraction = store.usageFraction();
    const exhausted = store.budgetExhausted();
    const level = exhausted || budgetLevel(usage.used_today, usage.share) === "over" ? "over" : fraction >= 0.85 ? "tight" : "ok";
    const proj = projection(usage.used_today, usage.share, usage.projected, now);
    const projLabel = !proj
      ? ""
      : proj.over && proj.runOut
        ? t("set.budget.runOut", { time: formatClock(proj.runOut) })
        : proj.over
          ? t("set.budget.overShare", { n: formatNumber(proj.value) })
          : t("set.budget.projected", { n: formatNumber(proj.value) });
    const tier = exhausted ? null : pollTier(fraction);
    const { rows, total, counted } = this.perFrame();
    const rowsTotal = rows.reduce((sum, x) => sum + x.calls, 0);
    const left = untilNewDay(now);
    const kind = dominantKind(usage.by_kind);
    return html`<section class="budget">
      <h2>${t("set.budget.title")} <af-help topic="help.budget" about=${t("term.budget")}></af-help></h2>
      ${
        exhausted
          ? html`<af-empty tier="section" headline=${t("sched.exhausted.text", { left: untilNewDaySpelled(now) })}>
              ${isAdmin ? html`<af-button variant="quiet" trailing-icon="external" href=${OPTIONS_URL}>${t("sched.exhausted.action")}</af-button>` : nothing}
              <af-help slot="help" text topic="help.repair.budgetExhausted" about=${t("term.budgetExhausted")}></af-help>
            </af-empty>`
          : nothing
      }
      <div class="instrument">
        <div class="hero">
          <div class="big">
            <af-rolling-number count-in .value=${usage.used_today} level=${level}></af-rolling-number>
            <span>${t("set.budget.of", { share: formatNumber(usage.share), pct: shareText(usage.used_today, usage.share) })}</span>
          </div>
          ${exhausted ? nothing : html`<div class="countdown">${t("set.budget.newDayLead")} <b>${left}</b></div>`}
        </div>
        ${usage.used_today === 0 ? html`<p class="calm">${t("set.budget.none")}</p>` : nothing}
        <af-budget-meter
          scale
          .used=${usage.used_today}
          .share=${usage.share}
          .reserve=${usage.reserve}
          .projected=${proj ? proj.at : null}
          projection-label=${projLabel}
          ?projection-over=${proj?.over ?? false}
          .kinds=${usage.by_kind ?? null}
          level=${level}
          .highlight=${this.regScrub.active === null ? null : (this.registerParts()[this.regScrub.active] ?? null)}
          @af-read=${(e: CustomEvent<string | null>) => this.onMeterRead(e)}
          @pointerdown=${(e: PointerEvent) => this.regScrub.pointer(e, null)}
          readout
        ></af-budget-meter>
        <p class="readout meter-read ${this.regScrub.active === null ? "" : "on"}" aria-live="polite">${this.budgetReadout(usage)}</p>
        ${this.renderRegister(usage)}
        ${
          usage.hourly?.length === 24
            ? html`<div class="block">
                <h3>${t("set.curve.title")}</h3>
                <af-day-curve kind=${kind} .hourly=${usage.hourly} .share=${usage.share} .hour=${Math.floor(homeMinutes(now) / 60)} .minute=${homeMinutes(now) % 60}></af-day-curve>
              </div>`
            : nothing
        }
        ${
          usage.history?.length
            ? html`<div class="block">
                <h3>${t("set.week.title")}</h3>
                <af-week-strip kind=${kind} .history=${usage.history} .today=${localDay(now)}></af-week-strip>
              </div>`
            : nothing
        }
        ${rows.length ? this.renderPerFrame(rows, total, counted, rowsTotal, kind) : nothing}
        <div class="takt block">
          <p>${t(exhausted ? "set.takt.now.exhausted" : `set.takt.now.${tier}`, { n: TIERS.find((x) => x.id === tier)?.minutes ?? 0 })} <af-help topic="help.budget.polling"></af-help></p>
          <div class="tiers">${TIERS.map((x) => html`<span class=${x.id === tier ? "on" : ""}>${t(`set.takt.tier.${x.id}`, { n: x.minutes })}</span>`)}</div>
        </div>
        <div class="block">
          <af-budget-share .share=${usage.share} ?admin=${isAdmin}></af-budget-share>
        </div>
      </div>
    </section>`;
  }

  /**
   * Today's calls per frame: the mini frame, the name, a slim bar of its share and the count. The readout over the
   * rows names the frame under the pointer, the finger or the keyboard (its calls, its share, its last answer), at
   * rest the busiest frame; the bars grow in once when the rows first show.
   */
  private renderPerFrame(rows: { f: FrameEntry; calls: number }[], total: number, counted: boolean, sum: number, kind: CallKind): TemplateResult {
    const uses = this.frameUses(rows);
    const active = this.pfScrub.active;
    const readout = frameText(uses, active, counted);
    const heading = t(counted ? "set.perFrame.today" : "set.perFrame", { n: sum });
    // the backend counts the device list as a call without a frame, so the rows can add up to less than the header
    const apart = counted ? this.store.value.state.usage.used_today - sum : 0;
    return html`<div class="block" style="--kind:var(${KIND_COLOUR[kind]})">
      <h3>${heading} <af-help topic="help.budget.example"></af-help></h3>
      <p class="readout ${active === null ? "" : "on"}" aria-live="polite">${readout}</p>
      <div
        class="pfs ${active === null ? "" : "reading"} ${this.pfSight.waiting ? "wait" : ""}"
        role="slider"
        tabindex="0"
        aria-label=${heading}
        aria-orientation="vertical"
        aria-valuemin="0"
        aria-valuemax=${rows.length - 1}
        aria-valuenow=${active ?? 0}
        aria-valuetext=${readout || heading}
        @keydown=${(e: KeyboardEvent) => this.pfScrub.key(e)}
        @focus=${(e: FocusEvent) => this.pfScrub.focus(e)}
        @blur=${() => this.pfScrub.blur()}
        @pointerleave=${(e: PointerEvent) => this.pfScrub.leave(e)}
      >
        ${rows.map(
          ({ f, calls }, i) =>
            html`<div class="pf ${i === active ? "on" : ""}" @pointerenter=${(e: PointerEvent) => this.pfScrub.pointer(e, i)} @pointerdown=${(e: PointerEvent) => this.pfScrub.pointer(e, i)}>
              ${this.frameMini(f, PER_FRAME_SLOT_PX)}
              <span class="name">${f.info.name}</span>
              <span class="bar" aria-hidden="true"><i style="transform:scaleX(${Math.min(1, calls / total)})"></i></span>
              <span class="n">${formatNumber(calls)}</span>
            </div>`,
        )}
      </div>
      ${apart > 0 ? html`<p class="calm apart-calls">${t("set.perFrame.apart", { n: apart, total: formatNumber(sum + apart) })}</p>` : nothing}
    </div>`;
  }

  /** The per-frame rows as the readout reads them: name, calls and the frame's last answer. */
  private frameUses(rows: { f: FrameEntry; calls: number }[]): FrameUse[] {
    return rows.map(({ f, calls }) => ({ key: f.info.device_id, name: f.info.name, calls, last: f.status ? Date.parse(f.status.observed_at) : null }));
  }

  /** The storage parts in register order, with their counts when the backend sends them. */
  private storageParts(): StoragePart[] {
    const st = this.store.value.state.system?.storage;
    if (!st) return [];
    const c = st.counts;
    return [
      { label: t("set.storage.originals"), bytes: st.originals, count: c?.originals, unit: "pictures" },
      { label: t("set.storage.variants"), bytes: st.variants, count: c?.variants, unit: "files" },
      { label: t("set.storage.thumbs"), bytes: st.thumbs, count: c?.thumbs, unit: "files" },
      { label: t("set.storage.trash"), bytes: st.trash, count: c?.trash, unit: "pictures" },
    ];
  }

  private async copyPath(path: string): Promise<void> {
    if (await copyText(path)) this.store.value.toast(t("set.storage.copied"));
    else this.store.value.toast(t("set.storage.copyFailed"), { tone: "red" });
  }

  private downloadZip(href: string): void {
    const link = document.createElement("a");
    link.href = href;
    link.rel = "noopener";
    link.click();
  }

  /** Storage in one row: the total and its parts as a register of figures. */
  private renderStorage(): TemplateResult | typeof nothing {
    const { system, isAdmin, albums } = this.store.value.state;
    const st = system?.storage;
    if (!st) return nothing;
    const parts = this.storageParts();
    const active = this.storeScrub.active;
    const readout = storageText(parts, active, st.total);
    return html`<section>
      <h2>${t("set.storage.title")} <af-help topic="help.library.disk" about=${t("set.storage.title")}></af-help></h2>
      <div class="group">
        <div class="store">
          <div class="store-head">
            <b><af-rolling-number count-in .value=${st.total} .format=${formatBytes}></af-rolling-number></b><span>${t("set.storage.total")}</span>
          </div>
          <div
            class="store-scrub"
            role="slider"
            tabindex="0"
            aria-label=${t("set.storage.split")}
            aria-orientation="vertical"
            aria-valuemin="0"
            aria-valuemax=${parts.length - 1}
            aria-valuenow=${active ?? 0}
            aria-valuetext=${readout || t("set.storage.split")}
            @keydown=${(e: KeyboardEvent) => this.storeScrub.key(e)}
            @focus=${(e: FocusEvent) => this.storeScrub.focus(e)}
            @blur=${() => this.storeScrub.blur()}
            @pointerleave=${(e: PointerEvent) => this.storeScrub.leave(e)}
          >
            <ul class="store-legend ${active === null ? "" : "reading"}">
              ${parts.map(
                (p, i) =>
                  html`<li class=${i === active ? "on" : ""} @pointerenter=${(e: PointerEvent) => this.storeScrub.pointer(e, i)} @pointerdown=${(e: PointerEvent) => this.storeScrub.pointer(e, i)}>
                    <span>${p.label}</span><b>${formatBytes(p.bytes)}</b>
                  </li>`,
              )}
            </ul>
          </div>
          ${readout ? html`<p class="readout ${active === null ? "" : "on"}" aria-live="polite">${readout}</p>` : nothing}
          <p class="store-backup">${t("set.storage.backup")} <af-help topic="help.library.backup"></af-help></p>
        </div>
        <div class="rowx">
          <span>${t("set.storage.free")}</span>
          <span class="free">${st.free < STORAGE_WARN_FREE_BYTES ? html`<span class="swatch low"></span>` : nothing}<b>${formatBytes(st.free)}</b></span>
        </div>
        <div class="rowx pathrow">
          <span>${t("set.storage.path")}</span>
          <span class="path"
            ><code>${st.path}</code
            >${isAdmin ? html`<af-icon-button icon="copy" size="sm" label=${t("set.storage.copy")} @click=${() => void this.copyPath(st.path)}></af-icon-button>` : nothing}</span
          >
        </div>
        ${
          isAdmin && system.zip_url && albums.length
            ? html`<af-menu
                label=${t("set.storage.zip")}
                .items=${albums.map((a) => ({ id: a.id, label: `${a.name} (${a.image_ids.length})` }))}
                @af-select=${(e: CustomEvent<{ id: string }>) => this.downloadZip(system.zip_urls?.[e.detail.id] ?? `${system.zip_url!}/${encodeURIComponent(e.detail.id)}`)}
              >
                <af-list-item slot="trigger">${t("set.storage.zip")}<af-icon slot="trailing" name="download"></af-icon></af-list-item>
              </af-menu>`
            : nothing
        }
        ${guideRow("help.library.download", t("set.storage.downloadHelp"))}${guideRow("help.library.mediaBrowser", t("set.storage.mediaHelp"))}
      </div>
    </section>`;
  }

  /** A frame drawn on the page's one scale: the longest outer side among the home's frames fills `slotPx`. */
  private frameMini(f: FrameEntry, slotPx: number): TemplateResult {
    const look = frameLook(f.info);
    return html`<af-frame
      gen=${look.gen}
      size=${look.size}
      color=${look.color}
      orientation=${look.orientation}
      .scale=${slotScale(look, slotPx, homeLongest(this.store.value.state.frames))}
      src=${f.current_url ?? ""}
      avg-color=${f.avg_color ?? ""}
      .arrival=${arrivalFor(this.store.value.lastDelivery(f.info.device_id), f.confirm_stats, Date.now())}
    ></af-frame>`;
  }

  /** A frame's last answer as an age ("Antwort vor 3 Min."), from the page's 30 s clock. */
  private seen(at: number): string {
    const age = Math.max(0, this.tick - at);
    return age < 60_000 ? t("set.frames.seenNow") : t("set.frames.seen", { age: formatAge(age) });
  }

  private renderFrames(): TemplateResult | typeof nothing {
    const { frames } = this.store.value.state;
    if (!frames.length) return nothing;
    return html`<section>
      <h2>${t("nav.frames")}</h2>
      <div class="group">
        ${frames.map(
          (f) =>
            html`<af-list-item class="frame-row" @af-activate=${() => emit(this, "af-navigate", `${this.basePath}/frames/${f.info.device_id}`)}>
              <span slot="leading" class="mini">${this.frameMini(f, FRAME_ROW_SLOT_PX)}</span>
              ${f.info.name}
              ${
                frameFacts(f) || f.status
                  ? html`<span slot="meta"
                      >${frameFacts(f) ? html`<span class="facts">${frameFacts(f)}</span>` : nothing}${f.status ? html`<span class="seen">${this.seen(Date.parse(f.status.observed_at))}</span>` : nothing}</span
                    >`
                  : nothing
              }
              <af-icon slot="trailing" name="next"></af-icon>
            </af-list-item>`,
        )}
      </div>
    </section>`;
  }

  override render(): TemplateResult {
    const s = this.store.value.state;
    this.toggleAttribute("narrow", this.size.value === "narrow");
    if (s.status !== "ready") {
      return html`<div class="col">
        <af-page-header heading=${t("nav.settings")}></af-page-header>
        <div class="grid">
          <div class="main">
            <af-skeleton style="--af-skeleton-h:var(--af-row-h)"></af-skeleton>
            <af-skeleton style="--af-skeleton-h:calc(var(--af-chart-h) * 3.5)"></af-skeleton>
          </div>
        </div>
      </div>`;
    }
    // without request numbers the main column holds only a notice: the frames join it so the page stays balanced
    const noNumbers = this.store.value.state.usage.share <= 0;
    return html`<div class="col">
      <af-page-header heading=${t("nav.settings")}></af-page-header>
      <div class="grid">
        <div class="main">${this.renderConnection()} ${this.renderBudget()} ${noNumbers ? this.renderFrames() : nothing}</div>
        <div class="side">${this.renderStorage()} ${noNumbers ? nothing : this.renderFrames()} ${renderAbout(this.store.value.state.isAdmin, this.store.value.state.system)}</div>
      </div>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-view-settings": AfViewSettings;
  }
}
