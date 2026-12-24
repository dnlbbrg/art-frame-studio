/**
 * Mock data modelled on tests/fixtures/*.json: four frames (two Gen 1, two Gen 2, same device ids and firmware strings), places on the four shipped backgrounds,
 * albums, library images and deliveries in every phase. Times are relative to `now` so screenshots are reproducible.
 */
import {
  DELIVERY_PHASES,
  type Album,
  type Bootstrap,
  type Capability,
  type DeliveryEntry,
  type DeliveryPhase,
  type FrameColor,
  type FrameEntry,
  type FrameSyncStatus,
  type ImageEntry,
  type Place,
  type Rotation,
  type SizeClass,
  type Support,
  type SystemInfo,
  type TidyStatus,
} from "../api/contract";
import { defaultBackground, slotPlacements } from "../views/onboarding/logic";
import type { MockFitting } from "./mock-insights";
import { type Art, demoSet, makeArt } from "./art";
import { shapeOf } from "./frame-specs";
import { times, window } from "./fixture-times";
import { SHIPPED } from "./fixtures-shipped";
import { usageFor } from "./fixtures-usage";

const CORE_FIXTURE_NAMES = [
  "default",
  "phases",
  "empty",
  "booting",
  "failed",
  "notsetup",
  "budget85",
  "budget100",
  "lost",
  "nonadmin",
  "unknown",
  "many",
  "firstrun",
  "firstrun6",
  // frames hang, but the library has no picture yet: the picker's empty state with upload in place
  "nopictures",
  "firstrunfresh",
  // a household whose frames show pictures from the SwitchBot app, the library keeps a protected copy of each
  "framepics",
  // the first copy pass is running and nothing has landed yet: the library's syncing empty state
  "framesync",
  // copying the pictures of one frame failed: the "Von Rahmen" line names it and offers a retry
  "framefailed",
  // the same four frames in other sizes and frames: a 31.5 in Gen 1 next to a 7.1 in Gen 2 on one scale
  "mixed",
] as const;
type CoreFixtureName = (typeof CORE_FIXTURE_NAMES)[number];

/** A variant fixture from a module in `fixtures/`: `base()` builds the default fixture to derive it from. */
export type Fixture = (nowMs: number, base: () => MockData) => MockData;

/**
 * Merges the fixtures of every module (each named function export is one fixture, named like the export).
 * A name that two modules, or a module and the core table, both define throws at load.
 */
export function mergeFixtureModules(modules: Record<string, Record<string, unknown>>, taken: readonly string[]): Record<string, Fixture> {
  const merged: Record<string, Fixture> = {};
  const owner = new Map(taken.map((n) => [n, "src/data/fixtures.ts"]));
  for (const [path, mod] of Object.entries(modules)) {
    for (const [name, fixture] of Object.entries(mod)) {
      if (typeof fixture !== "function") continue;
      if (owner.has(name)) throw new Error(`duplicate fixture "${name}" in ${path} (already in ${owner.get(name)})`);
      owner.set(name, path);
      merged[name] = fixture as Fixture;
    }
  }
  return merged;
}

const MODULE_FIXTURES = mergeFixtureModules(import.meta.glob<Record<string, unknown>>("./fixtures/*.ts", { eager: true }), CORE_FIXTURE_NAMES);

export const FIXTURE_NAMES: readonly string[] = [...CORE_FIXTURE_NAMES, ...Object.keys(MODULE_FIXTURES)];
export type FixtureName = string;

const TITLES = [
  "Lichtung auf Endor",
  "Morgenlicht über dem Fjord",
  "Herbst im Bergwald",
  "Stillleben mit Birnen",
  "Blaue Stunde",
  "Dünen bei Sylt",
  "Terrakotta",
  "Nebel am See",
  "Kirschblüte",
  "Spiegelung",
  "Wüstenstraße",
  "Gewächshaus",
  "Café am Hafen",
  "Schnee auf dem Dach",
  "Rote Mohnwiese",
  "Lagune",
  "Nachtzug",
  "Salzwiesen",
  "Olivenhain",
  "Eisberg",
  "Mittagshitze",
  "Fensterplatz",
  "Teegarten",
  "Küstenpfad",
];

