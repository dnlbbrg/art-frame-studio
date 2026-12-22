import { layerOf } from "../nav-ready";
import { arrivalFor } from "../../data/delivery";
import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { repeat } from "lit/directives/repeat.js";
import type { FrameEntry, Place, Placement, Rotation } from "../../api/contract";
import { ActivityController } from "../../data/activity";
import { SizeController } from "../../data/layout";
import { BUDGET_WARN_FRACTION, errorMessage, haToday, StoreController } from "../../data/store";
import { uploadErrorText } from "../../data/upload-errors";
import { formatClock, formatNumber, formatPercent, t } from "../../i18n";
import { REAUTH_HREF, type ParsedRoute } from "../../nav";
import { AfElement, baseStyles, emit } from "../../styles/base";
import { animate, DUR, EASE, SHIFT } from "../../styles/motion";
import { automationExamples, offlineTime } from "../frames/logic";
import { copyText, scrollHost } from "../frames/ui";
import { checkUpload } from "../library/logic";
import { budgetLevel, CALLS_PER_CHANGE, minutesToMidnight } from "../schedules/logic";
import { DEFAULT_SHAPE, freeSlot, inSlot, nextMounting, OWN_PHOTO_MM, rectOf, turnPlacement, wallScale, type Shape } from "../wall/geometry";
import { isOverview, nameTaken, sortedPlaces } from "../wall/model";
import type { AfWallStage, WallAction, WallChange } from "../wall/wall-stage";
import {
  advance,
  CHAPTERS,
  costNote,
  dailyRotation,
  defaultBackground,
  imageOutcome,
  loadProgress,
  QUICK_HOURS,
  saveProgress,
  scheduleTargetPhrase,
  slotPlacements,
  swipeDirection,
  wallPhotoProblem,
  setupFacts,
  setupGroups,
  type ChapterId,
  type Progress,
  type StepId,
} from "./logic";
import "../../components/af-button";
import "../../components/af-empty";
import "../../components/af-fields";
import "../../components/af-help";
import type { HelpKey } from "../../data/help";
import { frameLook, homeLongest, shapeOf, slotScale } from "../../data/frame-specs";
import "../../components/af-frame";
import "../../components/af-icon";
import "../../components/af-icon-button";
import "../../components/af-image";
import "../../components/af-list-item";
import "../../components/af-notice";
import "../../components/af-segmented";
import "../../components/af-segmented-nav";
import "../../components/af-skeleton";
import "../../components/af-thumb";
import "../frames/strings";
import "../schedules/budget-meter";
import "../wall/strings";
import "../wall/wall-panels";
import "../wall/wall-stage";
import "./ob-frame-setup";
import "./ob-journey";
import "./strings";
import { onboardingViewStyles } from "./onboarding-view-styles";
import { onboardingViewStylesPart2 } from "./onboarding-view-styles-part2";

/** The guide section of each onboarding chapter. */
const STEP_HELP: Record<ChapterId, HelpKey> = {
  frames: "help.onboarding.frames",
  walls: "help.onboarding.walls",
  image: "help.onboarding.firstImage",
  automation: "help.onboarding.schedule",
};

/** Same string as CHROME_EVENT in app-shell.ts (importing the shell would pull it into this chunk). */
const CHROME_EVENT = "af-chrome-hide";
const NAME_DELAY_MS = 600;
/** With the two-column upload tile the picker fills whole rows at three and at six columns. */
const PICK_COUNT = 10;
const DEFAULT_BACKGROUND = "wand-sideboard";
const PREVIEW_COUNT = 6;
/** Largest page the backend serves (websocket.MAX_PAGE). */
const LIBRARY_PAGE = 200;

function wallPhotoError(err: unknown): { text: string; detail: string } {
  switch (wallPhotoProblem(err)) {
    case "size":
      return { text: t("ob.walls.ownPhotoSize"), detail: "" };
    case "heic":
    case "diskFull":
      return { text: uploadErrorText(err), detail: "" };
    case "unreadable":
      return { text: t("ob.walls.ownPhotoUnreadable"), detail: t("ob.walls.ownPhotoUnreadableDetail") };
    case "network":
      return { text: t("ob.walls.ownPhotoNetwork"), detail: "" };
    case "aborted":
      return { text: "", detail: "" };
    default:
      return { text: t("ob.walls.ownPhotoFailed", { reason: errorMessage(err) }), detail: "" };
  }
}

/** The longest outer side among the home's frames is drawn this wide in the send target list. */
const TARGET_SLOT_PX = 28;

/**
 * The first run: four chapters (Rahmen, Wände, Erstes Bild, Automatik)
 * and a closing screen. Every chapter can be skipped, "Später" closes the whole sequence, and the
 * place the user reached is kept, so Settings reopens it where it was left.
 */
@customElement("af-view-onboarding")
export class AfViewOnboarding extends AfElement {
  static override styles = [baseStyles, onboardingViewStyles, onboardingViewStylesPart2];

  @property({ attribute: false }) route?: ParsedRoute;
  @property({ attribute: false }) basePath = "/artframe-studio";

  @state() private progress: Progress = loadProgress();
  /** Chapter 1: searching again for frames. */
  @state() private searching = false;
  /** When the last search for frames ended, or null before the first one. */
  @state() private searchedAt: Date | null = null;
  /** Chapter 2 */
  @state() private placeId = "";
  @state() private placeName = "";
  @state() private selected = "";
  @state() private draft: Placement[] | null = null;
  @state() private wallBusy = false;
  @state() private wallError = "";
  /** 0..1 while an own wall photo uploads, else null. */
  @state() private bgProgress: number | null = null;
  @state() private bgError = "";
  @state() private bgDetail = "";
  /** A file is dragged over the own photo tile. */
  @state() private bgOver = false;
  /** Chapter 3 */
  @state() private imageId = "";
  @state() private target = "";
  @state() private deliveryId = "";
  @state() private sending = false;
  @state() private sendError = "";
  @state() private uploadProgress: number | null = null;
  @state() private uploadError = "";
  /** Chapter 4 */
  @state() private hour = 7;
  @state() private albumId = "";
  @state() private scheduleTarget = "";
  @state() private creating = false;
  @state() private created: Rotation | null = null;
  @state() private createError = "";
  @state() private copied = "";

  @query(".chapter") private chapterEl?: HTMLElement;
  @query("af-wall-stage") private stageEl?: AfWallStage;
  @query("input.image-file") private fileInput?: HTMLInputElement;
  @query("input.bg-file") private bgInput?: HTMLInputElement;

  private readonly store = new StoreController(this);
  private readonly size = new SizeController(this);
  private direction: 1 | -1 = 1;
  private enteredStep: StepId | "" = "";
  private nameTimer = 0;
  private fillObserver?: ResizeObserver;
  private swipe: { x: number; y: number } | null = null;
  /** The delivery this view hands the store as told here, so the dock leaves it out. */
  private hosted = "";

  /** A hidden layer stays connected: the chapter's action bar (replaces the bottom navigation on narrow) and the hosted delivery belong to the visit. */
  private readonly activity = new ActivityController(this, {
    activate: () => {
      emit(this, CHROME_EVENT, true);
      this.requestUpdate(); // hosts the delivery again
    },
    deactivate: () => {
      emit(this, CHROME_EVENT, false);
      if (this.hosted) {
        this.hosted = "";
        this.store.value.hostDelivery("");
      }
    },
  });

