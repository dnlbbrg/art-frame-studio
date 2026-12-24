import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { repeat } from "lit/directives/repeat.js";
import type { BatteryReply, FrameEntry, HomeArea, ImageEntry } from "../../api/contract";
import { frameState } from "../../data/frame-state";
import type { House, HouseRoom, HouseSection } from "../../data/house";
import { errorReason, StoreController } from "../../data/store";
import { ApiError } from "../../data/transport";
import { homeDay, t } from "../../i18n";
import { REAUTH_HREF, type ParsedRoute } from "../../nav";
import { AfElement, baseStyles, emit, FrameRead } from "../../styles/base";
import { DUR, play, translatePx } from "../../styles/motion";
import { dropTargetStyles, pictureRectOf, type DropHit } from "../../components/af-drag-ghost";
import "../../components/af-button";
import "../../components/af-empty";
import "../../components/af-frame";
import "../../components/af-help";
import "../../components/af-icon";
import "../../components/af-page-header";
import "./frame-detail";
import "./battery-overview";
import "./frame-unit";
import "./frames-tray";
import type { AfFramesTray, TraySend } from "./frames-tray";
import { frameTokens } from "./frames-styles";
import { armbar, armbarStyles } from "./frames-view-armbar";
import { PictureWatch } from "./picture-watch";
import { type BatteryRow } from "./battery";
import { headline, showsBattery, type Headline } from "./logic";
import { navClick, scrollHost } from "./ui";
import "./strings";

/**
 * Frames section: the house overview. Floors, rooms (Home Assistant areas) and one compact item per frame; all four frames of a tidy
 * house fit the first phone screen. A state sentence heads the page. Beside the board (from 900 px) or under it (not on a phone) the
 * library tray (`af-frames-tray`): drag a picture onto a frame, click it (arm) and then a frame ("Hier zeigen"), or press Enter to
 * send it. `/frames/:deviceId` renders the frame detail instead.
 */