const GEN1_CAPS: Record<Capability, Support> = {
  upload: "supported",
  next_previous: "supported",
  delete: "supported",
  album_list: "supported",
  gallery_titles: "unsupported",
  battery: "supported",
  firmware: "supported",
  online_status: "supported",
  display_mode: "unsupported",
  upload_joins_rotation: "unsupported",
};
const GEN2_CAPS: Record<Capability, Support> = Object.fromEntries(Object.keys(GEN1_CAPS).map((k) => [k, "supported"])) as Record<Capability, Support>;
const UNKNOWN_CAPS: Record<Capability, Support> = {
  upload: "unverified",
  next_previous: "unverified",
  delete: "unsupported",
  album_list: "unsupported",
  gallery_titles: "unsupported",
  battery: "unsupported",
  firmware: "unsupported",
  online_status: "supported",
  display_mode: "unsupported",
  upload_joins_rotation: "unsupported",
};

/** The picture of library image `index`: every fifth one is landscape. */
const artOf = (index: number): Art => (index % 5 === 4 ? makeArt(index, 400, 300) : makeArt(index));

/** A frame shows the library image's own photograph; generated art stays portrait for every frame (pinned by the fixture hashes). */
const frameArt = (index: number): Art => (demoSet() ? artOf(index) : makeArt(index));

export function imageEntry(index: number, nowMs: number, overrides: Partial<ImageEntry> = {}): ImageEntry {
  const landscape = index % 5 === 4;
  const art2 = artOf(index);
  const created = new Date(nowMs - (index + 1) * 36 * 3_600_000).toISOString();
  // a demo photograph brings its own German title (repeats numbered), generated art takes the title list
  const base = art2.title ?? TITLES[index % TITLES.length] ?? "Bild";
  const fromFrame = index % 7 === 6;
  // Copies of frame pictures carry where they were found; one of them has left its frame's album since.
  const device = `AA000000000${(index % 4) + 1}`;
  return {
    id: `img-${String(index + 1).padStart(4, "0")}`,
    sha256: `${index.toString(16).padStart(8, "0")}`.repeat(8),
    title: index % 9 === 8 ? null : !art2.title && index >= TITLES.length ? `${base} ${Math.floor(index / TITLES.length) + 1}` : base,
    description: null,
    albums: [],
    tags: [],
    source: index % 7 === 6 ? "frame_import" : index % 5 === 3 ? "media_source" : "upload",
    protected: index % 7 === 6,
    width: landscape ? 4032 : 3024,
    height: landscape ? 3024 : 4032,
    focal: [0.5, 0.5],
    adjustments: {},
    created_at: created,
    trashed_at: null,
    origins: fromFrame
      ? [
          {
            device_id: device,
            album_id: index,
            object_key: `${device}/main/main_${index}.jpg`,
            added_at: created,
            removed_at: index === 13 ? new Date(nowMs - 2 * 86_400_000).toISOString() : null,
          },
        ]
      : [],
    thumb_url: art2.url,
    image_url: art2.full,
    avg_color: art2.avg,
    edge_light: index % 6 === 5,
    ...(art2.title ? { credit: demoSet()?.credit } : {}),
    ...overrides,
  };
}

function buildImages(count: number, nowMs: number): ImageEntry[] {
  const albumOf = (i: number): string[] => {
    const out: string[] = [];
    if (i % 3 === 0) out.push("album-familie");
    if (i % 4 === 1) out.push("album-reisen");
    if (i % 2 === 1) out.push("album-natur");
    if (i % 6 === 2) out.push("album-abstrakt");
    return out;
  };
  const images = Array.from({ length: count }, (_, i) => imageEntry(i, nowMs, { albums: albumOf(i) }));
  // two images in the trash so the trash view has content
  for (const [index, days] of [
    [19, 2],
    [22, 9],
  ] as const) {
    const image = images[index];
    if (image) images[index] = { ...image, trashed_at: new Date(nowMs - days * 86_400_000).toISOString(), albums: [] };
  }
  return images;
}