  override connectedCallback(): void {
    super.connectedCallback();
    this.watchFill();
  }

  /** Keep `--_fill` at the height of the content area below the column's top padding and `--_end` at its page end padding, so the page fills it (an empty state centres, the footer sits on the bottom edge). */
  private watchFill(): void {
    const main = this.fillObserver ? null : scrollHost(this);
    if (!main) return;
    this.fillObserver = new ResizeObserver(() => {
      const column = this.parentElement ? getComputedStyle(this.parentElement) : null;
      // the page reaches through the column's page end padding, so the footer sits on the content area's bottom edge
      const top = column ? parseFloat(column.paddingTop) || 0 : 0;
      const end = column ? parseFloat(column.paddingBottom) || 0 : 0;
      this.style.setProperty("--_fill", `${Math.max(0, main.clientHeight - top)}px`);
      this.style.setProperty("--_end", `${end}px`);
    });
    this.fillObserver.observe(main);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.fillObserver?.disconnect();
    this.fillObserver = undefined;
    if (this.nameTimer) {
      window.clearTimeout(this.nameTimer);
      void this.saveName();
    }
  }

  /* ---------------------------------------------------------------- navigation */

  private get step(): StepId {
    return this.progress.step;
  }

  private persist(next: Progress): void {
    this.progress = next;
    saveProgress(next);
  }

  private goTo(step: StepId): void {
    if (step === this.step) return;
    const order: StepId[] = [...CHAPTERS, "done"];
    this.direction = order.indexOf(step) >= order.indexOf(this.step) ? 1 : -1;
    this.persist({ ...this.progress, step });
  }

  private next(): void {
    if (this.step === "done") return;
    this.direction = 1;
    this.persist(advance(this.progress, this.step));
  }

  private back(): void {
    const i = CHAPTERS.indexOf(this.step as ChapterId);
    const prev = this.step === "done" ? "automation" : CHAPTERS[i - 1];
    if (prev) this.goTo(prev);
  }

  private later(): void {
    this.persist({ ...this.progress, later: true });
    emit(this, "af-navigate", `${this.basePath}/wall`);
  }

  private restart(): void {
    this.direction = -1;
    this.persist({ ...this.progress, step: "frames" });
  }

  protected override updated(changed: PropertyValues): void {
    void changed;
    this.watchFill();
    const narrow = this.size.value === "narrow";
    this.toggleAttribute("narrow", narrow);
    this.setAttribute("size", this.size.value);
    if (this.enteredStep !== this.step) {
      const first = this.enteredStep === "";
      this.enteredStep = this.step;
      void this.enterStep(first);
    }
    if (this.step === "image" || this.step === "automation") this.ensureLibrary();
    // the journey tells the first delivery at full size; the dock would tell it a second time
    const hosted = this.activity.interactive && this.step === "image" ? this.deliveryId : "";
    if (hosted !== this.hosted) {
      this.hosted = hosted;
      this.store.value.hostDelivery(hosted);
    }
  }

  /** One crafted entrance per chapter: the chapter slides in from the side it comes from, then its own arrival plays. */
  private async enterStep(first: boolean): Promise<void> {
    const el = this.chapterEl;
    if (el && !first) {
      const dx = this.direction * 24;
      void animate(
        el,
        [
          { opacity: 0, transform: `translateX(${dx}px)` },
          { opacity: 1, transform: "none" },
        ],
        { duration: DUR.slow, easing: EASE.out, fill: "none" },
      );
    }
    this.renderRoot.querySelector(".chapter")?.scrollIntoView?.({ block: "nearest" });
    const scroller = layerOf(this);
    scroller?.scrollTo?.({ top: 0 });
    await this.updateComplete;
    if (this.step === "frames") {
      const cards = [...this.renderRoot.querySelectorAll<HTMLElement>("af-ob-frame-setup")];
      cards.forEach(
        (card, i) =>
          void animate(
            card,
            [
              { opacity: 0, transform: `translateY(${SHIFT.sibling}px)` },
              { opacity: 1, transform: "none" },
            ],
            { duration: DUR.slow, easing: EASE.out, delay: 120 + i * 90, fill: "backwards" },
          ),
      );
    }
    if (this.step === "walls" || this.step === "done") void this.stageEl?.dropIn();
  }

  private onSwipeDown = (e: PointerEvent): void => {
    if (this.size.value !== "narrow" || e.pointerType === "mouse") return;
    const blocked = e.composedPath().some((n) => n instanceof HTMLElement && ["AF-WALL-STAGE", "INPUT", "AF-SEGMENTED", "PRE", "AF-SWITCH"].includes(n.tagName));
    this.swipe = blocked ? null : { x: e.clientX, y: e.clientY };
  };

  private onSwipeUp = (e: PointerEvent): void => {
    const start = this.swipe;
    this.swipe = null;
    if (!start) return;
    const dir = swipeDirection(e.clientX - start.x, e.clientY - start.y);
    if (dir === 1 && this.step !== "done") this.next();
    if (dir === -1) this.back();
  };

  /* ---------------------------------------------------------------- shared bits */

  /** A status line in the flow of a chapter: the system notice (swatch in the tone, the sentence), never a local copy. */
  private note(text: string, tone: "warning" | "danger" | "ok" = "warning"): TemplateResult {
    return html`<af-notice class="note" tone=${tone} text=${text}></af-notice>`;
  }

  private intro(step: StepId, title: string, lead: string, extra: TemplateResult | typeof nothing = nothing): TemplateResult {
    const index = CHAPTERS.indexOf(step as ChapterId);
    // the docs link follows the lead inline in its type (the shared guide link rule); without a lead it closes the intro
    const help = step !== "done" ? html`<af-help text topic=${STEP_HELP[step as ChapterId]}>${t("ob.help")}</af-help>` : null;
    return html`<div class="intro">
      ${index > 0 ? html`<span class="label">${t("ob.stepOf", { n: index + 1, total: CHAPTERS.length })}</span>` : nothing}
      <h1>${title}</h1>
      ${lead ? html`<p class="lead">${lead}${help ? html` ${help}` : nothing}</p>` : nothing} ${extra} ${!lead && help ? html`<p class="lead closing">${help}</p>` : nothing}
    </div>`;
  }

