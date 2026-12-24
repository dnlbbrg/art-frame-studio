// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { Album, DeliveryEntry, DeliveryPhase, ImageEntry } from "../src/api/contract";
import { createMockTransport } from "../src/data/mock";
import { localisePlace, RESIGN_AFTER_MS, SEARCH_REFRESH_MS, Store } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import type { Transport } from "../src/data/transport";

function delivery(phase: DeliveryPhase, updated: string, id = "d1"): DeliveryEntry {
  return {
    id,
    device_id: "AA1",
    image_id: "img1",
    variant_key: "v",
    priority: 0,
    phase,
    created_at: "2026-12-10T10:00:00.000Z",
    updated_at: updated,
    source: "manual",
    fit: "cover",
    temporary_seconds: null,
    error: null,
    timings: {},
    image_title: null,
    image_thumb_url: null,
    image_avg_color: null,
  };
}

const at = (s: number): string => new Date(Date.UTC(2026, 11, 10, 10, 0, s)).toISOString();
const phaseOf = (s: Store): DeliveryPhase | undefined => s.state.deliveries.find((d) => d.id === "d1")?.phase;

describe("store", () => {
  it("applies delivery phase updates in order", () => {
    const store = new Store();
    store.applyDelivery(delivery("queued", at(1)));
    store.applyDelivery(delivery("uploading", at(3)));
    // An older update arriving late loses.
    store.applyDelivery(delivery("preparing", at(2)));
    expect(phaseOf(store)).toBe("uploading");
    // Equal timestamp: the later phase wins, the earlier one is ignored.
    store.applyDelivery(delivery("confirming", at(3)));
    expect(phaseOf(store)).toBe("confirming");
    store.applyDelivery(delivery("uploading", at(3)));
    expect(phaseOf(store)).toBe("confirming");
    // A final phase is never reverted, even by a newer non-final update.
    store.applyDelivery(delivery("shown", at(4)));
    store.applyDelivery(delivery("confirming", at(9)));
    expect(phaseOf(store)).toBe("shown");
  });

  it("applies the app_connection event and starts at none", () => {
    const store = new Store();
    expect(store.state.appConnection).toBe("none");
    store.applyEvent({ type: "app_connection", state: "needs_login" });
    expect(store.state.appConnection).toBe("needs_login");
    store.applyEvent({ type: "app_connection", state: "ok" });
    expect(store.state.appConnection).toBe("ok");
  });

  it("a refused album rename takes back that name only, not what arrived meanwhile", async () => {
    const store = new Store();
    const mock = createMockTransport({ delayScale: 0, fixture: "default" });
    const real = mock.call.bind(mock);
    let refuse = (): void => undefined;
    mock.call = ((type: string, payload: never) => (type === "artframe_studio/album/update" ? new Promise((_, no) => (refuse = () => no(new Error("nope")))) : real(type as never, payload))) as never;
    await store.start(mock);
    const [a, b] = store.state.albums as [Album, Album];
    const rename = async (elsewhere: Album[]): Promise<Album[]> => {
      const saving = store.actions.updateAlbum(a.id, { name: "Neu" });
      expect(store.state.albums.find((x) => x.id === a.id)!.name).toBe("Neu");
      store.applyEvent({ type: "albums", albums: elsewhere });
      refuse();
      await expect(saving).rejects.toThrow("nope");
      return store.state.albums;
    };
    expect(
      await rename([
        { ...a, name: "Neu" },
        { ...b, name: "Anderswo" },
      ]),
    ).toEqual([a, { ...b, name: "Anderswo" }]);
    // renamed elsewhere, or gone: nothing comes back
    expect(await rename([{ ...a, name: "Fremd" }])).toEqual([{ ...a, name: "Fremd" }]);
    store.applyEvent({ type: "albums", albums: [a, b] });
    expect(await rename([b])).toEqual([b]);
  });

  it("reads app_connection from the bootstrap of the appNeedsLogin fixture", async () => {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "appNeedsLogin" }));
    expect(store.state.appConnection).toBe("needs_login");
    expect(store.state.appAuthFailed).toBe(true);
  });

  it("loads the battery runtime of one frame with its readings", async () => {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "battery" }));
    const soon = await store.actions.batteryRuntime("AA0000000002");
    expect(soon.runtime?.status).toBe("estimate");
    expect(soon.runtime?.low).toBeLessThan(7);
    expect(soon.history.length).toBeGreaterThan(5);
    expect(soon.what_if).toEqual([expect.objectContaining({ per_day: 48, current: true })]);
    expect((await store.actions.batteryRuntime("AA0000000004")).runtime?.status).toBe("collecting");
    // a fixture without readings reports "no history" instead of failing, an unknown frame is refused
    const plain = new Store();
    await plain.start(createMockTransport({ delayScale: 0 }));
    expect((await plain.actions.batteryRuntime("AA0000000002")).runtime?.status).toBe("no_history");
    await expect(plain.actions.batteryRuntime("ghost")).rejects.toThrow(/Unknown frame/);
  });

  it("replaces home on a home event and re-sorts without a reload", async () => {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "housetidy" }));
    const rooms = (): string[] => store.house().sections.flatMap((s) => s.rooms.map((r) => r.area.area_id));
    expect(rooms()).toEqual(["schlafzimmer", "arbeitszimmer", "wohnzimmer"]);
    const reordered = { ...store.state.home, areas: [...store.state.home.areas].reverse() };
    store.applyEvent({ type: "home", home: reordered });
    expect(store.state.home).toBe(reordered);
    expect(rooms()).toEqual(["arbeitszimmer", "schlafzimmer", "wohnzimmer"]);
  });

  it("keeps the sleep state from the bootstrap and replaces it on a sleep event", async () => {
    const store = new Store();
    expect(store.state.sleep).toEqual({ plans: [], holds: [], frames: [] });
    await store.start(createMockTransport({ delayScale: 0, fixture: "sleepnacht" }));
    expect(store.state.sleep.plans.map((p) => p.id)).toEqual(["night"]);
    expect(store.state.sleep.frames.length).toBe(store.state.frames.length);
    const next = { ...store.state.sleep, plans: [] };
    store.applyEvent({ type: "sleep", sleep: next });
    expect(store.state.sleep).toBe(next);
  });

  it("runs the sleep actions against the transport and keeps the plans in step", async () => {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "sleepnacht" }));
    const plan = { name: "Tag", origin_rotation_id: null, target_type: "home" as const, target_id: null, windows: [{ days: [0], start: "08:00", end: "09:00" }], enabled: true };
    const saved = await store.actions.upsertSleepPlan(plan);
    expect(store.state.sleep.plans.map((p) => p.id)).toContain(saved.plan.id);
    await store.actions.setSleepPlanEnabled(saved.plan.id, false);
    expect(store.state.sleep.plans.find((p) => p.id === saved.plan.id)?.enabled).toBe(false);
    await store.actions.deleteSleepPlan(saved.plan.id);
    expect(store.state.sleep.plans.map((p) => p.id)).toEqual(["night"]);
    await store.actions.setAway(new Date(Date.UTC(2026, 11, 28)).toISOString());
    expect(store.state.sleep.holds.map((h) => h.source)).toEqual(["away"]);
    await store.actions.wake();
    expect(store.state.sleep.holds).toEqual([]);
  });

  it("names frames by the display name and the long reference", async () => {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "housetidy" }));
    const id = store.state.frames[0]!.info.device_id;
    expect(store.frameName(id)).toBe("Sofa");
    expect(store.frameRef(id)).toBe("Sofa, Wohnzimmer");
    expect(store.frameName("unknown")).toBe("unknown");
    expect(store.frameRef("unknown")).toBe("unknown");
  });

  it("lastDelivery is the newest delivery of a frame whatever its phase", () => {
    const store = new Store();
    store.applyDelivery({ ...delivery("failed", at(1), "old"), created_at: at(1) });
    expect(store.lastDelivery("AA1")?.phase).toBe("failed");
    expect(store.activeDelivery("AA1")).toBeUndefined();
    store.applyDelivery({ ...delivery("shown", at(9), "new"), created_at: at(8) });
    expect(store.lastDelivery("AA1")?.id).toBe("new");
    store.applyDelivery({ ...delivery("queued", at(5), "other"), device_id: "AA2", created_at: at(20) });
    expect(store.lastDelivery("AA1")?.id).toBe("new");
    expect(store.lastDelivery("none")).toBeUndefined();
  });

  it("keeps state immutable across updates", () => {
    const store = new Store();
    const before = store.state;
    store.applyDelivery(delivery("queued", at(1)));
    expect(store.state).not.toBe(before);
    expect(before.deliveries).toHaveLength(0);
  });
});