function frameEntry(
  nowMs: number,
  spec: {
    id: string;
    name: string;
    gen: 1 | 2 | null;
    model: string;
    firmware: string | null;
    battery: number | null;
    online: boolean | null;
    mounting: number;
    mat: number;
    size?: SizeClass;
    color?: FrameColor;
    imageIndex: number | null;
    observedMinAgo: number;
    /** Minutes since the reported image changed; null when it was already there at the first poll. */
    shownMinAgo?: number | null;
    next?: { minutes: number; title: string | null } | null;
    temporarySeconds?: number | null;
    /** Minutes until the schedules continue after a manual send. */
    schedulePausedMinutes?: number | null;
    stale?: boolean;
    /** The picture was chosen in the SwitchBot app: shown, but not one of the library's titles. */
    appPicture?: boolean;
  },
): FrameEntry {
  const art = spec.imageIndex === null ? null : frameArt(spec.imageIndex);
  const observed = new Date(nowMs - spec.observedMinAgo * 60_000).toISOString();
  const caps = spec.gen === 1 ? GEN1_CAPS : spec.gen === 2 ? GEN2_CAPS : UNKNOWN_CAPS;
  return {
    info: {
      device_id: spec.id,
      name: spec.name,
      model: spec.model,
      generation: spec.gen,
      firmware: spec.firmware,
      capabilities: { ...caps },
      mounting: spec.mounting,
      mat_percent: spec.mat,
      contain_background: "blur",
      // SwitchBot reports neither: real frames start unset, as the backend sends them
      size_class: spec.size ?? "13.3",
      size_class_set: spec.size !== undefined,
      frame_color: spec.color ?? (spec.gen === 1 ? "black" : "walnut"),
      frame_color_set: spec.color !== undefined,
    },
    status: {
      device_id: spec.id,
      online: spec.online,
      battery: spec.battery,
      display_mode: spec.gen === 2 ? 0 : null,
      firmware: spec.firmware,
      reported:
        art && spec.imageIndex !== null
          ? {
              object_key: `${spec.id}/main/main_${spec.imageIndex}.jpg`,
              observed_at: observed,
              shown_since: typeof spec.shownMinAgo === "number" ? new Date(nowMs - spec.shownMinAgo * 60_000).toISOString() : null,
            }
          : null,
      observed_at: observed,
      offline_since: spec.online === false ? observed : null,
    },
    current_url: art?.url ?? null,
    avg_color: art?.avg ?? null,
    current_title: spec.imageIndex === null || spec.appPicture ? null : (art?.title ?? TITLES[spec.imageIndex] ?? null),
    current_image_id: spec.imageIndex === null || spec.appPicture ? null : `img-${String(spec.imageIndex + 1).padStart(4, "0")}`,
    confirm_stats: spec.gen ? { median_s: 23, p90_s: 52 } : null,
    next_change: spec.next ? { at: new Date(nowMs + spec.next.minutes * 60_000).toISOString(), title: spec.next.title, rotation_id: "" } : null,
    temporary: spec.temporarySeconds ? { until: new Date(nowMs + spec.temporarySeconds * 1000).toISOString(), restores_title: frameArt(2).title ?? TITLES[2] ?? null } : null,
    schedule_paused: spec.schedulePausedMinutes ? { until: new Date(nowMs + spec.schedulePausedMinutes * 60_000).toISOString() } : null,
    poll_interval_s: 300,
    reported_may_lag: spec.gen !== 2,
  };
}

