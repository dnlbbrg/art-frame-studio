/**
 * Pure logic of the library view: routes, justified rows and virtual windows, fit, selection,
 * crop windows, send pairing, upload checks, sorting and the Spectra 6 approximation.
 * Nothing here touches the DOM, so every rule is covered by Vitest.
 */
import type { DeliveryEntry, FrameEntry, FrameSyncState, FrameSyncStatus, Home, ImageEntry } from "../../api/contract";
import { EMPTY_HOME } from "../../data/house";
import { storedChip, type TileChip } from "./copies";
import { formatClock, formatNumber, t, untilMidnight } from "../../i18n";
import { SIZE } from "../../styles/sizes";
import type { LibraryQuery, LibraryView } from "../../data/store";
import type { MenuItem } from "../../components/af-menu";

/* ---------------------------------------------------------------- routes */

export type Source = "upload" | "media_source";

/** Which part of the library a list shows. */
export interface Scope {
  view: LibraryView;
  album: string | null;
  source: Source | null;
  /** One frame's pictures (only with the imports view): device id. */
  frame?: string | null;
}

export type LibraryRoute = { kind: "list"; scope: Scope } | { kind: "viewer"; id: string } | { kind: "studio"; id: string };

export const ALL_SCOPE: Scope = { view: "all", album: null, source: null };

/** Parse the path segments after `/library`. Unknown paths show the whole library. */
export function parseLibraryRoute(params: readonly string[]): LibraryRoute {
  const [head, arg, tail] = params;
  switch (head) {
    case "album":
      return arg ? { kind: "list", scope: { view: "all", album: arg, source: null } } : { kind: "list", scope: ALL_SCOPE };
    case "trash":
      return { kind: "list", scope: { view: "trash", album: null, source: null } };
    case "imports":
      return { kind: "list", scope: arg ? { view: "imports", album: null, source: null, frame: arg } : { view: "imports", album: null, source: null } };
    case "source":
      return arg === "upload" || arg === "media_source" ? { kind: "list", scope: { view: "all", album: null, source: arg } } : { kind: "list", scope: ALL_SCOPE };
    case "image":
      if (!arg) return { kind: "list", scope: ALL_SCOPE };
      return tail === "studio" ? { kind: "studio", id: arg } : { kind: "viewer", id: arg };
    default:
      return { kind: "list", scope: ALL_SCOPE };
  }
}

export function scopeHref(base: string, scope: Scope): string {
  if (scope.album) return `${base}/library/album/${encodeURIComponent(scope.album)}`;
  if (scope.view === "trash") return `${base}/library/trash`;
  if (scope.view === "imports") return scope.frame ? `${base}/library/imports/${encodeURIComponent(scope.frame)}` : `${base}/library/imports`;
  if (scope.source) return `${base}/library/source/${scope.source}`;
  return `${base}/library`;
}

export const imageHref = (base: string, id: string): string => `${base}/library/image/${encodeURIComponent(id)}`;
/** Where the editor returns to: `back` (where it came from), `send` (the send dialog), `frame` (a frame's detail). */
export type StudioReturn = "back" | "send" | "frame";
export interface StudioQuery {
  /** Target ids: frame device ids, `portrait`, `landscape`. */
  for: string[];
  tool: "crop" | "light" | "finish" | null;
  return: StudioReturn;
}

export function studioHref(base: string, id: string, query: Partial<StudioQuery> = {}): string {
  const q = new URLSearchParams();
  if (query.for?.length) q.set("for", query.for.join(","));
  if (query.tool) q.set("tool", query.tool);
  if (query.return && query.return !== "back") q.set("return", query.return);
  const s = q.toString();
  return `${imageHref(base, id)}/studio${s ? `?${s}` : ""}`;
}

