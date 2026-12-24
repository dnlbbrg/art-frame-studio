/**
 * The panel's single source of truth. One `Store` per panel, provided to every element through `storeContext`; elements read it with `StoreController` (re-renders on change).
 *
 * State is replaced, never mutated: a selector result stays valid for the render that read it.
 */
import { ContextConsumer, createContext } from "@lit/context";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { renders, watchPhase } from "./activity";
import {
  FINAL_PHASES,
  type Album,
  type Bootstrap,
  type CommandMap,
  type DeliveryEntry,
  type FrameEntry,
  type Home,
  type ImageEntry,
  type UploadedEntry,
  type LiveEvent,
  type Place,
  type Rotation,
  type RotationDraft,
  type RotationStatus,
  type SendRequest,
  type SleepState,
  type SystemInfo,
  type TidyStatus,
  type Usage,
  type FrameSyncStatus,
  type AppConnectionState,
  type BackgroundEntry,
} from "../api/contract";
import { withoutDeleted } from "./rotation-albums";
import { primeProgress } from "../views/onboarding/logic";
import {
  appConnectionPatch,
  DEFAULT_PLACE_NAMES,
  DISMISS_MAX,
  errorMessage,
  errorReason,
  ingestPlaces,
  loadDismissed,
  localisePlace,
  renameIsNoop,
  saveDismissed,
  shouldApplyDelivery,
  sortDeliveries,
  toastMs,
} from "./store-helpers";
import { wallActions } from "./store-walls";
import { EMPTY_SLEEP, sleepPlanActions } from "./store-sleep";
import { insightsActions, NO_INSIGHTS } from "./store-insights";
import { haToday, rulesActions } from "./store-rules";
import { changeCache, emptyCache, fetchLoaded, goneOf, libraryKey, listRequest, queryOfKey, RecentImages, renameUndone, type LibraryCache, type LibraryQuery } from "./store-library";
import { tidyActions } from "./store-tidy";
import { EMPTY_HOME, frameRef, houseOf, longRef, type House } from "./house";
import { ApiError, PanelError, type Transport, type UploadOptions } from "./transport";
import { budgetExhaustedText, currentLanguage, onLanguageChange, setTimeZone, t } from "../i18n";

/** `starting`: Home Assistant answered, but the integration is still setting up (code `not_ready`); the store asks again by itself. */
type StoreStatus = "booting" | "starting" | "ready" | "failed" | "not-set-up";
export type { LibraryCache, LibraryQuery, LibraryView } from "./store-library";

export type ToastTone = "neutral" | "green" | "red" | "yellow" | "blue";
export interface Toast {
  id: number;
  text: string;
  tone: ToastTone;
  action?: { label: string; run: () => void };
  duration: number;
}

type BannerKind = "lost" | "exhausted" | "budget" | "appAuth";
export interface Banner {
  kind: BannerKind;
  tone: "yellow" | "red";
  /** Percent of the day's share used, for the budget banners. */
  percent?: number;
  dismissible: boolean;
}

export interface StoreState {
  status: StoreStatus;
  error: string | null;
  isAdmin: boolean;
  /** The config entry id from the bootstrap, null before it arrived or while no entry exists. */
  entryId: string | null;
  appAuthFailed: boolean;
  appConnection: AppConnectionState;
  connected: boolean;
  frames: FrameEntry[];
  /** Floors, areas and used labels in Home Assistant's order; views order frames with `house()` only. */
  home: Home;
  deliveries: DeliveryEntry[];
  places: Place[];
  albums: Album[];
  backgrounds: BackgroundEntry[];
  rotations: Rotation[];
  /** Home Assistant's time zone (IANA name) as the bootstrap reported it; undefined reads the browser's. */
  timeZone: string | undefined;
  /** How the conditions of each rotation stand, by rotation id; the live events keep it current. */
  rotationStatus: Record<string, RotationStatus>;
  /** Sleep plans, holds and every frame's sleep figures; empty until the bootstrap arrived. */
  sleep: SleepState;
  insights: typeof NO_INSIGHTS;
  usage: Usage;
  /** Per frame: copying its pictures into the library; empty until the bootstrap arrived. */
  frameSync: Record<string, FrameSyncStatus>;
  /** The one-time library tidy; null until asked or told. */
  tidy: TidyStatus | null;
  system: SystemInfo | null;
  libraries: Record<string, LibraryCache>;
  /** What this session saw happen to a picture since the bootstrap, newer than any list fetched before it. */
  fates: Record<string, "trashed" | "restored" | "deleted">;
  toasts: Toast[];
  /** Delivery ids the user dismissed (persisted). */
  dismissed: string[];
  /** The delivery a view tells at full size right now (the first run's journey); the dock leaves it out. "" for none. */
  hosted: string;
  /** device_id to epoch ms of the last change made elsewhere (SwitchBot app, other integration). */
  externalChange: Record<string, number>;
  /** When the links in state were signed (last bootstrap), 0 before the first. Views that hold signed links of their own fetch them again when it changes. */
  signedAt: number;
}

const EMPTY_USAGE: Usage = { used_today: 0, share: 5000, reserve: 500, projected: null };

export const BUDGET_WARN_FRACTION = 0.85;
const DELIVERY_KEEP = 50;
/** A shown ticket collapses to a receipt after 4 s and leaves after another 6 s. */
export const RECEIPT_MS = 10_000;