function delivery(nowMs: number, n: number, deviceId: string, imageIndex: number, phase: DeliveryPhase, ageSeconds: number, extra: Partial<DeliveryEntry> = {}): DeliveryEntry {
  const created = nowMs - ageSeconds * 1000;
  return {
    id: `dlv-${String(n).padStart(3, "0")}`,
    device_id: deviceId,
    image_id: `img-${String(imageIndex + 1).padStart(4, "0")}`,
    variant_key: `v${n}`,
    priority: 10,
    phase,
    created_at: new Date(created).toISOString(),
    updated_at: new Date(nowMs - Math.max(0, ageSeconds - 12) * 1000).toISOString(),
    source: n % 4 === 0 ? "schedule" : "panel",
    fit: "cover",
    temporary_seconds: null,
    error: phase === "failed" ? "Das Bild ist größer als erlaubt" : null,
    timings: phase === "shown" ? { prepare: 1.2, upload: 3.4, confirm: 23 } : {},
    image_title: frameArt(imageIndex).title ?? TITLES[imageIndex % TITLES.length] ?? null,
    image_thumb_url: frameArt(imageIndex).url,
    image_avg_color: frameArt(imageIndex).avg,
    ...extra,
  };
}

function buildDeliveries(nowMs: number, allRecent: boolean): DeliveryEntry[] {
  const ids = ["AA0000000001", "AA0000000002", "AA0000000003", "AA0000000004"];
  // Finished ones are older than the dock horizon (1 h) unless `allRecent`, so the default screen
  // shows a handful of live jobs and the activity log still has history in every phase.
  const old = allRecent ? 0 : 2 * 3600;
  const live: [DeliveryPhase, number, number][] = [
    ["confirming", 0, 31],
    ["uploading", 2, 6],
    ["queued", 3, 2],
    ["preparing", 3, 1],
    ["backing_up", 1, 9],
    ["evicting", 1, 14],
  ];
  const defaultLive = allRecent ? live : live.slice(0, 3);
  const out: DeliveryEntry[] = defaultLive.map(([phase, dev, age], i) => delivery(nowMs, 100 + i, ids[dev]!, i + 1, phase, age));
  const finished: DeliveryPhase[] = ["shown", "replaced", "unconfirmed", "failed", "cancelled", "expired"];
  finished.forEach((phase, i) => {
    out.push(delivery(nowMs, 10 + i, ids[i % 4]!, i + 5, phase, old + 120 + i * 90));
  });
  // fill history so every phase of the enum appears at least once
  for (const phase of DELIVERY_PHASES) {
    if (!out.some((d) => d.phase === phase)) {
      out.push(delivery(nowMs, 60 + out.length, ids[out.length % 4]!, out.length, phase, old + 600 + out.length * 60));
    }
  }
  return out;
}

function places(withUnknown: boolean): Place[] {
  const list: Place[] = [
    {
      id: "place-wohnzimmer",
      name: "Wohnzimmer",
      background_id: "wand-sideboard",
      order: 0,
      placements: [
        { device_id: "AA0000000003", x: 0.12, y: 0.25, width: 0.12, rotation: 0 },
        { device_id: "AA0000000002", x: 0.74, y: 0.25, width: 0.12, rotation: 0 },
      ],
    },
    {
      id: "place-buero",
      name: "Büro",
      background_id: "wand-akustik",
      order: 1,
      placements: [{ device_id: "AA0000000001", x: 0.4, y: 0.4, width: 0.11, rotation: 0 }],
    },
    {
      id: "place-kueche",
      name: "Küche",
      background_id: "wand-regal",
      order: 2,
      placements: [{ device_id: "AA0000000002", x: 0.04, y: 0.3, width: 0.12, rotation: 0 }],
    },
    {
      id: "place-schlafzimmer",
      name: "Schlafzimmer",
      background_id: "wand-dachschraege",
      order: 3,
      placements: [
        { device_id: "AA0000000004", x: 0.28, y: 0.245, width: 0.12, rotation: 0 },
        { device_id: "AA0000000001", x: 0.43, y: 0.245, width: 0.12, rotation: 0 },
      ],
    },
  ];
  if (withUnknown) list[1]!.placements.push({ device_id: "AA0000000005", x: 0.62, y: 0.47, width: 0.1, rotation: 0 });
  return list;
}