/** Read the editor's query; unknown values fall back to the defaults. */
export function parseStudioQuery(query: Record<string, string> | undefined): StudioQuery {
  const tool = query?.tool;
  const ret = query?.return;
  return {
    for: (query?.for ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
    tool: tool === "crop" || tool === "light" || tool === "finish" ? tool : null,
    return: ret === "send" || ret === "frame" ? ret : "back",
  };
}

export function scopeId(scope: Scope): string {
  if (scope.album) return `album:${scope.album}`;
  if (scope.view === "imports" && scope.frame) return `frame:${scope.frame}`;
  if (scope.view !== "all") return scope.view;
  return scope.source ? `source:${scope.source}` : "all";
}

export function scopeQuery(scope: Scope, search: string): LibraryQuery {
  const q: LibraryQuery = { view: scope.view, album: scope.album, query: search.trim() };
  return scope.view === "imports" && scope.frame ? { ...q, frame: scope.frame } : q;
}

/* ---------------------------------------------------------------- frame pictures */

/** A rail row per frame under "Von Rahmen" (only with two or more frames). */
export interface FrameRailRow {
  id: string;
  label: string;
  /** Library copies of the frame's pictures; undefined until the status arrived. */
  count?: number;
  /** Downloads are running: the row shows a spinner in place of its count. */
  busy: boolean;
}

export function frameRows(frames: readonly FrameEntry[], sync: Readonly<Record<string, FrameSyncStatus>>): FrameRailRow[] {
  if (frames.length < 2) return [];
  return frames.map((f) => {
    const status = sync[f.info.device_id];
    return { id: `frame:${f.info.device_id}`, label: f.info.name, count: status?.imported, busy: status?.state === "syncing" };
  });
}

/** "Von Rahmen" shows a spinner in place of its count only while every frame is syncing. */
export function importsBusy(frames: readonly FrameEntry[], sync: Readonly<Record<string, FrameSyncStatus>>): boolean {
  return frames.length > 0 && frames.every((f) => sync[f.info.device_id]?.state === "syncing");
}

/** Which state the "Von Rahmen" scope reports when frames disagree, strongest first. */
const SYNC_RANK: FrameSyncState[] = ["failed", "budget", "syncing", "waiting", "signed_out", "current_only", "done"];

/** One status for all frames: the strongest state, counts summed, the latest check and the earliest retry. */
export function aggregateSync(statuses: readonly FrameSyncStatus[]): FrameSyncStatus | null {
  if (!statuses.length) return null;
  const state = SYNC_RANK.find((s) => statuses.some((x) => x.state === s)) ?? "done";
  const sum = (k: "done" | "total" | "imported" | "removed" | "failed"): number => statuses.reduce((n, x) => n + x[k], 0);
  const synced = statuses
    .map((x) => x.synced_at)
    .filter((x): x is string => !!x)
    .sort();
  const retry = statuses
    .filter((x) => x.state === state)
    .map((x) => x.retry_at)
    .filter((x): x is string => !!x)
    .sort();
  return {
    state,
    done: sum("done"),
    total: sum("total"),
    imported: sum("imported"),
    removed: sum("removed"),
    failed: sum("failed"),
    synced_at: synced[synced.length - 1] ?? null,
    retry_at: retry[0] ?? null,
  };
}

export type SyncAction = "retry" | "connect";

/** The quiet line about copying the frames' pictures: a string key, its parameters and an admin action. */
export interface SyncLine {
  key: string;
  params: Record<string, string | number>;
  action?: SyncAction;
}

/**
 * The sync line for a scope: one frame's status in its own scope, all frames otherwise. Null while
 * the bootstrap has no sync status yet (the line then renders nothing).
 */
export function syncLine(scope: Scope, frames: readonly FrameEntry[], sync: Readonly<Record<string, FrameSyncStatus>>, admin: boolean): SyncLine | null {
  const own = scope.frame ? frames.filter((f) => f.info.device_id === scope.frame) : frames;
  const known = own.filter((f) => sync[f.info.device_id]);
  const status = aggregateSync(known.map((f) => sync[f.info.device_id]!));
  if (!status) return null;
  const single = scope.frame ? own[0]?.info.name : undefined;
  const failing = known.filter((f) => sync[f.info.device_id]!.state === "failed");
  switch (status.state) {
    case "waiting":
      return { key: "lib.sync.waiting", params: {} };
    case "syncing":
      return single
        ? { key: "lib.sync.syncingFrame", params: { frame: single, done: status.done, total: status.total } }
        : { key: "lib.sync.syncing", params: { done: status.done, total: status.total } };
    case "done":
      return { key: "lib.sync.done", params: { time: formatClock(status.synced_at ?? Date.now()) } };
    case "current_only":
      return admin ? { key: "lib.sync.currentOnly", params: {}, action: "connect" } : { key: "lib.sync.currentOnly", params: {} };
    case "signed_out":
      return { key: "lib.sync.signedOut", params: {} };
    case "failed": {
      // Each count belongs to its own frame: one failing frame is named, several are counted.
      const n = failing.reduce((sum, f) => sum + sync[f.info.device_id]!.failed, 0);
      const time = status.retry_at ? formatClock(status.retry_at) : "";
      const line: SyncLine =
        failing.length > 1
          ? { key: "lib.sync.failedMany", params: { frames: failing.length, n, time } }
          : { key: "lib.sync.failed", params: { frame: failing[0]?.info.name ?? single ?? "", n, time } };
      return admin ? { ...line, action: "retry" } : line;
    }
    case "budget":
      return { key: "lib.sync.budget", params: {} };
  }
}

/** The text of a sync line in the current language. */
export function syncText(line: SyncLine): string {
  return t(line.key, line.params);
}

/** "Sofa (Wohnzimmer)": a frame's name with its Home Assistant room, the name alone without one. */
export function frameWithRoom(frame: FrameEntry, home: Home): string {
  const room = frame.info.area_id ? home.areas.find((a) => a.area_id === frame.info.area_id)?.name : undefined;
  return room ? `${frame.info.name} (${room})` : frame.info.name;
}

/**
 * The frame chip of a tile: the frame that shows the picture now (by id, so untitled copies match too), else the frames
 * whose album holds it ("auf Sofa"), in the frames' scopes that it left a frame's album. The hint is the tooltip and the
 * accessible name ("Gerade auf Sofa (Wohnzimmer) und Flur"); a frame without a room shows its name alone. */
export function frameChip(image: ImageEntry, frames: readonly FrameEntry[], scope: Scope, home: Home = EMPTY_HOME): Required<Omit<TileChip, "short">> | null {
  const showing = frames.filter((f) => f.current_image_id === image.id);
  if (showing.length) {
    const names = showing.map((f) => f.info.name);
    const text = names.length === 1 ? names[0]! : `${names[0]!} +${names.length - 1}`;
    return { text, hint: t("lib.onFrames", { list: joinList(showing.map((f) => frameWithRoom(f, home))) }) };
  }
  if (scope.view !== "imports") return storedChip(image, frames, (f) => frameWithRoom(f, home), joinList);
  const gone = (image.origins ?? []).find((o) => o.removed_at && (!scope.frame || o.device_id === scope.frame));
  if (!gone) return null;
  const name = frames.find((f) => f.info.device_id === gone.device_id)?.info.name;
  return { text: t("lib.chip.removed"), hint: name ? t("lib.chip.removedHint", { frame: name }) : t("lib.chip.removed") };
}

/** What the page header shows for a scope: its title and what the fact line under it reports. */
export interface ScopeHeader {
  title: "library" | "album" | "trash" | "imports" | Source;
  fact: "library" | "count" | "hits" | "trash" | "imports";
}

/**
 * The header names the open scope: an album shows its own name and its count
 * at once (also "0 Bilder"), the trash and the frame imports explain themselves, a search reports
 * its hits.
 */
export function scopeHeader(scope: Scope, searching: boolean): ScopeHeader {
  const title: ScopeHeader["title"] = scope.album ? "album" : scope.view !== "all" ? scope.view : (scope.source ?? "library");
  if (searching) return { title, fact: "hits" };
  if (scope.view === "trash" || scope.view === "imports") return { title, fact: scope.view };
  return { title, fact: title === "library" ? "library" : "count" };
}

export type SelectionAction = "send" | "album" | "trash" | "restore" | "purge";

/**
 * The actions of one album: the rail's row menu on wide and the album page's menu where no rail shows
 * (phone, tablet). Rename, cover and delete are admin commands.
 */
export function albumMenuItems(admin: boolean, selectedOne: boolean, canZip = false): MenuItem[] {
  const items: MenuItem[] = [];
  // the pencil, as every rename in the panel (the "edit" icon is the editor's move cross)
  if (admin) items.push({ id: "rename", label: t("lib.rail.rename"), icon: "pencil" });
  if (admin && selectedOne) items.push({ id: "cover", label: t("lib.rail.cover"), icon: "check" });
  if (canZip) items.push({ id: "zip", label: t("lib.rail.zip"), icon: "download" });
  if (admin) items.push({ id: "delete", label: t("lib.rail.delete"), icon: "trash", destructive: true });
  return items;
}

/** The actions of the selection bar: send, album and trash in the library, restore and purge in the trash. */
export function selectionActions(trash: boolean, admin: boolean): SelectionAction[] {
  // restore and purge are admin commands (websocket require_admin), so a non-admin has nothing to do in the trash
  if (trash) return admin ? ["restore", "purge"] : [];
  return admin ? ["send", "album", "trash"] : ["send", "album"];
}

/* ---------------------------------------------------------------- sorting and filtering */

export type SortId = "relevance" | "newest" | "oldest" | "title" | "shown";

/** Text without case or accents, "_" read as a space: the search rule of the backend (library_text.py `fold`). */
export function foldText(text: string): string {
  return text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/ß/g, "ss").replace(/_/g, " ");
}

