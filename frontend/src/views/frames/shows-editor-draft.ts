import type { PropertyValues } from "lit";
import { property, state } from "lit/decorators.js";
import type { Album, ImageEntry, Rotation, RotationDraft, RotationPreview } from "../../api/contract";
import { errorReason, StoreController } from "../../data/store";
import { t } from "../../i18n";
import { ApiError } from "../../data/transport";
import { AfElement, emit } from "../../styles/base";
import type { ConditionNames } from "../schedules/conditions-logic";
import { rebase, signature } from "../schedules/editor-elsewhere";
import { OwnDaysGuard } from "../fitting/own-days-guard";
import { intervalProblem, PRESET_INTERVALS, showsFor, type Shows } from "./shows-logic";
import { aimedAt, blank, type Draft, movedAway, ownDraft } from "./shows-record";
import { savableTimes } from "../../data/rotation-albums";
import "./shows-strings";
import { EditorLeave } from "../schedules/editor-leave";
import { loadNames, NO_NAMES } from "./shows-when";

/** The backend's largest library page (`MAX_PAGE` in websocket_library.py). */
export const MAX_PAGE = 200;
/** The library is read in full for the picture count of the pool, up to this many pictures. */
const POOL_MAX = 2000;

export type ModeId = "static" | "shuffle" | "sequential" | "fitting";

