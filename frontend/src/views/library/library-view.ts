import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "../../define";
import { repeat } from "lit/directives/repeat.js";
import type { FrameInfo, HassLike, ImageEntry } from "../../api/contract";
import { StoreController, errorReason, type LibraryQuery } from "../../data/store";
import { ActivityController } from "../../data/activity";
import { SizeController, MODAL_EVENT } from "../../data/layout";
import { budgetExhaustedText, formatNumber, t } from "../../i18n";
import { CHROME_EVENT, FOCUS_EVENT, NavigateEvent, type NavMode } from "../../events";
import { fromOf, returnHref, withFrom } from "../../return-path";
import { wayBack, type WayBack } from "../way-back";
import type { ParsedRoute } from "../../nav";
import { AfElement, baseStyles, emit } from "../../styles/base";
import { DUR, SHIFT } from "../../styles/motion";
import { SIZE } from "../../styles/sizes";
import { problemText } from "../../data/upload-errors";
import type { MenuItem } from "../../components/af-menu";
import { PendingController } from "../../components/pending";
import "../../components/af-button";
import "../../components/af-confirm";
import "../../components/af-empty";
import "../../components/af-help";
import type { HelpKey } from "../../data/help";
import "../../components/af-frame";
import "../../components/af-notice";
import "../../components/af-progress-line";
import "../../components/af-thumb";
import "../../components/af-fields";
import "../../components/af-icon-button";
import "../../components/af-list-item";
import "../../components/af-bottom-nav";
import "../../components/af-menu";
import "../../components/af-page-header";
import "../../components/af-sheet";
import { sheetHoldsKey } from "../../components/af-sheet";
import "./lib-grid";
import { countUnknown, factCount } from "./fact-count";
import "../../components/af-icon";
import "./lib-rail";
import "./lib-viewer";
import { isProtectedCopy, trashable, type TileChip } from "./copies";
import { confirmCopyOf, type Confirm } from "./confirm-copy";
import { alsoOnFrames, deleteBehind, frameJobs } from "./trash-copy-frames";
import { guideAction } from "./guide-help";
import { downloadAlbum, runPictureItem } from "./downloads";
import { keepEntries, stillHere } from "./selection-entries";
import { fadeInParts, fadeOutParts } from "./scope-fade";
import { clampScopeScroll, findScroller } from "./scope-scroll";
import { trashNote } from "./strings";
import { reportTrashed } from "./trash-outcome";

import { nameTaken } from "../wall/model";
import type { GridItem, JobAction, LibGrid } from "./lib-grid";
import type { LibRail } from "./lib-rail";
import type { AfStudio, StudioCloseReason } from "../../editor/af-studio";
import type { Recipe } from "../../editor/recipe";
import type { ImportPick } from "./lib-import";
import { followRename, renderRenameAlbum, type AlbumRename } from "./rename-album";
import { TOOLBAR_EVENT, toolbarSignature, type ToolbarSpec } from "../mobile/chrome";
import { createBrowse, type Browse } from "./media-browse";
import "./lib-tidy";
import { isTidyScope, nearPairs, type NearPair } from "./tidy-logic";
import { UploadQueue, finalRejection, type UploadJob } from "./uploads";
import { addButton, FileDrag, hiddenByFilter, knownNotice, rejectedNotice, RunTally, runToasts, scaledToast, uploadLabel, type AddChoice } from "./album-upload";
import {
  ALL_SCOPE,
  DISK_LOW_BYTES,
  freeWords,
  frameChip,
  frameRows,
  importsBusy,
  imageHref,
  formatOf,
  mixCounts,
  mixSummary,
  trueAspect,
  parseLibraryRoute,
  parseStudioQuery,
  scopeHref,
  scopeId,
  scopeHeader,
  scopeQuery,
  albumMenuItems,
  selectionActions,
  sendAction,
  sortImages,
  studioHref,
  syncLine,
  syncText,
  trashDaysLeft,
  type Format,
  type LibraryRoute,
  type Scope,
  type SelectionAction,
  type SyncLine,
  type SortId,
  type Source,
} from "./logic";
import { pageTitle, scopeName } from "./scope-name";
import { framesRow, picturesRow } from "./library-objects";
import { ViewerFocus } from "./viewer-focus";
import { libraryViewStyles } from "./library-view-styles";
import { fillNext, isFilling, needsEveryPage, retryRow } from "./load-pages";
import { PictureLookup } from "./picture-lookup";

const SORTS: SortId[] = ["newest", "oldest", "title", "shown"];
const FORMATS: Format[] = ["portrait", "landscape", "square", "pano"];
const RAIL_MIN_WIDTH = 1000;
const SEARCH_DELAY_MS = 150;
/** Below this width the phone's toolbar has no room for its title beside three actions (320 px: "Bibliot…"). */
const TOOLBAR_ROOMY = 360;

/** One scope's page in the list: its header and list region, keyed so a switch keeps the old DOM while it fades. */
interface ScopePage {
  key: string;
  head: TemplateResult | typeof nothing;
  main: TemplateResult;
}

/**
 * Library: albums, the virtualised grid, multi-select, uploads, import from
 * Home Assistant media, send, trash and the image studio. The list stays mounted while the
 * viewer or the studio is open, so the scroll position and the loaded pages survive.
 */
@customElement("af-view-library")
export class AfViewLibrary extends AfElement {
  static override styles = [baseStyles, libraryViewStyles];

  @property({ attribute: false }) route!: ParsedRoute;
  @property() basePath = "";
  @property({ reflect: true }) size = "wide";

  @state() private search = "";
  @state() private q = "";
  /** The sort the user picked; null follows the search: best matches while searching, else newest first. */
  @state() private sort: SortId | null = null;
  /** Show only pictures of this format; "all" shows every one. */
  @state() private format: Format | "all" = "all";
  @state() private selecting = false;
  @state() private selected: ReadonlySet<string> = new Set();
  @state() private narrowCols: 3 | 5 = 3;
  @state() private jobs: readonly UploadJob[] = [];
  @state() private rejected = false;
  private readonly tally = new RunTally();
  /** New pictures of the last uploads that look like a library picture, until each pair is decided or the page changes. */
  @state() private near: readonly NearPair[] = [];
  /** An upload of the last run failed for lack of space; the next upload clears it. */
  @state() private diskFullRun = false;
  @state() private highlight = "";
  @state() private sendFor: { images: ImageEntry[]; preselect: string[]; fit: "cover" | "contain" } | null = null;
  @state() private importOpen = false;
  @state() private pickAlbum: string[] | null = null;
  /** The album that "Aus der Bibliothek hinzufügen" fills: selection mode in Alle Bilder adds straight to it. */
  @state() private fillAlbum: string | null = null;
  /** The new album dialog: null while closed, else the pictures it offers to add (may be none). */
  @state() private newAlbumFor: string[] | null = null;
  @state() private newAlbum = "";
  @state() private newAlbumAdd = true;
  @state() private newAlbumBusy = false;
  /** The album renamed in the dialog where no rail shows (the rail renames inline), or null. */
  @state() private renaming: AlbumRename | null = null;
  @state() private confirm: Confirm = null;
  @state() private busy = false;
  @state() private addOpen = false;
  @state() private hostW = 1280;
  /** The wide selection bar overflowed its room at full labels: short labels and an X (measured after render). */
  @state() private selbarCompact = false;
  /** Narrow: the search field under the toolbar is open. */
  @state() private searchOpen = false;
  /** The current page's grid (a leaving page is inert and comes first in the DOM). */
  private get grid(): LibGrid | undefined {
    return this.renderRoot.querySelector<LibGrid>(".main:not([inert]) lib-grid") ?? undefined;
  }
  @query("lib-rail") private rail?: LibRail;
  @query("af-studio") private studio?: AfStudio;
  @query("input.files") private fileInput?: HTMLInputElement;
  @query("input.camera") private cameraInput?: HTMLInputElement;
  @query(".main:not([inert]) .search") private searchField?: HTMLElement;

  private readonly store = new StoreController(this);
  private readonly sizeController = new SizeController(this);
  private readonly browse: Browse = createBrowse(() => this.hass());
  private lastScope: Scope = ALL_SCOPE;
  private searchTimer = 0;
  /** The new pictures of the run in progress, to tell whether a filter hides them. */
  private arrived: ImageEntry[] = [];
  private savedScroll = 0;
  private readonly viewerFocus = new ViewerFocus();
  private layerOpen = false;
  private chromeHidden = false;
  private ro?: ResizeObserver;
  /** The pictures of direct links that no loaded page holds, asked for by id. */
  private readonly lookup = new PictureLookup(() => this.requestUpdate());
  private toolbarSent = "";
  private lift = "";
  private readonly queue = new UploadQueue({
    upload: (file, ctx) => this.store.value.actions.upload(file, { albumId: ctx.albumId, onProgress: ctx.onProgress, signal: ctx.signal }),
    createPreview: (file) => URL.createObjectURL(file),
    revokePreview: (url) => URL.revokeObjectURL(url),
    onChange: (jobs) => (this.jobs = jobs),
    onSettled: (job) => this.settled(job),
  });
  private readonly drag = new FileDrag({
    open: () => this.admin && this.activity.interactive && this.parsed.kind === "list",
    rail: () => this.rail,
    take: (files, album) => this.addFiles(files, album ?? undefined),
    changed: () => this.requestUpdate(),
  });

  /* ---------------------------------------------------------------- lifecycle */