/** True when every word of the search is in the title the tile shows. */
export function titleHit(image: ImageEntry, query: string): boolean {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  const title = foldText(image.title || t("common.untitled"));
  return words.length > 0 && words.every((w) => title.includes(w));
}

const collator = new Intl.Collator(["de", "en"], { sensitivity: "base", numeric: true });

/**
 * Sort the loaded pages. shortcut: the list command has no sort parameter, so this orders what is
 * loaded; upgrade when the backend sorts and paginates by it.
 */
export function sortImages(images: readonly ImageEntry[], sort: SortId, deliveries: readonly DeliveryEntry[] = [], query = ""): ImageEntry[] {
  const list = [...images];
  const time = (i: ImageEntry): number => Date.parse(i.created_at) || 0;
  switch (sort) {
    case "relevance": {
      // title hits first, then the hits in other fields; newest first within each
      const hits = new Set(list.filter((i) => titleHit(i, query)).map((i) => i.id));
      return list.sort((a, b) => Number(hits.has(b.id)) - Number(hits.has(a.id)) || time(b) - time(a));
    }
    case "oldest":
      return list.sort((a, b) => time(a) - time(b));
    case "title":
      return list.sort((a, b) => collator.compare(a.title ?? "￿", b.title ?? "￿"));
    case "shown": {
      const last = new Map<string, number>();
      for (const d of deliveries) {
        if (d.phase !== "shown") continue;
        last.set(d.image_id, Math.max(last.get(d.image_id) ?? 0, Date.parse(d.updated_at) || 0));
      }
      return list.sort((a, b) => (last.get(b.id) ?? 0) - (last.get(a.id) ?? 0) || time(b) - time(a));
    }
    default:
      return list.sort((a, b) => time(b) - time(a));
  }
}