export type { Draft };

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
  /** The discard question and the draft as it was when the editor opened, shared with the slideshow editor. */
  protected readonly day = new OwnDaysGuard(this);
  protected readonly leave: EditorLeave = new EditorLeave(this, () => this.draft, this.day);
  /** The stored record the draft stands on, and the draft it gave: what differs from that is what the person changed. */
  private seen: Rotation | undefined;
  private base: Draft = blank();
  /** The stored record is this frame's own setting; the preview is asked again when that changes. */
  private aimed = false;
  /** It was switched off elsewhere while the editor was open. */
  protected off = false;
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
    else if (this.open) this.followRecord();
  }

  /** The stored record changed elsewhere: what the person did not touch follows it. */
  private followRecord(): void {
    // moved or deleted (or brought back): the figures belong to another setting now
    const aimed = !!this.liveId();
    if (aimed !== this.aimed && !this.saving) {
      this.aimed = aimed;
      this.queuePreview();
    }
    const was = this.seen;
    const now = this.store.value.state.rotations.find((r) => r.id === this.origin.ownId);
    if (!was || !now || now === was || movedAway([now], now.id, this.draftDevice)) return;
    this.seen = now;
    this.origin.before = this.origin.before.map((r) => (r.id === now.id ? now : r));
    if (signature(now) === signature(was)) return;
    this.off = now.enabled === false && (this.off || was.enabled !== false);
    const next = ownDraft(now, this.draftDevice);
    const interval = this.draft.interval_minutes;
    this.draft = rebase(this.base, this.draft, next);
    this.base = next;
    this.leave.rebase(next);
    if (this.draft.interval_minutes !== interval) this.readInterval();
    this.queuePreview();
  }

  private readInterval(): void {
    this.custom = !(PRESET_INTERVALS as readonly number[]).includes(this.draft.interval_minutes);
    this.unit = this.draft.interval_minutes % 60 === 0 ? "h" : "min";
  }

  /** The stored record that still is this frame's own setting: its status and its times are the ones to read. */
  protected liveId(): string | undefined {
    const id = this.origin.ownId;
    return aimedAt(this.store.value.state.rotations, id, this.draftDevice) ? id : undefined;
  }

  /** The slideshow this editor saves over was deleted or moved elsewhere: saving creates one again, and says so first. */
  protected gone(): boolean {
    const id = this.origin.ownId;
    return this.open && !this.saving && !!id && !aimedAt(this.store.value.state.rotations, id, this.draftDevice);
  }

  /** The frame page switched to another frame while the editor is open: a clean draft starts again, a changed one is dropped and says so. */
  private followSwitch(): void {
    if (!this.isDirty()) return this.begin();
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
    draft = ownDraft(draft, this.deviceId);
    // a setting that does not exist yet starts without times: it is not the wall's, and the "Wann" row says so
    if (!ownId) draft = { ...draft, rules: [], outside: "hold", conditions: [] };
    this.origin = { shows, ownId, replaceIds, before };
    this.draftDevice = this.deviceId;
    this.aimed = !!this.liveId();
    this.draft = this.base = draft;
    this.seen = before.find((r) => r.id === ownId);
    this.off = false;
    this.leave.mark();
    this.readInterval();
    this.error = "";
    this.preview = null;
    this.saving = false;
    this.pickerOpen = false;
    this.switched = false;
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

  /** The draft differs from the one the editor opened with. */
  isDirty(): boolean {
    return this.leave.isDirty();
  }

  /** The page leaves on its own (a tab, the browser's back): true closes the editor, the draft given up. */
  async requestLeave(): Promise<boolean> {
    const leave = await this.leave.ask();
    if (leave) this.close();
    return leave;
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
    const id = movedAway(this.store.value.state.rotations, this.origin.ownId, this.draftDevice) ? undefined : this.origin.ownId;
    const own = this.origin.before.find((r) => r.id === id);
    return {
      ...(id ? { id } : {}),
      target_type: "frame",
      target_id: this.draftDevice,
      replaces_place: true,
      mode: this.draft.mode,
      source: this.draft.source,
      album_ids: ids,
      album_id: ids[0] ?? "",
      order: this.draft.source === "frame" ? "sequential" : this.draft.order,
      interval_minutes: this.draft.interval_minutes,
      ...savableTimes(this.draft, known),
      conditions: this.draft.conditions ?? [],
      enabled: !this.off,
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
    const go = (): void => void emit(this, "af-navigate", href);
    if (this.isDirty()) this.leave.request(go);
    else go();
  }

  protected cancel(): void {
    if (!this.saving) this.leave.request();
  }

  protected async save(): Promise<boolean | void> {
    if (this.blocked() || this.saving) return;
    const store = this.store.value;
    const device = this.draftDevice;
    if (!(await this.commitDay())) return false;
    // Statisch with nothing that runs and nothing stored changes nothing
    if (this.draft.mode === "static" && this.origin.shows.kind === "none") return this.close();
    // what was moved elsewhere is neither replaced nor brought back by the undo
    const before = this.origin.before.filter((r) => aimedAt(store.state.rotations, r.id, device));
    const replace = this.origin.replaceIds.filter((id) => before.some((r) => r.id === id));
    try {
      await store.actions.saveFrameShows(device, this.payload(), replace);
      const undo = replace.length > 0 ? { label: t("shows.ed.undo"), run: () => void this.restore(before) } : undefined;
      store.toast(t("term.saved"), { tone: "green", ...(undo ? { action: undo } : {}) });
      if (this.draftDevice === device) this.close();
    } catch (e) {
      this.error = e instanceof ApiError ? t("sched.ed.saveFailedWhy", { reason: errorReason(e) }) : t("sched.ed.saveFailed");
      this.saving = false;
      return false;
    }
  }

  /** A started day is written before the editor closes; false keeps it open, the guard says why. */
  private async commitDay(): Promise<boolean> {
    this.saving = true;
    this.error = "";
    const done = await this.day.commit();
    if (!done) this.saving = false;
    return done;
  }

  protected async restore(rotations: Rotation[]): Promise<void> {
    const store = this.store.value;
    try {
      await store.actions.restoreRotations(rotations);
    } catch (err) {
      store.toast(`${t("sched.toast.saveFailed")} ${errorReason(err)}`, { tone: "red" });
    }
  }

  /** "Wieder wie die Wand": the own setting goes, the wall decides again. */
  protected async backToWall(): Promise<void> {
    const store = this.store.value;
    const own = this.origin.before;
    const walls = this.origin.shows.kind === "own" ? this.origin.shows.replacesWalls : [];
    if (own.length === 0 || this.saving) return;
    if (!(await this.commitDay())) return;
    try {
      for (const r of own) await store.actions.deleteRotation(r.id);
      store.toast(t("shows.ed.backToWallDone", { frame: store.frameName(this.draftDevice), wall: walls.map((p) => p.name).join(", ") }), {
        tone: "green",
        action: { label: t("shows.ed.undo"), run: () => void this.restore(own) },
      });
      this.close();
    } catch (e) {
      this.error = e instanceof ApiError ? t("sched.ed.saveFailedWhy", { reason: errorReason(e) }) : t("sched.ed.saveFailed");
      this.saving = false;
    }
  }
}