  /**
   * Kept alive by the router outlet: window input (select all, paste, drop) belongs to the library
   * only while it is the page on screen.
   */
  private readonly activity = new ActivityController(this, {
    activate: () => {
      window.addEventListener("keydown", this.onKey);
      window.addEventListener("paste", this.onPaste);
      this.drag.listen(true);
      window.addEventListener("popstate", this.onLocation);
      window.addEventListener("location-changed", this.onLocation);
      this.requestUpdate();
    },
    deactivate: () => {
      window.removeEventListener("keydown", this.onKey);
      window.removeEventListener("paste", this.onPaste);
      this.drag.listen(false);
      window.removeEventListener("popstate", this.onLocation);
      window.removeEventListener("location-changed", this.onLocation);
      // the selection bar and the lifted dock belong to the page on screen
      if (this.selected.size > 0 || this.selecting) this.clearSelection();
      this.hideChrome(false);
      this.setLift("");
      // a page left by back or a link does not keep its dialogs open for the way back
      this.addOpen = this.importOpen = false;
      this.confirm = this.pickAlbum = this.newAlbumFor = null;
    },
  });

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("af-shortcut", this.onShortcut as EventListener);
    this.addEventListener("af-upload", this.onUpload);
    this.ro = new ResizeObserver(() => (this.hostW = this.clientWidth || this.hostW));
    this.ro.observe(this.closest(".layer") ?? this); // not the page: it grows with the grid's rows and WebKit logs a loop
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener("af-shortcut", this.onShortcut as EventListener);
    this.removeEventListener("af-upload", this.onUpload);
    this.ro?.disconnect();
    window.clearTimeout(this.searchTimer);
    this.queue.cancelAll();
    this.hideChrome(false);
    this.setLift("");
    this.dropLeaving();
  }

  /* ------------------------------------------------------------ scope switch */

  /** Scope rendered in the list now. */
  private shownScope = "";
  /** The scope on screen as last rendered: its header and list region under a key that holds until the next switch. */
  private page: ScopePage | null = null;
  private pageGen = 0;
  /**
   * The previous scope, frozen as it last rendered, while it cross-fades out over the new one. Its
   * header and lib-grid stay the same DOM (keyed), so no frame shows an empty list region; store and
   * size updates render the new scope as usual meanwhile.
   */
  private leavingPage: ScopePage | null = null;
  /** The cross-fade of a switch: it starts once the new scope's data is there, at most DUR.hold after the click. */
  private fade: { from: number; entered: boolean; due: boolean; started: boolean; timer: number; anims: Animation[] } | null = null;
  /** +1: the new scope lies further down the rail (its content comes from below), -1: above. */
  private scopeDir = 1;
  /** Where each scope was scrolled to on the layer scroller, restored when it comes back. */
  private readonly scopeScroll = new Map<string, number>();
  private restores = 0;

  /** The header and list region of one page (the leaving or the current one); the rail and the shell stay. */
  private pageParts(page: ScopePage | null): HTMLElement[] {
    if (!page) return [];
    return [...this.renderRoot.querySelectorAll<HTMLElement>(`.list [data-page="${CSS.escape(page.key)}"]`)];
  }

  /** Rail order of a scope id, for the direction of the switch. */
  private railIndex(id: string): number {
    const order = ["all", ...this.store.value.state.albums.map((a) => `album:${a.id}`), "source:upload", "source:media_source", "imports", "trash"];
    const i = order.indexOf(id);
    return i < 0 ? order.length : i;
  }

  /**
   * A scope switch in the list cross-fades: the old scope's page stays on
   * screen as it was while the new one renders under it at once. When the new scope's data is there
   * (at most DUR.hold) the old page fades out with a short drift against the rail direction and the
   * new one fades in from the other side, both at the same time.
   */
  private beginSwitch(next: string): void {
    const scroller = findScroller(this);
    if (this.leavingPage && this.fade && !this.fade.started) {
      // the page in between was never shown: the old one keeps waiting for the newest scope
      this.pageGen += 1;
      this.fade.entered = false;
      this.scopeDir = this.railIndex(next) >= this.railIndex(this.shownScope) ? 1 : -1;
      return;
    }
    this.dropLeaving();
    if (!this.page) return;
    const from = scroller?.scrollTop ?? 0;
    this.scopeScroll.set(this.shownScope, from);
    this.scopeDir = this.railIndex(next) >= this.railIndex(this.shownScope) ? 1 : -1;
    for (const a of this.pageParts(this.page).flatMap((el) => el.getAnimations?.() ?? [])) a.cancel();
    this.leavingPage = this.page;
    this.pageGen += 1;
    // the new scope never shows the old scope's tiles (a scope still loading shows its skeleton)
    this.lastItems = [];
    this.fade = { from, entered: false, due: false, started: false, timer: window.setTimeout(() => this.startFade(), DUR.hold), anims: [] };
  }

  /** The new page is in the DOM: the old one stays put on screen, the new one waits invisible at its scroll position. */
  private enterPage(): void {
    const fade = this.fade;
    if (!fade || !this.leavingPage || !this.page) return;
    fade.entered = true;
    const scroller = findScroller(this);
    let top = 0;
    if (scroller) {
      const header = this.pageParts(this.page).find((el) => el.classList.contains("head"));
      const headerEnd = header ? header.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + scroller.scrollTop : 0;
      top = clampScopeScroll(this.scopeScroll.get(this.shownScope) ?? 0, headerEnd);
      // the lab tells a deliberate restore from a jump by this mark, "<top>@<count>"
      scroller.dataset.restoreTop = `${top}@${++this.restores}`;
      scroller.scrollTop = top;
    }
    // the old page scrolled along with the restore: shifted back, it stays where the eye left it
    for (const el of this.pageParts(this.leavingPage)) {
      el.inert = true;
      el.setAttribute("aria-hidden", "true");
      el.style.transform = top !== fade.from ? `translateY(${top - fade.from}px)` : "";
    }
    for (const el of this.pageParts(this.page)) el.style.opacity = "0";
    if (fade.due || this.scopeReady()) this.startFade();
  }

  /** The new scope has its data (or its error), so its fade in never swaps tiles half way. */
  private scopeReady(): boolean {
    const cache = this.store.value.library(this.query);
    return !!cache && !cache.loading;
  }

  private startFade(): void {
    const fade = this.fade;
    if (!fade || fade.started) return;
    if (!fade.entered || !this.leavingPage || !this.page) {
      // the hold ran out before the new page rendered: it starts as soon as it is there
      fade.due = true;
      return;
    }
    window.clearTimeout(fade.timer);
    fade.started = true;
    const drift = this.scopeDir * SHIFT.tab;
    const outs = fadeOutParts(this.pageParts(this.leavingPage), drift);
    const ins = fadeInParts(this.pageParts(this.page), drift);
    fade.anims = [...outs, ...ins].filter((a): a is Animation => !!a);
    // a later switch cancels these: their finished promises reject then, which is expected
    for (const a of fade.anims) a.finished.catch(() => undefined);
    const out = outs.find((a): a is Animation => !!a);
    if (!out) {
      this.dropLeaving();
      return;
    }
    void out.finished.then(
      () => {
        if (this.fade === fade) this.dropLeaving();
      },
      () => undefined,
    );
  }

  /** The old page leaves the DOM; a fade in still running keeps going. */
  private dropLeaving(): void {
    const fade = this.fade;
    if (fade) {
      window.clearTimeout(fade.timer);
      if (!fade.started) for (const el of this.pageParts(this.page)) el.style.opacity = "";
    }
    this.fade = null;
    if (!this.leavingPage) return;
    for (const a of this.pageParts(this.leavingPage).flatMap((el) => el.getAnimations?.() ?? [])) a.cancel();
    this.leavingPage = null;
    this.requestUpdate();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    // while its own save is on the way, the store's optimistic name and its roll back are not renames made elsewhere
    if (this.renaming && !this.newAlbumBusy) this.followAlbum(this.renaming);
    this.size = this.sizeController.value;
    const touched = changed as Map<PropertyKey, unknown>;
    if (touched.has("hostW")) this.selbarCompact = false;
    this.selected = stillHere(this.selected, this.store.value.state.fates, (id) => this.store.value.image(id), this.scope.view === "trash");
    if (touched.has("selected")) {
      const shown = new Map(this.images().map((i) => [i.id, i]));
      this.entries = keepEntries(this.entries, this.selected, (id) => this.store.value.image(id) ?? shown.get(id));
    }
    if (changed.has("route")) {
      const parsed = this.parsed;
      if (parsed.kind !== "list" && !this.layerOpen) this.savedScroll = findScroller(this)?.scrollTop ?? 0; // before the render hides the list
      // the restored editor has taken its draft by the time it is left again, whichever way it was left
      if (parsed.kind !== "studio") this.studioDraft = null;
      if (parsed.kind === "list" && scopeId(parsed.scope) !== scopeId(this.lastScope)) {
        if (this.hasUpdated && this.shownScope && !this.layerOpen) this.beginSwitch(scopeId(parsed.scope));
        this.lastScope = parsed.scope;
        this.selected = new Set();
        this.near = [];
        const filling = !!this.fillAlbum && parsed.scope.view === "all" && !parsed.scope.album && !parsed.scope.source;
        if (!filling) this.fillAlbum = null;
        this.selecting = filling;
        this.search = "";
        this.q = "";
        this.format = "all";
        this.searchOpen = false;
      }
    }
  }

  /** A bookmark or the browser's history can name an album that is gone: its address becomes the library's. */
  private leaveUnknownAlbum(): boolean {
    const store = this.store.value;
    const parsed = this.parsed;
    if (parsed.kind !== "list" || !parsed.scope.album || store.state.status !== "ready" || store.album(parsed.scope.album) || !this.activity.interactive) return false;
    this.navigate(scopeHref(this.basePath, ALL_SCOPE), "replace");
    return true;
  }

  protected override updated(): void {
    this.underUrl = globalThis.location?.pathname.startsWith(`${this.basePath}/`) ?? false;
    if (this.leaveUnknownAlbum()) return;
    if (this.parsed.kind === "list") {
      this.shownScope = scopeId(this.parsed.scope);
      if (this.fade && !this.fade.entered) this.enterPage();
      else if (this.fade && !this.fade.started && this.scopeReady()) this.startFade();
    }
    this.ensureData();
    this.loadParts();
    const bar = this.renderRoot.querySelector<HTMLElement>(".selbar:not(.fill)");
    if (bar && !this.narrow && !this.selbarCompact && bar.scrollWidth > bar.clientWidth) this.selbarCompact = true;
    const layer = this.parsed.kind !== "list";
    const shown = this.parsed.kind === "list" ? "" : this.parsed.id;
    if (shown) this.viewerFocus.note(shown, this.images());
    if (layer !== this.layerOpen) {
      const scroller = findScroller(this);
      if (layer) {
        scroller?.scrollTo({ top: 0 });
      } else {
        const top = this.savedScroll;
        requestAnimationFrame(() => {
          scroller?.scrollTo({ top });
          // a frame later: the grid was hidden and lays its rows out anew, which would take the focused tile with it
          requestAnimationFrame(() => this.activity.interactive && this.viewerFocus.restore(this.grid, this.images()));
        });
      }
      this.layerOpen = layer;
    }
    this.hideChrome(this.size === "narrow" && (layer || this.selected.size > 0 || this.selecting));
    this.syncToolbar();
    this.syncSelectionBar();
    const studio = this.parsed.kind === "studio";
    if (studio !== this.studioFocus) {
      this.studioFocus = studio;
      emit(this, FOCUS_EVENT, studio);
    }
  }

  /** The editor is a focused mode: the shell hides its toolbar and navigation while it is open. */
  private studioFocus = false;

  /** Leaving the library with the editor open (its frame link) still gives the shell its chrome back. */
  private releaseFocus(): void {
    if (!this.studioFocus) return;
    this.studioFocus = false;
    let n: Node | null = this;
    while (n && (n as Element).localName !== "artframe-studio-panel") n = n.parentNode ?? (n as unknown as ShadowRoot).host ?? null;
    n?.dispatchEvent(new CustomEvent(FOCUS_EVENT, { detail: false }));
  }

  private loaded = new Set<string>();

  /** The send dialog, the import dialog and the studio load on first use to keep the first paint small. */
  private loadParts(): void {
    const want: [string, boolean, () => Promise<unknown>][] = [
      ["studio", this.parsed.kind === "studio", () => import("../../editor/af-studio")],
      ["send", !!this.sendFor, () => import("./lib-send")],
      ["import", this.importOpen, () => import("./lib-import")],
    ];
    for (const [id, needed, load] of want) {
      if (!needed || this.loaded.has(id)) continue;
      this.loaded.add(id);
      void load().then(
        () => this.requestUpdate(),
        () => this.partFailed(id),
      );
    }
  }

  /**
   * A chunk that did not arrive: a tab open across an update asks for files the update removed, or the
   * connection dropped. The part closes again so the next click loads it anew, and the toast offers the
   * reload that fetches the current version.
   */
  private partFailed(id: string): void {
    this.loaded.delete(id);
    if (id === "import") this.importOpen = false;
    else if (id === "send") this.sendFor = null;
    else if (this.parsed.kind === "studio") this.navigate(this.keepWay(imageHref(this.basePath, this.parsed.id)), "leave");
    this.store.value.toast(t("lib.partFailed"), { tone: "red", action: { label: t("lib.partFailed.reload"), run: () => location.reload() } });
  }

  /** Narrow: the shell toolbar carries the title and the actions (views/mobile/chrome.ts); wide: none. */
  private toolbarSpec(): ToolbarSpec | null {
    const kind = this.parsed.kind;
    if (kind !== "list" && kind !== "viewer") return null;
    // an album names itself on the upload button (wide: the shell's icon, narrow: the action below); the open
    // picture keeps what the page behind it says, as its files go to the same place
    const into = this.scope.album && this.admin ? uploadLabel(this.scopeName()) : undefined;
    if (!this.narrow) return into ? { actions: [], uploadLabel: into } : null;
    if (kind !== "list") return null;
    const fill = this.fillName();
    if (fill !== null) {
      // the narrow toolbar fits about 18 characters next to its actions, so the album name comes first
      return { title: t("lib.fill.short", { name: fill }), actions: [{ id: "cancel", label: t("action.cancel"), text: true, onSelect: () => this.cancelFill() }] };
    }
    if (this.selecting || this.selected.size > 0) {
      const n = this.selected.size;
      return {
        title: n ? t("lib.selected", { n }) : t("lib.selectHint"),
        actions: [{ id: "done", label: t("lib.done"), text: true, onSelect: () => this.clearSelection() }],
      };
    }
    const empty = this.listEmpty();
    return {
      actions: [
        ...(empty
          ? []
          : [
              { id: "search", icon: "search", label: t("lib.search"), pressed: this.searchOpen, onSelect: () => this.toggleSearch() },
              ...(this.canSelect && !this.cramped ? [{ id: "select", icon: "select", label: t("lib.select"), onSelect: () => (this.selecting = true) }] : []),
            ]),
        ...(this.scope.view === "trash" || !this.admin ? [] : [{ id: "upload", icon: "upload", label: into ?? t("action.upload"), onSelect: () => (this.addOpen = true) }]),
      ],
    };
  }

  private syncToolbar(): void {
    const spec = this.toolbarSpec();
    const signature = toolbarSignature(spec);
    if (signature === this.toolbarSent) return;
    this.toolbarSent = signature;
    emit(this, TOOLBAR_EVENT, spec);
  }

  private toggleSearch(): void {
    this.searchOpen = !this.searchOpen;
    if (this.searchOpen) void this.updateComplete.then(() => this.searchField?.focus());
    else this.onSearch("");
  }

  private get selectionBarShown(): boolean {
    if (this.parsed.kind !== "list") return false;
    if (this.fillName() !== null) return true;
    return this.narrow ? this.selecting || this.selected.size > 0 : this.selected.size > 0;
  }

  /**
   * While the selection bar shows, the dock rises above it (the shell lifts `af-dock` by
   * --af-selbar-lift) and the wide bar centres over the grid column, not the whole panel.
   */
  private syncSelectionBar(): void {
    const shown = this.selectionBarShown;
    this.setLift(shown ? (this.narrow ? "calc(var(--af-bottom-nav-h) + var(--af-safe-bottom) + 1px)" : `${SIZE.selbarH + 8}px`) : "");
    const main = shown && !this.narrow ? this.renderRoot.querySelector<HTMLElement>(".main:not([inert])") : null;
    if (main) {
      const r = main.getBoundingClientRect();
      this.style.setProperty("--selbar-x", `${Math.round(r.left + r.width / 2)}px`);
    }
  }

  private setLift(lift: string): void {
    if (lift === this.lift) return;
    this.lift = lift;
    const panel = this.panel();
    if (lift) panel?.style.setProperty("--af-selbar-lift", lift);
    else panel?.style.removeProperty("--af-selbar-lift");
  }

  private hideChrome(hide: boolean): void {
    if (hide === this.chromeHidden) return;
    this.chromeHidden = hide;
    emit(this, CHROME_EVENT, hide);
  }

  /* ---------------------------------------------------------------- derived */

  private get parsed(): LibraryRoute {
    return parseLibraryRoute(this.route?.params ?? []);
  }

  private get scope(): Scope {
    return this.lastScope;
  }

  private get admin(): boolean {
    return this.store.value.state.isAdmin;
  }

  /** Selection exists for its actions: a non-admin in the trash has none. */
  private get canSelect(): boolean {
    return selectionActions(this.scope.view === "trash", this.admin).length > 0;
  }

  private get narrow(): boolean {
    return this.size === "narrow";
  }

  private get cramped(): boolean {
    return this.narrow && this.hostW < TOOLBAR_ROOMY;
  }

  private get railVisible(): boolean {
    return !this.narrow && this.hostW >= RAIL_MIN_WIDTH;
  }

  /**
   * The panel element (artframe-studio-panel): it carries hass and the --af-selbar-lift its dock and
   * toasts read. The view sits in the router outlet's shadow root, so the nearest host is the outlet.
   */
  private panel(): HTMLElement | null {
    // Looked up by its tag, not imported: a static import of app-shell would close an import cycle.
    const Panel = customElements.get("artframe-studio-panel");
    if (!Panel) return null;
    let root = this.getRootNode();
    while (root instanceof ShadowRoot) {
      const host = root.host as HTMLElement;
      if (Object.prototype.isPrototypeOf.call(Panel.prototype, host)) return host;
      root = host.getRootNode();
    }
    return null;
  }

  private hass(): HassLike | undefined {
    return (this.panel() as unknown as { hass?: HassLike } | null)?.hass;
  }

  private get query() {
    return scopeQuery(this.scope, this.q);
  }

  /** The loaded pages of the current list, filtered by source and sorted. */
  private images(): ImageEntry[] {
    const store = this.store.value;
    const cache = store.library(this.query);
    let list = cache?.images ?? [];
    if (this.scope.source) list = list.filter((i) => i.source === this.scope.source);
    if (this.format !== "all") list = list.filter((i) => formatOf(trueAspect(i)) === this.format);
    return sortImages(list, this.sortId, store.state.deliveries, this.q);
  }

  /** A source, a format or a sort other than newest works on every page, so the list loads them all. */
  private every(): boolean {
    return needsEveryPage(this.scope.source, this.format, this.sortId);
  }

  /** Nothing to search, sort or select in an empty list: the empty state alone speaks (5.4.2). */
  private listEmpty(items = this.items()): boolean {
    const cache = this.store.value.library(this.query);
    return !!cache && !cache.loading && items.length === 0 && !this.q && !cache.error && !isFilling(cache, this.every());
  }

  /** The jobs with a tile here: a rejected file no second try can fix is named in the notice above the grid, and an open album shows its own uploads and every failure. */
  private jobsHere(): UploadJob[] {
    const album = this.scope.album;
    const live = (j: UploadJob) => j.state !== "done" && j.state !== "cancelled" && !(j.state === "error" && finalRejection(j));
    return this.scope.view === "all" ? this.jobs.filter((j) => live(j) && (!album || j.albumId === album || j.state === "error")) : [];
  }

  private items(): GridItem[] {
    const jobs = this.jobsHere();
    return [...jobs.map((job): GridItem => ({ kind: "job", key: `job:${job.id}`, job })), ...this.images().map((image): GridItem => ({ kind: "image", key: image.id, image }))];
  }

  private ensureData(): void {
    const store = this.store.value;
    if (store.state.status !== "ready") return;
    // Load each page set once: an empty result is a cache hit too (loadLibrary refetches empty sets).
    const first = (q: LibraryQuery): void => {
      if (!store.library(q)) void store.loadLibrary(q);
    };
    first(this.query);
    if (this.admin) first({ view: "trash" });
    first({ view: "all" });
    first({ view: "imports" });
    fillNext(store, this.query, this.every());
    if (this.parsed.kind !== "list") this.lookup.ask(store, this.parsed.id);
  }

  private navigate(href: string, mode?: NavMode): void {
    this.dispatchEvent(new NavigateEvent(href, mode));
  }

  /** The way back of the open picture: to the page it was opened from, else to the list in `scope`. */
  private wayBack(scope = this.scope): WayBack {
    return wayBack(this.store.value, this.basePath, this.route, { href: scopeHref(this.basePath, scope), name: "", label: "" });
  }

  /** The open picture is gone from here: back to where it was opened, unless the user is on another page already. */
  private leaveViewer(mode: NavMode, scope = this.scope): void {
    if (this.parsed.kind === "viewer" && this.activity.interactive) this.navigate(this.wayBack(scope).href, mode);
  }

  /** `href` of a picture's viewer or editor; opened from a picture or an editor it keeps their way back. */
  private keepWay(href: string): string {
    return withFrom(href, this.parsed.kind === "list" ? null : fromOf(this.route));
  }

  /* ---------------------------------------------------------------- input */

  private onSearch(value: string): void {
    this.search = value;
    window.clearTimeout(this.searchTimer);
    this.searchTimer = window.setTimeout(() => (this.q = value.trim()), SEARCH_DELAY_MS);
  }

  private typing(e: Event): boolean {
    return e.composedPath().some((n) => n instanceof HTMLElement && (n.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(n.tagName)));
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.activity.interactive || this.parsed.kind !== "list" || this.typing(e) || sheetHoldsKey(e)) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      this.selectAll();
    } else if (e.key === "Escape" && (this.selected.size > 0 || this.selecting)) {
      if (this.fillAlbum) this.cancelFill();
      else this.clearSelection();
    }
  };

  private onShortcut = (e: CustomEvent<string>): void => {
    if (e.detail === "/" || e.detail === "f") {
      if (this.narrow && !this.searchOpen) this.toggleSearch();
      else this.searchField?.focus();
    } else if (e.detail === "e") {
      const parsed = this.parsed;
      if (parsed.kind === "viewer") this.navigate(this.keepWay(studioHref(this.basePath, parsed.id)));
      else if (this.selected.size === 1) this.navigate(this.keepWay(studioHref(this.basePath, [...this.selected][0]!)));
    }
  };

  /** The shell's toolbar upload (icon and U) on this view: files go through the library queue with tile progress. */
  private onUpload = (): void => this.pickFiles();

  private onPaste = (e: ClipboardEvent): void => {
    if (!this.admin || !this.activity.interactive || this.typing(e) || this.parsed.kind !== "list") return;
    // every pasted file joins the queue: a refused one (a PDF, say) is named in the notice, never dropped unseen
    const files = [...(e.clipboardData?.files ?? [])];
    if (files.length) {
      e.preventDefault();
      this.addFiles(files);
    }
  };

  /* ---------------------------------------------------------------- uploads and import */

  /** Files go into `album`, else into the open album, else into the library. */
  private addFiles(files: File[], album: string | null = this.scope.album): void {
    if (!this.admin || !files.length) return; // adding pictures is admin only
    this.beginRun();
    // the tiles with progress and result sit in the library: the trash and "Von Rahmen" hold no uploads
    if (this.scope.view !== "all") this.goScope("all");
    this.tally.add(this.queue.addFiles(files, album));
    this.addOpen = false;
  }

  private beginRun(): void {
    if (!this.tally.open()) return; // a new run takes the last one's notice and named rejections away
    this.rejected = this.diskFullRun = false;
    for (const j of this.jobs) if (j.state === "error" && finalRejection(j)) this.queue.remove(j.id);
  }

  private settled(job: UploadJob): void {
    const store = this.store.value;
    scaledToast(store, job);
    this.tally.note(job);
    this.near = nearPairs([job], this.near);
    this.grid?.handOn(job);
    if (job.state === "done") {
      this.queue.remove(job.id);
      if (job.image) this.arrived.push(job.image);
      // An upload sent on without its vanished album lands outside the album on screen: say where it went.
      if (job.albumId === null && this.scope.album) store.toast(t("lib.upload.toLibrary", { title: job.image?.title ?? job.title }), { tone: "green" });
    } else if (job.state === "duplicate") {
      this.queue.remove(job.id);
      store.toast(knownNotice(job, store.album(job.albumId ?? "")?.name), { tone: "blue", action: guideAction("help.library.duplicates") });
      if (job.image) this.flash(job.image.id);
    }
    if (job.problem?.code === "disk_full") this.diskFullRun = true;
    const run = this.queue.takeRun();
    if (!run) return;
    if (run.failed) this.rejected = true; // named in the notice above the grid, not in a toast
    runToasts(store, run, this.arrived, {
      albumName: (id) => store.album(id)?.name,
      hidden: (i) => hiddenByFilter(i, this.q, this.format, store.state.albums, store.state.frames),
      clearFilter: () => this.clearFilter(),
    });
    this.arrived = [];
  }

  private clearFilter(): void {
    this.onSearch("");
    this.format = "all";
  }

  private flash(id: string): void {
    this.highlight = id;
    window.setTimeout(() => this.highlight === id && (this.highlight = ""), 2400);
  }

  private onJob(action: JobAction, id: number): void {
    if (action === "retry") this.queue.retry(id);
    else if (action === "library") this.queue.toLibrary(id);
    else if (action === "cancel") this.queue.cancel(id);
    else this.queue.remove(id);
  }

  private onImport(items: ImportPick[], albumId: string | null): void {
    this.importOpen = false;
    this.beginRun();
    this.tally.add(items.map((item) => this.queue.addImport(item.title, item.thumb, albumId, () => this.store.value.actions.importMedia(item.id, albumId))));
  }

  /* ---------------------------------------------------------------- selection and actions */

  private clearSelection(): void {
    this.selected = new Set();
    this.selecting = false;
    this.fillAlbum = null;
  }

  /** The album being filled from the library, or null outside that picker mode. */
  private fillName(): string | null {
    if (!this.fillAlbum) return null;
    return this.store.value.state.albums.find((a) => a.id === this.fillAlbum)?.name ?? null;
  }

  /** Leaves the picker without adding anything and returns to the album it was opened from. */
  private cancelFill(): void {
    const album = this.fillAlbum;
    this.clearSelection();
    if (album) this.navigate(scopeHref(this.basePath, { view: "all", album, source: null }));
  }

  /** Opens selection mode in Alle Bilder with this album as the target of "Zu Album". */
  private fillFromLibrary(albumId: string): void {
    this.fillAlbum = albumId;
    this.navigate(scopeHref(this.basePath, ALL_SCOPE));
  }

  /** "Alle auswählen" selects what is shown, so with a format filter it selects that format. */
  private selectAll(): void {
    this.choose(new Set(this.images().map((i) => i.id)));
  }

  /** Every way into a selection (keys, the grid's clicks) ends here: without an action to take there is none. */
  private choose(ids: ReadonlySet<string>): void {
    if (this.canSelect) this.selected = ids;
  }

  private ids(): string[] {
    return [...this.selected];
  }

  /** The pictures a direct send is waiting for; their send buttons show it and take no second click. */
  @state() private sending: ReadonlySet<string> = new Set();

  /** The entries of the selected pictures, kept apart from the store: a later search must not take them away. */
  private entries: ReadonlyMap<string, ImageEntry> = new Map();

  private imagesOf(ids: readonly string[]): ImageEntry[] {
    return ids.map((id) => this.store.value.image(id) ?? this.entries.get(id)).filter((i): i is ImageEntry => !!i);
  }

  private openSend(ids: string[], preselect: string[] = [], fit: "cover" | "contain" = "cover"): void {
    if (ids.length) this.sendFor = { images: this.imagesOf(ids), preselect, fit };
  }

  /**
   * The send action of one picture (tile, its menu, the viewer), labelled by `sendAction`: with exactly one sendable
   * frame it sends there at once (Füllen, like the dialog's default) and the dock's ticket shows it; otherwise the send
   * dialog opens. `keep`: it stays there. Several pictures always go through the dialog, it pairs them with frames.
   */
  private async sendPicture(ids: string[], keep = false): Promise<void> {
    const store = this.store.value;
    const frame = ids.length === 1 ? sendAction(store.state.frames).direct : null;
    if (!frame) {
      this.openSend(ids);
      return;
    }
    const name = store.frameName(frame.info.device_id);
    // the answer can take a moment: a second click on the same picture must not queue it again
    const id = ids[0]!;
    if (this.sending.has(id)) return;
    this.sending = new Set([...this.sending, id]);
    try {
      await store.actions.send({ image_ids: ids, targets: [frame.info.device_id], fit: "cover", temporary_seconds: null, ...(keep ? { keep } : {}) });
      // the dock's ticket carries the delivery; only an offline frame gets a word, its job waits
      if (frame.status?.online === false) store.toast(t("lib.send.sentToOffline", { frame: name }));
    } catch (err) {
      const code = (err as { code?: string }).code;
      store.toast(code === "budget_exhausted" ? budgetExhaustedText() : t("lib.send.failed", { reason: errorReason(err) }), { tone: "red" });
    } finally {
      this.sending = new Set([...this.sending].filter((x) => x !== id));
    }
  }

  /** Trashing a protected frame copy asks first (`confirmed`): it is the library's copy and only the trash keeps it. */
  private async trash(ids: string[], confirmed = false): Promise<void> {
    const store = this.store.value;
    const images = this.imagesOf(ids);
    const asked = images.filter(trashable);
    const movable = asked.map((i) => i.id);
    const skipped = images.length - movable.length;
    if (!movable.length) {
      store.toast(t("lib.trash.protected", { n: skipped }), { tone: "yellow", action: guideAction("help.library.protected") });
      return;
    }
    if (!confirmed && images.some(isProtectedCopy)) {
      this.confirm = { kind: "trashCopy", ids: movable };
      return;
    }
    try {
      await this.grid?.animateOut(movable);
      let trashed: string[] = [];
      await this.grid?.glide(async () => {
        trashed = (await store.actions.trashImages(movable)).trashed;
      });
      // only what the backend moved leaves the selection and the viewer; a refused picture stays and is named
      this.selected = new Set([...this.selected].filter((id) => !trashed.includes(id)));
      if (trashed.length) this.leaveViewer("leave");
      // "Rückgängig" in the toast: the user may be on any page by now, so it moves nobody and needs no page of the library
      reportTrashed(store, asked, trashed, skipped, (ids) => void store.actions.restoreImages(ids).catch((err) => store.toast(t("lib.trash.failed", { reason: errorReason(err) }), { tone: "red" })));
    } catch (err) {
      store.toast(t("lib.trash.failed", { reason: errorReason(err) }), { tone: "red" });
    }
  }

  private async restore(ids: string[]): Promise<void> {
    const store = this.store.value;
    try {
      await store.actions.restoreImages(ids);
      this.selected = new Set([...this.selected].filter((id) => !ids.includes(id)));
      this.leaveViewer("back", { view: "trash", album: null, source: null });
      store.toast(t("lib.trash.restored", { n: ids.length }), { tone: "green" });
    } catch (err) {
      store.toast(t("lib.trash.failed", { reason: errorReason(err) }), { tone: "red" });
    }
  }

  private async runConfirm(): Promise<void> {
    const c = this.confirm;
    if (!c) return;
    const store = this.store.value;
    this.busy = true;
    try {
      if (c.kind === "trashCopy") {
        this.confirm = null;
        const jobs = c.alsoFrames ? frameJobs(store, this.imagesOf(c.ids)) : [];
        await this.trash(c.ids, true);
        void deleteBehind(store, jobs);
        return;
      }
      if (c.kind === "purge") {
        await store.actions.purgeImages(c.ids);
        this.selected = new Set();
        this.leaveViewer("leave");
        store.toast(t("lib.trash.purged", { n: c.ids.length }), { tone: "neutral" });
      } else if (c.kind === "empty") {
        await store.actions.purgeImages("all");
        this.clearSelection();
        this.leaveViewer("leave");
        store.toast(t("lib.trash.emptied"), { tone: "neutral" });
      } else {
        await store.actions.deleteAlbum(c.id, false);
        if (this.scope.album === c.id) this.navigate(scopeHref(this.basePath, ALL_SCOPE));
        store.toast(t("lib.album.deleted", { name: c.name }), { tone: "neutral" });
      }
      this.confirm = null;
    } catch (err) {
      store.toast(t("lib.trash.failed", { reason: errorReason(err) }), { tone: "red" });
    } finally {
      this.busy = false;
    }
  }

  private async addToAlbum(albumId: string, ids: readonly string[] = this.pickAlbum ?? []): Promise<void> {
    const store = this.store.value;
    const album = store.state.albums.find((a) => a.id === albumId);
    // the toast counts the pictures that went in: one already in the album is not added again
    const fresh = this.imagesOf(ids).filter((image) => !image.albums.includes(albumId));
    try {
      for (const image of fresh) await store.actions.updateImage(image.id, { albums: [...image.albums, albumId] });
      store.invalidateLibrary({ view: "all", album: albumId });
      this.pickAlbum = null;
      if (this.fillAlbum === albumId) this.navigate(scopeHref(this.basePath, { view: "all", album: albumId, source: null }));
      const name = album?.name ?? "";
      if (fresh.length) store.toast(t("lib.album.added", { n: fresh.length, name }), { tone: "green" });
      else store.toast(t("lib.album.already", { n: ids.length, name }), { tone: "neutral" });
    } catch (err) {
      store.toast(t("lib.trash.failed", { reason: errorReason(err) }), { tone: "red" });
    }
  }

  /** The one way to create an album: the rail row and the "Zu Album" picker both open this dialog. */
  private openNewAlbum(ids: readonly string[]): void {
    this.newAlbum = "";
    this.newAlbumAdd = true;
    this.newAlbumFor = [...ids];
  }

  private async createAlbum(): Promise<boolean | void> {
    const value = this.newAlbum.trim();
    const store = this.store.value;
    if (!value || this.newAlbumBusy || nameTaken(value, store.state.albums)) return;
    const ids = this.newAlbumAdd ? (this.newAlbumFor ?? []) : [];
    this.newAlbumBusy = true;
    try {
      const album = await store.actions.createAlbum(value, ids.length ? ids : undefined);
      store.invalidateLibrary();
      this.newAlbumFor = null;
      if (ids.length) this.clearSelection();
      this.navigate(scopeHref(this.basePath, { view: "all", album: album.id, source: null }));
      store.toast(ids.length ? t("lib.album.createdWith", { n: ids.length, name: album.name }) : t("lib.album.created", { name: album.name }), { tone: "green" });
    } catch (err) {
      store.toast(t("lib.trash.failed", { reason: errorReason(err) }), { tone: "red" });
      return false;
    } finally {
      this.newAlbumBusy = false;
    }
  }

  private followAlbum(open: AlbumRename): void {
    const next = followRename(open, this.newAlbum, this.store.value.state.albums);
    this.newAlbum = next.typed;
    this.renaming = next.open;
    if (!next.open) this.store.value.toast(t("lib.album.gone", { name: open.from }));
  }

  /** Rename in a dialog at every width, as a wall does: an in-place field in the rail went unnoticed (owner). */
  private openRename(id: string): void {
    this.newAlbum = this.store.value.album(id)?.name ?? "";
    this.renaming = { id, from: this.newAlbum };
  }

  private async renameAlbum(): Promise<boolean | void> {
    const id = this.renaming?.id;
    const value = this.newAlbum.trim();
    const store = this.store.value;
    if (!id || !value || this.newAlbumBusy || nameTaken(value, store.state.albums, id)) return;
    this.newAlbumBusy = true;
    try {
      if (value !== store.album(id)?.name) await store.actions.updateAlbum(id, { name: value });
      this.renaming = null;
    } catch (err) {
      store.toast(t("lib.trash.failed", { reason: errorReason(err) }), { tone: "red" });
      return false;
    } finally {
      this.newAlbumBusy = false;
    }
  }

  /** Where no rail shows, an album's actions sit next to its name in the toolbar (the rail's row menu on wide). */
  private albumActions(): TemplateResult | typeof nothing {
    const album = this.scope.album ? this.store.value.album(this.scope.album) : undefined;
    const items = album && !this.railVisible ? albumMenuItems(this.admin, this.selected.size === 1, this.canZip && album.image_ids.length > 0) : [];
    if (!album || !items.length) return nothing;
    return html`<af-menu class="album-actions" .items=${items} label=${album.name} @af-select=${(e: CustomEvent<{ id: string }>) => this.onAlbumMenu(e.detail.id, album)}>
      <af-icon-button slot="trigger" icon="more" label=${t("lib.rail.albumActions", { name: album.name })}></af-icon-button>
    </af-menu>`;
  }

  private async removeFromAlbum(imageId: string, albumId: string): Promise<void> {
    const image = this.store.value.image(imageId);
    if (!image) return;
    try {
      await this.store.value.actions.updateImage(imageId, { albums: image.albums.filter((a) => a !== albumId) });
      this.store.value.invalidateLibrary({ view: "all", album: albumId });
    } catch (err) {
      this.store.value.toast(t("lib.trash.failed", { reason: errorReason(err) }), { tone: "red" });
    }
  }

  private async rename(id: string, title: string | null): Promise<void> {
    try {
      await this.store.value.actions.updateImage(id, { title });
    } catch (err) {
      this.renderRoot.querySelector("lib-viewer")?.revertTitle(id);
      this.store.value.toast(t("lib.trash.failed", { reason: errorReason(err) }), { tone: "red" });
    }
  }

  private onMenu(id: string, image: ImageEntry): void {
    if (id === "send" || id.startsWith("send:")) void this.sendPicture([image.id], id !== "send");
    else if (id === "edit") this.navigate(this.keepWay(studioHref(this.basePath, image.id)));
    else if (id === "album") this.pickAlbum = [image.id];
    else if (id === "trash") void this.trash([image.id]);
    else void runPictureItem(this.store.value, id, image);
  }

  /** The album ZIP is an admin download; the server sends its signed links with the system info to admins only. */
  private get canZip(): boolean {
    return this.admin && !!this.store.value.state.system?.zip_url;
  }

  private onAlbumMenu(id: string, album: { id: string; name: string }): void {
    if (id === "rename") this.openRename(album.id);
    else if (id === "zip") downloadAlbum(this.store.value, album.id);
    else if (id === "delete") this.confirm = { kind: "album", id: album.id, name: album.name };
    else if (id === "cover" && this.selected.size === 1) void this.setCover(album.id, [...this.selected][0]!);
  }

  private async setCover(albumId: string, imageId: string): Promise<void> {
    const store = this.store.value;
    try {
      await store.actions.updateAlbum(albumId, { cover_image_id: imageId });
      store.toast(t("lib.album.coverSet"), { tone: "green" });
    } catch (err) {
      store.toast(t("lib.trash.failed", { reason: errorReason(err) }), { tone: "red" });
    }
  }

  /** The image the studio last showed, kept so the studio can say it is gone. */
  private studioShown: ImageEntry | null = null;
  /** A discarded edit, kept for the toast's "Rückgängig". */
  private studioDraft: { id: string; draft: Recipe } | null = null;

  /** The picture of the open editor is gone: back to the frame or page it was opened from, else to the list. */
  private leaveGoneStudio(): void {
    const q = parseStudioQuery(this.route?.query);
    const frame = q.return === "frame" && q.for[0] ? `${this.basePath}/frames/${encodeURIComponent(q.for[0])}` : "";
    const origin = returnHref(this.basePath, this.route, frame);
    if (!origin) return this.navigate(scopeHref(this.basePath, this.scope));
    this.releaseFocus();
    this.navigate(origin, "leave");
  }

  /** Leave the editor along its `return` path. Sending with `return=back` keeps it open. */
  private closeStudio(id: string, reason: StudioCloseReason): void {
    const q = parseStudioQuery(this.route?.query);
    if (reason === "sent" && q.return === "back") return;
    if (reason === "library") {
      this.navigate(scopeHref(this.basePath, this.scope));
      return;
    }
    if (q.return === "frame" && q.for[0]) {
      this.releaseFocus();
      this.navigate(returnHref(this.basePath, this.route, `${this.basePath}/frames/${encodeURIComponent(q.for[0])}`), "leave");
      return;
    }
    this.navigate(this.keepWay(imageHref(this.basePath, id)), "leave");
    // Back to the send dialog with the frames it was opened for.
    if (q.return === "send" && reason === "done")
      this.openSend(
        [id],
        q.for.filter((x) => x !== "portrait" && x !== "landscape"),
      );
  }

  /** The address of the open studio with its query. */
  private studioUrl(id: string): string {
    return `${imageHref(this.basePath, id)}/studio${this.route?.query && Object.keys(this.route.query).length ? `?${new URLSearchParams(this.route.query)}` : ""}`;
  }

  /* ---------------------------------------------------------------- route guard */

  /** The panel lived under its own URL at the last render (Home Assistant; never the standalone harness). */
  private underUrl = false;
  private leaving: Promise<boolean> | null = null;

  /** The studio is open with unsaved changes and `path` (no query) leaves it. */
  private guards(path: string): boolean {
    const route = this.parsed;
    return route.kind === "studio" && !!this.studio?.isDirty() && path !== `${imageHref(this.basePath, route.id)}/studio`;
  }

  /** The leave question of the studio; one at a time. Resolves true when the edit was saved or discarded. */
  private askLeave(): Promise<boolean> {
    this.leaving ??= (this.studio?.requestLeave() ?? Promise.resolve(true)).finally(() => (this.leaving = null));
    return this.leaving;
  }

  /**
   * Asked by the shell before an in-panel navigation: null lets it go, otherwise the navigation waits
   * for the leave question and goes on only when it resolves true.
   */
  leaveGuard(href: string): Promise<boolean> | null {
    return this.guards(href.split(/[?#]/)[0]!) ? this.askLeave() : null;
  }

  /**
   * Browser back and Home Assistant's sidebar change the address before anyone can ask. With unsaved
   * changes the studio address comes back at once (so Home Assistant routes back before it renders),
   * then the leave question decides; on yes the navigation the user wanted goes on. A new route inside
   * the panel is held by the shell first (holdRoute), so this catches the addresses outside it.
   */
  private onLocation = (): void => {
    const loc = globalThis.location;
    const route = this.parsed;
    if (!loc || !this.underUrl || route.kind !== "studio" || !this.guards(loc.pathname)) return;
    const wanted = loc.pathname + loc.search + loc.hash;
    globalThis.history.pushState(null, "", this.studioUrl(route.id));
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    void this.askLeave().then((ok) => ok && this.navigate(wanted));
  };

  private studioDiscarded(id: string, draft: Recipe): void {
    const href = this.studioUrl(id);
    // held only from the click, so a discard nobody takes back leaves nothing behind for the next editor
    const restore = (): void => {
      this.studioDraft = { id, draft };
      this.navigate(href);
    };
    this.store.value.toast(t("studio.discarded"), { action: { label: t("studio.restore"), run: restore } });
  }

  private goScope(id: string): void {
    const i = id.indexOf(":");
    const kind = i < 0 ? id : id.slice(0, i);
    const value = i < 0 ? "" : id.slice(i + 1);
    let scope: Scope = ALL_SCOPE;
    if (kind === "album") scope = { view: "all", album: value, source: null };
    else if (kind === "source") scope = { view: "all", album: null, source: value as Source };
    else if (kind === "trash" || kind === "imports") scope = { view: kind, album: null, source: null };
    else if (kind === "frame") scope = { view: "imports", album: null, source: null, frame: value };
    this.navigate(scopeHref(this.basePath, scope));
  }

  /* ---------------------------------------------------------------- render: pieces */

  private railNode(): TemplateResult {
    const store = this.store.value;
    return html`<lib-rail
      .current=${scopeId(this.scope)}
      .albums=${store.state.albums}
      .total=${store.library({ view: "all" })?.total ?? null}
      .trashCount=${this.admin ? (store.library({ view: "trash" })?.total ?? null) : null}
      .admin=${this.admin}
      .frames=${frameRows(store.state.frames, store.state.frameSync)}
      .importsCount=${store.library({ view: "imports" })?.total ?? null}
      .importsBusy=${importsBusy(store.state.frames, store.state.frameSync)}
      .selectedOne=${this.selected.size === 1 ? [...this.selected][0]! : null}
      .canZip=${this.canZip}
      .uploading=${this.uploadingAlbums()}
      @lib-go=${(e: CustomEvent<string>) => this.goScope(e.detail)}
      @lib-album-new=${() => this.openNewAlbum([...this.selected])}
      @lib-album-menu=${(e: CustomEvent<{ id: string; album: { id: string; name: string } }>) => this.onAlbumMenu(e.detail.id, e.detail.album)}
      @lib-drop=${(e: CustomEvent<{ album: string; ids: string[] }>) => {
        // straight in: the "Zu Album" picker must not flash open while the picture lands on its row
        this.pickAlbum = null;
        void this.addToAlbum(e.detail.album.replace(/^album:/, ""), e.detail.ids);
      }}
    ></lib-rail>`;
  }

  /** The album row of the rail under pictures dragged from the grid (the shared drag engine asks on every move). */
  private albumDropAt = (x: number, y: number, ids: readonly string[]) => this.rail?.dropAt(x, y, ids) ?? null;
  /** The rail scrolls while a dragged picture nears its edge. */
  private railScrollers = (): (HTMLElement | undefined)[] => [this.rail];

  private scopeMenu(): TemplateResult {
    const store = this.store.value;
    const items: MenuItem[] = [
      { id: "all", label: t("lib.rail.all"), checked: scopeId(this.scope) === "all" },
      ...store.state.albums.map((a) => ({ id: `album:${a.id}`, label: a.name, checked: scopeId(this.scope) === `album:${a.id}` })),
      // without the rail (phone, tablet) this is where a new album starts, as the rail row does on wide
      ...(this.admin ? [{ id: "new-album", label: t("lib.rail.newAlbum"), icon: "plus" }] : []),
      { id: "source:upload", label: t("lib.rail.uploaded"), checked: scopeId(this.scope) === "source:upload" },
      { id: "source:media_source", label: t("lib.rail.mediaSources"), checked: scopeId(this.scope) === "source:media_source" },
      { id: "imports", label: t("lib.rail.imports"), checked: scopeId(this.scope) === "imports" },
      ...frameRows(store.state.frames, store.state.frameSync).map((f) => ({ id: f.id, label: f.label, checked: scopeId(this.scope) === f.id })),
      ...(this.admin ? [{ id: "trash", label: t("lib.rail.trash"), checked: scopeId(this.scope) === "trash" }] : []),
    ];
    return html`<af-menu
      class="scope"
      .items=${items}
      label=${t("lib.rail.title")}
      @af-select=${(e: CustomEvent<{ id: string }>) => (e.detail.id === "new-album" ? this.openNewAlbum([...this.selected]) : this.goScope(e.detail.id))}
    >
      <af-button slot="trigger" variant="quiet" trailing-icon="chevron-down">${this.scopeName()}</af-button>
    </af-menu>`;
  }

  private scopeName(): string {
    return scopeName(this.scope, this.store.value);
  }

  /** Images in the open scope: an album knows its count before its page loads (an empty album says "0 Bilder" at once). */
  private scopeCount(total: number, loaded: number): number {
    if (this.scope.source) return loaded;
    // a search counts its hits, also inside an album
    if (this.scope.album && !this.q) return this.store.value.album(this.scope.album)?.image_ids.length ?? total;
    return total;
  }

  private searchNode(): TemplateResult {
    return html`<af-field
      class="search"
      variant="search"
      label=${t("lib.search")}
      placeholder=${t("lib.search")}
      value=${this.search}
      @af-input=${(e: CustomEvent<string>) => this.onSearch(e.detail)}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key !== "Escape") return;
        this.onSearch("");
        if (this.narrow) this.searchOpen = false;
      }}
    ></af-field>`;
  }

  /** How many loaded pictures of the open scope have this format (the count beside a menu row). */
  private formatCount(f: Format | "all"): number {
    const list = this.formatBase();
    return f === "all" ? list.length : list.filter((i) => formatOf(trueAspect(i)) === f).length;
  }

  /** The loaded pictures of the open scope before the format filter. */
  private formatBase(): ImageEntry[] {
    const cache = this.store.value.library(this.query);
    const list = cache?.images ?? [];
    return this.scope.source ? list.filter((i) => i.source === this.scope.source) : list;
  }

  private formatItems(): MenuItem[] {
    const row = (f: Format | "all"): MenuItem => ({
      id: `format:${f}`,
      label: `${t(`lib.format.${f}`)} (${this.formatCount(f)})`,
      checked: this.format === f,
      icon: f === "portrait" || f === "landscape" ? f : undefined,
    });
    return [row("all"), ...FORMATS.map(row)];
  }

  private sortItems(): MenuItem[] {
    const sorts: SortId[] = this.q ? ["relevance", ...SORTS] : SORTS;
    return sorts.map((id) => ({ id: `sort:${id}`, label: t(`lib.sort.${id}`), checked: this.sortId === id }));
  }

  /** The sort in effect: best matches only exist while a search runs. */
  private get sortId(): SortId {
    const sort = this.sort ?? (this.q ? "relevance" : "newest");
    return sort === "relevance" && !this.q ? "newest" : sort;
  }

  private onPick(id: string): void {
    if (id.startsWith("format:")) this.format = id.slice(7) as Format | "all";
    else if (id.startsWith("sort:")) this.sort = id.slice(5) as SortId;
    else if (id === "select") this.selecting = true;
  }

  private formatMenu(): TemplateResult {
    return html`<af-menu .items=${this.formatItems()} label=${t("lib.format.heading")} @af-select=${(e: CustomEvent<{ id: string }>) => this.onPick(e.detail.id)}>
      <af-button slot="trigger" variant="quiet" trailing-icon="chevron-down">${t(`lib.format.${this.format}`)}</af-button>
    </af-menu>`;
  }

  private sortMenu(): TemplateResult {
    // the phone has one filter menu with a Format and a Sortierung part; a chosen format marks its icon with the rule
    const items: MenuItem[] = this.narrow
      ? [
          ...(this.cramped && this.canSelect && !this.selecting && this.selected.size === 0 ? [{ id: "select", label: t("lib.select"), icon: "select" }] : []),
          { id: "h-format", label: t("lib.format.heading"), heading: true },
          ...this.formatItems(),
          { id: "h-sort", label: t("lib.sort.heading"), heading: true },
          ...this.sortItems(),
        ]
      : this.sortItems();
    return html`<af-menu .items=${items} label=${t("lib.sort.label")} @af-select=${(e: CustomEvent<{ id: string }>) => this.onPick(e.detail.id)}>
      ${
        this.narrow
          ? html`<af-icon-button class="filter ${this.format === "all" ? "" : "on"}" slot="trigger" icon="sliders" label=${t("lib.sort.label")}></af-icon-button>`
          : html`<af-button slot="trigger" variant="quiet" trailing-icon="chevron-down">${t(`lib.sort.${this.sortId}`)}</af-button>`
      }
    </af-menu>`;
  }

  private emptyTrashButton(count: number): TemplateResult | typeof nothing {
    if (!this.admin || count === 0) return nothing;
    return html`<af-button size=${this.narrow ? "sm" : "md"} variant="destructive-quiet" icon="trash" @click=${() => (this.confirm = { kind: "empty" })}>${t("lib.trash.empty")}</af-button>`;
  }

  /** Wide: search, sort and select under the header. Narrow: album menu, count and sort in one row (5.4.1). */
  private toolbar(count: number, hidden: boolean, unknown: boolean): TemplateResult | typeof nothing {
    if (this.narrow) {
      return html`<div class="top" role="toolbar" aria-label=${t("lib.toolbar")}>
        <div class="row ${hidden ? "text-end" : ""}">
          <div class="lead">
            <div class="who">${this.scopeMenu()}${this.albumActions()}</div>
            <span class="count" role="status">${unknown ? "" : factCount(this.format, count)}</span>
          </div>
          ${hidden ? nothing : this.sortMenu()}
        </div>
        ${this.searchOpen ? this.searchNode() : nothing}
        ${this.scope.view === "trash" ? html`<div class="note"><span>${trashNote(this.store.value.library({ view: "trash" })?.images ?? [])}</span>${this.emptyTrashButton(count)}</div>` : nothing}
        ${this.scope.view === "imports" && !hidden && this.syncLine() ? html`<div class="note sync"><span role="status">${syncText(this.syncLine()!)}</span>${this.syncAction()}</div>` : nothing}
      </div>`;
    }
    if (hidden) return this.railVisible ? nothing : html`<div class="bar">${this.scopeMenu()}${this.albumActions()}</div>`;
    const selecting = this.selecting || this.selected.size > 0;
    return html`<div class="bar" role="toolbar" aria-label=${t("lib.toolbar")}>
      ${this.railVisible ? nothing : html`${this.scopeMenu()}${this.albumActions()}`}${this.searchNode()}<span class="grow"></span>${selecting ? nothing : html`${this.formatMenu()}${this.sortMenu()}`}
      ${selecting ? html`<af-button variant="quiet" data-action="select-all" @click=${() => this.selectAll()}>${t("lib.selectAll")}</af-button>` : nothing}
      ${
        this.fillAlbum || !this.canSelect
          ? nothing
          : html`<af-button variant="quiet" @click=${() => (selecting ? this.clearSelection() : (this.selecting = true))}>${selecting ? t("lib.done") : t("lib.select")}</af-button>`
      }
    </div>`;
  }

  /** Free disk space the panel knows, or null (admins only get the system block). */
  private diskFree(): number | null {
    return this.store.value.state.system?.storage?.free ?? null;
  }

  /** An upload failed for lack of space, or the disk is nearly full. */
  private diskLow(): boolean {
    const free = this.diskFree();
    return this.diskFullRun || (free !== null && free < DISK_LOW_BYTES);
  }

  /** The page when the library is empty, one line above the grid when it has pictures. */
  private diskState(count: number): TemplateResult {
    const free = this.diskFree();
    const headline = t("lib.diskFull");
    const action = html`<af-button variant="primary" icon="trash" @click=${() => this.goScope("trash")}>${t("lib.diskFullAction")}</af-button>`;
    const help = html`<af-help slot="help" text topic="help.repair.storageLow"></af-help>`;
    if (count > 0) return this.sentence(headline, action, help);
    // a failed upload without a free space figure still says what to do, without a number
    return html`<af-empty class="state" headline=${headline} text=${free === null ? t("lib.err.diskFull") : t("lib.diskFullText", { free: freeWords(free) })}>${action}${help}</af-empty>`;
  }

  /** One section tier sentence with its small action: in one row, on a phone the action under the sentence. */
  private sentence(headline: string, action: TemplateResult, help: TemplateResult): TemplateResult {
    // the guide link goes into af-empty's help slot at every width, so it follows the sentence
    return this.narrow
      ? html`<div class="line stack"><af-empty tier="section" headline=${headline}>${help}</af-empty>${action}</div>`
      : html`<af-empty class="line" tier="section" headline=${headline}>${action}${help}</af-empty>`;
  }

  /** Every album is empty although the library has pictures. */
  private albumsEmptyLine(): TemplateResult | typeof nothing {
    const store = this.store.value;
    const albums = store.state.albums;
    if (this.scope.view !== "all" || this.scope.album || this.scope.source || this.q || this.format !== "all" || this.fillAlbum) return nothing;
    if (!albums.length || this.images().length === 0 || albums.some((a) => a.image_ids.length > 0)) return nothing;
    const first = albums[0]!;
    return this.sentence(
      t("lib.albums.allEmpty", { n: albums.length }),
      html`<af-button size="sm" @click=${() => this.fillFromLibrary(first.id)}>${t("lib.albums.allEmptyAction")}</af-button>`,
      html`<af-help slot="help" text topic="help.library.albums"></af-help>`,
    );
  }

  private emptyState(count: number, loading: boolean, error: string | null): TemplateResult | typeof nothing {
    if (error && count === 0) {
      return html`<div class="state">
        <af-inline-error
          headline=${t("lib.error")}
          message=${t("lib.errorText")}
          @af-retry=${() => {
            this.store.value.invalidateLibrary(this.query);
            this.requestUpdate();
          }}
        ></af-inline-error
        >${framesRow(this.store.value, this.narrow)}
      </div>`;
    }
    // only the plain library page: a search, filter, album, import list or error speaks for itself
    const plain = this.scope.view === "all" && !this.scope.album && !this.scope.source && !this.q && this.format === "all";
    if (this.diskLow() && plain && !loading) return this.diskState(count);
    if (loading) return nothing;
    if (count > 0) return this.albumsEmptyLine();
    if (this.jobsHere().length) return nothing;
    const s = this.scope;
    if (this.q) {
      return html`<af-empty class="state" headline=${t("lib.empty.search", { q: this.q })} text=${t("lib.empty.searchText")}>
        ${picturesRow(this.store.value, this.narrow)}
        <af-button variant="secondary" icon="close" @click=${() => this.onSearch("")}>${t("lib.searchClear")}</af-button>
        <af-help slot="help" text topic="help.library.search"></af-help>
      </af-empty>`;
    }
    if (this.format !== "all" && this.formatBase().length > 0) return this.filterEmpty();
    if (s.view === "trash") {
      return html`<af-empty class="state" headline=${t("lib.empty.trash")} text=${t("lib.empty.trashText")}>
        <af-button variant="secondary" @click=${() => this.goScope("all")}>${t("lib.empty.toAll")}</af-button>
        <af-help slot="help" text topic="help.library.trash"></af-help>
      </af-empty>`;
    }
    if (s.view === "imports") return this.importsEmpty();
    // An empty list carries the actions that fill it; the header drops its own pair meanwhile (one primary per surface).
    // A source view leads with the action that fills that source: import on Medienquellen, upload elsewhere.
    const media = s.source === "media_source";
    const upload = this.admin ? html`<af-button variant=${media ? "quiet" : "primary"} icon="upload" @click=${() => this.pickFiles()}>${t("lib.empty.allUpload")}</af-button>` : nothing;
    if (s.album) {
      const album = s.album;
      // Files can be dragged onto the page where a pointer drags; a member adds nothing but library pictures
      return html`<af-empty
        class="state"
        headline=${t("lib.empty.albumNamed", { name: this.scopeName() })}
        text=${t("lib.empty.albumNamedText")}
        hint=${this.admin && !this.narrow ? t("lib.empty.albumNamedHint") : ""}
      >
        ${picturesRow(this.store.value, this.narrow)}
        ${this.admin ? html`<af-button variant="primary" icon="upload" data-action="upload" @click=${() => this.pickFiles()}>${t("lib.addTo.upload")}</af-button>` : nothing}
        <af-button variant=${this.admin ? "secondary" : "primary"} icon="library" data-action="fill" @click=${() => this.fillFromLibrary(album)}>${t("lib.empty.albumFill")}</af-button>
        <af-help slot="help" text topic="help.library.albums"></af-help>
      </af-empty>`;
    }
    // The frames' pictures are on their way: say so instead of "no pictures yet".
    const copying = Object.values(this.store.value.state.frameSync).some((x) => x.state === "waiting" || x.state === "syncing");
    const importAction =
      this.admin && s.source !== "upload"
        ? html`<af-button variant=${media ? "primary" : "quiet"} icon="media" @click=${() => (this.importOpen = true)}>${t("lib.import.action")}</af-button>`
        : nothing;
    const actions = media ? html`${importAction}${upload}` : html`${upload}${importAction}`;
    const formats = this.narrow || !this.admin ? nothing : html`<span slot="after">${t("lib.empty.allFormats")}</span>`;
    // each source says what is missing in it: the library may hold pictures elsewhere (from the frames, say)
    const [headline, text] =
      s.source === "upload"
        ? [t("lib.empty.upload"), t("lib.empty.uploadText")]
        : media
          ? [t("lib.empty.media"), t("lib.empty.mediaText")]
          : copying
            ? [t("lib.empty.allSyncing"), this.admin ? t("lib.empty.allSyncingText") : ""]
            : [t("lib.empty.all"), t("lib.empty.allText")];
    const guide: HelpKey = media ? "help.library.import" : copying ? "help.library.frameSync" : "help.library.upload";
    return html`<af-empty class="state" headline=${headline} text=${text}
      >${framesRow(this.store.value, this.narrow)}${actions}<af-help slot="help" text topic=${guide}></af-help>${formats}</af-empty
    >`;
  }

  /** A format filter (and the album it sits in) leaves nothing although the scope has pictures. */
  private filterEmpty(): TemplateResult {
    const album = this.scope.album ? this.scopeName() : "";
    const format = this.format as Format;
    const reset = html`<af-button variant="secondary" @click=${() => (this.scope.album ? this.goScope("all") : (this.format = "all"))}>${t("lib.empty.filterReset")}</af-button>`;
    // without an album only one filter is set: the two-filter sentence does not apply, the count line says it
    const headline = album ? t("lib.empty.filter") : t(`lib.fact.${format}`, { n: 0 });
    const text = album ? t("lib.empty.filterText", { format: t(`lib.format.${format}`), album }) : "";
    // the active filters stay visible, each one removable; the library's pictures sit under "Alle Bilder", not under the album
    const remove = (name: string, run: () => void): TemplateResult => html`<af-button variant="quiet" trailing-icon="close" @click=${run}>${name}</af-button>`;
    const filters = html`<div class="filters" slot="object">${remove(t(`lib.format.${format}`), () => (this.format = "all"))}${album ? remove(album, () => this.goScope("all")) : nothing}</div>`;
    const pics = picturesRow(this.store.value, this.narrow, "");
    return html`<af-empty class="state" headline=${headline} text=${text}>
      ${filters}${
        pics === nothing
          ? nothing
          : html`<div class="pics-group" slot="object">
              <div class="pics-title">${t("lib.rail.all")}</div>
              ${pics}
            </div>`
      }${reset}
    </af-empty>`;
  }

  /** The sync line of the open frames' scope, or null outside it and before the bootstrap. */
  private syncLine(): SyncLine | null {
    if (this.scope.view !== "imports") return null;
    const state = this.store.value.state;
    return syncLine(this.scope, state.frames, state.frameSync, this.admin);
  }

  /** The admin action of the sync line: retry now, or connect the app account in the settings. */
  private syncAction(): TemplateResult | typeof nothing {
    const action = this.syncLine()?.action;
    if (action === "retry") {
      return html`<af-button
        variant="secondary"
        @click=${() => void this.store.value.actions.retryFrameSync(this.scope.frame ?? undefined).catch((err) => this.store.value.toast(errorReason(err), { tone: "red" }))}
        >${t("lib.sync.retry")}</af-button
      >`;
    }
    if (action === "connect") return html`<af-button variant="secondary" @click=${() => this.navigate(`${this.basePath}/settings`)}>${t("lib.sync.connect")}</af-button>`;
    return nothing;
  }

  /** "Von Rahmen" and one frame's scope without pictures: what the copying is doing right now. */
  private importsEmpty(): TemplateResult {
    const line = this.syncLine();
    const text = line ? syncText(line) : t("lib.empty.importsText");
    const sync = html`<af-help slot="help" text topic="help.library.frameSync"></af-help>`;
    if (this.scope.frame) return html`<af-empty class="state" headline=${t("lib.empty.frame", { frame: this.scopeName() })} text=${text}>${sync}</af-empty>`;
    const state = Object.values(this.store.value.state.frameSync);
    if (state.some((x) => x.state === "failed"))
      return html`<af-empty class="state" headline=${t("lib.empty.importsFailed")} text=${text}
        >${this.syncAction()}<af-help slot="help" text topic="help.library.frameSyncFails"></af-help
      ></af-empty>`;
    if (state.some((x) => x.state === "waiting" || x.state === "syncing")) return html`<af-empty class="state" headline=${t("lib.empty.importsSyncing")} text=${text}>${sync}</af-empty>`;
    return html`<af-empty class="state" headline=${t("lib.empty.imports")} text=${t("lib.empty.importsText")}>
      ${framesRow(this.store.value, this.narrow)}
      <af-button variant="secondary" @click=${() => this.goScope("all")}>${t("lib.empty.toAll")}</af-button>
      ${sync}
    </af-empty>`;
  }

  private addTo(choice: AddChoice): void {
    if (choice === "upload") this.pickFiles();
    else if (choice === "library" && this.scope.album) this.fillFromLibrary(this.scope.album);
    else this.importOpen = true;
  }

  /** What the drop line names: the album of the rail row under the files, else the open album, else the library. */
  private dropLine(): string {
    const name = this.drag.album ? this.store.value.album(this.drag.album)?.name : this.scope.album ? this.scopeName() : undefined;
    return name ? t("lib.drop.album", { name }) : t("lib.drop.release");
  }

  /** The albums that take files right now (the rail row shows the spinner). */
  private uploadingAlbums(): ReadonlySet<string> {
    return new Set(this.jobs.filter((j) => j.albumId && ["queued", "uploading", "processing"].includes(j.state)).map((j) => j.albumId!));
  }

  private pickFiles(): void {
    if (!this.admin) return;
    if (this.narrow) this.addOpen = true;
    else this.fileInput?.click();
  }

  private selectionBar(): TemplateResult | typeof nothing {
    if (!this.selectionBarShown) return nothing;
    const n = this.selected.size;
    const ids = this.ids();
    const fill = this.fillAlbum;
    if (fill && this.fillName() !== null) {
      // Picker mode: one add action, no send and no trash inside an add-to-album flow.
      const add = () => void this.addToAlbum(fill, ids);
      if (this.narrow) {
        // Same rule as wide: the count or the helper next to one primary add action (cancel sits in the toolbar).
        return html`<div class="selbar fill" role="toolbar" aria-label=${t("lib.selection")}>
          <span class="n" aria-live="polite">${n ? t("lib.selected", { n }) : t("lib.fill.hint")}</span>
          <af-button variant="primary" icon="album" data-action="album" ?disabled=${n === 0} @click=${add}>${t("lib.fill.add", { n })}</af-button>
        </div>`;
      }
      return html`<div class="selbar" role="toolbar" aria-label=${t("lib.selection")}>
        <span class="n" aria-live="polite">${n ? t("lib.selected", { n }) : t("lib.fill.hint")}</span>
        <af-button inverse variant="quiet" data-action="cancel" @click=${() => this.cancelFill()}>${t("action.cancel")}</af-button>
        <span class="sep" aria-hidden="true"></span>
        <af-button inverse variant="primary" icon="album" data-action="album" ?disabled=${n === 0} @click=${() => n && add()}>${t("lib.fill.add", { n })}</af-button>
      </div>`;
    }
    const all: Record<SelectionAction, { icon: string; label: string; short?: string; tone?: "send" | "destructive"; run: () => void }> = {
      send: { icon: "send", label: t("action.send"), tone: "send", run: () => this.openSend(ids) },
      album: { icon: "album", label: t("lib.menu.toAlbum"), run: () => (this.pickAlbum = ids) },
      trash: { icon: "trash", label: t("lib.menu.trash"), short: t("lib.rail.trash"), tone: "destructive", run: () => void this.trash(ids) },
      restore: { icon: "restore", label: t("lib.trash.restore"), run: () => void this.restore(ids) },
      purge: { icon: "trash", label: t("lib.trash.purge"), tone: "destructive", run: () => (this.confirm = { kind: "purge", ids }) },
    };
    const actions = selectionActions(this.scope.view === "trash", this.admin).map((id) => ({ id, ...all[id] }));
    if (this.narrow) {
      // Takes the bottom navigation's place; with nothing chosen yet the toolbar title says what to do.
      const items = actions.map((a) => ({ id: a.id, label: a.short ?? a.label, icon: a.icon, tone: a.tone, disabled: n === 0, href: "" }));
      return html`<div class="selbar" role="toolbar" aria-label=${t("lib.selection")}>
        <af-bottom-nav mode="actions" label=${t("lib.selection")} .items=${items} @af-select=${(e: CustomEvent<string>) => all[e.detail as SelectionAction].run()}></af-bottom-nav>
      </div>`;
    }
    // Measured after render (updated): a bar wider than its room drops to the short labels and an X.
    const compact = this.selbarCompact;
    const mix = n ? mixSummary(mixCounts(this.imagesOf(ids).map(trueAspect))) : "";
    return html`<div class="selbar ${compact ? "compact" : ""}" role="toolbar" aria-label=${t("lib.selection")}>
      <span class="n" aria-live="polite">${t("lib.selected", { n })}${mix ? html`<small>${mix}</small>` : nothing}</span>
      ${
        compact
          ? html`<af-button inverse variant="quiet" icon="close" @click=${() => this.clearSelection()}><span class="sr">${t("lib.selectionClear")}</span></af-button>`
          : html`<af-button inverse variant="quiet" @click=${() => this.clearSelection()}>${t("lib.selectionClear")}</af-button>`
      }
      <span class="sep" aria-hidden="true"></span>
      ${actions.map(
        (a) =>
          html`<af-button inverse variant=${a.tone === "send" ? "primary" : a.tone === "destructive" ? "destructive-quiet" : "quiet"} icon=${a.icon} data-action=${a.id} @click=${a.run}
            >${compact ? (a.short ?? a.label) : a.label}</af-button
          >`,
      )}
      <af-help topic="help.library.selection" about=${t("lib.selection")}></af-help>
    </div>`;
  }

  private renderNewAlbum(): TemplateResult {
    const ids = this.newAlbumFor;
    const taken = nameTaken(this.newAlbum, this.store.value.state.albums);
    const ok = this.newAlbum.trim() !== "" && !taken;
    return html`<af-dialog heading=${t("lib.rail.newAlbum")} sub=${t("lib.album.newSub")} ?open=${!!ids} @af-close=${() => (this.newAlbumFor = null)}>
      ${
        ids
          ? html`<div class="new-album">
              <af-field
                autofocus
                label=${t("lib.album.newName")}
                placeholder=${t("lib.album.newPlaceholder")}
                maxlength="60"
                .value=${this.newAlbum}
                ?error=${taken}
                helper=${taken ? t("lib.album.nameTaken") : ""}
                @af-input=${(e: CustomEvent<string>) => (this.newAlbum = e.detail)}
                @keydown=${(e: KeyboardEvent) => e.key === "Enter" && void this.createAlbum()}
              ></af-field>
              ${ids.length ? html`<af-checkbox label=${t("lib.album.newAdd", { n: ids.length })} .checked=${this.newAlbumAdd} @af-change=${(e: CustomEvent<boolean>) => (this.newAlbumAdd = e.detail)}></af-checkbox>` : nothing}
            </div>`
          : nothing
      }
      <af-button slot="footer" variant="quiet" @click=${() => (this.newAlbumFor = null)}>${t("action.cancel")}</af-button>
      <af-button slot="footer" variant="primary" data-action="create-album" ?disabled=${!ok} ?loading=${this.newAlbumBusy} .action=${() => this.createAlbum()}>${t("lib.album.create")}</af-button>
    </af-dialog>`;
  }

  private dialogs(): TemplateResult {
    const store = this.store.value;
    const send = this.sendFor;
    const confirm = this.confirm;
    const pick = this.pickAlbum;
    const imagesOf = (ids: readonly string[]): ImageEntry[] => this.imagesOf(ids);
    const confirmCopy = confirmCopyOf(this.store.value, confirm, imagesOf);
    return html` <lib-send
        ?open=${!!send}
        .images=${send ? send.images.map((i) => store.image(i.id) ?? i) : []}
        .preselect=${send?.preselect ?? []}
        .defaultFit=${send?.fit ?? "cover"}
        @lib-close=${() => (this.sendFor = null)}
        @lib-sent=${() => {
          this.sendFor = null;
          this.clearSelection();
        }}
        @lib-schedule=${() => this.navigate(`${this.basePath}/schedules`)}
      ></lib-send>
      <lib-import
        ?open=${this.importOpen}
        .browse=${this.browse}
        .hass=${this.hass()}
        .albums=${store.state.albums}
        .albumId=${this.scope.album ?? ""}
        @lib-close=${() => (this.importOpen = false)}
        @lib-import=${(e: CustomEvent<{ items: ImportPick[]; albumId: string | null }>) => this.onImport(e.detail.items, e.detail.albumId)}
      ></lib-import>
      <af-dialog size="sm" ?open=${!!pick} heading=${t("lib.album.pickTitle")} sub=${pick ? t("lib.album.pickSub", { n: pick.length }) : ""} @af-close=${() => (this.pickAlbum = null)}>
        <div class="picker" role="list">
          ${store.state.albums.map((a) => html`<af-list-item role="listitem" density="compact" data-album=${a.id} @af-activate=${() => void this.addToAlbum(a.id)}><af-icon slot="leading" name="album"></af-icon>${a.name}<span slot="trailing" class="c">${formatNumber(a.image_ids.length)}</span></af-list-item>`)}
        </div>
        ${
          this.admin
            ? html`<af-list-item
                class="new"
                density="compact"
                @af-activate=${() => {
                  this.pickAlbum = null;
                  this.openNewAlbum(pick ?? []);
                }}
                ><af-icon slot="leading" name="plus"></af-icon>${t("lib.rail.newAlbum")}</af-list-item
              >`
            : nothing
        }
        <af-button slot="footer" variant="quiet" @click=${() => (this.pickAlbum = null)}>${t("action.close")}</af-button>
      </af-dialog>
      ${this.renderNewAlbum()}
      ${renderRenameAlbum({
        open: this.renaming,
        typed: this.newAlbum,
        albums: store.state.albums,
        busy: this.newAlbumBusy,
        type: (value) => (this.newAlbum = value),
        close: () => (this.renaming = null),
        save: () => this.renameAlbum(),
      })}
      <af-confirm
        ?open=${!!confirm}
        heading=${confirmCopy.h}
        text=${confirmCopy.text}
        confirm-label=${confirmCopy.label}
        ?irreversible=${confirm?.kind === "purge" || confirm?.kind === "empty" || (confirm?.kind === "trashCopy" && !!confirm.alsoFrames)}
        ?busy=${this.busy}
        @af-cancel=${() => (this.confirm = null)}
        @af-confirm=${() => void this.runConfirm()}
        >${alsoOnFrames(store, confirm, imagesOf, (next) => (this.confirm = next))}</af-confirm
      >
      <af-sheet ?open=${this.addOpen} heading=${this.scope.album ? t("lib.addTo.sheet", { name: this.scopeName() }) : t("lib.add.title")} @af-close=${() => (this.addOpen = false)}>
        <af-list-item @af-activate=${() => this.fileInput?.click()}><af-icon slot="leading" name="upload"></af-icon>${t("lib.add.photos")}</af-list-item>
        <af-list-item @af-activate=${() => this.cameraInput?.click()}><af-icon slot="leading" name="camera"></af-icon>${t("lib.add.camera")}</af-list-item>
        <af-list-item
          @af-activate=${() => {
            this.addOpen = false;
            this.importOpen = true;
          }}
          ><af-icon slot="leading" name="media"></af-icon>${t("lib.add.media")}</af-list-item
        >
        <p class="add-help"><af-help text topic="help.library.heic" about=${t("lib.add.photos")}></af-help></p>
      </af-sheet>`;
  }

  /* ---------------------------------------------------------------- render */

  private chips(images: ImageEntry[]): Map<string, TileChip> {
    const chips = new Map<string, TileChip>();
    const frames = this.store.value.state.frames;
    if (this.scope.view === "trash") {
      for (const image of images) {
        const n = trashDaysLeft(image.trashed_at, Date.now());
        chips.set(image.id, { text: t("lib.trashDays", { n }), short: t("lib.trashDaysShort", { n }), hint: t("lib.trashDays", { n }) });
      }
      return chips;
    }
    for (const image of images) {
      const chip = frameChip(image, frames, this.scope, this.store.value.state.home);
      if (chip) chips.set(image.id, chip);
    }
    return chips;
  }

  /** The first frame showing each picture, for the mini frame in its chip. */
  private chipFrames(images: ImageEntry[]): Map<string, FrameInfo> {
    const out = new Map<string, FrameInfo>();
    if (this.scope.view === "trash") return out;
    const frames = this.store.value.state.frames;
    for (const image of images) {
      const showing = image.title ? frames.find((f) => f.current_title === image.title) : undefined;
      if (showing) out.set(image.id, showing.info);
    }
    return out;
  }

  /** The page header (wide and medium; narrow shows the title in the shell toolbar). */
  private header(count: number, total: number, empty: boolean, countGone: boolean): TemplateResult | typeof nothing {
    if (this.narrow) return nothing;
    const store = this.store.value;
    const fill = this.fillName();
    const heading = pageTitle(this.scope, !!this.q, fill, this.store.value);
    if (fill !== null) return html`<af-page-header heading=${heading} fact=${t("count.images", { n: count })}></af-page-header>`;
    const head = scopeHeader(this.scope, !!this.q);
    const unknown = countGone && (head.fact === "library" || head.fact === "count" || head.fact === "hits");
    const fact = unknown
      ? ""
      : this.format !== "all" && (head.fact === "library" || head.fact === "count")
        ? factCount(this.format, count)
        : head.fact === "library"
          ? [t("count.images", { n: store.library({ view: "all" })?.total ?? count }), t("lib.albumCount", { n: store.state.albums.length })].join(", ")
          : head.fact === "hits"
            ? t("lib.hits", { n: count, q: this.q })
            : head.fact === "trash"
              ? trashNote(store.library({ view: "trash" })?.images ?? [])
              : head.fact === "imports"
                ? // an empty list carries the sync line (and its action) in its empty state, said once
                  empty
                  ? t("count.images", { n: count })
                  : this.syncLine()
                    ? syncText(this.syncLine()!)
                    : t("lib.empty.importsText")
                : t("count.images", { n: count });
    const trash = this.scope.view === "trash";
    const guide: HelpKey = trash
      ? "help.library.trash"
      : this.scope.view === "imports"
        ? "help.library.frameSync"
        : this.q
          ? "help.library.search"
          : this.scope.album
            ? "help.library.albums"
            : "help.library.upload";
    return html`<af-page-header heading=${heading} fact=${fact}>
      <div class="actions">
        ${empty ? nothing : this.syncAction()}
        ${
          trash
            ? this.emptyTrashButton(count)
            : empty
              ? nothing
              : // Decision 4: uploading lives on the toolbar icon and the dropzone, so the header keeps only the import; an album adds its own button.
                this.scope.album
                ? addButton(this.admin, (c) => this.addTo(c))
                : !this.admin
                  ? nothing
                  : html`<af-button icon="media" @click=${() => (this.importOpen = true)}>${t("lib.import.action")}</af-button>`
        }
      </div>
      <af-help slot="help" topic=${guide} about=${heading}></af-help>
    </af-page-header>`;
  }

  private renderList(): TemplateResult {
    const store = this.store.value;
    const cache = store.library(this.query);
    const items = this.items();
    const images = this.images();
    const total = cache?.total ?? images.length;
    const loading = !cache || cache.loading || isFilling(cache, this.every());
    const trash = this.scope.view === "trash";
    const count = this.format === "all" ? this.scopeCount(total, images.length) : images.length;
    const empty = this.listEmpty(items);
    const selectMode = this.selecting || this.selected.size > 0;
    // A scope change keeps the previous scope's tiles (dimmed after 300 ms) instead of flashing a
    // skeleton; the skeleton only shows for a first load after 300 ms, then for at least 400 ms
    const waiting = loading && items.length === 0;
    const stale = waiting && this.lastItems.length > 0;
    const skeletonOn = this.firstLoad.sync(waiting && !stale);
    if (!waiting && items.length) this.lastItems = items;
    const shown = skeletonOn ? [] : stale ? this.lastItems : items;
    const key = `${scopeId(this.scope)}#${this.pageGen}`;
    const noCount = countUnknown(count, loading, !!cache?.error);
    const head = this.header(count, total, empty, noCount);
    const main = html`<div class="main ${stale ? "stale" : ""}" data-page=${key} aria-busy=${waiting ? "true" : "false"}>
      ${this.narrow ? html`<h1 class="sr-only">${pageTitle(this.scope, !!this.q, this.fillName(), this.store.value)}</h1>` : nothing}
      ${this.drag.over && !this.drag.invalid ? html`<div class="drop-line" role="status">${this.dropLine()}<small>${t("lib.drop.hint")}</small></div>` : nothing} ${this.toolbar(count, empty, noCount)}
      ${rejectedNotice(this.jobs, this.rejected ? this.tally.counts() : null, this.narrow, () => this.pickFiles())}
      <lib-tidy-notices
        ?offer=${isTidyScope(this.scope) && !this.q && !loading && !empty}
        .near=${this.near}
        @lib-near=${(e: CustomEvent<NearPair[]>) => (this.near = e.detail)}
        @lib-trash=${() => this.goScope("trash")}
      ></lib-tidy-notices>
      ${this.drag.over && this.drag.invalid ? html`<af-notice class="line" tone="danger" text=${t("lib.drop.invalid")} detail=${t("lib.drop.invalidText")}></af-notice>` : nothing}
      ${skeletonOn ? html`<af-progress-line class="state" text=${t("load.library")}></af-progress-line>` : nothing} ${this.emptyState(items.length, loading, cache?.error ?? null)}
      <lib-grid
        .items=${shown}
        .sending=${this.sending}
        ?narrow=${this.narrow}
        .narrowCols=${this.narrowCols}
        .selected=${this.selected}
        ?selecting=${selectMode}
        ?loading=${!!cache?.loading}
        ?has-more=${!!cache && !cache.done && !cache.error}
        .chips=${this.chips(images)}
        .chipFrames=${this.chipFrames(images)}
        .frames=${store.state.frames}
        ?trash=${trash}
        .now=${Date.now()}
        .albumName=${(id: string) => store.album(id)?.name ?? ""}
        .canTrash=${this.admin && !trash}
        .canRestore=${this.admin}
        .highlight=${this.highlight}
        .canDownload=${true}
        .dropAt=${this.admin && this.railVisible && !this.fillAlbum ? this.albumDropAt : undefined}
        .dropScrollers=${this.railScrollers}
        @lib-dragging=${(e: CustomEvent<boolean>) => !e.detail && this.rail?.endDrop()}
        @lib-open=${(e: CustomEvent<string>) => this.navigate(imageHref(this.basePath, e.detail))}
        @lib-select=${(e: CustomEvent<Set<string>>) => this.choose(e.detail)}
        @lib-more=${() => void store.loadLibrary(this.query, true)}
        @lib-send=${(e: CustomEvent<string[]>) => void this.sendPicture(e.detail)}
        @lib-menu=${(e: CustomEvent<{ id: string; image: ImageEntry }>) => this.onMenu(e.detail.id, e.detail.image)}
        @lib-trash=${(e: CustomEvent<string[]>) => void this.trash(e.detail)}
        @lib-restore=${(e: CustomEvent<string[]>) => void this.restore(e.detail)}
        @lib-job=${(e: CustomEvent<{ action: JobAction; id: number }>) => this.onJob(e.detail.action, e.detail.id)}
        @lib-cols=${(e: CustomEvent<3 | 5>) => (this.narrowCols = e.detail)}
      ></lib-grid>
      ${cache?.error && items.length ? retryRow(t("lib.moreError"), () => void store.loadLibrary(this.query, true)) : nothing}
    </div>`;
    this.page = { key, head: head === nothing ? nothing : html`<div class="head" data-page=${key}>${head}</div>`, main };
    // keyed: a switch keeps the leaving page's DOM (its header and its lib-grid) as it was, stacked under the new one
    const pages = this.leavingPage ? [this.leavingPage, this.page] : [this.page];
    return html`<div class="page">
      <div class="heads">
        ${repeat(
          pages,
          (p) => p.key,
          (p) => p.head,
        )}
      </div>
      <div class="cols ${this.railVisible ? "" : "single"}">
        ${this.railVisible ? this.railNode() : nothing}
        <div class="mains ${this.drag.over ? (this.drag.invalid ? "drop invalid" : this.drag.album ? "" : this.scope.album ? "drop album" : "drop") : ""}">
          ${repeat(
            pages,
            (p) => p.key,
            (p) => p.main,
          )}
        </div>
      </div>
      ${this.selectionBar()}
    </div>`;
  }

  private lastItems: GridItem[] = [];
  /** The first load of a scope: the line under the one rule of every wait (300 ms, then at least 400 ms). */
  private readonly firstLoad = new PendingController(this);

  private renderLayer(parsed: Exclude<LibraryRoute, { kind: "list" }>): TemplateResult {
    const store = this.store.value;
    const image = store.image(parsed.id);
    const back = this.wayBack();
    if (parsed.kind === "studio") {
      if (image) this.studioShown = image;
      // The studio stays mounted when its image is gone (deleted while open) or the link never had one: it shows its own empty states.
      const shown = image ?? (this.studioShown?.id === parsed.id ? this.studioShown : undefined);
      if (image || shown || this.lookup.missing.has(parsed.id)) {
        const q = parseStudioQuery(this.route?.query);
        const draft = image && this.studioDraft?.id === image.id ? this.studioDraft.draft : null;
        return html`<af-studio
          class="layer"
          style="z-index:var(--af-z-sheet)"
          .image=${shown}
          .forIds=${q.for}
          .returnTo=${q.return}
          .tool=${q.tool}
          .draft=${draft}
          @studio-close=${(e: CustomEvent<StudioCloseReason>) => (image ? this.closeStudio(image.id, e.detail) : this.leaveGoneStudio())}
          @studio-discarded=${(e: CustomEvent<{ id: string; draft: Recipe }>) => this.studioDiscarded(e.detail.id, e.detail.draft)}
          @studio-open-frame=${(e: CustomEvent<string>) => {
            this.releaseFocus();
            this.navigate(`${this.basePath}/frames/${encodeURIComponent(e.detail)}`);
          }}
        ></af-studio>`;
      }
    }
    if (!image) {
      if (this.lookup.failed.has(parsed.id)) return html`<div class="layer">${retryRow(t("lib.error"), () => this.lookup.retry(parsed.id))}</div>`;
      if (!this.lookup.missing.has(parsed.id)) return html`<div class="layer"><af-progress-line class="state" text=${t("common.loading")}></af-progress-line></div>`;
      return html`<div class="layer">
        <af-empty class="state" headline=${t("lib.viewer.missing")} text=${t("lib.viewer.missingText")}>
          <af-button variant="primary" @click=${() => this.navigate(back.href, "leave")}>${back.label || t("lib.viewer.toLibrary")}</af-button>
        </af-empty>
      </div>`;
    }
    const list = this.images();
    const index = list.findIndex((i) => i.id === image.id);
    // a picture outside the list on screen (a trashed one opened from Alle Bilder, say) has no place in it: no counter, no steps
    const neighbours = {
      prev: index > 0 ? list[index - 1]! : null,
      next: index >= 0 && index < list.length - 1 ? list[index + 1]! : null,
      index: Math.max(0, index),
      total: index >= 0 ? list.length : 0,
    };
    const names = store.state.frames.filter((f) => f.current_image_id === image.id).map((f) => store.frameRef(f.info.device_id));
    return html`<lib-viewer
      class="layer"
      .image=${image}
      .sending=${this.sending}
      .neighbours=${neighbours}
      .albums=${store.state.albums}
      .frameNames=${names}
      .frames=${store.state.frames}
      ?admin=${this.admin}
      ?narrow=${this.narrow}
      .base=${this.basePath}
      ?trashed=${!!image.trashed_at}
      .backLabel=${back.label}
      @lib-close=${() => this.navigate(back.href, "back")}
      @lib-step=${(e: CustomEvent<string>) => this.navigate(this.keepWay(imageHref(this.basePath, e.detail)), "replace")}
      @lib-rename=${(e: CustomEvent<{ id: string; title: string | null }>) => void this.rename(e.detail.id, e.detail.title)}
      @lib-send=${(e: CustomEvent<string[]>) => void this.sendPicture(e.detail)}
      @lib-edit=${(e: CustomEvent<string>) => this.navigate(this.keepWay(studioHref(this.basePath, e.detail)))}
      @lib-menu=${(e: CustomEvent<{ id: string; image: ImageEntry }>) => this.onMenu(e.detail.id, e.detail.image)}
      @lib-albums=${(e: CustomEvent<string[]>) => (this.pickAlbum = e.detail)}
      @lib-album-remove=${(e: CustomEvent<{ id: string; album: string }>) => void this.removeFromAlbum(e.detail.id, e.detail.album)}
      @lib-open-album=${(e: CustomEvent<string>) => this.goScope(`album:${e.detail}`)}
      @lib-restore=${(e: CustomEvent<string[]>) => void this.restore(e.detail)}
    ></lib-viewer>`;
  }

  override render(): TemplateResult {
    const parsed = this.parsed;
    return html`<div class="list" ?hidden=${parsed.kind !== "list"}>${this.renderList()}</div>
      ${parsed.kind === "list" ? nothing : this.renderLayer(parsed)} ${this.dialogs()}
      <input
        class="files sr"
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        tabindex="-1"
        aria-hidden="true"
        @change=${(e: Event) => {
          const input = e.target as HTMLInputElement;
          this.addFiles([...(input.files ?? [])]);
          input.value = "";
        }}
      />
      <input
        class="camera sr"
        type="file"
        accept="image/*"
        capture="environment"
        tabindex="-1"
        aria-hidden="true"
        @change=${(e: Event) => {
          const input = e.target as HTMLInputElement;
          this.addFiles([...(input.files ?? [])]);
          input.value = "";
        }}
      />`;
  }
}

void MODAL_EVENT;

declare global {
  interface HTMLElementTagNameMap {
    "af-view-library": AfViewLibrary;
  }
}
