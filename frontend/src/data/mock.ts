/**
 * Mock transport (`?mock=1`): serves the same API as the backend from fixtures so views can be
 * built and photographed before the backend exists. State is in memory; `send` runs a short
 * simulated delivery (queued, preparing, uploading, picking up, shown) with live events.
 */
import {
  type Album,
  type BackgroundEntry,
  type CommandMap,
  type CommandName,
  type DeliveryEntry,
  type DeliveryPhase,
  type FrameEntry,
  type ImageEntry,
  type LiveEvent,
  type Place,
  type Rotation,
  type SleepHold,
  type SleepState,
} from "../api/contract";
import { mockConditions } from "./mock-conditions";
import { mockInsights } from "./mock-insights";
import { checkedAlbums, namedInRules, previewRules, storedRotation, wireRotation, withoutRuleAlbums } from "./mock-rules-serve";
import { planNextChanges, previewUsage } from "./mock-usage";
import { refigureSleep, sleepEntityIds } from "./mock-sleep";
import { newPlace, reorderPlaces, withoutPlaceTargets } from "./mock-walls";
import { delay, mockTidy } from "./mock-tidy";
import { mockUpload } from "./mock-upload";
import { mockFrameAlbums } from "./mock-frame-album";
import { searchHit } from "../views/library/search-text";
import { makeArt } from "./art";
import { measuredWidth, wallScale } from "../views/wall/geometry";
import { canCancel } from "./delivery";
import { EMPTY_HOME } from "./house";
import { frameOnly } from "./frame-copies";
import { colorsFor, SIZE_CLASSES } from "./frame-specs";
import { BATTERY } from "./fixtures/battery";
import { SLEEP } from "./fixtures/sleep";
import { buildFixture, type FixtureName, type MockData } from "./fixtures";
import { ApiError, type Transport, type UploadOptions } from "./transport";
import { setTimeZone } from "../i18n";

type Handlers = { [K in CommandName]: (req: CommandMap[K]["req"]) => CommandMap[K]["res"] | Promise<CommandMap[K]["res"]> };

export interface MockOptions {
  fixture?: FixtureName;
  now?: () => number;
  /** 1 plays simulated deliveries in real time, 0.1 is ten times faster. 0 disables them. */
  delayScale?: number;
}

export interface MockTransport extends Transport {
  /** Whether the fixture asks the shell to treat the connection as lost. */
  readonly connectionLost: boolean;
  /** Command names this mock answers (kept equal to `COMMANDS` by a test). */
  readonly handled: readonly string[];
}

