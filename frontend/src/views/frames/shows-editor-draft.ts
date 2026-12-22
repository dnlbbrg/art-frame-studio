import type { PropertyValues } from "lit";
import { property, state } from "lit/decorators.js";
import type { Album, ImageEntry, Rotation, RotationDraft, RotationPreview } from "../../api/contract";
import { errorMessage, StoreController } from "../../data/store";
import { t } from "../../i18n";
import { AfElement, emit } from "../../styles/base";
import type { ConditionNames } from "../schedules/conditions-logic";
import { intervalProblem, normalizeRotation, PRESET_INTERVALS, showsFor, type Shows } from "./shows-logic";
import "./shows-strings";
import { loadNames, NO_NAMES } from "./shows-when";

/** The backend's largest library page (`MAX_PAGE` in websocket_library.py). */
export const MAX_PAGE = 200;
/** How long the line that says the mode switched stays (ms). */
const SWITCHED_MS = 4000;
/** The library is read in full for the picture count of the pool, up to this many pictures. */
const POOL_MAX = 2000;

export type ModeId = "static" | "shuffle" | "sequential" | "fitting";

/** What this editor works on: the draft fields, in the shape the backend stores. */
export type Draft = Omit<Rotation, "id"> & { id?: string };

/**
 * State and logic of the shows editor: what the draft starts from, the draft itself, the preview and saving. The
 * rendering lives in `shows-editor-source.ts` and `shows-editor.ts`.
 */
export class AfShowsEditorDraft extends AfElement {
  @property({ type: Boolean }) open = false;
  @property({ attribute: "device-id" }) deviceId = "";
  @property({ attribute: "base-path" }) basePath = "";
  /** Pictures on the frame's own album, null while unknown. */
  @property({ attribute: false }) frameAlbumCount: number | null = null;