describe("signed links", () => {
  /** A transport that counts calls and hands out links stamped with a sign generation. */
  function signingTransport() {
    const mock = createMockTransport({ delayScale: 0 });
    let generation = 0;
    const calls: string[] = [];
    const stamp = (url: string | null): string | null => (url ? `${url.split("#")[0]}#sig${generation}` : url);
    const transport: Transport = {
      ...mock,
      async call(type, payload) {
        calls.push(type);
        const res: unknown = await mock.call(type, payload);
        if (type === "artframe_studio/library/list") {
          const page = res as { images: ImageEntry[] };
          return { ...page, images: page.images.map((i) => ({ ...i, thumb_url: stamp(i.thumb_url) ?? "" })) } as never;
        }
        return res as never;
      },
      subscribe: (handler) => mock.subscribe(handler),
    };
    return { transport, calls, resign: () => (generation += 1) };
  }

  it("signs links again once they are half way to expiry, and on reconnect", async () => {
    let now = Date.UTC(2026, 11, 10, 10);
    const store = new Store({ now: () => now });
    const { transport, calls, resign } = signingTransport();
    await store.start(transport);
    try {
      const q = { view: "all" as const };
      await store.loadLibrary(q, false, 5);
      expect(store.library(q)?.images[0]?.thumb_url).toMatch(/#sig0$/);

      // Fresh links: nothing is fetched.
      calls.length = 0;
      now += RESIGN_AFTER_MS - 1000;
      await store.refreshIfStale();
      expect(calls).toEqual([]);

      // Past half the lifetime: bootstrap plus the loaded page set, same length, new links.
      resign();
      now += 2000;
      await store.refreshIfStale();
      expect(calls).toEqual(["artframe_studio/bootstrap", "artframe_studio/library/list"]);
      expect(store.library(q)?.images).toHaveLength(5);
      expect(store.library(q)?.images[0]?.thumb_url).toMatch(/#sig1$/);

      // Reconnect signs again right away.
      calls.length = 0;
      resign();
      store.setConnected(false);
      store.setConnected(true);
      await store.refreshSigned();
      expect(calls).toContain("artframe_studio/bootstrap");
      expect(store.library(q)?.images[0]?.thumb_url).toMatch(/#sig2$/);
    } finally {
      store.stop();
    }
  });

  it("checks when the tab becomes visible again", async () => {
    let now = Date.UTC(2026, 11, 10, 10);
    const store = new Store({ now: () => now });
    const { transport, calls } = signingTransport();
    await store.start(transport);
    try {
      calls.length = 0;
      now += RESIGN_AFTER_MS + 1;
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.waitFor(() => expect(calls).toContain("artframe_studio/bootstrap"));
    } finally {
      store.stop();
    }
  });
});

describe("default place name", () => {
  async function firstRunStore(lang: "de" | "en"): Promise<Store> {
    setLanguage(lang);
    const store = new Store();
    await store.start(createMockTransport({ fixture: "firstrun", delayScale: 0 }));
    return store;
  }
  const defaultPlace = (s: Store) => s.state.places.find((p) => p.id === "place-alle");

  for (const [lang, name] of [
    ["de", "Übersicht"],
    ["en", "Overview"],
  ] as const) {
    it(`reads the unnamed default place in ${lang} on every ingest path`, async () => {
      const store = await firstRunStore(lang);
      try {
        expect(defaultPlace(store)?.name).toBe(name);
        const raw = { ...defaultPlace(store)!, name: "" };
        store.applyEvent({ type: "places", places: [raw] });
        expect(defaultPlace(store)?.name).toBe(name);
        const moved = await store.actions.setPlacements("place-alle", raw.placements);
        expect(moved.name).toBe(name);
        expect(defaultPlace(store)?.name).toBe(name);
        const reordered = await store.actions.updatePlace("place-alle", { order: 0 });
        expect(reordered.name).toBe(name);
      } finally {
        store.stop();
      }
    });

    it(`refuses to rename or delete the overview in ${lang}, like the backend`, async () => {
      const store = await firstRunStore(lang);
      try {
        await expect(store.actions.updatePlace("place-alle", { name: "Flur" })).rejects.toThrow("keeps its name");
        await expect(store.actions.deletePlace("place-alle")).rejects.toThrow("cannot be deleted");
        const one = defaultPlace(store)!.placements.slice(1);
        await expect(store.actions.setPlacements("place-alle", one)).rejects.toThrow("holds every frame");
        expect(defaultPlace(store)?.name).toBe(name);
        expect(defaultPlace(store)?.default_name).toBe(true);
      } finally {
        store.stop();
      }
    });
  }

  it("leaves named places alone", () => {
    setLanguage("de");
    expect(localisePlace({ id: "p", name: "All frames", background_id: "b", placements: [], order: 0 }).name).toBe("All frames");
  });
});

describe("library upserts", () => {
  const key = (i: ImageEntry): string => `${i.created_at}|${i.id}`;

  /** Ten pictures p00 (oldest) to p09 behind a list command with the backend's order, cursor and totals. */
  async function libraryStore(page = 4): Promise<{ store: Store; all: ImageEntry[] }> {
    const mock = createMockTransport({ delayScale: 0 });
    const template = (await mock.call("artframe_studio/library/list", { cursor: null, limit: 1 })).images[0]!;
    const all = Array.from({ length: 10 }, (_, n): ImageEntry => ({ ...template, id: `p0${n}`, title: `Bild ${n}`, albums: [], created_at: `2026-12-10T10:00:0${n}+00:00` }));
    const transport: Transport = {
      ...mock,
      call: ((type: string, payload: { cursor?: string | null; limit?: number; album?: string | null }) => {
        if (type !== "artframe_studio/library/list") return mock.call(type as never, payload as never);
        const rows = all.filter((i) => !payload.album || i.albums.includes(payload.album)).sort((a, b) => (key(a) < key(b) ? 1 : -1));
        const after = payload.cursor ? rows.filter((i) => key(i) < payload.cursor!) : rows;
        const images = after.slice(0, payload.limit);
        return Promise.resolve({ images, next_cursor: images.length && after.length > images.length ? key(images.at(-1)!) : null, total: rows.length });
      }) as Transport["call"],
    };
    const store = new Store();
    await store.start(transport);
    await store.loadLibrary({ view: "all" }, false, page);
    return { store, all };
  }
  const ids = (store: Store, q: Parameters<Store["library"]>[0] = { view: "all" }): string[] => store.library(q)!.images.map((i) => i.id);

  it("keeps the total and the order when a picture outside the loaded pages is edited", async () => {
    const { store, all } = await libraryStore();
    expect(ids(store)).toEqual(["p09", "p08", "p07", "p06"]);
    store.applyEvent({ type: "library", change: "upsert", images: [{ ...all[1]!, title: "Umbenannt" }] });
    expect(ids(store)).toEqual(["p09", "p08", "p07", "p06"]);
    expect(store.library({ view: "all" })?.total).toBe(10);
    // the edited picture stays findable by id
    expect(store.image("p01")?.title).toBe("Umbenannt");
    store.stop();
  });

  it("puts a new upload at the front and counts it", async () => {
    const { store, all } = await libraryStore();
    store.applyEvent({ type: "library", change: "upsert", images: [{ ...all[0]!, id: "new", created_at: "2026-12-10T11:00:00+00:00" }] });
    expect(ids(store)).toEqual(["new", "p09", "p08", "p07", "p06"]);
    expect(store.library({ view: "all" })?.total).toBe(11);
    store.stop();
  });

  it("puts an unknown picture at its sorted place once the whole set is loaded", async () => {
    const { store, all } = await libraryStore(20);
    store.applyEvent({ type: "library", change: "upsert", images: [{ ...all[0]!, id: "mid", created_at: "2026-12-10T10:00:04.5+00:00" }] });
    expect(ids(store).slice(4, 8)).toEqual(["p05", "mid", "p04", "p03"]);
    expect(store.library({ view: "all" })?.total).toBe(11);
    store.stop();
  });

  it("drops a picture taken out of an album on another device", async () => {
    const { store, all } = await libraryStore();
    for (const i of all.slice(5)) i.albums = ["a1"];
    const q = { view: "all" as const, album: "a1" };
    await store.loadLibrary(q, false, 4);
    expect(ids(store, q)).toEqual(["p09", "p08", "p07", "p06"]);
    store.applyEvent({ type: "library", change: "upsert", images: [{ ...all[8]!, albums: [] }] });
    expect(ids(store, q)).toEqual(["p09", "p07", "p06"]);
    expect(store.library(q)?.total).toBe(4);
    store.stop();
  });

  it("asks the server again when an older picture joins an album, and ends with the right total", async () => {
    const { store, all } = await libraryStore();
    for (const i of all.slice(5)) i.albums = ["a1"];
    const q = { view: "all" as const, album: "a1" };
    await store.loadLibrary(q, false, 4);
    vi.useFakeTimers();
    try {
      all[1]!.albums = ["a1"];
      store.applyEvent({ type: "library", change: "upsert", images: [all[1]!] });
      // nothing is guessed: the loaded part and the total stay until the server answered
      expect(ids(store, q)).toEqual(["p09", "p08", "p07", "p06"]);
      expect(store.library(q)?.total).toBe(5);
      await vi.advanceTimersByTimeAsync(SEARCH_REFRESH_MS + 10);
      expect(store.library(q)?.total).toBe(6);
      expect(ids(store, q)).toEqual(["p09", "p08", "p07", "p06"]);
      store.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