/** The bootstrap turns into "failed" after this long without an answer (also the longest a rescan waits). */
export const BOOTSTRAP_TIMEOUT_MS = 10_000;
const RESCAN_POLL_MS = 500;
/** A search reloads this long after the last live change that touched it (trailing debounce). */
export const SEARCH_REFRESH_MS = 500;
/** Pauses between bootstrap attempts while the integration starts: quick at first, then every 15 s. */
export const STARTING_RETRY_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;

/**
 * Image links are signed for one hour (backend `wire.SIGN_FOR`). The panel signs them anew after
 * half of that: on reconnect, when the tab becomes visible again and on a timer while it stays open.
 */
export const RESIGN_AFTER_MS = 30 * 60 * 1000;
/** How often an open panel checks whether its links are due. */
const RESIGN_CHECK_MS = 60 * 1000;
/** The integration is still loading (`not_ready`) or has not registered its commands yet (`unknown_command`): routine on every restart. */
const isStarting = (err: unknown): boolean => err instanceof ApiError && (err.code === "not_ready" || err.code === "unknown_command");

export { DEFAULT_PLACE_NAMES, errorMessage, errorReason, haToday, localisePlace, renameIsNoop };

let toastSeq = 0;

export class Store {
  state: StoreState;
  private readonly listeners = new Set<() => void>();
  private transport: Transport | null = null;
  /** Settles once the first run's per-user decisions are read (it never rejects). */
  private userDataPrimed: Promise<void> | null = null;
  private unsubscribe: (() => void) | null = null;
  private started = false;
  /** Counts the stops and restarts: an attempt that began under an older number ends without touching anything. */
  private run = 0;
  /** True from a reconnect until the live subscription is in place again (Home Assistant's own resubscribe may have missed the integration). */
  private renew = false;
  /** Pictures edited lately, for `image()` when no page set holds them (an edit outside the loaded pages). */
  private readonly recent = new RecentImages();
  /** The store's clock: the wall clock, a fixed time in tests. Views read "now" from it, so a page and its data agree. */
  readonly now: () => number;
  private resigning: Promise<void> | null = null;
  private resignTimer: ReturnType<typeof setInterval> | null = null;
  private startingTimer: ReturnType<typeof setTimeout> | null = null;
  /** Search keys waiting for the trailing refresh (a burst of upserts asks the server once). */
  private pendingSearches = new Set<string>();
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private startingAttempt = 0;

  constructor(options: { now?: () => number } = {}) {
    this.now = options.now ?? Date.now;
    this.state = {
      status: "booting",
      error: null,
      isAdmin: false,
      entryId: null,
      appAuthFailed: false,
      appConnection: "none",
      connected: true,
      frames: [],
      home: EMPTY_HOME,
      deliveries: [],
      places: [],
      albums: [],
      backgrounds: [],
      rotations: [],
      timeZone: undefined,
      rotationStatus: {},
      sleep: EMPTY_SLEEP,
      insights: NO_INSIGHTS,
      usage: EMPTY_USAGE,
      frameSync: {},
      tidy: null,
      system: null,
      libraries: {},
      fates: {},
      toasts: [],
      dismissed: loadDismissed(),
      hosted: "",
      externalChange: {},
      signedAt: 0,
    };
  }

  /** Ends the language listener while the store runs: a stopped store must not stay reachable through it. */
  private offLanguage: (() => void) | null = null;
  /** The default place's name follows a live language switch (it is resolved on ingest). */
  private readonly followLanguage = (): void => {
    if (this.state.places.some((p) => p.default_name)) this.set({ places: this.state.places.map(localisePlace) });
  };