export function trashDaysLeft(trashedAt: string | null, now: number): number {
  if (!trashedAt) return 30;
  const age = Math.floor((now - Date.parse(trashedAt)) / 86_400_000);
  return Math.max(0, 30 - Math.max(0, age));
}

/* ---------------------------------------------------------------- grid geometry */

/** Pictures render in full below this count; beyond it only the rows near the viewport (two screens each side). */
export const VIRTUAL_THRESHOLD = 120;

/** The numbers of the justified rows (lengths come from `SIZE`). */
const ROWS = {
  /** A row may be at most this many times the target height, wide and narrow. */
  stretch: 1.3,
  stretchNarrow: 1.4,
  /** Pictures per row. */
  maxPer: 8,
  maxPerNarrow: 4,
  maxPerPinch: 6,
  minPerNarrow: 2,
  minPerPinch: 3,
  /** Minimum cell width: pixels wide, share of the grid width on a phone. */
  minWidth: 96,
  minShareNarrow: 0.22,
  minSharePinch: 0.14,
  /** A shown ratio is clamped to 1 : 2 and 3.2 : 1. */
  aspectMin: 0.5,
  aspectMax: 3.2,
  /** A narrow cell below the minimum width adds this to the row's cost. */
  thinPenalty: 2,
  /** A panorama row on the phone is drawn between these shares of the target height. */
  panoMin: 0.85,
  panoMax: 1.15,
  /** Width of the grid from which the wide target applies. */
  wideFrom: 1000,
  /** The ratio of an upload, a skeleton or a picture without a size. */
  fallbackAspect: 3 / 4,
} as const;

/** A cell narrower than this shows the crop hint as its one word ("Beschnitten"); the sentence would not fit. */
export const SLIM_CELL = 200;

export type Format = "portrait" | "landscape" | "square" | "pano";

/** The format of a picture by its true ratio: a tall strip is portrait, never a panorama. */
export function formatOf(aspect: number): Format {
  if (aspect >= 2) return "pano";
  if (aspect > 1.1) return "landscape";
  if (aspect >= 0.9) return "square";
  return "portrait";
}

/** True ratio (width / height) of a picture, 3 : 4 when it has no size yet. */
export function trueAspect(image: { width?: number | null; height?: number | null }): number {
  return image.width && image.height ? image.width / image.height : ROWS.fallbackAspect;
}

/** The ratio a cell shows: the true ratio clamped to 1 : 2 and 3.2 : 1 (cover with the focal point beyond that). */
export function shownAspect(image: { width?: number | null; height?: number | null }): number {
  return Math.min(ROWS.aspectMax, Math.max(ROWS.aspectMin, trueAspect(image)));
}

export interface GridOpts {
  width: number;
  narrow: boolean;
  /** Narrow only: the pinch density of five columns. */
  pinch?: boolean;
}