function rotations(): Rotation[] {
  return [
    {
      id: "rot-1",
      target_type: "place",
      target_id: "place-wohnzimmer",
      album_id: "album-natur",
      album_ids: ["album-natur"],
      source: "albums",
      mode: "rotate",
      replaces_place: false,
      interval_minutes: 120,
      ...times(window([0, 1, 2, 3, 4], "07:00", "22:00", "album-natur")),
      order: "shuffle",
      quiet_hours: null,
      enabled: true,
    },
    {
      id: "rot-2",
      target_type: "frame",
      target_id: "AA0000000001",
      album_id: "album-abstrakt",
      album_ids: ["album-abstrakt"],
      source: "albums",
      mode: "rotate",
      replaces_place: false,
      interval_minutes: 240,
      ...times(),
      order: "sequential",
      quiet_hours: null,
      enabled: false,
    },
  ];
}

export interface MockData {
  bootstrap: Bootstrap;
  images: ImageEntry[];
  albums: Album[];
  behaviour: "ok" | "never" | "fail";
  connectionLost: boolean;
  /** `rotation/preview_usage` never answers (the editor's loading state). */
  previewPending?: boolean;
  fitting?: MockFitting;
  /** Where the library tidy stands at the start; none means nothing to tidy and no run. */
  tidy?: TidyStatus;
}

const SYSTEM: SystemInfo = {
  version: "0.4.2",
  docs_url: "https://example.com/artframe-studio/docs",
  issues_url: "https://example.com/artframe-studio/issues",
  zip_url: "/api/artframe_studio/album_zip",
  storage: {
    total: 2_254_000_000,
    originals: 1_480_000_000,
    variants: 560_000_000,
    thumbs: 148_000_000,
    trash: 66_000_000,
    free: 48_300_000_000,
    path: "/config/artframe_studio",
    counts: { originals: 312, variants: 588, thumbs: 624, trash: 14 },
  },
};

/** The frames' pictures of the "framepics" fixture: each frame index with the art it shows. */
const FRAME_PICS: [string, number][] = [
  ["AA0000000001", 0],
  ["AA0000000002", 4],
  ["AA0000000003", 1],
  ["AA0000000004", 2],
];

/** One test upload plus a protected copy of every frame's picture (abstract generated art only). */
function framePictures(nowMs: number): ImageEntry[] {
  const copies = FRAME_PICS.map(([device, art], i) =>
    imageEntry(art, nowMs, {
      id: `img-frame-${i + 1}`,
      title: null,
      source: "frame_import",
      protected: true,
      edge_light: false,
      created_at: new Date(nowMs - (i + 1) * 60_000).toISOString(),
      origins: [{ device_id: device, album_id: null, object_key: `${device}/main/app_${i}.jpg`, added_at: new Date(nowMs - (i + 1) * 60_000).toISOString(), removed_at: null }],
    }),
  );
  const upload = imageEntry(9, nowMs, { id: "img-test-upload", title: "Testbild", source: "upload", protected: false, origins: [], created_at: new Date(nowMs - 3 * 86_400_000).toISOString() });
  return [...copies, upload];
}

function frameSyncFor(name: FixtureName, frames: readonly FrameEntry[], images: readonly ImageEntry[], nowMs: number): Record<string, FrameSyncStatus> {
  const iso = (offsetMin: number): string => new Date(nowMs + offsetMin * 60_000).toISOString();
  return Object.fromEntries(
    frames.map((f, i) => {
      const id = f.info.device_id;
      const mine = images.filter((im) => !im.trashed_at && im.origins.some((o) => o.device_id === id));
      const removed = mine.filter((im) => im.origins.some((o) => o.device_id === id && o.removed_at)).length;
      const base: FrameSyncStatus = { state: "done", done: 0, total: 0, imported: mine.length, removed, failed: 0, synced_at: iso(-6), retry_at: null };
      if (name === "framepics") return [id, { ...base, state: "current_only" }];
      if (name === "framesync") return [id, i === 0 ? { ...base, state: "syncing", done: 3, total: 10, synced_at: null } : { ...base, state: "waiting", synced_at: null }];
      if (name === "framefailed" && i === 1) return [id, { ...base, state: "failed", failed: 2, retry_at: iso(12) }];
      return [id, base];
    }),
  );
}