  /* ------------------------------------------------------------ plumbing */

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<StoreState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of [...this.listeners]) fn();
  }

  private get api(): Transport {
    if (!this.transport) throw new ApiError("Store has no transport", "not_started");
    return this.transport;
  }

  /** Connect a transport, load bootstrap data and subscribe to live updates. Safe to call again to resync. */
  async start(transport: Transport): Promise<void> {
    const run = this.run;
    this.transport = transport;
    // the first run's per-user decisions arrive with the first bootstrap, before the panel turns ready
    this.userDataPrimed ??= primeProgress({
      get: async (key) => (await transport.call("frontend/get_user_data", { key })).value,
      set: (key, value) => transport.call("frontend/set_user_data", { key, value }),
    });
    this.offLanguage ??= onLanguageChange(this.followLanguage);
    // The subscription goes first: what happens after the bootstrap's snapshot is never lost, and an event
    // that arrives before the answer is older than the snapshot, which replaces it.
    const subscribing = transport
      .subscribe((e) => this.applyEvent(e))
      .then(
        (off) => ({ off, error: null }),
        (error: unknown) => ({ off: null, error }),
      );
    await this.bootstrap();
    const live = await subscribing;
    if (run !== this.run || this.started || this.state.status !== "ready") return live.off?.(); // nobody would end it later
    this.started = true;
    if (live.off) this.adopt(live.off);
    else if (isStarting(live.error)) {
      this.renew = true; // the integration came up between the two answers: subscribe again with the next bootstrap
      this.retryWhenStarted();
    } else {
      this.started = false;
      this.set({ status: "failed", error: errorMessage(live.error) });
      return;
    }
    globalThis.document?.addEventListener("visibilitychange", this.onVisibility);
    this.resignTimer = setInterval(this.onVisibility, RESIGN_CHECK_MS);
  }

  stop(): void {
    this.run++;
    this.renew = false;
    this.offLanguage?.();
    this.offLanguage = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.started = false;
    if (this.startingTimer !== null) clearTimeout(this.startingTimer);
    this.startingTimer = null;
    this.startingAttempt = 0;
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = null;
    this.pendingSearches.clear();
    globalThis.document?.removeEventListener("visibilitychange", this.onVisibility);
    if (this.resignTimer !== null) clearInterval(this.resignTimer);
    this.resignTimer = null;
  }

  private readonly onVisibility = (): void => {
    if (globalThis.document?.visibilityState !== "hidden") void this.refreshIfStale();
  };

  /** Sign the links anew when they are older than `RESIGN_AFTER_MS`. */
  async refreshIfStale(): Promise<void> {
    if (this.state.status !== "ready" || !this.state.connected) return;
    if (this.now() - this.state.signedAt < RESIGN_AFTER_MS) return;
    await this.refreshSigned();
  }

  /**
   * Fetch every record that carries a signed link again: bootstrap (frames, deliveries, albums,
   * backgrounds, zip links) and each library page set already loaded. One run at a time.
   */
  refreshSigned(): Promise<void> {
    this.resigning ??= (async () => {
      const run = this.run;
      try {
        if (!(await this.bootstrap())) return;
        await Promise.all(Object.values(this.state.libraries).map((cache) => this.reloadLibrary(cache)));
        // the preview of the tidy shows pictures too; a status that fails keeps the old one, the sheet asks again
        if (this.state.tidy?.plan) await this.actions.tidy("status").catch(() => undefined);
        if (this.renew && this.started && run === this.run) await this.renewSubscription(run);
      } finally {
        this.resigning = null;
      }
    })();
    return this.resigning;
  }

  /** Load a cached page set again up to the length it had, so its links are fresh. */
  private async reloadLibrary(cache: LibraryCache): Promise<void> {
    if (cache.loading || cache.images.length === 0) return;
    const pages = await fetchLoaded(this.api, cache);
    if (!pages) return; // keep the old page set; the next check tries again
    const current = this.state.libraries[cache.key];
    if (!current || current.loading) return; // changed meanwhile: its own load has fresh links
    this.putLibrary({ ...current, ...pages, done: pages.cursor === null, error: null });
  }

  /** Resolves true when the integration answered, false when it did not (within `BOOTSTRAP_TIMEOUT_MS`). */
  async bootstrap(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ApiError("Bootstrap got no answer in time", "timeout")), BOOTSTRAP_TIMEOUT_MS);
    });
    const run = this.run;
    try {
      const [data] = await Promise.race([Promise.all([this.api.call("artframe_studio/bootstrap", {}), this.userDataPrimed]), timeout]);
      if (!this.renew) this.startingAttempt = 0;
      this.applyBootstrap(data);
      return true;
    } catch (err) {
      if (run !== this.run) return false; // stopped or restarted meanwhile: the newer attempt decides
      // Home Assistant restarts and the integration sets up after the panel asked: its HTTP server is up
      // while the commands are not registered yet (`unknown_command`) or the integration is loading (`not_ready`). Routine, not a failure.
      const starting = isStarting(err);
      // The technical message stays in state.error for the log, never in copy. A ready panel keeps serving the last good data.
      if (this.state.status !== "ready") this.set(starting ? { status: "starting", error: null } : { status: "failed", error: errorMessage(err) });
      if (starting || this.renew) this.retryWhenStarted();
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Ask again after the next backoff step; one pending attempt at a time. */
  private retryWhenStarted(): void {
    if (this.startingTimer !== null) return;
    const wait = STARTING_RETRY_MS[Math.min(this.startingAttempt, STARTING_RETRY_MS.length - 1)]!;
    this.startingAttempt++;
    const run = this.run;
    this.startingTimer = setTimeout(() => {
      this.startingTimer = null;
      if (run === this.run) void this.resumeAfterStart();
    }, wait);
  }

  /** Put a new live subscription in place of the old one; the old one ends after, so no event is missed. */
  private adopt(off: () => void): void {
    const old = this.unsubscribe;
    this.unsubscribe = off;
    this.renew = false;
    this.startingAttempt = 0;
    old?.();
  }

  private async renewSubscription(run: number): Promise<void> {
    try {
      const off = await this.api.subscribe((e) => this.applyEvent(e));
      if (run === this.run) this.adopt(off);
      else off();
    } catch {
      if (run === this.run) this.retryWhenStarted();
    }
  }

  private async resumeAfterStart(): Promise<void> {
    const transport = this.transport;
    if (!transport) return;
    if (!this.started) return this.start(transport);
    // A ready panel met the restart while reconnecting: Home Assistant's own resubscribe hit the
    // starting integration and is gone, so the links and the live subscription are renewed here.
    this.renew = true;
    await this.refreshSigned();
  }

  /**
   * Admin only: reload the config entry through Home Assistant's own service, then ask the bootstrap again
   * until it answers. Resolves whether the household has a frame afterwards.
   */
  async rescanFrames(): Promise<boolean> {
    const { isAdmin, entryId } = this.state;
    if (!isAdmin || !entryId) return false;
    try {
      await this.api.call("call_service", { domain: "homeassistant", service: "reload_config_entry", service_data: { entry_id: entryId } });
    } catch {
      return false; // Home Assistant refused the reload: nothing changed, the caller shows its own copy
    }
    const end = this.now() + BOOTSTRAP_TIMEOUT_MS;
    while (!(await this.bootstrap()) && this.now() < end) await new Promise((r) => setTimeout(r, RESCAN_POLL_MS));
    // a panel that opened before the integration was set up has no live subscription yet
    if (this.state.status === "ready" && !this.started) await this.start(this.api);
    return this.state.frames.length > 0;
  }

  /** Retry after a failed boot (the empty state's "Erneut versuchen"). */
  async retry(): Promise<void> {
    this.set({ status: "booting", error: null });
    if (this.transport) await this.start(this.transport);
  }

  setConnected(connected: boolean): void {
    if (connected === this.state.connected) return;
    this.set({ connected });
    if (!connected || !this.transport) return;
    if (this.state.status === "ready") {
      this.renew ||= this.started;
      void this.refreshSigned();
    } else void this.restart(); // a panel opened or retrying while the link was down starts again at once
  }

  /** Start over without waiting for the next retry; the run number retires an attempt still in flight (its late timeout must not fail the new one). */
  private restart(): Promise<void> {
    this.run++;
    if (this.startingTimer !== null) clearTimeout(this.startingTimer);
    this.startingTimer = null;
    this.startingAttempt = 0;
    return this.state.status === "failed" ? this.retry() : this.start(this.api);
  }

  private applyBootstrap(data: Bootstrap): void {
    if (!data.configured) {
      this.set({ status: "not-set-up", error: null, entryId: data.entry_id ?? null });
      return;
    }
    setTimeZone(data.time_zone);
    this.set({
      signedAt: this.now(),
      status: "ready",
      error: null,
      isAdmin: data.is_admin,
      entryId: data.entry_id ?? null,
      appAuthFailed: data.app_auth_failed || data.app_connection === "needs_login",
      appConnection: data.app_auth_failed ? "needs_login" : data.app_connection,
      frames: data.frames,
      home: data.home ?? EMPTY_HOME,
      places: ingestPlaces(data.places),
      albums: data.albums,
      backgrounds: data.backgrounds,
      rotations: data.rotations,
      timeZone: data.time_zone,
      rotationStatus: data.rotation_status ?? {},
      sleep: data.sleep ?? EMPTY_SLEEP,
      insights: data.insights ?? NO_INSIGHTS,
      usage: data.usage,
      frameSync: data.frame_sync ?? {},
      system: data.system ?? null,
      fates: {},
      deliveries: sortDeliveries(data.deliveries).slice(0, DELIVERY_KEEP * 2),
    });
  }

  /* ------------------------------------------------------------ live events */

  applyEvent(event: LiveEvent): void {
    switch (event.type) {
      case "frame":
        this.applyFrame(event.entry);
        break;
      case "delivery":
        this.applyDelivery(event.delivery);
        break;
      case "library":
        if (event.change === "deleted") this.applyLibrary("deleted", [], event.images);
        else this.applyLibrary(event.change, event.images);
        break;
      case "albums":
        this.set({ albums: event.albums });
        // a search also finds album names
        this.refreshSearches(Object.keys(this.state.libraries).filter((key) => queryOfKey(key).query));
        break;
      case "places":
        this.set({ places: ingestPlaces(event.places) });
        break;
      case "backgrounds":
        this.set({ backgrounds: event.backgrounds });
        break;
      case "rotations":
        this.set({ rotations: event.rotations, ...(event.status ? { rotationStatus: event.status } : {}) });
        break;
      case "rotation_status":
      case "sleep":
        this.set(event.type === "sleep" ? { sleep: event.sleep } : { rotationStatus: event.status });
        void this.actions.rereadNextChanges();
        break;
      case "usage":
        this.set({ usage: event.usage });
        break;
      case "insights":
        this.set({ insights: event.insights });
        break;
      case "tidy":
        this.set({ tidy: event.status });
        break;
      case "app_auth":
      case "app_connection":
        this.set(appConnectionPatch(event, this.state.appConnection));
        break;
      case "frame_sync":
        this.set({ frameSync: { ...this.state.frameSync, [event.device_id]: event.status } });
        break;
      case "home":
        this.set({ home: event.home });
        break;
      case "reloaded":
        // the integration reloaded (rescan, reconfigure, a new login): its new runtime starts from its own data
        void this.refreshSigned();
        break;
    }
  }

  applyFrame(entry: FrameEntry): void {
    const id = entry.info.device_id;
    const previous = this.state.frames.find((f) => f.info.device_id === id);
    const frames = previous ? this.state.frames.map((f) => (f.info.device_id === id ? entry : f)) : [...this.state.frames, entry];
    let externalChange = this.state.externalChange;
    const before = previous?.status?.reported?.object_key;
    const after = entry.status?.reported?.object_key;
    if (before && after && before !== after) {
      const waiting = this.state.deliveries.some((d) => d.device_id === id && (d.phase === "confirming" || d.phase === "uploading"));
      if (!waiting) externalChange = { ...externalChange, [id]: this.now() };
    }
    this.set({ frames, externalChange });
  }

  /** Apply one delivery update with the ordering rules of `shouldApplyDelivery`. */
  applyDelivery(incoming: DeliveryEntry): void {
    const existing = this.state.deliveries.find((d) => d.id === incoming.id);
    if (!shouldApplyDelivery(existing, incoming)) return;
    const rest = this.state.deliveries.filter((d) => d.id !== incoming.id);
    const deliveries = sortDeliveries([incoming, ...rest]).slice(0, DELIVERY_KEEP * 2);
    let externalChange = this.state.externalChange;
    if (incoming.phase === "replaced" && existing?.phase !== "replaced") {
      externalChange = { ...externalChange, [incoming.device_id]: this.now() };
    }
    this.set({ deliveries, externalChange });
  }

  /** `refresh: "now"` reloads touched searches at once (the user's own edit), otherwise after the debounce. */
  private applyLibrary(change: "upsert" | "trashed" | "restored" | "deleted", images: ImageEntry[], gone: readonly { id: string }[] = images, refresh: "now" | "debounced" = "debounced"): void {
    const ids = new Set(gone.map((i) => i.id));
    const libraries: Record<string, LibraryCache> = {};
    const searches: string[] = [];
    for (const [key, cache] of Object.entries(this.state.libraries)) {
      const changed = changeCache(change, cache, queryOfKey(key), images, ids);
      if (changed.cache) libraries[key] = changed.cache;
      if (changed.search) searches.push(key);
    }
    this.recent.apply(change === "upsert" ? images : [], ids);
    const fates = change === "upsert" ? this.state.fates : { ...this.state.fates, ...Object.fromEntries([...ids].map((id) => [id, change])) };
    this.set({ libraries, fates });
    // A changed title, album or name can add a search hit or take one away: ask the server again.
    if (refresh === "now") {
      for (const key of searches) this.pendingSearches.delete(key);
      this.reloadSearches(searches);
    } else this.refreshSearches(searches);
  }

  /**
   * Fetch kept search results again, SEARCH_REFRESH_MS after the last change asked for it: a burst of
   * live upserts (an import, a batch edit) reloads each search once.
   */
  private refreshSearches(keys: readonly string[]): void {
    if (!keys.length) return;
    for (const key of keys) this.pendingSearches.add(key);
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null;
      const due = [...this.pendingSearches];
      this.pendingSearches.clear();
      this.reloadSearches(due);
    }, SEARCH_REFRESH_MS);
  }

  /** Reload the given searches now; an empty one loads afresh (reloading keeps no empty set). */
  private reloadSearches(keys: readonly string[]): void {
    for (const key of keys) {
      const cache = this.state.libraries[key];
      if (!cache || cache.loading) continue;
      if (cache.images.length) void this.reloadLibrary(cache);
      else void this.loadLibrary(queryOfKey(key));
    }
  }

  /* ------------------------------------------------------------ selectors */

  frame(deviceId: string): FrameEntry | undefined {
    return this.state.frames.find((f) => f.info.device_id === deviceId);
  }

  /** The name to show for a frame (rule 4.4.6: equal names are told apart), the device id for an unknown frame. */
  frameName(deviceId: string): string {
    const frame = this.frame(deviceId);
    return frame ? frameRef(frame, this.state.frames, this.state.home, currentLanguage()) : deviceId;
  }

  /** The long reference "Name, Raum" (activity rows, tooltips, accessible names), or the name alone. */
  frameRef(deviceId: string): string {
    const frame = this.frame(deviceId);
    return frame ? longRef(frame, this.state.home) : deviceId;
  }

  /** Floors, rooms and frames in the one order every view uses. */
  house(): House {
    return houseOf(this.state.frames, this.state.home, currentLanguage());
  }

  /** Find an image in any cached library page. */
  image(imageId: string): ImageEntry | undefined {
    for (const cache of Object.values(this.state.libraries)) {
      const hit = cache.images.find((i) => i.id === imageId);
      if (hit) return hit;
    }
    return this.recent.get(imageId);
  }

  album(albumId: string): Album | undefined {
    return this.state.albums.find((a) => a.id === albumId);
  }

  place(placeId: string): Place | undefined {
    return this.state.places.find((p) => p.id === placeId);
  }

  background(id: string): BackgroundEntry | undefined {
    return this.state.backgrounds.find((b) => b.id === id);
  }

  /** The most recent delivery to a frame that is still moving. */
  activeDelivery(deviceId: string): DeliveryEntry | undefined {
    return this.state.deliveries.find((d) => d.device_id === deviceId && !FINAL_PHASES.has(d.phase));
  }

  /** The newest delivery to a frame, whatever its phase (a failed one stays until a newer one exists). */
  lastDelivery(deviceId: string): DeliveryEntry | undefined {
    return this.state.deliveries.find((d) => d.device_id === deviceId);
  }

  /**
   * Deliveries the dock shows: in flight, finished ones that need the user (failed, unconfirmed,
   * replaced, expired) for an hour, and the receipt of a shown or cancelled one for a few seconds.
   * `pinned` ids (hovered tickets) stay while pointed at.
   */
  dockDeliveries(pinned: ReadonlySet<string> = new Set()): DeliveryEntry[] {
    const now = this.now();
    return this.state.deliveries.filter((d) => {
      if (this.state.dismissed.includes(d.id) || d.id === this.state.hosted) return false;
      if (!FINAL_PHASES.has(d.phase) || pinned.has(d.id)) return true;
      const age = now - Date.parse(d.updated_at);
      return d.phase === "shown" || d.phase === "cancelled" ? age < RECEIPT_MS + 2000 : age < 60 * 60_000;
    });
  }

  usageFraction(): number {
    const { used_today, share } = this.state.usage;
    return share > 0 ? used_today / share : 0;
  }

  budgetExhausted(): boolean {
    return this.state.usage.share > 0 && this.state.usage.used_today >= this.state.usage.share;
  }

  /** The one banner to show, by priority. */
  banner(): Banner | null {
    const s = this.state;
    if (!s.connected) return { kind: "lost", tone: "yellow", dismissible: false };
    if (s.status !== "ready") return null;
    if (this.budgetExhausted()) return { kind: "exhausted", tone: "red", percent: 100, dismissible: false };
    const fraction = this.usageFraction();
    if (fraction >= BUDGET_WARN_FRACTION) {
      return { kind: "budget", tone: "yellow", percent: Math.round(fraction * 100), dismissible: false };
    }
    // `appConnection` is the one source (`app_auth_failed` folds into it): "none" and "ok" show nothing.
    if (s.isAdmin && s.appConnection === "needs_login") return { kind: "appAuth", tone: "yellow", dismissible: false };
    return null;
  }

  /* ------------------------------------------------------------ toasts and dock */

  toast(text: string, options: { tone?: ToastTone; action?: Toast["action"]; duration?: number } = {}): number {
    const id = ++toastSeq;
    const toast: Toast = {
      id,
      text,
      tone: options.tone ?? "neutral",
      action: options.action,
      duration: options.duration ?? toastMs(text, !!options.action),
    };
    this.set({ toasts: [...this.state.toasts, toast].slice(-3) });
    return id;
  }

  dismissToast(id: number): void {
    if (this.state.toasts.some((t) => t.id === id)) this.set({ toasts: this.state.toasts.filter((t) => t.id !== id) });
  }

  /** A view shows this delivery at full size (or none with ""), so the dock does not tell it a second time. */
  hostDelivery(id: string): void {
    if (this.state.hosted !== id) this.set({ hosted: id });
  }

  dismissDelivery(id: string): void {
    if (this.state.dismissed.includes(id)) return;
    const dismissed = [...this.state.dismissed, id].slice(-DISMISS_MAX);
    saveDismissed(dismissed);
    this.set({ dismissed });
  }

  /* ------------------------------------------------------------ library paging */

  library(q: LibraryQuery): LibraryCache | undefined {
    return this.state.libraries[libraryKey(q)];
  }

  /**
   * True when a list without a search has no cache (another view dropped it, e.g. after a restore).
   * shortcut: a missing search cache is not reported, because loadLibrary drops it for another search on purpose and two views would reload each other forever; upgrade when the store can tell a restore from an eviction.
   */
  libraryDropped(q: LibraryQuery): boolean {
    return !q.query?.trim() && !this.library(q);
  }

  /** Load the first page, or the next one when `more` is set. A page already loading is not requested twice. */
  async loadLibrary(q: LibraryQuery, more = false, limit = 60): Promise<LibraryCache> {
    const key = libraryKey(q);
    const cache = this.state.libraries[key];
    if (cache && (cache.loading || (cache.done && more) || (!more && cache.images.length > 0 && !cache.error))) {
      return cache;
    }
    const base: LibraryCache = cache ?? emptyCache(key);
    if (q.query?.trim()) {
      // One search result is kept: an older one would list stale hits when its words are typed again.
      this.set({ libraries: Object.fromEntries(Object.entries(this.state.libraries).filter(([k]) => k === key || !queryOfKey(k).query)) });
    }
    this.putLibrary({ ...base, loading: true, error: null });
    try {
      const page = await this.api.call("artframe_studio/library/list", listRequest(q, more ? base.cursor : null, limit));
      const prev = this.state.libraries[key] ?? base;
      const have = new Set((more ? prev.images : []).map((i) => i.id));
      const images = [...(more ? prev.images : []), ...page.images.filter((i) => !have.has(i.id))];
      const next: LibraryCache = {
        key,
        images,
        cursor: page.next_cursor,
        total: page.total,
        loading: false,
        done: page.next_cursor === null,
        error: null,
      };
      this.putLibrary(next);
      return next;
    } catch (err) {
      const failed: LibraryCache = { ...base, loading: false, error: errorReason(err) };
      this.putLibrary(failed);
      return failed;
    }
  }

  /** Ask for one picture by id, for a link to a picture no loaded page holds. Rejects with `not_found` when it is gone for good. */
  async fetchImage(imageId: string): Promise<ImageEntry> {
    const image = await this.api.call("artframe_studio/library/get", { image_id: imageId });
    this.recent.apply([image], []);
    this.set({});
    return image;
  }

  /** Forget a cached page set so the next `loadLibrary` fetches again. */
  invalidateLibrary(q?: LibraryQuery): void {
    if (!q) return this.set({ libraries: {} });
    const { [libraryKey(q)]: _gone, ...rest } = this.state.libraries;
    this.set({ libraries: rest });
  }

  private putLibrary(cache: LibraryCache): void {
    this.set({ libraries: { ...this.state.libraries, [cache.key]: cache } });
  }

  /* ------------------------------------------------------------ actions (mirror the websocket commands) */

  readonly actions = {
    /** Queue images for frames. Never optimistic: the result shows up as tickets. */
    send: async (request: SendRequest): Promise<DeliveryEntry[]> => {
      // the message is the sentence every send surface shows (errorReason), the code lets a caller tell it apart
      if (this.budgetExhausted()) throw new PanelError(budgetExhaustedText(), "budget_exhausted");
      const res = await this.api.call("artframe_studio/send", request);
      for (const d of res.deliveries) this.applyDelivery(d);
      return res.deliveries;
    },
    /** Stop a job that has not been uploaded yet; a refusal (it went out meanwhile) throws with its sentence. */
    cancelDelivery: async (deliveryId: string) => {
      const res = await this.api.call("artframe_studio/delivery/cancel", { delivery_id: deliveryId });
      if (!res.cancelled) throw new PanelError(t("delivery.cancelRefused"), "cancel_refused");
      return res;
    },
    frameCommand: (deviceId: string, command: CommandMap["artframe_studio/frame/command"]["req"]["command"]) => this.api.call("artframe_studio/frame/command", { device_id: deviceId, command }),
    updateFrame: async (deviceId: string, patch: Omit<CommandMap["artframe_studio/frame/update"]["req"], "device_id">) => {
      const entry = await this.api.call("artframe_studio/frame/update", { device_id: deviceId, ...patch });
      this.applyFrame(entry);
      if (entry.turn_resend) this.toast(t(`frame.turnResend.${entry.turn_resend}`));
      return entry;
    },
    /** The battery forecast of one frame with its readings; answered from stored data, never from the cloud. */
    batteryRuntime: (deviceId: string) => this.api.call("artframe_studio/battery_runtime", { device_id: deviceId }),
    /** Read the frame's album; `fresh: false` signs the album the backend holds anew without an app request. */
    frameAlbum: (deviceId: string, fresh = true) => this.api.call("artframe_studio/frame/album", { device_id: deviceId, fresh }),
    /** Copy the frames' pictures again now (admin), after a failure or a reached daily limit. */
    retryFrameSync: async (deviceId?: string) => {
      const res = await this.api.call("artframe_studio/frame_sync/retry", deviceId ? { device_id: deviceId } : {});
      this.set({ frameSync: { ...this.state.frameSync, ...res.frame_sync } });
      return res.frame_sync;
    },
    /** Delete one picture on the frame, named by its `album_id`, its library `image_id` or `which`; the backend verifies the backup first. */
    deleteOnFrame: (deviceId: string, target: { album_id: number } | { image_id: string } | { which: "oldest" }) => this.api.call("artframe_studio/frame/delete", { device_id: deviceId, ...target }),
    updateImage: async (imageId: string, patch: Omit<CommandMap["artframe_studio/library/update"]["req"], "image_id">) => {
      const image = await this.api.call("artframe_studio/library/update", { image_id: imageId, ...patch });
      // the user's own rename shows in a kept search at once; live bursts wait for the debounce
      this.applyLibrary("upsert", [image], [image], "now");
      return image;
    },
    /** Bildstudio recipe of an image (null before the first edit) and its revision. */
    getEdit: (imageId: string) => this.api.call("artframe_studio/library/get_edit", { image_id: imageId }),
    /** Store a recipe; rejects with code `edit_conflict` when someone saved since `baseRev`. */
    saveEdit: (imageId: string, recipe: CommandMap["artframe_studio/library/save_edit"]["req"]["recipe"], baseRev: number | null) =>
      this.api.call("artframe_studio/library/save_edit", { image_id: imageId, recipe, base_rev: baseRev }),
    clearEdit: (imageId: string) => this.api.call("artframe_studio/library/clear_edit", { image_id: imageId }),
    trashImages: async (imageIds: string[]) => {
      const res = await this.api.call("artframe_studio/library/trash", { image_ids: imageIds });
      this.applyLibrary("trashed", [], goneOf(res.trashed));
      this.invalidateTrash();
      return res;
    },
    restoreImages: async (imageIds: string[]) => {
      const res = await this.api.call("artframe_studio/library/restore", { image_ids: imageIds });
      this.applyLibrary("restored", [], goneOf(res.restored));
      this.invalidateAllExceptTrash();
      return res;
    },
    purgeImages: async (imageIds: string[] | "all") => {
      const res = await this.api.call("artframe_studio/library/purge", { image_ids: imageIds });
      this.invalidateTrash();
      return res;
    },
    upload: async (file: File, options?: UploadOptions): Promise<UploadedEntry> => {
      const image = await this.api.upload(file, options);
      this.applyLibrary("upsert", [image]);
      return image;
    },
    importMedia: async (mediaContentId: string, albumId?: string | null) => {
      const image = await this.api.call("artframe_studio/import_media", { media_content_id: mediaContentId, album_id: albumId });
      this.applyLibrary("upsert", [image]);
      return image;
    },

    createAlbum: async (name: string, imageIds?: string[]) => {
      const album = await this.api.call("artframe_studio/album/create", { name, image_ids: imageIds });
      // The live "albums" event can arrive before this answer and already hold the new album.
      this.set({ albums: [...this.state.albums.filter((a) => a.id !== album.id), album] });
      return album;
    },
    updateAlbum: async (albumId: string, patch: Omit<CommandMap["artframe_studio/album/update"]["req"], "album_id">) => {
      const prev = this.state.albums;
      if (patch.name !== undefined) {
        this.set({ albums: prev.map((a) => (a.id === albumId ? { ...a, name: patch.name ?? a.name } : a)) });
      }
      try {
        const album = await this.api.call("artframe_studio/album/update", { album_id: albumId, ...patch });
        this.set({ albums: this.state.albums.map((a) => (a.id === albumId ? album : a)) });
        return album;
      } catch (err) {
        this.set({ albums: renameUndone(this.state.albums, prev, albumId, patch.name) });
        throw err;
      }
    },
    deleteAlbum: async (albumId: string, withImages = false) => {
      await this.api.call("artframe_studio/album/delete", { album_id: albumId, with_images: withImages });
      this.set({ albums: this.state.albums.filter((a) => a.id !== albumId) });
      this.invalidateLibrary();
    },

    ...wallActions({ api: () => this.api, state: () => this.state, set: (patch) => this.set(patch), replacePlace: (place) => this.replacePlace(place) }),
    ...sleepPlanActions({ api: () => this.api, state: () => this.state, set: (patch) => this.set(patch) }),
    ...insightsActions({ api: () => this.api, state: () => this.state, set: (patch) => this.set(patch) }),
    ...rulesActions({ api: () => this.api, state: () => this.state, set: (patch) => this.set(patch) }),

    upsertRotation: async (rotation: RotationDraft) => {
      const saved = await this.api.call("artframe_studio/rotation/upsert", { rotation });
      const exists = this.state.rotations.some((r) => r.id === saved.id);
      this.set({
        rotations: exists ? this.state.rotations.map((r) => (r.id === saved.id ? saved : r)) : [...this.state.rotations, saved],
      });
      return saved;
    },
    /**
     * Save a frame's own setting (always a frame rotation that replaces its walls'). The legacy rotations it replaces
     * go first, so the backend's budget projection counts only the final state; if the save then fails they are put
     * back, so the frame is never left without what it showed before.
     */
    saveFrameShows: async (deviceId: string, draft: RotationDraft, replace: string[]): Promise<Rotation> => {
      const removed = this.state.rotations.filter((r) => replace.includes(r.id) && r.id !== draft.id);
      const gone: Rotation[] = [];
      try {
        for (const r of removed) {
          await this.actions.deleteRotation(r.id);
          gone.push(r);
        }
        return await this.actions.upsertRotation({ ...draft, target_type: "frame", target_id: deviceId, replaces_place: true });
      } catch (err) {
        await this.actions.restoreRotations(gone).catch(() => undefined);
        throw err;
      }
    },
    /** Put rotations back as they were (the undo of "Wieder wie die Wand" and of a replace), without albums deleted meanwhile. */
    restoreRotations: async (rotations: Rotation[]): Promise<void> => {
      for (const r of rotations) await this.actions.upsertRotation({ ...withoutDeleted(r, this.state.albums), id: r.id });
    },
    deleteRotation: async (rotationId: string) => {
      await this.api.call("artframe_studio/rotation/delete", { rotation_id: rotationId });
      this.set({ rotations: this.state.rotations.filter((r) => r.id !== rotationId) });
    },
    setRotationEnabled: async (rotationId: string, enabled: boolean) => {
      const saved = await this.api.call("artframe_studio/rotation/enable", { rotation_id: rotationId, enabled });
      this.set({ rotations: this.state.rotations.map((r) => (r.id === saved.id ? saved : r)) });
      return saved;
    },
    /** The integration's daily share (admin); the panel shows the answer at once, the live event follows. */
    setShare: async (share: number) => {
      const usage = await this.api.call("artframe_studio/usage/set_share", { share });
      this.set({ usage });
      return usage;
    },
    ...tidyActions(
      () => this.api,
      (tidy) => this.set({ tidy }),
    ),
  };

  private replacePlace(place: Place): void {
    const next = localisePlace(place);
    this.set({ places: this.state.places.map((p) => (p.id === next.id ? next : p)) });
  }

  private invalidateTrash(): void {
    const libraries = Object.fromEntries(Object.entries(this.state.libraries).filter(([k]) => !k.startsWith("trash|")));
    this.set({ libraries });
  }

  private invalidateAllExceptTrash(): void {
    const libraries = Object.fromEntries(Object.entries(this.state.libraries).filter(([k]) => k.startsWith("trash|")));
    this.set({ libraries });
  }
}