@customElement("af-view-frames")
export class AfViewFrames extends AfElement {
  static override styles = [
    baseStyles,
    frameTokens,
    dropTargetStyles,
    armbarStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .page {
        display: flex;
        flex-direction: column;
        min-height: var(--_fill, 0px);
      }
      .assumed {
        margin: var(--af-space-2) 0 0;
        max-width: var(--af-measure);
        font: var(--af-type-body);
        color: var(--af-text-2);
        text-wrap: pretty;
      }
      .col {
        padding-inline: var(--fr-inline);
      }
      .wall {
        /* picture light pools may reach past the last frame: never a horizontal scroll */
        overflow-x: clip;
        flex: 1 0 auto;
        display: flex;
        flex-direction: column;
        /* the page inset every view shares, so the title keeps its place when the tab changes */
        padding: var(--af-page-top) 0 var(--af-page-end);
      }
      /* a phone: the toolbar names the page, the fact line and the first room follow at the regular gap */
      :host([narrow]) .wall {
        padding: var(--af-space-4) 0 var(--af-page-end);
      }
      .head af-page-header {
        margin-bottom: 0;
      }
      /* a phone: the action under the fact line, full width (44 px) instead of squeezing the sentence */
      .head-action {
        margin-top: var(--af-space-3);
      }
      /* ------------------------------------------------------------ house */
      /* the board and, from 900 px, the library column beside it: as wide as a side sheet where the page has room,
         never narrower than a popover (the tray belongs to the frame list, no orphan gap) */
      .board {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        /* the battery overview keeps its own space above; the strip tray takes the same */
        gap: 0 var(--af-space-12);
        align-items: start;
        padding-top: var(--af-space-6);
      }
      :host([side]) .board.with-tray,
      :host([side]) .armrow {
        grid-template-columns: minmax(0, 1fr) clamp(var(--af-popover-max), 30%, var(--af-side-sheet));
        column-gap: var(--af-space-10);
      }
      :host([side]) .board.with-tray {
        grid-template-rows: auto 1fr;
      }
      /* beside the board the tray spans the frames and the batteries: it stays in view down to the board's end */
      :host([side]) .board.with-tray > af-frames-tray {
        grid-column: 2;
        grid-row: 1 / span 2;
      }
      :host([side]) .board.with-tray > af-battery-overview {
        grid-column: 1;
        grid-row: 2;
      }
      /* under the board (a tablet) the tray follows the frames, before the batteries */
      af-frames-tray[layout="strip"] {
        margin-top: var(--af-space-10);
      }
      .armed .board {
        padding-bottom: var(--af-space-16);
      }
      :host([narrow]) .board {
        padding-top: var(--af-space-2);
      }
      .house {
        min-width: 0;
      }
      .floors {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        gap: var(--af-space-10) var(--af-space-12);
        min-width: 0;
      }
      :host([narrow]) .floors {
        flex-direction: column;
        flex-wrap: nowrap;
        gap: var(--af-space-6);
      }
      .floor {
        flex: 1 1 auto;
        min-width: 0;
      }
      :host([narrow]) .floor {
        width: 100%;
      }
      .floor-head {
        display: flex;
        align-items: baseline;
        gap: var(--af-space-2);
        margin: 0 0 var(--af-space-3);
        padding-bottom: var(--af-space-2);
        border-bottom: var(--af-border);
        font: var(--af-type-section);
      }
      .count {
        font: var(--af-type-meta);
        color: var(--af-text-3);
      }
      .rooms {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(var(--af-popover-max), 1fr));
        gap: var(--af-space-4) var(--af-space-10);
      }
      :host([narrow]) .rooms {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--af-space-2);
      }
      .room {
        min-width: 0;
      }
      .room-head {
        display: flex;
        align-items: center;
        gap: var(--af-space-2);
        margin: 0;
        padding: var(--af-space-2) 0;
        font: var(--af-type-sub);
        color: var(--af-text);
      }
      .room-mark {
        flex: none;
        width: calc(var(--af-space-6) + var(--af-space-1));
        height: calc(var(--af-space-6) + var(--af-space-1));
        border-radius: var(--af-radius-sm);
        box-shadow: var(--af-ring-hairline);
        object-fit: cover;
        color: var(--af-text-2);
      }
      ha-icon.room-mark {
        --mdc-icon-size: var(--af-icon-size);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: none;
      }
      .room-fact {
        margin: 0 0 var(--af-space-1);
        font: var(--af-type-meta);
        color: var(--af-text-3);
      }
      .items {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
      }
      .note {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: var(--af-space-1) var(--af-space-3);
        margin-top: var(--af-space-6);
        padding-top: var(--af-space-4);
        border-top: var(--af-border);
        color: var(--af-text-2);
      }
      .note af-icon {
        grid-row: span 2;
        margin-top: var(--af-space-0);
      }
      .note strong {
        font: var(--af-type-ui-strong);
        color: var(--af-text);
      }
      /* the rule spans the column like the rows above it, only the words are capped */
      .note :is(strong, span) {
        max-width: var(--af-measure);
      }
      .note span {
        font: var(--af-type-body);
        text-wrap: pretty;
      }

      /* ------------------------------------------------------------ empty wall */
      /* no frame yet: the statement sits on the page ground, centred in the free area (af-empty) */
      .col.fill {
        flex: 1;
        display: flex;
        flex-direction: column;
      }
      .col.fill af-empty {
        flex: 1;
      }
    `,
  ];

  @property({ attribute: false }) route!: ParsedRoute;
  @property() basePath = "";
  @state() private pickFor = "";
  @state() private pickOpen = false;
  @state() private reloading = false;
  /** A frame rescan is running. */
  @state() private searching = false;
  @state() private narrow = false;
  @state() private wide = false;
  /** The library tray stands beside the board (from 900 px) instead of under it. */
  @state() private side = false;
  @query("af-frames-tray") private trayEl?: AfFramesTray;
  /** The library picture chosen by a tap, waiting for a frame. */
  @state() private armed: ImageEntry | null = null;
  private readonly watch = new PictureWatch();
  /** Device id under a dragged picture. */
  @state() private dropOn = "";
  private readonly store = new StoreController(this);
  private widthObserver?: ResizeObserver;
  /** Where every item stood at the last render, to glide it to its new place when Home Assistant reorders (FLIP). */
  private rects = new Map<string, DOMRect>();
  private rectsWidth = 0;
  /** The items' order and grouping at the last render: only a change of it glides. */
  private order = "";
  private readonly glideRead = new FrameRead(this, () => this.glide());
  private mainObserver?: ResizeObserver;
  /** The battery forecast per frame (`battery_runtime`, answered from stored readings, no cloud request) and when it was read. */
  @state() private battery = new Map<string, BatteryReply>();
  @state() private batteryAt = 0;
  private batteryKey = "";
  /** Asked by the shell before this page is left: the open frame page may hold it for an unsaved slideshow draft. */
  readonly leaveGuard = (href: string): Promise<boolean> | null => this.renderRoot.querySelector("af-frame-detail")?.leaveGuard(href) ?? null;

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("keydown", this.onKey);
    const main = scrollHost(this);
    if (main) {
      this.mainObserver = new ResizeObserver(() => {
        const pad = parseFloat(getComputedStyle(main).paddingBottom) || 0;
        this.style.setProperty("--_fill", `${Math.max(0, main.clientHeight - pad)}px`);
      });
      this.mainObserver.observe(main);
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this.onKey);
    this.widthObserver?.disconnect();
    this.mainObserver?.disconnect();
    this.endDrag();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    // an armed picture that went elsewhere has nothing left to send
    const store = this.store.value;
    if (store)
      this.watch.check(store, this.armed?.id ?? "", (id) => {
        if (this.armed?.id === id) this.armed = null;
      });
    // the known width classifies the first render, so the phone never paints the tray and then drops it
    if (!this.hasUpdated) this.measure(this.getBoundingClientRect().width);
  }

  protected override firstUpdated(): void {
    this.widthObserver = new ResizeObserver(([e]) => this.measure(e?.contentRect.width ?? 0));
    this.widthObserver.observe(this);
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    this.glideRead.request();
    if (!this.route?.params[0]) this.loadBattery();
  }

  /** Read the forecast of every frame that reports a battery: once a day and whenever a level or a poll changes. */
  private loadBattery(): void {
    const store = this.store.value;
    const frames = store.state.frames.filter(showsBattery);
    const key = `${homeDay(Date.now())}|${frames.map((f) => `${f.info.device_id}:${f.status?.battery}:${f.status?.observed_at}`).join(",")}`;
    if (key === this.batteryKey) return;
    this.batteryKey = key;
    void Promise.all(
      frames.map(async (f) => {
        try {
          return [f.info.device_id, await store.actions.batteryRuntime(f.info.device_id)] as const;
        } catch {
          // a frame without a forecast simply has no battery line
          return null;
        }
      }),
    ).then((answers) => {
      if (key !== this.batteryKey) return;
      this.batteryAt = Date.now();
      this.battery = new Map(answers.filter((a) => a !== null));
    });
  }

  private batteryRows(): BatteryRow[] {
    const store = this.store.value;
    return store.state.frames.flatMap((f) => {
      const runtime = this.battery.get(f.info.device_id)?.runtime;
      return runtime ? [{ deviceId: f.info.device_id, name: store.frameName(f.info.device_id), gen: f.info.generation, level: f.status?.battery ?? null, runtime }] : [];
    });
  }

  /**
   * An item whose place changed with the registry (a rename, a new room) glides there in the push time; a change of the page width only moves everything and is left
   * alone. Only a new order or grouping of the items glides: content that arrives (the battery lines, the rooms, units laid out after the first render) moves nothing, or
   * every frame twitched on entering the page. Runs in the frame after a render. Places are measured against the page and without the item's own glide, so the page's
   * entering slide and a glide in flight never count as a move.
   */
  private glide(): void {
    const units = [...this.renderRoot.querySelectorAll<HTMLElement>("af-frame-unit")];
    const page = this.getBoundingClientRect();
    const groups = [...new Set(units.map((el) => el.parentElement))];
    const order = units.map((el) => `${el.getAttribute("device-id")}@${groups.indexOf(el.parentElement)}`).join(",");
    const moved = order !== this.order && page.width === this.rectsWidth;
    const next = new Map<string, DOMRect>();
    for (const el of units) {
      const id = el.getAttribute("device-id") ?? "";
      const own = getComputedStyle(el).transform;
      const shift = own.startsWith("matrix") ? new DOMMatrixReadOnly(own) : { e: 0, f: 0 };
      const box = el.getBoundingClientRect();
      const now = new DOMRect(box.left - page.left - shift.e, box.top - page.top - shift.f, box.width, box.height);
      next.set(id, now);
      const was = this.rects.get(id);
      if (!was || !moved) continue;
      const dx = was.left - now.left;
      const dy = was.top - now.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      play(el, [{ transform: translatePx(dx, dy) }, { transform: "none" }], { duration: DUR.push });
    }
    this.rects = next;
    this.rectsWidth = page.width;
    this.order = order;
  }

  private measure(width: number): void {
    // a hidden list has no width yet: the observer answers when it shows
    if (!width) return;
    const narrow = width < 600;
    if (narrow !== this.narrow) {
      this.narrow = narrow;
      this.toggleAttribute("narrow", narrow);
    }
    const wide = width >= 1100;
    if (wide !== this.wide) {
      this.wide = wide;
      this.toggleAttribute("wide", wide);
    }
    const side = width >= 900;
    if (side !== this.side) {
      this.side = side;
      this.toggleAttribute("side", side);
    }
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape" && (this.armed || this.trayEl?.drag)) {
      this.disarm();
      this.endDrag();
    }
  };

  /** Let the armed picture go. Focus inside the bar goes back to that picture, never to the start of the page. */
  private disarm(preventScroll = false): void {
    const id = this.armed?.id;
    if (!id) return;
    const held = !!this.shadowRoot?.activeElement?.closest(".armbar");
    this.armed = null;
    if (held) this.trayEl?.roving.focus(id, { preventScroll });
  }

  /** The one action in the header's fact row: it checks again, or offers the first schedule (admins). */
  private headAction(head: Headline, isAdmin: boolean): TemplateResult | typeof nothing {
    if (head.allOffline) {
      return html`<af-button variant="primary" icon="rotate" ?block=${this.narrow} ?loading=${this.reloading} @click=${() => void this.reload()}>${t("frames.allOffline.action")}</af-button>`;
    }
    if (!head.noSchedule || !isAdmin) return nothing;
    const href = `${this.basePath}/schedules/new`;
    return html`<af-button variant="secondary" icon="plus" ?block=${this.narrow} href=${href} @click=${(e: MouseEvent) => navClick(e, this, href)}>${t("frames.next.create")}</af-button>`;
  }

  /** ask Home Assistant to reload the entry and look again; the page changes when a frame appears. */
  private async searchAgain(): Promise<void> {
    this.searching = true;
    try {
      await this.store.value.rescanFrames();
    } finally {
      this.searching = false;
    }
  }

  private async reload(): Promise<void> {
    this.reloading = true;
    try {
      await this.store.value.bootstrap();
    } finally {
      this.reloading = false;
    }
  }

  /** Send one picture to one frame, as filled. The ticket in the dock and the plate show the rest. */
  private async send(image: ImageEntry, deviceId: string): Promise<void> {
    const store = this.store.value;
    try {
      // delivery progress is the dock's ticket, never a toast; only a failure speaks here
      await store.actions.send({ image_ids: [image.id], targets: [deviceId], fit: "cover", temporary_seconds: null });
    } catch (err) {
      const reason = err instanceof ApiError && err.code === "budget_exhausted" ? t("term.budgetExhausted") : errorReason(err);
      store.toast(t("frames.sendFailed", { reason }), { tone: "red" });
    }
  }

  /* ------------------------------------------------------------ drag and arm */

  /** End a running drag: the picture flies home. */
  private endDrag(): void {
    this.trayEl?.drag?.cancel();
  }

  /** The frame under a dragged picture: its picture area, a note when it is offline (the job waits). */
  private unitHit(x: number, y: number): DropHit | null {
    for (const unit of this.renderRoot.querySelectorAll("af-frame-unit")) {
      const r = unit.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const id = unit.deviceId;
      const store = this.store.value;
      const offline = store.frame(id)?.status?.online === false;
      const shape = pictureRectOf(unit);
      return { id, accepts: true, shape, land: shape, reason: offline ? t("targets.noteOffline", { name: store.frameName(id) }) : undefined };
    }
    return null;
  }

  /* ------------------------------------------------------------ render */

  /** The size class of the drawn frame: 60 px on a phone, 80 px to 1099, 96 px from 1100. */
  private get sizeClass(): "narrow" | "medium" | "wide" {
    return this.narrow ? "narrow" : this.wide ? "wide" : "medium";
  }

  private renderUnit(f: FrameEntry, inRoom: boolean): TemplateResult {
    return html`<af-frame-unit
      device-id=${f.info.device_id}
      href="${this.basePath}/frames/${encodeURIComponent(f.info.device_id)}"
      size=${this.sizeClass}
      ?in-room=${inRoom}
      ?target=${!!this.armed || this.dropOn === f.info.device_id}
      ?drop=${this.dropOn === f.info.device_id}
      .runtime=${this.batteryAt ? (this.battery.get(f.info.device_id)?.runtime ?? null) : undefined}
      .now=${this.batteryAt}
      @af-pick-image=${(e: CustomEvent<{ deviceId: string }>) => {
        this.pickFor = e.detail.deviceId;
        this.pickOpen = true;
      }}
      @af-unit-choose=${(e: CustomEvent<{ deviceId: string }>) => {
        const image = this.armed;
        this.armed = null;
        if (image) void this.send(image, e.detail.deviceId);
      }}
    ></af-frame-unit>`;
  }

  private renderItems(frames: readonly FrameEntry[], inRoom: boolean): TemplateResult {
    return html`<div class="items">
      ${repeat(
        frames,
        (f) => f.info.device_id,
        (f) => this.renderUnit(f, inRoom),
      )}
    </div>`;
  }

  /** The room's picture, else its icon (HA's own `ha-icon`, only when HA registered it), else nothing: the name carries the room. */
  private roomMark(area: HomeArea): TemplateResult | typeof nothing {
    if (area.picture) return html`<img class="room-mark" src=${area.picture} alt="" loading="lazy" />`;
    if (area.icon && customElements.get("ha-icon")) return html`<ha-icon class="room-mark" icon=${area.icon}></ha-icon>`;
    return nothing;
  }

  private renderRoom(room: HouseRoom, noSchedule: boolean): TemplateResult {
    return html`<section class="room" aria-label=${room.area.name}>
      <h3 class="room-head">${this.roomMark(room.area)}<span>${room.area.name}</span></h3>
      ${noSchedule ? html`<p class="room-fact">${t("frames.room.noSchedule")}</p>` : nothing} ${this.renderItems(room.frames, true)}
    </section>`;
  }

  private renderSection(section: HouseSection, headings: boolean, noSchedule: boolean): TemplateResult {
    const title = section.kind === "floor" ? (section.floor?.name ?? "") : section.kind === "nofloor" ? t("frames.floor.none") : t("frames.room.none");
    const count = html`<span class="count">${t("count.frames", { n: section.count })}</span>`;
    const head = headings ? html`<h2 class="floor-head"><span class="floor-name">${title}</span>${count}</h2>` : nothing;
    if (section.kind === "noroom") {
      return html`<div class="floor" data-kind=${section.kind}>
        ${head}
        <section class="room" aria-label=${t("frames.room.none")}>
          ${headings ? nothing : html`<h3 class="room-head">${t("frames.room.none")}</h3>`}
          <p class="room-fact">${t("frames.room.noneFact")}</p>
          ${this.renderItems(section.frames, false)}
        </section>
      </div>`;
    }
    return html`<div class="floor" data-kind=${section.kind}>
      ${head}
      <div class="rooms">${section.rooms.map((r) => this.renderRoom(r, noSchedule))}</div>
    </div>`;
  }

  /** The board: sections with floor, room and frame, or one flat list when Home Assistant has no areas. */
  private renderBoard(house: House, isAdmin: boolean, noSchedule: boolean): TemplateResult {
    if (!house.hasRooms) {
      return html`<div class="floors"><div class="floor">${this.renderItems(house.flat, false)}</div></div>
        ${
          isAdmin
            ? html`<div class="note">
                <af-icon name="info"></af-icon>
                <strong>${t("frames.note.title")}</strong>
                <span>${t("frames.note.text")} <af-help topic="help.frames.rooms" about=${t("frames.note.title")}></af-help></span>
              </div>`
            : nothing
        }`;
    }
    return html`<div class="floors">${house.sections.map((s) => this.renderSection(s, house.floorHeadings, noSchedule))}</div>`;
  }

  /** The library tray (af-frames-tray): beside the board from 900 px, under it on a tablet, none on a phone. */
  private renderTray(): TemplateResult {
    return html`<af-frames-tray
      layout=${this.side ? "side" : "strip"}
      base-path=${this.basePath}
      armed-id=${this.armed?.id ?? ""}
      .dropAt=${(x: number, y: number) => this.unitHit(x, y)}
      .dragHost=${this.renderRoot}
      @tray-arm=${(e: CustomEvent<ImageEntry | null>) => (this.armed = e.detail)}
      @tray-over=${(e: CustomEvent<string>) => {
        if (e.detail !== this.dropOn) this.dropOn = e.detail;
      }}
      @tray-send=${(e: CustomEvent<TraySend>) => void this.send(e.detail.image, e.detail.deviceId)}
    ></af-frames-tray>`;
  }

  private renderList(): TemplateResult {
    const state = this.store.value.state;
    const house = this.store.value.house();
    // the summary reads each frame's card state, running jobs included, so both always agree.
    // shortcut: the page has no one-second tick, so "im Wechsel" turns into "dauert zu lang" at the
    // next store change rather than the second the card does; add a TickController if that shows
    const store = this.store.value;
    const now = Date.now();
    const head = headline(
      state.frames,
      now,
      (entry) => frameState({ entry, delivery: store.activeDelivery(entry.info.device_id), externalAt: state.externalChange[entry.info.device_id], nowMs: now }),
      (entry) => store.frameName(entry.info.device_id),
    );
    // the page draws every frame at its size: say when a size is only the 13.3 in preset
    const assumed = state.frames.filter((f) => !f.info.size_class_set).length;
    if (state.frames.length === 0) {
      const admin = state.isAdmin;
      return html`<div class="page">
        <section class="wall surround">
          <div class="col head">
            <af-page-header heading=${t("nav.frames")}><af-help slot="help" topic="help.frames" about=${t("nav.frames")}></af-help></af-page-header>
          </div>
          <div class="col fill">
            <af-empty
              headline=${t("frames.empty.title")}
              lead=${t("frames.empty.text")}
              text=${t("frames.empty.lead")}
              .causes=${[1, 2, 3].map((n) => t(`frames.empty.cause${n}`))}
              hint=${admin ? "" : t("frames.empty.nonAdmin")}
            >
              ${
                admin
                  ? html`<af-button variant="primary" icon="rotate" ?loading=${this.searching} loading-label=${t("frames.empty.searching")} @click=${() => void this.searchAgain()}
                        >${t("frames.empty.action")}</af-button
                      >
                      <af-button variant="quiet" trailing-icon="external" @click=${() => emit(this, "af-navigate", REAUTH_HREF)}>${t("frames.empty.actionOpen")}</af-button>`
                  : nothing
              }
              <af-help slot="help" text topic=${admin ? "help.setup.noFrames" : "help.error.noFrames"}></af-help>
            </af-empty>
          </div>
        </section>
      </div>`;
    }
    const action = this.headAction(head, state.isAdmin);
    // the page title as on every other page; the state sentence and its one fact are the fact line
    return html`<div class="page ${this.armed ? "armed" : ""}">
      <section class="wall surround">
        <div class="col head">
          <af-page-header heading=${t("nav.frames")} fact=${[head.title, head.fact].filter(Boolean).join(" ")} ?problem=${head.tone !== ""}
            >${this.narrow ? nothing : action}<af-help slot="help" topic=${head.allOffline ? "help.frame.offline" : "help.frames"} about=${t("nav.frames")}></af-help
          ></af-page-header>
          ${this.narrow && action !== nothing ? html`<div class="head-action">${action}</div>` : nothing}
          ${assumed ? html`<p class="assumed">${t(state.isAdmin ? "frames.assumed" : "frames.assumedViewer", { n: assumed })}</p>` : nothing}
        </div>
        <div class="col board ${this.narrow ? "" : "with-tray"}">
          <div class="house">${this.renderBoard(house, state.isAdmin, head.noSchedule)}</div>
          ${this.narrow ? nothing : this.renderTray()}
          <af-battery-overview .rows=${this.batteryRows()} .now=${this.batteryAt} base-path=${this.basePath}></af-battery-overview>
        </div>
      </section>
      ${this.armed ? armbar(this.armed, (e) => this.disarm(e.detail > 0)) : nothing}
      <af-frame-picker device-id=${this.pickFor} ?open=${this.pickOpen} @af-close=${() => (this.pickOpen = false)}></af-frame-picker>
    </div>`;
  }

  override render(): TemplateResult {
    const id = this.route?.params[0];
    if (id) return html`<af-frame-detail device-id=${id} base-path=${this.basePath} .route=${this.route}></af-frame-detail>`;
    return this.renderList();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-view-frames": AfViewFrames;
  }
}