function isCoreFixtureName(name: string): name is CoreFixtureName {
  return (CORE_FIXTURE_NAMES as readonly string[]).includes(name);
}

export function buildFixture(name: FixtureName, nowMs: number): MockData {
  const fixture = MODULE_FIXTURES[name];
  if (fixture) return fixture(nowMs, () => buildCoreFixture("default", nowMs));
  if (!isCoreFixtureName(name)) throw new Error(`unknown fixture "${name}"`);
  return buildCoreFixture(name, nowMs);
}

function buildCoreFixture(name: CoreFixtureName, nowMs: number): MockData {
  const imageCount = name === "many" ? 2000 : name === "empty" || name === "nopictures" || name === "framesync" ? 0 : 24;
  const images = name === "framepics" ? framePictures(nowMs) : buildImages(imageCount, nowMs);
  const albumNames: [string, string][] = [
    ["album-familie", "Familie"],
    ["album-reisen", "Reisen"],
    ["album-natur", "Natur"],
    ["album-abstrakt", "Abstrakt"],
    // an album nobody filled yet: the library's empty album state shows in every default shot set
    ["album-urlaub", "Urlaub 2026"],
  ];
  const albums: Album[] =
    name === "empty"
      ? []
      : albumNames.map(([id, label], i) => {
          const ids = images.filter((im) => im.albums.includes(id) && !im.trashed_at).map((im) => im.id);
          return {
            id,
            name: label,
            cover_image_id: ids[0] ?? null,
            image_ids: ids,
            created_at: new Date(nowMs - (i + 3) * 86_400_000).toISOString(),
          };
        });

  const frames: FrameEntry[] =
    name === "empty"
      ? []
      : [
          frameEntry(nowMs, {
            id: "AA0000000001",
            name: "Büro links",
            gen: 1,
            model: "AI Art Frame",
            firmware: "V0.7-1.4",
            battery: 52,
            online: true,
            mounting: 0,
            mat: 0,
            imageIndex: 0,
            observedMinAgo: 4,
            shownMinAgo: 38,
            // the backend sends the schedule's name here (wire.py), never a picture title
            next: { minutes: 95, title: "Abstrakt" },
          }),
          frameEntry(nowMs, {
            id: "AA0000000002",
            name: "Flur",
            gen: 1,
            model: "AI Art Frame",
            firmware: "V0.7-1.4",
            battery: 91,
            online: true,
            mounting: 90,
            mat: 0,
            imageIndex: 4,
            observedMinAgo: 7,
          }),
          frameEntry(nowMs, {
            id: "AA0000000003",
            name: "Sofa",
            gen: 2,
            model: "AI Art Frame 2",
            firmware: "V1.3-2.2",
            battery: 84,
            online: true,
            mounting: 0,
            mat: 0,
            imageIndex: 1,
            observedMinAgo: 2,
            temporarySeconds: 12 * 60 + 40,
            schedulePausedMinutes: 12,
            next: { minutes: 150, title: "Natur" },
          }),
          frameEntry(nowMs, {
            id: "AA0000000004",
            name: "Bett",
            gen: 2,
            model: "AI Art Frame 2",
            firmware: "V1.3-2.2",
            battery: 12,
            online: false,
            mounting: 0,
            mat: 0,
            imageIndex: 2,
            observedMinAgo: 47,
            shownMinAgo: 190,
          }),
        ];
  if (name === "unknown") {
    frames.push(
      frameEntry(nowMs, {
        id: "AA0000000005",
        name: "Anrichte",
        gen: null,
        model: "AI Art Frame Pro",
        firmware: null,
        battery: null,
        online: true,
        mounting: 0,
        mat: 0,
        imageIndex: null,
        observedMinAgo: 1,
      }),
      // a Gen 1 frame showing a picture picked in the SwitchBot app: no title, no position in its list
      frameEntry(nowMs, {
        id: "AA0000000006",
        name: "Treppenhaus",
        gen: 1,
        model: "AI Art Frame",
        firmware: "V0.7-1.4",
        battery: 66,
        online: true,
        mounting: 0,
        mat: 0,
        imageIndex: 6,
        observedMinAgo: 3,
        appPicture: true,
      }),
    );
  }

  if (name === "firstrun6") {
    // A first run with more frames than the fixture's usual four.
    for (const [n, frameName] of [
      [5, "Küche"],
      [6, "Arbeitszimmer"],
    ] as const) {
      frames.push(
        frameEntry(nowMs, {
          id: `AA000000000${n}`,
          name: frameName,
          gen: 2,
          model: "AI Art Frame 2",
          firmware: "V1.3-2.2",
          battery: 70,
          online: true,
          mounting: 0,
          mat: 0,
          imageIndex: n,
          observedMinAgo: 3,
        }),
      );
    }
  }

  if (name === "framepics") {
    // Every frame shows a picture picked in the SwitchBot app; its library copy carries no title.
    FRAME_PICS.forEach(([device], i) => {
      const f = frames.find((x) => x.info.device_id === device);
      if (f) Object.assign(f, { current_title: null, current_image_id: `img-frame-${i + 1}`, next_change: null, temporary: null, schedule_paused: null });
    });
  }

  if (name === "mixed") {
    const sizes: [SizeClass, FrameColor | undefined][] = [
      ["31.5", undefined],
      ["13.3", "other"],
      ["7.1", undefined],
      ["31.5", undefined],
    ];
    frames.forEach((f, i) => {
      const [size, color] = sizes[i]!;
      Object.assign(f.info, { size_class: size, size_class_set: true }, color ? { frame_color: color, frame_color_set: true } : {});
    });
  }

  if (name === "firstrunfresh") {
    // Right after setup on an account nobody named frames in: they carry the maker's names.
    for (const f of frames) f.info.name = `${f.info.model} ${f.info.device_id.slice(-2)}`;
  }

  // An account without frames makes no calls.
  // States: calm at 28 %, warning at 86 % (projected over the share), exhausted.
  const used = name === "budget85" ? 4300 : name === "budget100" ? 5000 : name === "empty" ? 0 : 1400;
  // Right after setup: the backend has hung every frame on one default place, nothing was sent or scheduled yet.
  const firstRun = name === "firstrun" || name === "firstrun6" || name === "firstrunfresh";
  const firstWall = defaultBackground(SHIPPED, "wand-sideboard", frames.length)!;
  const firstPlace: Place = {
    id: "place-alle",
    name: "",
    default_name: true,
    background_id: firstWall.id,
    order: 0,
    wall_width_mm: firstWall.width_mm,
    placements: slotPlacements(
      frames.map((f) => f.info.device_id),
      firstWall.default_slots,
      (id) => {
        const info = frames.find((f) => f.info.device_id === id)?.info;
        return info ? shapeOf(info) : undefined;
      },
      firstWall.width_mm!,
      firstWall.free_areas,
    ),
  };
  const bootstrap: Bootstrap = {
    configured: name !== "notsetup",
    is_admin: name !== "nonadmin",
    app_auth_failed: false,
    app_connection: "none",
    frames,
    places: name === "empty" ? [] : firstRun ? [firstPlace] : places(name === "unknown"),
    albums,
    backgrounds: SHIPPED,
    rotations: name === "empty" || name === "nopictures" || firstRun ? [] : rotations(),
    deliveries: name === "empty" || name === "nopictures" || firstRun ? [] : buildDeliveries(nowMs, name === "phases"),
    usage: usageFor(used, name, frames, nowMs),
    frame_sync: frameSyncFor(name, frames, images, nowMs),
    system: SYSTEM,
  };
  return {
    bootstrap,
    images,
    albums,
    behaviour: name === "booting" ? "never" : name === "failed" ? "fail" : "ok",
    connectionLost: name === "lost",
  };
}