/* ------------------------------------------------------------------ Lit wiring */

export const storeContext = createContext<Store>(Symbol.for("artframe-studio-store"));

/**
 * Reactive controller for elements: `private store = new StoreController(this)`, then read
 * `this.store.value` in `render()`. The element re-renders on every store change.
 */
export class StoreController implements ReactiveController {
  private consumer: ContextConsumer<typeof storeContext, ReactiveControllerHost & HTMLElement>;
  private off?: () => void;
  private current?: Store;

  /** A hidden kept-alive layer only marks itself dirty and renders once when it shows again. */
  private visible = true;
  private dirty = false;

  constructor(private readonly host: ReactiveControllerHost & HTMLElement) {
    watchPhase(host, (p) => {
      const next = renders(p);
      if (next === this.visible) return;
      this.visible = next;
      if (next && this.dirty) {
        this.dirty = false;
        this.host.requestUpdate();
      }
    });
    host.addController(this);
    this.consumer = new ContextConsumer(host, {
      context: storeContext,
      subscribe: false,
      callback: (store) => this.attach(store),
    });
  }

  /** The store; throws when the element is outside the panel. */
  get value(): Store {
    const store = this.consumer.value;
    if (!store) throw new Error("StoreController: no store in context");
    return store;
  }

  /** The state of the store (shorthand for `value.state`). */
  get state(): StoreState {
    return this.value.state;
  }

  hostConnected(): void {
    if (this.consumer.value) this.attach(this.consumer.value);
  }

  hostDisconnected(): void {
    this.off?.();
    this.off = undefined;
    this.current = undefined;
  }

  private attach(store: Store): void {
    if (this.current === store) return;
    this.off?.();
    this.current = store;
    this.off = store.subscribe(() => {
      if (this.visible) this.host.requestUpdate();
      else this.dirty = true;
    });
    this.host.requestUpdate();
  }
}