  private hoursLeft(): string {
    const left = minutesToMidnight(new Date());
    return t("ob.hoursLeft", { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` });
  }

  private frames(): FrameEntry[] {
    const { frames, places } = this.store.state;
    // the order the user will meet them on the walls, frames on no wall last
    const order = sortedPlaces(places).flatMap((p) => p.placements.map((x) => x.device_id));
    const rank = (id: string): number => (order.includes(id) ? order.indexOf(id) : order.length);
    return [...frames].sort((a, b) => rank(a.info.device_id) - rank(b.info.device_id));
  }

  /* ---------------------------------------------------------------- chapter 1: frames */

  private async searchAgain(): Promise<void> {
    this.searching = true;
    try {
      await this.store.value.rescanFrames();
    } finally {
      this.searching = false;
      this.searchedAt = new Date();
    }
  }

  private renderFrames(): TemplateResult {
    const frames = this.frames();
    if (frames.length === 0) {
      const at = this.searchedAt;
      const text = at ? t("ob.frames.none.stillNone.text", { time: formatClock(at) }) : `${t("ob.frames.none.text")} ${t("ob.frames.none.lead")}`;
      return html`<af-empty headline=${at ? t("ob.frames.none.stillNone.title") : t("term.noFrames")} text=${text} .causes=${[1, 2, 3].map((n) => t(`ob.frames.none.cause${n}`))}>
        <af-button variant="primary" icon="rotate" ?loading=${this.searching} loading-label=${t("ob.frames.none.searching")} @click=${() => void this.searchAgain()}
          >${t("ob.frames.none.retry")}</af-button
        >
        <af-button variant="quiet" trailing-icon="external" @click=${() => emit(this, "af-navigate", REAUTH_HREF)}>${t("ob.frames.none.integration")}</af-button>
      </af-empty>`;
    }
    const house = this.store.value.house();
    const { rooms, floors } = setupFacts(house);
    const fact = !house.hasRooms
      ? t("ob.frames.noAreas")
      : floors > 0
        ? t("ob.frames.factFloors", { rooms: t("ob.frames.rooms", { n: rooms }), floors: t("ob.frames.floors", { n: floors }) })
        : t("ob.frames.factRooms", { rooms: t("ob.frames.rooms", { n: rooms }) });
    return html`${this.intro("frames", t("ob.frames.title", { n: frames.length }), t("ob.frames.lead"))}
      <p class="fact">${fact}</p>
      <p class="fact notes">${t("ob.frames.notes")}</p>
      ${setupGroups(house).map(
        (section) =>
          html`<section class="floor-section">
            ${section.heading ? html`<h2 class="floor-heading">${section.heading === "floor" ? section.floor : t("ob.frames.noFloor")}</h2>` : nothing}
            ${section.groups.map(
              (g) =>
                html`<section class="room">
                  ${g.title !== null || g.noRoom ? html`<h3>${g.noRoom ? t("ob.frames.noRoom") : g.title}</h3>` : nothing}
                  <div class="cards">
                    ${repeat(
                      g.frames,
                      (f) => f.info.device_id,
                      (f) => html`<af-ob-frame-setup .entry=${f} ?disabled=${!this.store.state.connected}></af-ob-frame-setup>`,
                    )}
                  </div>
                </section>`,
            )}
          </section>`,
      )}`;
  }

  /* ---------------------------------------------------------------- chapter 2: walls */

  private get places(): Place[] {
    return sortedPlaces(this.store.state.places);
  }

  private get place(): Place | undefined {
    return this.places.find((p) => p.id === this.placeId) ?? this.places[0];
  }

  private placements(place: Place): Placement[] {
    return this.draft && this.placeId === place.id ? this.draft : place.placements;
  }

  private selectPlace(id: string): void {
    if (this.nameTimer) {
      window.clearTimeout(this.nameTimer);
      void this.saveName();
    }
    this.placeId = id;
    this.placeName = this.place?.name ?? "";
    this.draft = null;
    this.selected = "";
    void this.updateComplete.then(() => this.stageEl?.dropIn());
  }

  private async wallTask(task: () => Promise<unknown>): Promise<void> {
    this.wallBusy = true;
    this.wallError = "";
    try {
      await task();
    } catch (err) {
      this.wallError = t("ob.saveFailed", { reason: errorMessage(err) });
    } finally {
      this.wallBusy = false;
    }
  }

  private async savePlacements(place: Place, placements: Placement[]): Promise<void> {
    this.draft = placements;
    await this.wallTask(() => this.store.value.actions.setPlacements(place.id, placements));
    this.draft = null;
  }

  private async createPlace(first: boolean): Promise<void> {
    const name = first ? t("ob.walls.defaultName") : t("ob.walls.newName", { n: this.places.length + 1 });
    const ids = first ? this.frames().map((f) => f.info.device_id) : [];
    const bg = defaultBackground(this.store.state.backgrounds, DEFAULT_BACKGROUND, ids.length);
    if (!bg) return;
    await this.wallTask(async () => {
      const place = await this.store.value.actions.createPlace(name, bg.id);
      if (ids.length) await this.store.value.actions.setPlacements(place.id, slotPlacements(ids, bg.default_slots, this.shapeById, wallScale(place, bg) ?? OWN_PHOTO_MM, bg.free_areas));
      this.selectPlace(place.id);
    });
  }

  /** A new background: the frames on this wall move into its default slots and drop onto it. */
  private async chooseBackground(place: Place, backgroundId: string): Promise<void> {
    const bg = this.store.value.background(backgroundId);
    if (!bg || backgroundId === place.background_id) return;
    await this.wallTask(async () => {
      const moved = await this.store.value.actions.updatePlace(place.id, { background_id: backgroundId });
      const ids = this.placements(place).map((p) => p.device_id);
      await this.store.value.actions.setPlacements(place.id, slotPlacements(ids, bg.default_slots, this.shapeById, wallScale(moved, bg) ?? OWN_PHOTO_MM, bg.free_areas));
    });
    void this.stageEl?.dropIn();
  }

  private onPlaceName(value: string): void {
    this.placeName = value;
    window.clearTimeout(this.nameTimer);
    this.nameTimer = window.setTimeout(() => void this.saveName(), NAME_DELAY_MS);
  }

  private async saveName(): Promise<void> {
    this.nameTimer = 0;
    const place = this.place;
    const name = this.placeName.trim();
    if (!place || !name || name === place.name || nameTaken(name, this.places, place.id)) return;
    await this.wallTask(() => this.store.value.actions.updatePlace(place.id, { name }));
  }

  private toggleFrame(place: Place, deviceId: string, on: boolean): void {
    const current = this.placements(place);
    const entry = this.store.value.frame(deviceId);
    if (!entry) return;
    if (!on) {
      void this.savePlacements(
        place,
        current.filter((p) => p.device_id !== deviceId),
      );
      return;
    }
    if (current.some((p) => p.device_id === deviceId)) return;
    const bg = this.store.value.background(place.background_id);
    const slot = freeSlot(bg?.default_slots ?? [], current);
    void this.savePlacements(place, [
      ...current,
      inSlot({ device_id: deviceId, x: slot.x, y: slot.y, width: slot.width, rotation: 0 }, slot, current, this.shapeById, wallScale(place, bg), bg?.free_areas),
    ]);
  }

  private readonly shapeById = (id: string): Shape | undefined => {
    const info = this.store.value.frame(id)?.info;
    return info ? shapeOf(info) : undefined;
  };

  private onWallChange(place: Place, e: CustomEvent<WallChange>): void {
    this.draft = e.detail.placements;
    if (e.detail.commit) void this.savePlacements(place, e.detail.placements);
  }

  private onWallAction(place: Place, e: CustomEvent<{ action: WallAction; id: string }>): void {
    const { action, id } = e.detail;
    const list = this.placements(place);
    const p = list.find((x) => x.device_id === id);
    const entry = this.store.value.frame(id);
    if (!p || !entry) return;
    const m = entry.info.mounting;
    if (action === "rotate") {
      const turned = nextMounting(m);
      const others = list.filter((x) => x.device_id !== id).map((x) => rectOf(x, this.shapeById(x.device_id) ?? DEFAULT_SHAPE));
      const areas = this.store.value.background(place.background_id)?.free_areas;
      void this.savePlacements(
        place,
        list.map((x) => (x.device_id === id ? turnPlacement(x, shapeOf(entry.info), shapeOf(entry.info, turned), others, areas) : x)),
      );
      void this.store.value.actions.updateFrame(id, { mounting: turned }).catch((err: unknown) => (this.wallError = t("ob.saveFailed", { reason: errorMessage(err) })));
    } else if (action === "slot") {
      const bg = this.store.value.background(place.background_id);
      const slot = freeSlot(
        bg?.default_slots ?? [],
        list.filter((x) => x.device_id !== id),
      );
      void this.savePlacements(
        place,
        list.map((x) => (x.device_id === id ? inSlot(x, slot, list, this.shapeById, wallScale(place, bg), bg?.free_areas) : x)),
      );
    } else {
      this.selected = "";
      void this.savePlacements(
        place,
        list.filter((x) => x.device_id !== id),
      );
    }
  }

  private renderWalls(): TemplateResult {
    const place = this.place;
    const connected = this.store.state.connected;
    if (!place) {
      const n = this.frames().length;
      return html`<af-empty headline=${t("ob.walls.none.title")} text=${n ? t("ob.walls.none.text", { n }) : t("ob.walls.none.textBare")}>
        <af-button variant="primary" icon="plus" ?loading=${this.wallBusy} ?disabled=${!connected} disabled-reason=${t("ob.image.noConnection")} @click=${() => void this.createPlace(true)}
          >${t("ob.walls.create")}</af-button
        >
        ${this.wallError ? html`<af-notice slot="after" tone="danger" text=${this.wallError}></af-notice>` : nothing}
      </af-empty>`;
    }
    const intro = this.intro("walls", t("ob.walls.title"), t("ob.walls.lead"));
    if (place.id !== this.placeId) {
      this.placeId = place.id;
      this.placeName = place.name;
    }
    const bg = this.store.value.background(place.background_id);
    const placements = this.placements(place);
    const on = new Set(placements.map((p) => p.device_id));
    const narrow = this.size.value === "narrow";
    const taken = nameTaken(this.placeName, this.places, place.id);
    // the overview keeps its name and every frame: no name field, no frame checkboxes, no remove
    const overview = isOverview(place);
    return html`${intro} ${this.wallError ? this.note(this.wallError, "danger") : nothing}
      <div class="walls">
        <div>
          <div class="places">
            ${
              this.places.length > 1
                ? html`<af-segmented-nav
                    mode="tabs"
                    label=${t("ob.walls.place")}
                    .items=${this.places.map((p) => ({ id: p.id, label: p.name, href: "" }))}
                    .value=${place.id}
                    @af-change=${(e: CustomEvent<string>) => this.selectPlace(e.detail)}
                  ></af-segmented-nav>`
                : nothing
            }
            <af-button variant="quiet" size="sm" icon="plus" ?disabled=${!connected || this.wallBusy} @click=${() => void this.createPlace(false)}>${t("ob.walls.add")}</af-button>
          </div>
          <af-wall-stage
            ?touch=${narrow}
            .editing=${true}
            .labels=${!narrow}
            .slots=${bg?.default_slots ?? []}
            .areas=${bg?.free_areas ?? []}
            .placements=${placements}
            .wallMm=${this.draft && this.placeId === place.id ? null : wallScale(place, bg)}
            .interactive=${connected}
            .removable=${!overview}
            selected=${this.selected}
            background=${bg?.url ?? ""}
            place-name=${place.name}
            @wall-select=${(e: CustomEvent<string>) => (this.selected = e.detail)}
            @wall-change=${(e: CustomEvent<WallChange>) => this.onWallChange(place, e)}
            @wall-action=${(e: CustomEvent<{ action: WallAction; id: string }>) => this.onWallAction(place, e)}
          ></af-wall-stage>
          <p class="stage-hint">${narrow ? t("ob.walls.dragHintTouch") : t("ob.walls.dragHint")}</p>
        </div>
        <div class="panel">
          ${
            overview
              ? html`<p class="helper overview">${t("ob.walls.overview")}</p>`
              : html`<af-field
                  label=${t("ob.walls.name")}
                  .value=${this.placeName}
                  ?error=${taken}
                  helper=${taken ? t("ob.walls.nameTaken") : ""}
                  ?disabled=${!connected}
                  @af-input=${(e: CustomEvent<string>) => this.onPlaceName(e.detail)}
                ></af-field>`
          }
          <div>
            <span class="label">${t("ob.walls.background")}</span>
            <af-wall-backgrounds
              label=${t("ob.walls.background")}
              .backgrounds=${this.store.state.backgrounds}
              value=${place.background_id}
              @af-change=${(e: CustomEvent<string>) => void this.chooseBackground(place, e.detail)}
              >${this.renderOwnPhoto(place)}</af-wall-backgrounds
            >
            ${
              this.bgError
                ? html`<div class="photo-error">
                    <af-notice tone="danger" text=${this.bgError} detail=${this.bgDetail}></af-notice>
                    <af-button size="sm" icon="camera" ?disabled=${!connected || this.wallBusy} @click=${() => this.bgInput?.click()}>${t("ob.walls.ownPhotoAgain")}</af-button>
                  </div>`
                : html`<p class="helper" id="own-photo-help">${t("ob.walls.ownPhotoHelper")}</p>`
            }
          </div>
          ${
            overview
              ? nothing
              : html`<div>
                  <span class="label">${t("ob.walls.frames")}</span>
                  <div class="checks">
                    ${this.frames().map(
                      (f) =>
                        html`<af-checkbox
                          label=${f.info.name}
                          ?checked=${on.has(f.info.device_id)}
                          ?disabled=${!connected}
                          @af-change=${(e: CustomEvent<boolean>) => this.toggleFrame(place, f.info.device_id, e.detail)}
                        ></af-checkbox>`,
                    )}
                  </div>
                  <p class="helper">${t("ob.walls.framesHelper")}</p>
                </div>`
          }
        </div>
      </div>`;
  }

  /** The fifth background choice: a dropzone for an own photo of the wall. */
  private renderOwnPhoto(place: Place): TemplateResult {
    const uploading = this.bgProgress !== null;
    const disabled = uploading || !this.store.state.connected || this.wallBusy;
    return html`<div slot="extra">
      <af-thumb
        bare
        class="own ${this.bgOver ? "over" : ""}"
        ?disabled=${disabled}
        aria-busy=${String(uploading)}
        aria-describedby="own-photo-help"
        @af-activate=${() => this.bgInput?.click()}
        @dragenter=${(e: DragEvent) => this.onBgDrag(e, true)}
        @dragover=${(e: DragEvent) => this.onBgDrag(e, true)}
        @dragleave=${(e: DragEvent) => this.onBgDrag(e, false)}
        @drop=${(e: DragEvent) => {
          this.onBgDrag(e, false);
          if (!disabled) void this.uploadWallPhoto(place, e.dataTransfer?.files?.[0]);
        }}
      >
        <span slot="media" class="own-zone">
          ${
            uploading
              ? html`<span>${t("ob.walls.ownPhotoUploading", { percent: formatPercent((this.bgProgress ?? 0) * 100) })}</span><span class="progress" style="--p:${this.bgProgress}"><i></i></span>`
              : html`<af-icon name="upload" size="20"></af-icon
                  ><small>${this.bgOver ? t("ob.walls.ownPhotoDrop") : this.size.value === "narrow" ? t("ob.walls.ownPhotoHintTouch") : t("ob.walls.ownPhotoHint")}</small>`
          }
        </span>
        <span slot="caption" class="own-name">${t("ob.walls.ownPhoto")}</span>
      </af-thumb>
      <input
        class="bg-file"
        type="file"
        hidden
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        @change=${(e: Event) => {
          const input = e.target as HTMLInputElement;
          void this.uploadWallPhoto(place, input.files?.[0]);
          input.value = "";
        }}
      />
    </div>`;
  }

  private onBgDrag(e: DragEvent, over: boolean): void {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    if (over) e.dataTransfer.dropEffect = "copy";
    this.bgOver = over;
  }

  /** Upload the photo, make it this wall's background; the frames then drop onto it. */
  private async uploadWallPhoto(place: Place, file: File | undefined): Promise<void> {
    if (!file || !this.store.value.state.isAdmin) return; // admin only; a member never gets past the non-admin page anyway
    const problem = checkUpload(file);
    if (problem) {
      this.bgError = t("ob.walls.ownPhotoType");
      this.bgDetail = "";
      return;
    }
    this.bgError = "";
    this.bgDetail = "";
    this.bgProgress = 0;
    try {
      const bg = await this.store.value.actions.uploadBackground(file, t("ob.walls.ownPhotoName", { place: place.name }), { onProgress: (f) => (this.bgProgress = f) });
      this.bgProgress = null;
      await this.chooseBackground(place, bg.id);
    } catch (err) {
      ({ text: this.bgError, detail: this.bgDetail } = wallPhotoError(err));
    } finally {
      this.bgProgress = null;
    }
  }

  /* ---------------------------------------------------------------- chapter 3: first image */

  private ensureLibrary(): void {
    const cache = this.store.value.library({ view: "all" });
    if (!cache) void this.store.value.loadLibrary({ view: "all" }, false, 24);
  }

  private async upload(file: File | undefined): Promise<void> {
    if (!file || !this.store.value.state.isAdmin) return;
    this.uploadError = "";
    this.uploadProgress = 0;
    try {
      const image = await this.store.value.actions.upload(file, { onProgress: (p) => (this.uploadProgress = p) });
      this.imageId = image.id;
    } catch (err) {
      this.uploadError = t("ob.image.uploadFailed", { reason: uploadErrorText(err) });
    } finally {
      this.uploadProgress = null;
    }
  }

  private imageFileInput(): TemplateResult {
    return html`<input
      class="image-file"
      type="file"
      hidden
      accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
      @change=${(e: Event) => {
        const input = e.target as HTMLInputElement;
        void this.upload(input.files?.[0]);
        input.value = "";
      }}
    />`;
  }

  private async retryLibrary(): Promise<void> {
    await this.store.value.loadLibrary({ view: "all" }, false, 24);
  }

  private async send(): Promise<void> {
    if (!this.imageId || !this.target) return;
    this.sending = true;
    this.sendError = "";
    try {
      const [first] = await this.store.value.actions.send({ image_ids: [this.imageId], targets: [this.target], fit: "cover" });
      if (first) this.deliveryId = first.id;
    } catch (err) {
      this.sendError = errorMessage(err);
    } finally {
      this.sending = false;
    }
  }

  private sendReason(): string {
    const store = this.store.value;
    if (!store.state.connected) return t("ob.image.noConnection");
    if (store.budgetExhausted()) return t("ob.image.budgetOut", { left: this.hoursLeft() });
    if (!this.imageId) return t("ob.image.chooseFirst");
    return "";
  }

  private renderImage(): TemplateResult {
    const store = this.store.value;
    const frames = this.frames();
    const intro = this.intro("image", t("ob.image.title"), t("ob.image.lead"));
    const delivery = this.deliveryId ? store.state.deliveries.find((d) => d.id === this.deliveryId) : undefined;
    const narrow = this.size.value === "narrow";
    if (delivery) {
      const frame = store.frame(delivery.device_id);
      const outcome = imageOutcome(delivery.phase);
      if (frame) {
        return html`${intro}
          <af-ob-journey .delivery=${delivery} .frame=${frame} .longest=${homeLongest(store.state.frames)} ?narrow=${narrow}>
            ${outcome === "failed" ? html`<af-button variant="primary" icon="send" @click=${() => void this.send()} ?loading=${this.sending}>${t("ob.image.retry")}</af-button>` : nothing}
            <af-button @click=${() => (this.deliveryId = "")}>${t("ob.image.again")}</af-button>
          </af-ob-journey>`;
      }
    }
    if (frames.length === 0) return html`${intro}${this.note(t("ob.image.skipHint"))}`;
    if (!this.target || !store.frame(this.target)) {
      this.target = (frames.find((f) => f.status?.online !== false) ?? frames[0])!.info.device_id;
    }
    const cache = store.library({ view: "all" });
    const images = (cache?.images ?? []).filter((i) => !i.trashed_at).slice(0, PICK_COUNT);
    if (!this.imageId && images[0]) this.imageId = images[0].id;
    const targetEntry = store.frame(this.target);
    const reason = this.sendReason();
    const fraction = store.usageFraction();
    const loading = !cache || (cache.loading && cache.images.length === 0);
    const uploading = this.uploadProgress !== null;
    if (!loading && images.length === 0) {
      if (cache?.error) {
        return html`${intro}<af-inline-error headline=${t("ob.image.libraryFailed")} message=${t("ob.image.libraryFailedText")} @af-retry=${() => void this.retryLibrary()}></af-inline-error>`;
      }
      return html`<af-empty headline=${t("ob.image.title")} text=${t("ob.image.libraryEmpty")}>
          ${this.household()}
          <af-button
            variant="primary"
            icon="upload"
            ?disabled=${!store.state.connected}
            disabled-reason=${t("ob.image.noConnection")}
            ?loading=${uploading}
            loading-label=${t("ob.image.uploading")}
            @click=${() => this.fileInput?.click()}
            >${t("ob.image.uploadButton")}</af-button
          >
          ${this.uploadError ? html`<af-notice slot="after" tone="danger" text=${this.uploadError}></af-notice>` : nothing}
        </af-empty>
        ${this.imageFileInput()}`;
    }
    return html`${intro}
      <div class="pick">
        <div>
          <span class="label" id="pick-label">${t("ob.image.pick")}</span>
          <ul class="tiles" role="radiogroup" aria-labelledby="pick-label">
            <li class="up" role="none">
              <af-thumb bare class="upload" ?disabled=${uploading || !store.state.connected} aria-busy=${String(uploading)} @af-activate=${() => this.fileInput?.click()}>
                <span slot="media" class="upload-face">
                  ${
                    uploading
                      ? html`<span>${t("ob.image.uploading")}</span><span class="progress" style="--p:${this.uploadProgress}"><i></i></span>`
                      : html`<af-icon name="upload" size="22"></af-icon><strong>${t("ob.image.upload")}</strong><small>${t("ob.image.uploadHint")}</small>`
                  }
                </span>
              </af-thumb>
            </li>
            ${
              loading
                ? Array.from({ length: 7 }, () => html`<li role="none"><af-skeleton style="--af-skeleton-h:100%;aspect-ratio:1;display:block"></af-skeleton></li>`)
                : repeat(
                    images,
                    (i) => i.id,
                    (i) =>
                      html`<li role="none">
                        <af-thumb radio .image=${i} ?selected=${i.id === this.imageId} label=${i.title ?? t("common.untitled")} @af-activate=${() => (this.imageId = i.id)}></af-thumb>
                      </li>`,
                  )
            }
          </ul>
          ${this.uploadError ? html`<p class="reason red" role="alert">${this.uploadError}</p>` : nothing} ${this.imageFileInput()}
        </div>
        <div>
          <span class="label" id="target-label">${t("ob.image.target")}</span>
          <ul class="targets" role="radiogroup" aria-labelledby="target-label">
            ${frames.map((f) => {
              const offline = f.status?.online === false;
              const look = frameLook(f.info);
              return html`<li role="none">
                <af-list-item radio ?selected=${f.info.device_id === this.target} @af-activate=${() => (this.target = f.info.device_id)}>
                  <span slot="leading" class="lead"
                    ><af-frame
                      gen=${look.gen}
                      size=${look.size}
                      color=${look.color}
                      orientation=${look.orientation}
                      .scale=${slotScale(look, TARGET_SLOT_PX, homeLongest(this.store.state.frames))}
                      src=${f.current_url ?? ""}
                      avg-color=${f.avg_color ?? ""}
                      state=${offline ? "offline" : f.current_url ? "idle" : "empty"}
                      .arrival=${arrivalFor(this.store.value.lastDelivery(f.info.device_id), f.confirm_stats, Date.now())}
                    ></af-frame
                  ></span>
                  ${f.info.name}
                </af-list-item>
              </li>`;
            })}
          </ul>
          <af-button variant="primary" icon="send" block ?disabled=${!!reason} disabled-reason=${reason} ?loading=${this.sending} loading-label=${t("action.sending")} @click=${() => void this.send()}
            >${t("ob.image.send", { frame: targetEntry?.info.name ?? "" })}</af-button
          >
          ${
            reason
              ? html`<p class="reason ${store.budgetExhausted() ? "red" : ""}">${reason}</p>`
              : targetEntry?.status?.online === false
                ? html`<p class="reason">${t("ob.image.targetOffline", { frame: targetEntry.info.name, time: offlineTime(targetEntry.status) })}</p>`
                : fraction >= BUDGET_WARN_FRACTION
                  ? html`<p class="reason">${t("ob.image.budgetLow", { percent: formatPercent(fraction * 100) })}</p>`
                  : nothing
          }
          ${this.sendError ? html`<p class="reason red" role="alert">${this.sendError}</p>` : nothing}
        </div>
      </div>`;
  }

  /* ---------------------------------------------------------------- chapter 4: automation */

  private scheduleTargets(): { id: string; type: Rotation["target_type"]; label: string; frames: number }[] {
    const places = this.places.filter((p) => p.placements.length > 0);
    if (places.length) return places.slice(0, 4).map((p) => ({ id: p.id, type: "place" as const, label: p.name, frames: p.placements.length }));
    return this.frames()
      .slice(0, 4)
      .map((f) => ({ id: f.info.device_id, type: "frame" as const, label: f.info.name, frames: 1 }));
  }

  private targetPhrase(target: { type: Rotation["target_type"]; label: string; frames: number } | undefined): string {
    if (!target) return "…";
    const phrase = scheduleTargetPhrase(target, this.frames().length);
    const word = t("ob.auto.countWords").split(" ")[phrase.count - 2];
    return t(phrase.key, { name: phrase.name, count: word ?? formatNumber(phrase.count) });
  }

  private async createSchedule(rotation: Omit<Rotation, "id">): Promise<void> {
    this.creating = true;
    this.createError = "";
    try {
      this.created = await this.store.value.actions.upsertRotation(rotation);
    } catch (err) {
      this.createError = t("ob.auto.createFailed", { reason: errorMessage(err) });
    } finally {
      this.creating = false;
    }
  }

  private async copy(id: string, text: string): Promise<void> {
    if (await copyText(text)) {
      this.copied = id;
      window.setTimeout(() => {
        if (this.copied === id) this.copied = "";
      }, 2000);
    }
  }

  /** The pictures the household's frames show now: real content for the object slot, never a drawn frame. */
  private household(): TemplateResult | typeof nothing {
    const shown = this.store.state.frames.filter((f) => f.current_url).slice(0, 4);
    if (shown.length === 0) return nothing;
    return html`<ul class="household" slot="object">
      ${shown.map((f) => html`<li><af-image src=${f.current_url ?? ""} avg-color=${f.avg_color ?? ""} alt=${f.info.name}></af-image></li>`)}
    </ul>`;
  }

  /** One album with every image of the library, so the first schedule has something to show. */
  private async createAllAlbum(): Promise<void> {
    const store = this.store.value;
    this.creating = true;
    this.createError = "";
    try {
      const all = { view: "all" } as const;
      let cache = await store.loadLibrary(all, false, 24);
      while (!cache.done && !cache.error) cache = await store.loadLibrary(all, true, LIBRARY_PAGE);
      if (cache.error) throw new Error(cache.error);
      await store.actions.createAlbum(
        t("ob.auto.noAlbums.name"),
        cache.images.filter((i) => !i.trashed_at).map((i) => i.id),
      );
    } catch {
      this.createError = t("ob.auto.noAlbums.failed");
    } finally {
      this.creating = false;
    }
  }

  /** The schedule step before any album exists: the library pictures an album of all of them would hold. */
  private renderNoAlbum(): TemplateResult {
    const store = this.store.value;
    const cache = store.library({ view: "all" });
    const images = (cache?.images ?? []).filter((i) => !i.trashed_at);
    if (!cache || (cache.loading && images.length === 0)) {
      return html`<af-skeleton line style="width:40%"></af-skeleton>`;
    }
    if (cache.error && images.length === 0) {
      return html`<af-empty headline=${t("ob.image.libraryFailed")} text=${t("ob.image.libraryFailedText")}>
        <af-button variant="primary" icon="rotate" @click=${() => void this.retryLibrary()}>${t("action.retry")}</af-button>
      </af-empty>`;
    }
    const n = Math.max(cache.total ?? 0, images.length);
    const toLibrary = (): void => void emit(this, "af-navigate", `${this.basePath}/library`);
    if (n === 0) {
      return html`<af-empty headline=${t("ob.auto.noAlbums.title")} text=${t("ob.auto.noAlbums.textEmpty")}>
        <af-button variant="primary" icon="library" @click=${toLibrary}>${t("ob.auto.noAlbums.toLibrary")}</af-button>
      </af-empty>`;
    }
    return html`<af-empty headline=${t("ob.auto.noAlbums.title")} text=${t("ob.auto.noAlbums.text", { n })}>
      <ul class="preview" slot="object">
        ${images.slice(0, PREVIEW_COUNT).map((i) => html`<li><af-image size="lg" src=${i.image_url} thumb=${i.thumb_url} avg-color=${i.avg_color} alt=""></af-image></li>`)}
      </ul>
      <af-button
        variant="primary"
        icon="plus"
        ?disabled=${!store.state.connected}
        disabled-reason=${t("ob.image.noConnection")}
        ?loading=${this.creating}
        loading-label=${t("action.saving")}
        @click=${() => void this.createAllAlbum()}
        >${t("ob.auto.noAlbums.create", { n })}</af-button
      >
      <af-button variant="quiet" @click=${toLibrary}>${t("ob.auto.noAlbums.pick")}</af-button>
      ${this.createError ? html`<af-notice slot="after" tone="danger" text=${this.createError}></af-notice>` : nothing}
    </af-empty>`;
  }

  private renderAutomation(): TemplateResult {
    const store = this.store.value;
    const { albums, usage, connected } = store.state;
    if (!albums.some((a) => a.image_ids.length > 0)) return this.renderNoAlbum();
    const targets = this.scheduleTargets();
    const target = targets.find((x) => x.id === this.scheduleTarget) ?? targets[0];
    const usable = albums.filter((a) => a.image_ids.length > 0);
    const album = usable.find((a) => a.id === this.albumId) ?? usable[0];
    const rotation = album && target ? dailyRotation(album.id, target, this.hour, haToday(store.state.timeZone, Date.now())) : null;
    const cost = rotation && target ? Math.max(1, target.frames) * CALLS_PER_CHANGE : 0;
    const base = Math.max(usage.used_today, usage.projected ?? 0);
    const level = budgetLevel(base + cost, usage.share);
    const note = costNote(level, store.budgetExhausted());
    const clock = (h: number): string => formatClock(new Date(2026, 0, 1, h, 0));
    // "um 7 Uhr" in running German text, the locale's clock in English
    const at = t("ob.auto.at", { h: this.hour, clock: clock(this.hour) });
    const reason = !connected ? t("ob.image.noConnection") : "";
    const examples = automationExamples(this.frames()[0], albums[0], undefined);
    return html`${this.intro("automation", t("ob.auto.title"), t("ob.auto.lead"))}
      <div class="auto">
        <section class="card" aria-labelledby="quick-h">
          <div>
            <h2 id="quick-h">${t("ob.auto.quick")}</h2>
            <p class="sentence">${t("ob.auto.sentence", { hour: at, album: album?.name ?? "…", target: this.targetPhrase(target) })}</p>
          </div>
          <div class="controls">
            <div>
              <span class="label">${t("ob.auto.hour")}</span>
              <af-segmented
                label=${t("ob.auto.hour")}
                .options=${QUICK_HOURS.map((h) => ({ id: String(h), label: clock(h) }))}
                value=${String(this.hour)}
                @af-change=${(e: CustomEvent<string>) => (this.hour = Number(e.detail))}
              ></af-segmented>
              ${
                targets.length > 1
                  ? html`<span class="label for" id="for-label">${t("ob.auto.target")}</span>
                      <ul class="albums" role="radiogroup" aria-labelledby="for-label">
                        ${targets.map(
                          (x) =>
                            html`<li role="none">
                              <af-list-item radio ?selected=${x.id === target?.id} @af-activate=${() => (this.scheduleTarget = x.id)}>
                                ${x.label}<span slot="meta">${t("ob.end.frames", { n: x.frames })}</span>
                              </af-list-item>
                            </li>`,
                        )}
                      </ul>`
                  : nothing
              }
            </div>
            <div>
              <span class="label" id="album-label">${t("ob.auto.album")}</span>
              <ul class="albums" role="radiogroup" aria-labelledby="album-label">
                ${usable.slice(0, 5).map(
                  (a) =>
                    html`<li role="none">
                      <af-list-item radio ?selected=${a.id === album?.id} @af-activate=${() => (this.albumId = a.id)}>
                        ${a.name}<span slot="meta">${t("ob.auto.albumCount", { n: a.image_ids.length })}</span>
                      </af-list-item>
                    </li>`,
                )}
              </ul>
            </div>
          </div>
          <div class="cost">
            <af-budget-meter scale .used=${usage.used_today} .share=${usage.share} .reserve=${usage.reserve} .mine=${cost} .projected=${usage.projected} level=${level}></af-budget-meter>
            <ul class="legend">
              <li><i class="used" aria-hidden="true"></i>${t("ob.auto.legend.used", { n: formatNumber(usage.used_today) })}</li>
              ${cost > 0 ? html`<li class="mine"><i class="mine" aria-hidden="true"></i>${t("ob.auto.legend.mine", { n: formatNumber(cost) })}</li>` : nothing}
              ${usage.projected != null ? html`<li><i class="mark" aria-hidden="true"></i>${t("set.budget.projected", { n: formatNumber(usage.projected) })}</li>` : nothing}
              ${usage.reserve > 0 ? html`<li><i class="reserve" aria-hidden="true"></i>${t("set.budget.reserve")}</li>` : nothing}
            </ul>
            <p class=${note === "out" ? "out" : ""}>
              ${t("ob.auto.cost", { n: cost })}
              <span
                >${
                  note === "fits"
                    ? t("ob.auto.costFits", { share: formatNumber(usage.share) })
                    : note === "out"
                      ? t("ob.auto.costOut", { used: formatNumber(usage.used_today), share: formatNumber(usage.share), left: this.hoursLeft() })
                      : t("ob.auto.costTight", { used: formatNumber(usage.used_today), share: formatNumber(usage.share) })
                }</span
              >
            </p>
          </div>
          <div class="card-foot">
            ${
              this.created
                ? this.note(t("ob.auto.created", { hour: at }), "ok")
                : html`<af-button
                    icon="schedules"
                    ?disabled=${!!reason || !rotation}
                    disabled-reason=${reason}
                    ?loading=${this.creating}
                    loading-label=${t("action.saving")}
                    @click=${() => rotation && void this.createSchedule(rotation)}
                    >${t("ob.auto.create")}</af-button
                  >`
            }
            ${this.createError ? html`<p class="reason red" role="alert">${this.createError}</p>` : nothing}
          </div>
        </section>

        <section aria-labelledby="ex-h">
          <div class="examples-intro">
            <h2 id="ex-h">${t("ob.auto.examples")}</h2>
            <p>${t("ob.auto.examplesText")} <af-help text topic="help.automation">${t("ob.auto.docs")}</af-help></p>
          </div>
          <div class="examples">
            ${examples.map(
              (ex) =>
                html`<div class="example">
                  <div class="example-head">
                    <h3>${t(`activity.auto.${ex.id}`)}</h3>
                    <span class="copy">
                      <span aria-live="polite">${this.copied === ex.id ? t("ob.auto.copied") : ""}</span>
                      <af-icon-button size="sm" icon=${this.copied === ex.id ? "check" : "copy"} label=${t("action.copy")} @click=${() => void this.copy(ex.id, ex.yaml)}></af-icon-button>
                    </span>
                  </div>
                  <pre><code>${ex.yaml}</code></pre>
                </div>`,
            )}
          </div>
        </section>
      </div>`;
  }

  /* ---------------------------------------------------------------- closing */

  private renderDone(): TemplateResult {
    const store = this.store.value;
    const place = this.places.find((p) => p.placements.length > 0) ?? this.places[0];
    const bg = place ? store.background(place.background_id) : undefined;
    const frames = store.state.frames.length;
    const walls = this.places.length;
    const narrow = this.size.value === "narrow";
    return html`<div class="end">
      <div>
        <h1>${t("ob.end.title")}</h1>
        <p class="lead">${t("ob.end.text")} <af-help text topic="help.onboarding">${t("ob.end.docs")}</af-help></p>
        <p class="summary">${t("ob.end.summary", { frames: t("ob.end.frames", { n: frames }), walls: t("ob.end.walls", { n: walls }) })}</p>
        <div class="row">
          <af-button variant="primary" ?block=${narrow} @click=${() => emit(this, "af-navigate", `${this.basePath}/wall${place ? `/${encodeURIComponent(place.id)}` : ""}`)}
            >${t("ob.end.toWall")}</af-button
          >
          <af-button variant="quiet" ?block=${narrow} @click=${() => this.restart()}>${t("ob.end.restart")}</af-button>
        </div>
      </div>
      ${
        place && bg
          ? html`<af-wall-stage
              .labels=${this.size.value !== "narrow"}
              .interactive=${false}
              .placements=${place.placements}
              .wallMm=${wallScale(place, bg)}
              .slots=${bg.default_slots}
              .areas=${bg.free_areas ?? []}
              background=${bg.url}
              place-name=${place.name}
            ></af-wall-stage>`
          : nothing
      }
    </div>`;
  }

  /* ---------------------------------------------------------------- frame */

  private renderRegister(): TemplateResult {
    const step = this.step;
    const index = step === "done" ? CHAPTERS.length : CHAPTERS.indexOf(step);
    const fills = CHAPTERS.map((c, i) => (this.progress.done.includes(c) || i < index ? 1 : i === index ? 0.5 : 0));
    // the closing screen's headline already says "Fertig.", so the step line stays empty there
    return html`<header>
      <div class="head">
        <af-segmented-nav
          class="register"
          mode="steps"
          label=${t("ob.chapters")}
          done-label=${t("ob.done")}
          .items=${CHAPTERS.map((c) => ({ id: c, label: t(`ob.chapter.${c}`), href: "", done: this.progress.done.includes(c) }))}
          value=${step}
          @af-change=${(e: CustomEvent<ChapterId>) => this.goTo(e.detail)}
        ></af-segmented-nav>
        <span class="stepline" aria-live="polite"
          >${step === "done" ? "" : step === "frames" ? t("ob.setup") : `${t("ob.stepOf", { n: index + 1, total: CHAPTERS.length })}: ${t(`ob.chapter.${step}`)}`}</span
        >
        ${step === "done" || this.framesFound() ? nothing : html`<af-button variant="quiet" @click=${() => this.later()} title=${t("ob.laterHint")}>${t("ob.later")}</af-button>`}
      </div>
      <div class="rule" aria-hidden="true">${fills.map((f) => html`<span style="--f:${f}"></span>`)}</div>
    </header>`;
  }

  /** The frames chapter with frames: its footer carries "Später einrichten" instead of the header. */
  private framesFound(): boolean {
    return this.step === "frames" && this.store.state.frames.length > 0;
  }

  /** A chapter that has nothing to show yet: the footer then offers only "Überspringen". */
  private skipOnly(): boolean {
    if (this.step === "walls") return this.places.length === 0;
    if (this.step !== "image" || this.deliveryId || this.frames().length === 0) return false;
    const cache = this.store.value.library({ view: "all" });
    return !!cache && !cache.loading && !cache.images.some((i) => !i.trashed_at);
  }

  private renderFoot(): TemplateResult | typeof nothing {
    const step = this.step;
    if (step === "done") return nothing;
    const i = CHAPTERS.indexOf(step);
    const nextChapter = CHAPTERS[i + 1];
    const found = this.framesFound();
    const skip = this.skipOnly();
    // the frames step says a plain "Weiter", and with frames found "Weiter zur Wand"
    const label = skip
      ? t("ob.skip")
      : step === "frames"
        ? found
          ? t("ob.frames.next")
          : t("ob.nextPlain")
        : nextChapter
          ? t("ob.next", { chapter: t(`ob.chapter.${nextChapter}`) })
          : t("ob.finish");
    const store = this.store.value;
    const delivery = this.deliveryId ? store.state.deliveries.find((d) => d.id === this.deliveryId) : undefined;
    // in chapter 3 sending is the one primary until the image is on its way; chapter 4's schedule is optional
    // with no frames found, "Erneut suchen" is the one primary of chapter 1; without an album the empty state holds it
    const noAlbum = step === "automation" && !store.state.albums.some((a) => a.image_ids.length > 0);
    const quietNext = (step === "image" && (!delivery || imageOutcome(delivery.phase) === "running")) || (step === "frames" && store.state.frames.length === 0) || noAlbum;
    const optional = step === "image" || step === "automation";
    return html`<footer class="foot">
      ${i > 0 ? html`<af-button variant="quiet" icon="back" @click=${() => this.back()}>${t("ob.back")}</af-button>` : found ? html`<af-button variant="quiet" @click=${() => this.later()} title=${t("ob.laterHint")}>${t("ob.laterSetup")}</af-button>` : nothing}
      <span class="grow skip-note">${optional && quietNext && !skip ? t(step === "image" ? "ob.image.skipHint" : "ob.auto.skipHint") : nothing}</span>
      <af-button class="next" variant=${skip ? "quiet" : quietNext ? "secondary" : "primary"} trailing-icon=${nextChapter && !skip ? "next" : ""} @click=${() => this.next()}>${label}</af-button>
    </footer>`;
  }

  private renderChapter(): TemplateResult {
    switch (this.step) {
      case "frames":
        return this.renderFrames();
      case "walls":
        return this.renderWalls();
      case "image":
        return this.renderImage();
      case "automation":
        return this.renderAutomation();
      default:
        return this.renderDone();
    }
  }

  override render(): TemplateResult {
    const state = this.store.state;
    if (state.status !== "ready") {
      return html`<div class="wrap">
        <af-skeleton line style="width:40%"></af-skeleton><af-skeleton style="--af-skeleton-h:calc(2 * var(--af-tile-min));margin-top:var(--af-space-8)"></af-skeleton>
      </div>`;
    }
    if (!state.isAdmin) {
      return html`<div class="wrap">
        <af-empty headline=${t("ob.nonAdmin.title")} text=${t("ob.nonAdmin.text")}>
          ${this.household()}
          <af-button variant="primary" @click=${() => emit(this, "af-navigate", `${this.basePath}/frames`)}>${t("ob.nonAdmin.action")}</af-button>
        </af-empty>
      </div>`;
    }
    return html`<div class="wrap">
      ${this.renderRegister()}
      <section class="chapter" @pointerdown=${this.onSwipeDown} @pointerup=${this.onSwipeUp} @pointercancel=${() => (this.swipe = null)}>${this.renderChapter()}</section>
      ${this.renderFoot()}
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-view-onboarding": AfViewOnboarding;
  }
}