export function createMockTransport(options: MockOptions = {}): MockTransport {
  const now = options.now ?? Date.now;
  const scale = options.delayScale ?? 1;
  const data: MockData = buildFixture(options.fixture ?? "default", now());
  const handlers = new Set<(e: LiveEvent) => void>();
  let nextId = 1000;
  let frames: FrameEntry[] = structuredClone(data.bootstrap.frames);
  let places: Place[] = structuredClone(data.bootstrap.places);
  let albums: Album[] = structuredClone(data.albums);
  // like the backend: every rotation goes out with the spans its rules give from now on
  const wire = (r: Rotation): Rotation => wireRotation(r, now(), data.bootstrap.time_zone);
  setTimeZone(data.bootstrap.time_zone); // the spans below are instants of its clock
  let rotations = structuredClone(data.bootstrap.rotations).map(wire);
  // A fixture without sleep has no plan and no frame asleep.
  let sleep: SleepState = structuredClone(data.bootstrap.sleep ?? SLEEP.empty(data.bootstrap.frames.map((f) => f.info.device_id)));
  let images: ImageEntry[] = structuredClone(data.images);
  const edits = new Map<string, CommandMap["artframe_studio/library/get_edit"]["res"]>();
  let deliveries: DeliveryEntry[] = structuredClone(data.bootstrap.deliveries);
  let backgrounds: BackgroundEntry[] = structuredClone(data.bootstrap.backgrounds);
  let frameSync = structuredClone(data.bootstrap.frame_sync);
  const frameAlbums = mockFrameAlbums({ frames: () => frames, images: () => images, fixture: options.fixture, scale });
  // Home Assistant's per-user frontend data; one mock is one user, in memory like everything else
  const userData = new Map<string, unknown>();
  // Only the battery fixture has readings; every other fixture is a frame without history.
  const series = options.fixture === "deliveryCoverageSyncWake" || options.fixture === "deliveryCoverageSyncWakeLate" ? "jitter" : options.fixture === "deliveryCoverageSyncCharge" ? "charge" : null;
  const batteryReply = (deviceId: string) => BATTERY.reply(options.fixture === "battery" || series ? now() : null, deviceId, series);

  const emit = (e: LiveEvent): void => handlers.forEach((h) => h(e));
  const pushSleep = (next: SleepState): void => {
    sleep = next;
    frames = plan(frames); // like the backend: a sleep event alone sends no frame, the next read has the new time
    emit({ type: "sleep", sleep: structuredClone(sleep) });
  };
  const insights = mockInsights({ data, now, images: () => images, albums: () => albums, frames: () => frames, push: (next) => emit({ type: "insights", insights: next }) });
  const plan = (all: FrameEntry[]): FrameEntry[] => planNextChanges(all, { rotations, places, sleep, rotationStatus: data.bootstrap.rotation_status ?? {} }, now());
  frames = plan(frames).map((f, i) => (f.next_change ? f : frames[i]!)); // a scene may name a change no slideshow makes
  const refigure = (): void => {
    pushSleep(refigureSleep(sleep, rotations, places)); // like the backend: changed rotations push every frame
    for (const entry of frames) emit({ type: "frame", entry: structuredClone(entry) });
  };
  const iso = (): string => new Date(now()).toISOString();

  const setPhase = (id: string, phase: DeliveryPhase, patch: Partial<DeliveryEntry> = {}): void => {
    const current = deliveries.find((d) => d.id === id);
    if (!current || current.phase === "cancelled") return;
    // work starts when the job leaves the queue; a sleeping frame's wait gets its frozen end when the job parks
    const started = current.work_started_at ?? (phase === "queued" ? null : iso());
    const wake = frames.find((f) => f.info.device_id === current.device_id)?.confirm_stats?.wake;
    const parked = phase === "confirming" && wake ? { wait_until: new Date(now() + wake.cap_s * 1000).toISOString() } : {};
    const next: DeliveryEntry = { ...current, work_started_at: started, ...parked, ...patch, phase, updated_at: iso() };
    deliveries = deliveries.map((d) => (d.id === id ? next : d));
    emit({ type: "delivery", delivery: next });
  };

  const simulate = async (d: DeliveryEntry): Promise<void> => {
    const steps: [DeliveryPhase, number][] = [
      ["preparing", 500],
      ["uploading", 1100],
      ["confirming", 1500],
    ];
    for (const [phase, wait] of steps) {
      await delay(wait * scale);
      setPhase(d.id, phase);
    }
    await delay(4200 * scale);
    const shown = deliveries.find((x) => x.id === d.id);
    if (!shown || shown.phase === "cancelled") return;
    const image = images.find((i) => i.id === d.image_id);
    const frame = frames.find((f) => f.info.device_id === d.device_id);
    if (image && frame) {
      const observed = iso();
      const updated: FrameEntry = {
        ...frame,
        current_url: image.thumb_url,
        avg_color: image.avg_color,
        current_title: image.title,
        status: frame.status && {
          ...frame.status,
          observed_at: observed,
          reported: { object_key: `${frame.info.device_id}/main/${image.id}.jpg`, observed_at: observed, shown_since: observed },
        },
      };
      frames = frames.map((f) => (f.info.device_id === updated.info.device_id ? updated : f));
      emit({ type: "frame", entry: updated });
    }
    setPhase(d.id, "shown", { timings: { prepare: 0.5, upload: 1.1, confirm: 5.7 } });
  };

  const requireImage = (id: string): ImageEntry => {
    const image = images.find((i) => i.id === id);
    if (!image) throw new ApiError("Unknown image", "not_found");
    return image;
  };

  /** Like the backend: a new picture filed into an album pushes the albums, so their counts follow. */
  const fileInto = (albumId: string | null | undefined, imageId: string): void => {
    if (!albumId) return;
    albums = albums.map((a) => (a.id === albumId ? { ...a, image_ids: [...a.image_ids, imageId] } : a));
    emit({ type: "albums", albums });
  };

  const handle: Handlers = {
    "artframe_studio/bootstrap": () => ({
      ...structuredClone(data.bootstrap),
      entry_id: "mock-entry",
      frames: structuredClone(frames),
      places: structuredClone(places),
      albums: structuredClone(albums),
      rotations: structuredClone(rotations),
      time_zone: data.bootstrap.time_zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      rotation_status: structuredClone(data.bootstrap.rotation_status ?? {}),
      sleep: structuredClone(sleep),
      insights: insights.state(),
      deliveries: structuredClone(deliveries),
      backgrounds: structuredClone(backgrounds),
      frame_sync: structuredClone(frameSync),
      home: structuredClone(data.bootstrap.home ?? EMPTY_HOME),
    }),

    "artframe_studio/library/list": ({ cursor, limit = 60, album, query, view = "all", frame }) => {
      if (frame && view !== "imports") throw new ApiError("frame needs the imports view", "invalid_format");
      let list = images.filter((i) => (view === "trash" ? i.trashed_at !== null : i.trashed_at === null));
      if (view === "imports") list = list.filter((i) => frameOnly(i, frame));
      if (album) list = list.filter((i) => i.albums.includes(album));
      if (query?.trim()) list = list.filter((i) => searchHit(i, query, albums, frames));
      const start = cursor ? Number(cursor) : 0;
      const page = list.slice(start, start + limit);
      const end = start + page.length;
      return { images: structuredClone(page), next_cursor: end < list.length ? String(end) : null, total: list.length };
    },

    "artframe_studio/library/get": ({ image_id }) => structuredClone(requireImage(image_id)),

    "artframe_studio/library/update": ({ image_id, ...patch }) => {
      const current = requireImage(image_id);
      const next = { ...current, ...patch } as ImageEntry;
      images = images.map((i) => (i.id === image_id ? next : i));
      // Like the backend: new album membership changes the albums' image lists and pushes them.
      const member = patch.albums;
      if (member) {
        albums = albums.map((a) =>
          a.image_ids.includes(image_id) === member.includes(a.id) ? a : { ...a, image_ids: member.includes(a.id) ? [...a.image_ids, image_id] : a.image_ids.filter((id) => id !== image_id) },
        );
        emit({ type: "albums", albums });
      }
      return next;
    },
    "artframe_studio/library/get_edit": ({ image_id }) => {
      requireImage(image_id);
      return edits.get(image_id) ?? { recipe: null, rev: 0 };
    },
    "artframe_studio/library/save_edit": ({ image_id, recipe, base_rev }) => {
      requireImage(image_id);
      const rev = edits.get(image_id)?.rev ?? 0;
      if (base_rev !== undefined && base_rev !== null && base_rev !== rev) throw new ApiError(`Recipe of ${image_id} changed`, "edit_conflict");
      const next = { recipe: { ...recipe, rev: rev + 1, updated: iso() }, rev: rev + 1 };
      edits.set(image_id, next);
      return next;
    },
    "artframe_studio/library/clear_edit": ({ image_id }) => {
      requireImage(image_id);
      edits.delete(image_id);
      return { recipe: null, rev: 0 };
    },
    "artframe_studio/library/trash": ({ image_ids }) => {
      const stamp = iso();
      // like the backend: a protected picture that is not a frame copy stays, and the answer lists only what moved
      const moves = (i: (typeof images)[number]): boolean => image_ids.includes(i.id) && (!i.protected || i.source === "frame_import");
      const trashed = images.filter(moves).map((i) => i.id);
      images = images.map((i) => (moves(i) ? { ...i, trashed_at: stamp } : i));
      return { trashed };
    },
    "artframe_studio/library/restore": ({ image_ids }) => {
      images = images.map((i) => (image_ids.includes(i.id) ? { ...i, trashed_at: null } : i));
      return { restored: image_ids };
    },
    "artframe_studio/library/purge": ({ image_ids }) => {
      const before = images.length;
      images = images.filter((i) => !(i.trashed_at && (image_ids === "all" ? !i.protected : image_ids.includes(i.id))));
      return { purged: before - images.length };
    },
    ...mockTidy({ images: () => images, setImages: (next) => (images = next), emit, now, scale }, data.tidy),

    "artframe_studio/album/create": ({ name, image_ids = [] }) => {
      const album: Album = { id: `album-${nextId++}`, name, cover_image_id: image_ids[0] ?? null, image_ids, created_at: iso() };
      albums = [...albums, album];
      return album;
    },
    "artframe_studio/album/update": ({ album_id, ...patch }) => {
      const current = albums.find((a) => a.id === album_id);
      if (!current) throw new ApiError("Unknown album", "not_found");
      const next: Album = { ...current, ...patch };
      albums = albums.map((a) => (a.id === album_id ? next : a));
      return next;
    },
    "artframe_studio/album/delete": ({ album_id }) => {
      albums = albums.filter((a) => a.id !== album_id);
      images = images.map((i) => ({ ...i, albums: i.albums.filter((a) => a !== album_id) }));
      if (namedInRules(rotations, album_id)) emit({ type: "rotations", rotations: structuredClone((rotations = withoutRuleAlbums(rotations, albums).map(wire))) });
      return {};
    },

    "artframe_studio/send": ({ image_ids, targets, fit, temporary_seconds }) => {
      const created: DeliveryEntry[] = [];
      for (const deviceId of targets) {
        if (!frames.some((f) => f.info.device_id === deviceId)) throw new ApiError("Unknown frame", "invalid_target");
        for (const imageId of image_ids) {
          const image = requireImage(imageId);
          const d: DeliveryEntry = {
            id: `dlv-${nextId++}`,
            device_id: deviceId,
            image_id: imageId,
            variant_key: `mock-${nextId}`,
            priority: 10,
            phase: "queued",
            created_at: iso(),
            updated_at: iso(),
            source: "panel",
            fit,
            temporary_seconds: temporary_seconds ?? null,
            error: null,
            timings: {},
            image_title: image.title,
            image_thumb_url: image.thumb_url,
            image_avg_color: image.avg_color,
          };
          created.push(d);
        }
      }
      deliveries = [...created, ...deliveries];
      if (scale > 0) for (const d of created) void simulate(d);
      return { deliveries: created };
    },
    "artframe_studio/delivery/cancel": ({ delivery_id }) => {
      const d = deliveries.find((x) => x.id === delivery_id);
      // the backend's rule: only a job that has not been uploaded yet stops
      if (!d || !canCancel(d)) return { cancelled: false };
      setPhase(delivery_id, "cancelled");
      return { cancelled: true };
    },

    "artframe_studio/frame/command": ({ device_id, command }) => {
      // like the backend: "resume_schedule" ends a manual pause of the frame's rotations
      if (command === "resume_schedule") {
        frames = frames.map((f) => (f.info.device_id === device_id ? { ...f, schedule_paused: null } : f));
        const updated = frames.find((f) => f.info.device_id === device_id);
        if (updated) emit({ type: "frame", entry: structuredClone(updated) });
      }
      return {};
    },
    "artframe_studio/frame/update": ({ device_id, ...patch }) => {
      const current = frames.find((f) => f.info.device_id === device_id);
      if (!current) throw new ApiError("Unknown frame", "not_found");
      const { orientation, name, area_id, ...rest } = patch;
      const info = { ...current.info, ...rest };
      // house.async_write_device: the name is Home Assistant's name_by_user, the room its device area
      if (name !== undefined) {
        // shortcut: the mock keeps no SwitchBot name, so an empty name leaves the shown name as it is
        info.name = name.trim() || info.name;
        info.name_source = name.trim() ? "ha" : "device";
      }
      if (area_id !== undefined) {
        const known = (data.bootstrap.home ?? EMPTY_HOME).areas.some((a) => a.area_id === area_id);
        if (area_id !== null && !known) throw new ApiError(`Unknown area ${area_id}`, "invalid_format");
        info.area_id = area_id;
      }
      // runtime.async_update_frame: a size or frame must exist for the generation
      const gen = info.generation === 1 ? 1 : 2;
      if (!SIZE_CLASSES[gen].includes(info.size_class)) throw new ApiError(`size_class ${info.size_class} does not exist for ${info.model}`, "invalid_format");
      if (!colorsFor(gen).includes(info.frame_color)) throw new ApiError(`frame_color ${info.frame_color} does not exist for ${info.model}`, "invalid_format");
      if (rest.size_class) info.size_class_set = true;
      if (rest.frame_color) info.frame_color_set = true;
      // models.mounting_for: an upside-down hang (90, 180) stays upside down
      if (orientation && (info.mounting % 180 === 0 ? "portrait" : "landscape") !== orientation) {
        const flipped = info.mounting === 90 || info.mounting === 180;
        info.mounting = orientation === "landscape" ? (flipped ? 90 : 270) : flipped ? 180 : 0;
      }
      info.orientation = info.mounting % 180 === 0 ? "portrait" : "landscape";
      const next: FrameEntry = { ...current, info };
      frames = frames.map((f) => (f.info.device_id === device_id ? next : f));
      return { ...next, turn_resend: current.current_image_id && current.info.mounting % 180 !== info.mounting % 180 ? info.orientation : null }; // delivery_turn
    },
    "artframe_studio/frame/album": frameAlbums.album,
    "artframe_studio/frame/delete": frameAlbums.remove,
    "artframe_studio/frame_sync/retry": ({ device_id }) => {
      // A retry finds nothing new in the mock: the frames it covers report done right away.
      for (const [id, status] of Object.entries(frameSync)) {
        if (device_id && id !== device_id) continue;
        const next = { ...status, state: "done" as const, failed: 0, retry_at: null, synced_at: iso() };
        frameSync = { ...frameSync, [id]: next };
        emit({ type: "frame_sync", device_id: id, status: next });
      }
      return { frame_sync: structuredClone(frameSync) };
    },

    "artframe_studio/place/create": ({ name, background_id, placements }) => {
      const place = newPlace({ id: `place-${nextId++}`, name, background_id, order: places.length, placements }, backgrounds);
      places = [...places, place];
      return place;
    },
    "artframe_studio/place/update": ({ place_id, ...patch }) => {
      const current = places.find((p) => p.id === place_id);
      if (!current) throw new ApiError("Unknown place", "not_found");
      // like the backend: the overview keeps its name, another photo brings its own width
      if (current.default_name && patch.name !== undefined) throw new ApiError("The overview keeps its name", "home_assistant_error");
      const photo = patch.background_id !== undefined && patch.background_id !== current.background_id;
      // a photo without a width of its own (an unmeasured own photo, the plain wall) keeps the scale the wall had
      const width = photo
        ? (backgrounds.find((b) => b.id === patch.background_id)?.width_mm ??
          wallScale(
            current,
            backgrounds.find((b) => b.id === current.background_id),
          ))
        : undefined;
      const next = { ...current, ...patch, ...(photo ? { wall_width_set: false, ...(width ? { wall_width_mm: width } : {}) } : {}) };
      places = places.map((p) => (p.id === place_id ? next : p));
      return next;
    },
    "artframe_studio/background/update": ({ background_id, ...patch }) => {
      const current = backgrounds.find((b) => b.id === background_id);
      if (!current || current.shipped) throw new ApiError("Unknown background", "not_found");
      // like the backend: a new scale or free wall is taken over by the places on the photo
      const measure = patch.measure === undefined ? current.measure : patch.measure;
      const width_mm = measure ? measuredWidth(measure) : null;
      const area = patch.free_area === undefined ? current.free_areas?.[0] : patch.free_area;
      const next: BackgroundEntry = {
        ...current,
        ...(patch.name !== undefined ? { name: { de: patch.name, en: patch.name } } : {}),
        ...(patch.crop ? { crop: patch.crop } : {}),
        measure: measure ?? null,
        width_mm,
        free_areas: area ? [area] : [],
      };
      backgrounds = backgrounds.map((b) => (b.id === background_id ? next : b));
      if (patch.measure !== undefined) places = places.map((p) => (p.background_id === background_id ? { ...p, wall_width_set: false, wall_width_mm: width_mm ?? p.wall_width_mm } : p));
      return { background: structuredClone(next) };
    },
    "artframe_studio/background/delete": ({ background_id }) => {
      const current = backgrounds.find((b) => b.id === background_id);
      if (!current || current.shipped) throw new ApiError("Unknown background", "not_found");
      const fallback = backgrounds.find((b) => b.id === "wand-sideboard");
      const moved = places.filter((p) => p.background_id === background_id).map((p) => p.id);
      places = places.map((p) => (moved.includes(p.id) ? { ...p, background_id: "wand-sideboard", wall_width_set: false, wall_width_mm: fallback?.width_mm ?? null } : p));
      backgrounds = backgrounds.filter((b) => b.id !== background_id);
      return { moved, places: structuredClone(places) };
    },
    "artframe_studio/place/delete": ({ place_id }) => {
      if (places.some((p) => p.id === place_id && p.default_name)) throw new ApiError("The overview cannot be deleted", "home_assistant_error");
      places = places.filter((p) => p.id !== place_id);
      // like the backend: what aims at the wall goes with it
      const gone = withoutPlaceTargets(place_id, rotations, sleep);
      rotations = gone.rotations;
      pushSleep(refigureSleep(gone.sleep, rotations, places));
      return gone.counts;
    },
    "artframe_studio/place/reorder": ({ place_ids }) => {
      places = reorderPlaces(places, place_ids);
      return { places: structuredClone(places) };
    },
    "artframe_studio/place/placements": ({ place_id, placements, wall_width_mm }) => {
      const current = places.find((p) => p.id === place_id);
      if (!current) throw new ApiError("Unknown place", "not_found");
      // like the backend: the overview always holds every frame
      const ids = new Set(placements.map((p) => p.device_id));
      if (current.default_name && (ids.size !== frames.length || frames.some((f) => !ids.has(f.info.device_id)))) {
        throw new ApiError("The overview holds every frame", "home_assistant_error");
      }
      // like the backend: a new width is the user's, a shipped photo keeps it from now on
      const set = !!current.wall_width_set || (!!wall_width_mm && wall_width_mm !== current.wall_width_mm);
      const next = { ...current, placements, ...(wall_width_mm ? { wall_width_mm } : {}), wall_width_set: set };
      places = places.map((p) => (p.id === place_id ? next : p));
      return next;
    },

    "artframe_studio/rotation/upsert": ({ rotation, restore = false }) => {
      const stored = rotations.find((r) => r.id === rotation.id);
      const saved = wire(checkedAlbums(storedRotation(rotation, rotation.id ?? `rot-${nextId++}`, stored), albums, restore));
      rotations = rotations.some((r) => r.id === saved.id) ? rotations.map((r) => (r.id === saved.id ? saved : r)) : [...rotations, saved];
      refigure();
      return saved;
    },
    "artframe_studio/rotation/delete": ({ rotation_id }) => {
      rotations = rotations.filter((r) => r.id !== rotation_id);
      refigure();
      return {};
    },
    "artframe_studio/rotation/enable": ({ rotation_id, enabled }) => {
      const current = rotations.find((r) => r.id === rotation_id);
      if (!current) throw new ApiError("Unknown rotation", "not_found");
      const next = wire({ ...current, enabled });
      rotations = rotations.map((r) => (r.id === rotation_id ? next : r));
      refigure();
      return next;
    },
    "artframe_studio/rotation/preview_usage": ({ rotation }) => {
      // a fixture can hold the answer back to show the loading state
      if (data.previewPending) return new Promise<never>(() => undefined);
      const battery = Object.fromEntries(
        data.bootstrap.frames.map((f) => [f.info.device_id, BATTERY.editorRows(options.fixture === "battery" ? now() : null, f.info.device_id)] as const).filter(([, rows]) => rows.length > 0),
      );
      return previewUsage(rotation, { usage: data.bootstrap.usage, rotations, places, sleep, frames, battery, nowMs: now(), timeZone: data.bootstrap.time_zone });
    },
    "artframe_studio/rotation/preview_rules": ({ rules, month, count = 5, outside = "hold" }) => previewRules(rules, month, count, now(), data.bootstrap.time_zone, outside),
    ...insights.handlers,
    ...mockConditions({ admin: () => data.bootstrap.is_admin, sleep: () => sleep, push: pushSleep }),
    // like the backend: admin only, the options flow's bounds, applied at once
    "artframe_studio/usage/set_share": ({ share }) => {
      if (!data.bootstrap.is_admin) throw new ApiError("Unauthorized", "unauthorized");
      if (!Number.isInteger(share) || share < 1000 || share > 9500) throw new ApiError("value must be at least 1000 and at most 9500 for dictionary value @ data['share']", "invalid_format");
      if (share % 100 !== 0) throw new ApiError("value must be a multiple of 100 for dictionary value @ data['share']", "invalid_format");
      data.bootstrap.usage = { ...data.bootstrap.usage, share };
      emit({ type: "usage", usage: structuredClone(data.bootstrap.usage) });
      return structuredClone(data.bootstrap.usage);
    },
    "artframe_studio/sleep/plan_upsert": ({ plan }) => {
      const saved = { ...plan, id: plan.id ?? `sleep-${nextId++}` };
      sleep = { ...sleep, plans: sleep.plans.some((p) => p.id === saved.id) ? sleep.plans.map((p) => (p.id === saved.id ? saved : p)) : [...sleep.plans, saved] };
      pushSleep(refigureSleep(sleep, rotations, places));
      return { plan: structuredClone(saved), never_runs: [] };
    },
    // The mock does not recompute the figures: a preview answers with the ones it holds.
    "artframe_studio/sleep/plan_preview": () => ({ frames: structuredClone(sleep.frames), never_runs: [] }),
    "artframe_studio/sleep/plan_delete": ({ plan_id }) => {
      sleep = { ...sleep, plans: sleep.plans.filter((p) => p.id !== plan_id) };
      pushSleep(refigureSleep(sleep, rotations, places));
      return {};
    },
    "artframe_studio/sleep/plan_enable": ({ plan_id, enabled }) => {
      if (!sleep.plans.some((p) => p.id === plan_id)) throw new ApiError("Unknown sleep plan", "not_found");
      sleep = { ...sleep, plans: sleep.plans.map((p) => (p.id === plan_id ? { ...p, enabled } : p)) };
      pushSleep(refigureSleep(sleep, rotations, places));
      return {};
    },
    "artframe_studio/sleep/away": ({ until }) => {
      const others = sleep.holds.filter((h) => h.source !== "away");
      if (until === null) {
        pushSleep({ ...sleep, holds: others, frames: sleep.frames.map((f) => ({ ...f, asleep: false, reasons: f.reasons.filter((r) => r !== "away"), until: null })) });
        return {};
      }
      const hold: SleepHold = { id: `hold-${nextId++}`, target_type: "home", target_id: null, until, source: "away", created_at: iso() };
      pushSleep({ ...sleep, holds: [...others, hold], frames: sleep.frames.map((f) => ({ ...f, asleep: true, reasons: ["away", ...f.reasons.filter((r) => r !== "away")], until })) });
      return { hold: structuredClone(hold) };
    },
    "artframe_studio/sleep/wake": () => {
      pushSleep({ ...sleep, holds: [], frames: sleep.frames.map((f) => ({ ...f, asleep: f.reasons.includes("plan"), reasons: f.reasons.filter((r) => r === "plan"), until: null })) });
      return {};
    },
    "artframe_studio/sleep/entity_ids": () => sleepEntityIds(sleep, frames),
    "artframe_studio/battery_runtime": ({ device_id }) => {
      if (!frames.some((f) => f.info.device_id === device_id)) throw new ApiError("Unknown frame", "not_found");
      return batteryReply(device_id);
    },
    // Home Assistant's own call_service: the rescan reloads the entry, which changes nothing in the fixture.
    call_service: () => ({ context: { id: "mock-context" } }),
    "frontend/get_user_data": ({ key }) => ({ value: userData.get(key) ?? null }),
    "frontend/set_user_data": ({ key, value }) => {
      userData.set(key, structuredClone(value));
      return null;
    },
    "artframe_studio/import_media": ({ media_content_id, album_id }) => {
      const image = { ...(images[0] ?? ({} as ImageEntry)), id: `img-${nextId++}`, title: media_content_id.split("/").pop() ?? null, albums: album_id ? [album_id] : [] };
      images = [image, ...images];
      fileInto(album_id, image.id);
      return image;
    },
  };

  return {
    connectionLost: data.connectionLost,
    handled: Object.keys(handle),

    async call(type, payload) {
      if (data.behaviour === "never") return new Promise(() => undefined);
      await delay(40 * scale);
      if (data.behaviour === "fail") throw new ApiError("Zeitüberschreitung beim Verbinden mit der Integration", "timeout");
      const fn = handle[type] as (req: typeof payload) => Promise<never>;
      if (!fn) throw new ApiError(`Unknown command ${type}`, "unknown_command");
      return fn(payload);
    },

    async subscribe(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },

    async upload(file: File, opts: UploadOptions = {}) {
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        if (opts.signal?.aborted) throw new ApiError("Upload cancelled", "aborted");
        await delay(110 * scale);
        opts.onProgress?.(i / steps);
      }
      if (opts.signal?.aborted) throw new ApiError("Upload cancelled", "aborted");
      const url = typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : makeArt(images.length).url;
      const up = mockUpload(file, images, opts.albumId, iso(), url);
      images = up.fresh ? [up.image, ...images] : images.map((i) => (i.id === up.image.id ? up.image : i));
      if (up.filed) fileInto(opts.albumId, up.image.id);
      return up.answer;
    },

    async uploadBackground(file: File, name: string, opts: UploadOptions & { replace?: string } = {}) {
      for (let i = 1; i <= 6; i++) {
        if (opts.signal?.aborted) throw new ApiError("Upload cancelled", "aborted");
        await delay(110 * scale);
        opts.onProgress?.(i / 6);
      }
      // the server decodes the photo; a file that is no image comes back as unreadable
      if (!file.type.startsWith("image/")) throw new ApiError("unreadable", "unreadable");
      const url = typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : (backgrounds[0]?.url ?? "");
      // the server stores the largest centred 3 : 2 cut; the mock does not know the photo's size, the editor fills it in
      const crop = null;
      const replaced = opts.replace ? backgrounds.find((b) => b.id === opts.replace && !b.shipped) : undefined;
      if (opts.replace && !replaced) throw new ApiError("Unknown background", "not_found");
      const entry: BackgroundEntry = replaced
        ? { ...replaced, url, original_url: url, crop, measure: null, width_mm: null, free_areas: [] }
        : { id: `custom-${nextId++}`, name: { de: name, en: name }, shipped: false, url, original_url: url, default_slots: [], crop, measure: null, width_mm: null, free_areas: [] };
      backgrounds = replaced ? backgrounds.map((b) => (b.id === entry.id ? entry : b)) : [...backgrounds, entry];
      return entry;
    },
  };
}