  protected readonly store = new StoreController(this);
  @state() protected draft: Draft = blank();
  /** The frame the draft began for: payload, save and heading stay on it, whatever `deviceId` turns into meanwhile. */
  protected draftDevice = "";
  /** What the sentence's conditions are called, once Home Assistant has said. */
  @state() protected names: ConditionNames = NO_NAMES;
  /** Where the link to the slideshow editor goes once the discard question is answered. */
  protected pendingHref = "";
  /** The draft as it was when the editor opened: what Abbrechen compares with. */
  protected baseline = "";
  /** The record the draft starts from and what saving replaces. */
  protected origin: { shows: Shows; ownId: string | undefined; replaceIds: string[]; before: Rotation[] } = {
    shows: { kind: "none" },
    ownId: undefined,
    replaceIds: [],
    before: [],
  };
  @state() protected preview: RotationPreview | null = null;
  @state() protected previewing = false;
  @state() protected saving = false;
  @state() protected error = "";
  @state() protected custom = false;
  @state() protected unit: "min" | "h" = "min";
  @state() protected discardOpen = false;
  @state() protected pickerOpen = false;
  @state() protected switched = false;
  @state() protected creatingAlbum = false;
  protected debounce = 0;
  protected previewSeq = 0;
  protected switchedTimer = 0;
  protected requested = new Set<string>();

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("open") && this.open) this.begin();
    else if (changed.has("open")) this.draftDevice = "";
    else if (changed.has("deviceId") && this.open && this.draftDevice && this.deviceId !== this.draftDevice) this.followSwitch();
  }

  /** The frame page switched to another frame while the editor is open: a clean draft starts again, a changed one is dropped and says so. */
  private followSwitch(): void {
    if (!this.dirty()) return this.begin();
    const store = this.store.value;
    store.toast(t("shows.ed.droppedOnSwitch", { frame: store.frameName(this.draftDevice) }), { tone: "neutral" });
    this.close();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearTimeout(this.debounce);
    window.clearTimeout(this.switchedTimer);
  }

  /* ---------------------------------------------------------------- what the draft starts from */

  protected begin(): void {
    const { state: s } = this.store.value;
    const shows = showsFor(this.deviceId, s);
    let draft: Draft;
    let ownId: string | undefined;
    let replaceIds: string[] = [];
    let before: Rotation[] = [];
    if (shows.kind === "own") {
      draft = structuredClone({ ...shows.rotation, id: undefined } as Draft);
      ownId = shows.rotation.id;
      before = [shows.rotation];
    } else if (shows.kind === "several") {
      const mine = shows.rotations.filter((r) => r.target_type === "frame");
      const first = mine[0] ?? shows.rotations[0]!;
      draft = structuredClone({ ...first, id: undefined } as Draft);
      ownId = mine[0]?.id;
      replaceIds = mine.slice(1).map((r) => r.id);
      before = mine;
    } else if (shows.kind === "wall") {
      draft = structuredClone({ ...shows.rotations[0]!, id: undefined } as Draft);
    } else {
      const first = s.albums.find((a) => a.image_ids.length > 0) ?? s.albums[0];
      draft = { ...blank(), album_id: first?.id ?? "", album_ids: first ? [first.id] : [], mode: "static" };
    }
    draft = { ...draft, ...normalizeRotation(draft), target_type: "frame", target_id: this.deviceId, replaces_place: true, enabled: true } as Draft;
    // a setting that does not exist yet starts without times: it is not the wall's, and the "Wann" row says so
    if (!ownId) draft = { ...draft, rules: [], outside: "hold", conditions: [] };
    this.origin = { shows, ownId, replaceIds, before };
    this.draftDevice = this.deviceId;
    this.draft = draft;
    this.baseline = this.signature(draft);
    this.custom = !(PRESET_INTERVALS as readonly number[]).includes(draft.interval_minutes);
    this.unit = draft.interval_minutes % 60 === 0 ? "h" : "min";
    this.error = "";
    this.preview = null;
    this.saving = false;
    this.discardOpen = false;
    this.pickerOpen = false;
    this.switched = false;
    this.pendingHref = "";
    this.names = NO_NAMES;
    const device = this.deviceId;
    void loadNames(this.store.value, draft.conditions)
      .then((names) => {
        if (this.draftDevice === device) this.names = names;
      })
      .catch(() => undefined);
    this.queuePreview(true);
    void this.ensureLibrary();
  }

  protected signature(d: Draft): string {
    const { id: _id, ...rest } = d;
    return JSON.stringify(rest);
  }

  protected dirty(): boolean {
    return this.signature(this.draft) !== this.baseline;
  }

  /** Cover pictures of the albums and the pictures behind the pool line, read from the library cache. */
  protected async ensureLibrary(): Promise<void> {
    const store = this.store.value;
    try {
      let cache = store.library({}) ?? (await store.loadLibrary({}, false, MAX_PAGE));
      while (!cache.done && !cache.error && !cache.loading && cache.images.length < POOL_MAX) cache = await store.loadLibrary({}, true, MAX_PAGE);
      for (const album of store.state.albums) {
        if (this.requested.has(album.id) || this.coverOf(album) || album.image_ids.length === 0) continue;
        this.requested.add(album.id);
        void store.loadLibrary({ album: album.id }, false, 1).catch(() => undefined);
      }
    } catch {
      // the counts stay unknown and the lines say so
    }
    this.requestUpdate();
  }

  protected coverOf(album: Album): ImageEntry | undefined {
    const s = this.store.value;
    return (album.cover_image_id ? s.image(album.cover_image_id) : undefined) ?? s.library({ album: album.id })?.images[0];
  }

  /* ---------------------------------------------------------------- the draft */

  protected patch(change: Partial<Draft>): void {
    this.draft = { ...this.draft, ...change };
    this.error = "";
    this.queuePreview();
  }

  protected modeId(): ModeId {
    return this.draft.mode === "static" ? "static" : this.draft.order;
  }

  protected setMode(id: ModeId): void {
    if (id === "static") this.patch({ mode: "static" });
    else this.patch({ mode: "rotate", order: id });
  }

  protected setSource(source: Draft["source"]): void {
    if (source === "frame") {
      const was = this.draft.mode === "rotate" && this.draft.order !== "sequential";
      this.patch({ source, order: "sequential" });
      if (was) this.flagSwitched();
      return;
    }
    this.patch({ source });
  }

  protected flagSwitched(): void {
    this.switched = true;
    window.clearTimeout(this.switchedTimer);
    this.switchedTimer = window.setTimeout(() => (this.switched = false), SWITCHED_MS);
  }

  protected toggleAlbum(id: string): void {
    const ids = this.draft.album_ids.includes(id) ? this.draft.album_ids.filter((x) => x !== id) : [...this.draft.album_ids, id];
    this.patch({ album_ids: ids, album_id: ids[0] ?? "" });
  }

  protected removeAlbum(id: string): void {
    const ids = this.draft.album_ids.filter((x) => x !== id);
    this.patch({ album_ids: ids, album_id: ids[0] ?? "" });
  }

  protected setUnit(unit: "min" | "h"): void {
    this.unit = unit;
    const min = this.draft.interval_minutes;
    if (unit === "h" && min % 60 !== 0) this.patch({ interval_minutes: Math.max(1, Math.round(min / 60)) * 60 });
  }

  /** The albums that exist and the stored ids that do not. */
  protected albums(): Album[] {
    return this.store.value.state.albums;
  }

  /* ---------------------------------------------------------------- preview */

  protected payload(): RotationDraft {
    const albums = this.albums();
    const known = new Set(albums.map((a) => a.id));
    const ids = this.draft.album_ids.filter((id) => known.has(id));
    // the times are edited elsewhere and go back as they are; a frame's own pictures cannot be swapped for an album
    const rules = this.draft.source === "frame" ? this.draft.rules.map((r) => ({ ...r, album_id: "" })) : this.draft.rules;
    const own = this.origin.before.find((r) => r.id === this.origin.ownId);
    return {
      ...(this.origin.ownId ? { id: this.origin.ownId } : {}),
      target_type: "frame",
      target_id: this.draftDevice,
      replaces_place: true,
      mode: this.draft.mode,
      source: this.draft.source,
      album_ids: ids,
      album_id: ids[0] ?? "",
      order: this.draft.source === "frame" ? "sequential" : this.draft.order,
      interval_minutes: this.draft.interval_minutes,
      rules,
      outside: this.draft.outside,
      conditions: this.draft.conditions ?? [],
      enabled: true,
      ...(own?.name ? { name: own.name } : {}),
    };
  }

  protected queuePreview(immediate = false): void {
    window.clearTimeout(this.debounce);
    this.previewing = true;
    const run = async (): Promise<void> => {
      const seq = ++this.previewSeq;
      try {
        const result = await this.store.value.actions.previewRotationUsage(this.payload());
        if (seq === this.previewSeq) this.preview = result;
      } catch {
        if (seq === this.previewSeq) this.preview = null;
      } finally {
        if (seq === this.previewSeq) this.previewing = false;
      }
    };
    this.debounce = window.setTimeout(() => void run(), immediate ? 0 : 300);
  }

  /* ---------------------------------------------------------------- what saving needs */

  protected costOf(): RotationPreview["per_interval"][number] | null {
    return this.preview?.per_interval.find((c) => c.minutes === this.draft.interval_minutes) ?? null;
  }

  /** Why Save is off, as text, or "". An empty source is not blocking: it is a state the section tells. */
  protected blocked(): string {
    const d = this.draft;
    if (d.mode === "static") return "";
    if (d.source === "albums" && this.draft.album_ids.filter((id) => this.albums().some((a) => a.id === id)).length === 0) return t("shows.source.albumsNone");
    const problem = intervalProblem(d.interval_minutes);
    if (problem) return t(`often.${problem}`);
    if (this.costOf()?.fits === false) return t("sched.ed.block.budget");
    return "";
  }

  protected close(): void {
    emit(this, "af-close");
  }

  /** Leave for another page of the panel; a changed draft asks first and the answer decides. */
  protected leaveTo(href: string): void {
    if (this.dirty()) {
      this.pendingHref = href;
      this.discardOpen = true;
    } else emit(this, "af-navigate", href);
  }

  protected cancel(): void {
    if (this.saving) return;
    if (this.dirty()) this.discardOpen = true;
    else this.close();
  }

  protected async save(): Promise<void> {
    if (this.blocked() || this.saving) return;
    const store = this.store.value;
    // Statisch with nothing that runs and nothing stored changes nothing
    if (this.draft.mode === "static" && this.origin.shows.kind === "none") return this.close();
    this.saving = true;
    this.error = "";
    const device = this.draftDevice;
    try {
      const saved = await store.actions.saveFrameShows(device, this.payload(), this.origin.replaceIds);
      const undo = this.origin.replaceIds.length > 0 ? { label: t("shows.ed.undo"), run: () => void this.restore(this.origin.before) } : undefined;
      store.toast(t("term.saved"), { tone: "green", ...(undo ? { action: undo } : {}) });
      void saved;
      if (this.draftDevice === device) this.close();
    } catch (e) {
      this.error = e instanceof Error && e.message ? t("sched.ed.saveFailedWhy", { reason: e.message }) : t("sched.ed.saveFailed");
      this.saving = false;
    }
  }

  protected async restore(rotations: Rotation[]): Promise<void> {
    const store = this.store.value;
    try {
      await store.actions.restoreRotations(rotations);
    } catch (err) {
      store.toast(t("sched.toast.saveFailed"), { tone: "red" });
      void err;
    }
  }

  /** "Wieder wie die Wand": the own setting goes, the wall decides again. */
  protected async backToWall(): Promise<void> {
    const store = this.store.value;
    const own = this.origin.before;
    const walls = this.origin.shows.kind === "own" ? this.origin.shows.replacesWalls : [];
    if (own.length === 0 || this.saving) return;
    this.saving = true;
    try {
      for (const r of own) await store.actions.deleteRotation(r.id);
      store.toast(t("shows.ed.backToWallDone", { frame: store.frameName(this.draftDevice), wall: walls.map((p) => p.name).join(", ") }), {
        tone: "green",
        action: { label: t("shows.ed.undo"), run: () => void this.restore(own) },
      });
      this.close();
    } catch (e) {
      this.error = e instanceof Error && e.message ? t("sched.ed.saveFailedWhy", { reason: errorMessage(e) }) : t("sched.ed.saveFailed");
      this.saving = false;
    }
  }
}

function blank(): Draft {
  return {
    target_type: "frame",
    target_id: "",
    album_id: "",
    album_ids: [],
    source: "albums",
    mode: "rotate",
    replaces_place: true,
    interval_minutes: 180,
    rules: [],
    outside: "hold",
    order: "shuffle",
    enabled: true,
  };
}