export interface Cell {
  /** Index into the list that went in. */
  index: number;
  row: number;
  /** Position in display order (rows left to right, top to bottom). */
  pos: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Row {
  /** Top of the picture band, relative to the grid. */
  top: number;
  /** Picture height. */
  h: number;
  cells: Cell[];
  pano: boolean;
}

export interface RowLayout {
  width: number;
  gap: number;
  captionH: number;
  rowGap: number;
  target: number;
  rows: Row[];
  /** Every cell in display order. */
  cells: Cell[];
  /** Height of the whole grid. */
  total: number;
}

interface RowParams {
  width: number;
  gap: number;
  target: number;
  stretch: number;
  minPer: number;
  maxPer: number;
  minW: number;
  narrow: boolean;
}

/** The pictures-per-row break of one run, chosen for the whole run at once (cost `ln(h / target)^2`). */
function breakRun(aspects: readonly number[], p: RowParams, limit: boolean, loneRows: boolean): number[] | null {
  const n = aspects.length;
  const best = new Array<number>(n + 1).fill(Infinity);
  const from = new Array<number>(n + 1).fill(-1);
  best[0] = 0;
  const prefix = [0];
  for (const a of aspects) prefix.push(prefix[prefix.length - 1]! + a);
  for (let i = 1; i <= n; i += 1) {
    for (let k = 1; k <= Math.min(p.maxPer, i); k += 1) {
      const j = i - k;
      if (best[j] === Infinity) continue;
      const last = i === n;
      if (p.narrow && !loneRows && k < p.minPer && !last) continue;
      const h = (p.width - p.gap * (k - 1)) / (prefix[i]! - prefix[j]!);
      let cost: number;
      if (last && h > p.target) cost = 0;
      else {
        if (limit && h > p.target * p.stretch) continue;
        cost = Math.log(h / p.target) ** 2;
      }
      const used = last && h > p.target ? p.target : h;
      if (Math.min(...aspects.slice(j, i)) * used < p.minW) cost += ROWS.thinPenalty;
      if (best[j]! + cost < best[i]!) {
        best[i] = best[j]! + cost;
        from[i] = j;
      }
    }
  }
  if (best[n] === Infinity) return null;
  const sizes: number[] = [];
  for (let i = n; i > 0; i = from[i]!) sizes.unshift(i - from[i]!);
  return sizes;
}

/**
 * Justified rows: one height per row, each picture at its shown ratio, every full row
 * flush with both edges, the last row left aligned at the target height. On the phone a panorama has a row of its
 * own; one that arrives behind a single open picture waits until the run has two (the only reordering).
 * `aspects` are shown ratios; the result's cells carry the index into that list.
 */
export function justifyRows(aspects: readonly number[], opts: GridOpts): RowLayout {
  const { width, narrow } = opts;
  const pinch = !!opts.pinch && narrow;
  const gap = narrow ? SIZE.gapNarrow : SIZE.gap;
  const rowGap = narrow ? SIZE.gapNarrow : SIZE.stripGap;
  const captionH = narrow ? 0 : SIZE.tileCaption;
  const target = narrow ? Math.round(width * (pinch ? SIZE.rowTargetPinch : SIZE.rowTargetNarrow)) : width >= ROWS.wideFrom ? SIZE.rowTarget : SIZE.rowTargetMedium;
  const params: RowParams = {
    width,
    gap,
    target,
    stretch: narrow ? ROWS.stretchNarrow : ROWS.stretch,
    minPer: narrow ? (pinch ? ROWS.minPerPinch : ROWS.minPerNarrow) : 1,
    maxPer: narrow ? (pinch ? ROWS.maxPerPinch : ROWS.maxPerNarrow) : ROWS.maxPer,
    minW: narrow ? width * (pinch ? ROWS.minSharePinch : ROWS.minShareNarrow) : ROWS.minWidth,
    narrow,
  };
  // runs of pictures between panoramas (phone only); a panorama is a run of its own
  type Run = { pano: boolean; items: number[] };
  const runs: Run[] = [];
  const isPano = (i: number): boolean => narrow && formatOf(aspects[i]!) === "pano";
  let open: number[] = [];
  let waiting: number[] = [];
  const flush = (): void => {
    if (open.length) runs.push({ pano: false, items: open });
    for (const i of waiting) runs.push({ pano: true, items: [i] });
    open = [];
    waiting = [];
  };
  for (let i = 0; i < aspects.length; i += 1) {
    if (isPano(i)) {
      if (open.length === 1) waiting.push(i);
      else {
        flush();
        runs.push({ pano: true, items: [i] });
      }
    } else {
      open.push(i);
      if (waiting.length && open.length >= 2) flush();
    }
  }
  flush();

  const rows: Row[] = [];
  const cells: Cell[] = [];
  let top = 0;
  const place = (items: number[], h: number, widths: number[], pano: boolean): void => {
    const row: Row = { top, h, cells: [], pano };
    let x = 0;
    items.forEach((index, k) => {
      const cell: Cell = { index, row: rows.length, pos: cells.length, x, y: top, w: widths[k]!, h };
      row.cells.push(cell);
      cells.push(cell);
      x += widths[k]! + gap;
    });
    rows.push(row);
    top += h + captionH + rowGap;
  };
  for (const run of runs) {
    if (run.pano) {
      const a = aspects[run.items[0]!]!;
      place(run.items, Math.round(Math.min(target * ROWS.panoMax, Math.max(target * ROWS.panoMin, width / a))), [width], true);
      continue;
    }
    const as = run.items.map((i) => aspects[i]!);
    const sizes = breakRun(as, params, true, false) ?? breakRun(as, params, false, false) ?? breakRun(as, params, false, true) ?? as.map(() => 1);
    let at = 0;
    sizes.forEach((k, r) => {
      const items = run.items.slice(at, at + k);
      const sum = as.slice(at, at + k).reduce((s, a) => s + a, 0);
      const natural = (width - gap * (k - 1)) / sum;
      const lastRow = r === sizes.length - 1;
      const short = lastRow && natural > target;
      const h = Math.round(short ? target : natural);
      const widths: number[] = [];
      let used = 0;
      items.forEach((_, c) => {
        const w = c === k - 1 && !short ? width - used - gap * (k - 1) : Math.round(as[at + c]! * h);
        widths.push(w);
        used += w;
      });
      place(items, h, widths, false);
      at += k;
    });
  }
  const total = rows.length ? top - rowGap : 0;
  return { width, gap, captionH, rowGap, target, rows, cells, total };
}

/** The rows to render: row indices `start` to `end` (exclusive) and the space above and below them. */
export interface Window {
  start: number;
  end: number;
  topPad: number;
  bottomPad: number;
}

/** First row whose band (picture and caption) ends below `y`. */
function rowAt(layout: RowLayout, y: number): number {
  let lo = 0;
  let hi = layout.rows.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const r = layout.rows[mid]!;
    if (r.top + r.h + layout.captionH + layout.rowGap <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Rows to render. `scrollTop` is relative to the top of the grid. Up to 120 cells everything renders; beyond
 * that the rows inside the viewport plus two screens on each side (binary search over the row tops).
 */
export function visibleWindow(layout: RowLayout, scrollTop: number, viewport: number, overscan = 2): Window {
  const n = layout.rows.length;
  if (layout.cells.length <= VIRTUAL_THRESHOLD || n === 0) return { start: 0, end: n, topPad: 0, bottomPad: 0 };
  const first = rowAt(layout, Math.max(0, scrollTop - overscan * viewport));
  const last = Math.max(first, rowAt(layout, scrollTop + viewport * (1 + overscan)));
  const firstRow = layout.rows[first]!;
  const lastRow = layout.rows[last]!;
  const bottom = lastRow.top + lastRow.h + layout.captionH;
  return { start: first, end: last + 1, topPad: firstRow.top, bottomPad: Math.max(0, layout.total - bottom) };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The cell at display position `pos`. */
export function cellRect(layout: RowLayout, pos: number): Rect {
  const c = layout.cells[pos]!;
  return { x: c.x, y: c.y, w: c.w, h: c.h };
}

/** Display position of the picture under a grid-relative point, or -1 on a gap or a caption. Tests the row first, then its cells. */
export function indexAt(layout: RowLayout, x: number, y: number): number {
  if (!layout.rows.length || y < 0) return -1;
  const row = layout.rows[rowAt(layout, y)]!;
  if (y < row.top || y > row.top + row.h) return -1;
  const cell = row.cells.find((c) => x >= c.x && x <= c.x + c.w);
  return cell ? cell.pos : -1;
}

/** Display positions of the pictures intersecting a grid-relative rectangle (marquee). */
export function indicesInRect(layout: RowLayout, rect: Rect): number[] {
  const out: number[] = [];
  if (!layout.rows.length) return out;
  for (let r = rowAt(layout, rect.y); r < layout.rows.length; r += 1) {
    const row = layout.rows[r]!;
    if (row.top >= rect.y + rect.h) break;
    if (row.top + row.h <= rect.y) continue;
    for (const c of row.cells) if (rect.x < c.x + c.w && rect.x + rect.w > c.x) out.push(c.pos);
  }
  return out;
}

/**
 * Next display position for an arrow key: Left and Right in order, Up and Down to the row above or below at the
 * cell whose centre is closest to the current one (a first row stays), Home and End to the ends.
 */
export function moveFocus(layout: RowLayout, pos: number, key: string): number {
  const count = layout.cells.length;
  if (!count) return pos;
  const cur = layout.cells[Math.min(pos, count - 1)]!;
  if (key === "ArrowLeft") return Math.max(0, pos - 1);
  if (key === "ArrowRight") return Math.min(count - 1, pos + 1);
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key !== "ArrowUp" && key !== "ArrowDown") return pos;
  const row = layout.rows[cur.row + (key === "ArrowUp" ? -1 : 1)];
  if (!row) return pos;
  const mid = cur.x + cur.w / 2;
  let best = row.cells[0]!;
  for (const c of row.cells) if (Math.abs(c.x + c.w / 2 - mid) < Math.abs(best.x + best.w / 2 - mid)) best = c;
  return best.pos;
}

/* ---------------------------------------------------------------- fit */

/** Share of a picture of `aspect` that a frame screen of `orientation` shows when it fills the screen. */
export function keepOn(aspect: number, orientation: Orientation): number {
  const s = orientation === "portrait" ? 3 / 4 : 4 / 3;
  return Math.min(aspect, s) / Math.max(aspect, s);
}

/** A share of this or more counts as fitting: the frame shows the picture (almost) whole. */
const FITS_FROM = 0.8;

export interface FitShare {
  orientation: Orientation;
  share: number;
  fits: boolean;
}

/** One entry per orientation that at least one frame hangs in, portrait first. */
export function fitShares(aspect: number, frames: readonly { info: { mounting: number } }[]): FitShare[] {
  const hung = new Set(frames.map((f) => orientationOfMounting(f.info.mounting)));
  return (["portrait", "landscape"] as const)
    .filter((o) => hung.has(o))
    .map((orientation) => {
      const share = keepOn(aspect, orientation);
      return { orientation, share, fits: share >= FITS_FROM };
    });
}

/** How a frame of this orientation shows a picture of `aspect` with Füllen: the words the viewer and the send rows use. */
export function fitWord(aspect: number, orientation: Orientation): string {
  const share = keepOn(aspect, orientation);
  return t(share >= 0.995 ? "lib.fit.whole" : share >= FITS_FROM ? "lib.fit.almost" : "lib.fit.cropped");
}

/**
 * The tile's crop hint: a sentence only when every frame crops the picture hard, so no frame shows it (almost)
 * whole. A picture that suits at least one frame gets no hint: with frames in both orientations every picture is
 * cropped somewhere, and the viewer and the send dialog name the frames.
 */
export function cropHint(aspect: number, frames: readonly { info: { mounting: number } }[]): string {
  const shares = fitShares(aspect, frames);
  if (!shares.length || shares.some((s) => s.fits)) return "";
  return t("lib.fit.hint", { n: frames.length });
}

/** What a selection holds by format, in the order portrait, landscape, square, panorama. */
export function mixCounts(aspects: readonly number[]): Record<Format, number> {
  const out: Record<Format, number> = { portrait: 0, landscape: 0, square: 0, pano: 0 };
  for (const a of aspects) out[formatOf(a)] += 1;
  return out;
}

/** "1 hoch und 2 quer", "1 hoch, 1 quer und 1 Panorama": the mix of a selection, never a comma next to "und". */
export function mixSummary(counts: Record<Format, number>): string {
  const parts = (["portrait", "landscape", "square", "pano"] as const).filter((f) => counts[f] > 0).map((f) => t(`lib.mix.${f}`, { n: counts[f] }));
  return joinList(parts);
}

/** "A", "A und B", "A, B und C" in the current language. */
export function joinList(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} ${t("lib.and")} ${parts[parts.length - 1]!}`;
}

/* ---------------------------------------------------------------- selection */

/** Ids between two items of an ordered list, both included (Shift click). */
export function idRange(ids: readonly string[], a: string, b: string): string[] {
  const i = ids.indexOf(a);
  const j = ids.indexOf(b);
  if (i < 0 || j < 0) return j >= 0 ? [b] : [];
  return ids.slice(Math.min(i, j), Math.max(i, j) + 1);
}

export function toggled(set: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

/* ---------------------------------------------------------------- crop */

export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * The part of the source (fractions 0..1) that a box of `boxAspect` (width / height) shows when
 * the image covers it, centred on the focal point and zoomed in by `zoom` (1 to 3).
 */
export function coverCrop(srcW: number, srcH: number, boxAspect: number, focal: readonly [number, number], zoom = 1): Crop {
  const srcAspect = srcW / srcH;
  const z = Math.max(1, zoom);
  const w = (srcAspect > boxAspect ? boxAspect / srcAspect : 1) / z;
  const h = (srcAspect > boxAspect ? 1 : srcAspect / boxAspect) / z;
  return { x: clamp(focal[0] - w / 2, 0, 1 - w), y: clamp(focal[1] - h / 2, 0, 1 - h), w, h };
}

/** CSS box (percent of the viewing box) that places the full image so `crop` fills the box. */
export function cropStyle(crop: Crop): string {
  return `width:${(100 / crop.w).toFixed(3)}%;height:${(100 / crop.h).toFixed(3)}%;left:${((-crop.x / crop.w) * 100).toFixed(3)}%;top:${((-crop.y / crop.h) * 100).toFixed(3)}%`;
}

export interface ContainBox {
  w: number;
  h: number;
}

/** Size of the image inside a box when it is fitted whole, as fractions of the box. */
export function containFit(srcW: number, srcH: number, boxAspect: number): ContainBox {
  const srcAspect = srcW / srcH;
  return srcAspect > boxAspect ? { w: 1, h: boxAspect / srcAspect } : { w: srcAspect / boxAspect, h: 1 };
}

/** Frame screens are 1200 x 1600 pixels (20.3 x 27.0 cm); rotated frames swap the sides. */
export const SCREEN = { w: 1200, h: 1600, cmW: 20.3, cmH: 27.0 } as const;

export type Orientation = "portrait" | "landscape";

export function orientationOfMounting(mounting: number): Orientation {
  return mounting === 90 || mounting === 270 ? "landscape" : "portrait";
}

export function screenFor(o: Orientation): { w: number; h: number; cmW: number; cmH: number } {
  return o === "portrait" ? { ...SCREEN } : { w: SCREEN.h, h: SCREEN.w, cmW: SCREEN.cmH, cmH: SCREEN.cmW };
}

/** Aspect (width / height) of the picture area inside a mat of `matPercent` of the shorter side. */
export function innerAspect(o: Orientation, matPercent: number): number {
  const s = screenFor(o);
  const m = (Math.min(Math.max(matPercent, 0), 40) / 100) * Math.min(s.w, s.h);
  return (s.w - 2 * m) / (s.h - 2 * m);
}

/* ---------------------------------------------------------------- send */

export interface SendPlan {
  ok: boolean;
  /** `image_ids` is 1, or at most the number of targets, paired in order. */
  pairs: { imageId: string; deviceId: string }[];
  reason: "none" | "no-targets" | "too-many-images";
}

/** Pair images with targets: one image goes to every target, several images pair in list order. */
export function planSend(imageIds: readonly string[], targets: readonly string[]): SendPlan {
  if (targets.length === 0) return { ok: false, pairs: [], reason: "no-targets" };
  if (imageIds.length > targets.length) return { ok: false, pairs: [], reason: "too-many-images" };
  if (imageIds.length === 1) return { ok: true, pairs: targets.map((deviceId) => ({ imageId: imageIds[0]!, deviceId })), reason: "none" };
  return { ok: true, pairs: imageIds.map((imageId, i) => ({ imageId, deviceId: targets[i]! })), reason: "none" };
}

/** The primary button of the send dialog: the bare word with no frame chosen, the frame's name for one, the count for several. */
export function sendLabel(names: readonly string[], busy: boolean): string {
  if (names.length === 0) return t(busy ? "send.busyShort" : "send.short");
  if (names.length > 1) return t(busy ? "send.busyMany" : "send.many", { n: names.length });
  return `${t(busy ? "send.busy.before" : "send.one.before")}${names[0]}${t(busy ? "send.busy.after" : "send.one.after")}`;
}

/** Frames that can take an upload: the only ones a picture can be sent to. */
export function sendableFrames(frames: readonly FrameEntry[]): FrameEntry[] {
  return frames.filter((f) => f.info.capabilities?.upload !== "unsupported");
}

/**
 * The send action of one picture, the same on the tile, in its menu and in the viewer: with exactly one sendable
 * frame it sends there at once and says so ("An Büro senden"); with several it opens the send dialog
 * ("Senden an …"); with none there is no action (label "").
 */
export function sendAction(frames: readonly FrameEntry[]): { label: string; direct: FrameEntry | null } {
  const sendable = sendableFrames(frames);
  if (sendable.length === 0) return { label: "", direct: null };
  if (sendable.length === 1) return { label: t("lib.sendTo.frame", { frame: sendable[0]!.info.name }), direct: sendable[0]! };
  return { label: t("lib.sendTo.choose"), direct: null };
}

const TRANSFERRING: ReadonlySet<string> = new Set(["preparing", "backing_up", "evicting", "uploading", "confirming"]);

/** True while a picture is on its way to the frame, so a new send would replace it (a queued job has not started). */
export function isTransferring(phase: string): boolean {
  return TRANSFERRING.has(phase);
}

/** Seconds until Home Assistant's next midnight ("Bis Mitternacht"). */
export function secondsUntilMidnight(now: Date): number {
  return Math.max(60, Math.round(untilMidnight(now) / 1000));
}

/* ---------------------------------------------------------------- upload */

export { MAX_UPLOAD_BYTES } from "../../data/shrink";
const IMAGE_EXT = /\.(jpe?g|png|webp|heic|heif)$/i;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

export type UploadProblem = { code: "type" };

/** Client pre-check of the type only: a file over the size limit is scaled by the transport (data/shrink.ts). */
export function checkUpload(file: { name: string; type: string; size: number }): UploadProblem | null {
  if (!IMAGE_TYPES.has(file.type) && !IMAGE_EXT.test(file.name)) return { code: "type" };
  return null;
}

export function titleFromFile(name: string): string {
  return name
    .replace(/\.[^.]+$/, "")
    .replace(/[_]+/g, " ")
    .trim();
}

/**
 * False when a file drag carries items that are all known not to be images (their types are known and none starts
 * with "image/"). A drag whose types are unknown (HEIC often reports ""), or that lists no item, is taken as valid.
 */
export function dragCarriesImages(itemTypes: readonly string[]): boolean {
  return itemTypes.length === 0 || itemTypes.some((type) => type === "" || type.startsWith("image/"));
}

/** Free disk space under which the library says so before an upload fails. */
export const DISK_LOW_BYTES = 200_000_000;

/** Free disk space in words ("120 MB", "48 GB"), the unit bound to the number with U+00A0. */
export function freeWords(bytes: number): string {
  return bytes >= 1_000_000_000 ? `${formatNumber(Math.round(bytes / 1_000_000_000))}\u00a0GB` : `${formatNumber(Math.max(0, Math.round(bytes / 1_000_000)))}\u00a0MB`;
}

/** True when a drag carries files (and not an internal tile drag). */
export function dragHasFiles(types: readonly string[]): boolean {
  return types.includes("Files");
}
