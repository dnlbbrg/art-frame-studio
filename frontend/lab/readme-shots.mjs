#!/usr/bin/env node
/**
 * Writes the README screenshots to docs/images/ from the lab build (mock transport, demo pictures only).
 *
 *   npm run build:lab && node lab/readme-shots.mjs [--lang en|de] [--port 5391] [--out <dir>] [--only a.png,b.png]
 *
 * English interface for the README and docs/guide; --lang de writes the shots of the German guide
 * (docs/guide.de.md) to docs/images/de/. 1440 px wide, light theme, plus one dark shot. The frame names and the pictures
 * come from the lab fixture and frontend/lab/demo; nothing here talks to a real Home Assistant.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { bundle, startServer } from "./lab-common.mjs";
import { stateUrl } from "./state-url.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] ?? "1"]] : acc), []));
const port = Number(args.port ?? 5391);
const lang = args.lang === "de" ? "de" : "en";
const out = resolve(args.out ?? join(here, lang === "de" ? "../../docs/images/de" : "../../docs/images"));
const only = args.only?.split(",");
const WIDTH = 1440;
const HEIGHT = 900;

/**
 * A calm house for the pictures: no running, stuck or failed job, no slideshow that is over or waits for a lost condition, no paused
 * or temporary notice, every frame online with a healthy battery and its forecast (`forecasts`). It clears them in the store after the fixture loaded, so the fixtures stay untouched.
 * Shots: wall (real size, four frames), frames, a frame in detail, the "Shows" editor, library, studio, the slideshows list,
 * the slideshow editor with a rule open and its month view, the frame settings with Pause when nobody is home.
 */
const calm = async (page, forecasts) => {
  await page.evaluate((replies) => {
    const store = document.querySelector("artframe-studio-panel").store;
    store.actions.batteryRuntime = async (id) => replies[id];
    const frames = store.state.frames.map((f) => ({
      ...f,
      temporary: null,
      schedule_paused: null,
      status: f.status && { ...f.status, online: true, battery: replies[f.info.device_id].runtime.level, observed_at: new Date().toISOString() },
    }));
    const rotations = store.state.rotations.filter((r) => !["rot-gaestezimmer", "rot-sommer"].includes(r.id));
    store.set({ deliveries: [], frames, rotations });
  }, forecasts);
  await page.waitForTimeout(600);
};

/**
 * Forecasts for the four frames: the battery fixture has two healthy ones, the other two are the first at another level.
 * The Sofa frame changes every 3 hours in these pictures, so its row "set" says the same.
 */
const readForecasts = async (browser) => {
  const page = await browser.newPage();
  try {
    await page.goto(stateUrl(port, { fixture: "battery", route: "frames", lang: "en" }), { waitUntil: "networkidle" });
    const [range, long] = await page.evaluate(async () => {
      const { actions } = document.querySelector("artframe-studio-panel").store;
      return [await actions.batteryRuntime("AA0000000001"), await actions.batteryRuntime("AA0000000003")];
    });
    const at = (level) => {
      const k = level / range.runtime.level;
      const { days, low, high } = range.runtime;
      return { ...range, runtime: { ...range.runtime, level, days: days * k, low: low * k, high: high * k } };
    };
    const sofa = JSON.parse(JSON.stringify(range).replaceAll('"per_day":12,', '"per_day":8,'));
    return { AA0000000001: long, AA0000000002: at(91), AA0000000003: sofa, AA0000000004: at(78) };
  } finally {
    await page.close();
  }
};

/**
 * The library as it behaves now: one tile per picture. The mock repeats the 20 demo photographs with a number
 * ("Geranien vor dem Restaurant 2"), so repeats are dropped, and one original gets the quiet "on <frame>" mark.
 */
const oneEntryPerPicture = async (page) => {
  await page.evaluate(() => {
    const store = document.querySelector("artframe-studio-panel").store;
    const sofa = store.state.frames.find((f) => f.info.name === "Sofa")?.info.device_id;
    const keep = new Set();
    const libraries = Object.fromEntries(
      Object.entries(store.state.libraries).map(([key, cache]) => {
        const seen = new Set();
        const images = cache.images
          .filter((i) => !/ \d+$/.test(i.title ?? "") && !seen.has(i.thumb_url) && seen.add(i.thumb_url))
          .map((i) => (i.title === "Hof auf Ameland" && sofa ? { ...i, origins: [{ device_id: sofa, album_id: 1, object_key: "demo", added_at: i.created_at, removed_at: null }] } : i));
        images.forEach((i) => keep.add(i.id));
        return [key, { ...cache, images, total: images.length }];
      }),
    );
    // album and source counts follow the pictures that are left
    const albums = store.state.albums.map((a) => ({ ...a, image_ids: a.image_ids.filter((id) => keep.has(id)) }));
    const frameSync = Object.fromEntries(Object.entries(store.state.frameSync).map(([id, st]) => [id, { ...st, imported: 0 }]));
    const own = libraries["all|||"]?.images ?? [];
    for (const i of own.filter((x) => x.source === "frame_import")) for (const o of i.origins ?? []) if (frameSync[o.device_id]) frameSync[o.device_id].imported += 1;
    for (const [key, cache] of Object.entries(libraries)) {
      if (!key.startsWith("imports")) continue;
      const images = cache.images.filter((i) => i.source === "frame_import");
      libraries[key] = { ...cache, images, total: images.length };
    }
    store.set({ libraries, albums, frameSync });
  });
  await page.waitForTimeout(600);
};

/** The slideshow editor of the children's room: the schedule every second weekend opened by a click on its head, with its month view. */
const openWeekendRule = async (page) => {
  await page.locator("af-schedule-editor af-rule-card .head .row").first().click();
  await page.waitForTimeout(1200);
};

/** The frame settings sheet, opened from the More menu, with Pause when nobody is home turned on for every person. */
const openFrameSettingsWithNobodyHome = async (page) => {
  await page.evaluate(async () => {
    const store = document.querySelector("artframe-studio-panel").store;
    await store.actions.setNobodyHome({ device_ids: ["AA0000000001"], persons: [] });
  });
  await page.locator("af-menu af-icon-button[slot=trigger]").first().click();
  await page
    .locator(".item", { hasText: lang === "de" ? "Rahmeneinstellungen" : "Frame settings" })
    .first()
    .click();
  await page.waitForTimeout(1000);
};

/** Shots: file name, fixture, route, theme and the wait before the picture. Every shot runs `calm` first. */
const SHOTS = [
  { file: "wall.png", fixture: "wallscale", route: "wall", prepare: oneEntryPerPicture },
  { file: "wall-dark.png", fixture: "wallscale", route: "wall", dark: true, prepare: oneEntryPerPicture },
  { file: "frames.png", fixture: "wallscale", route: "frames", prepare: oneEntryPerPicture },
  { file: "frame-detail.png", fixture: "sourceOwnAlbums", route: "frames/AA0000000003", height: 1180 },
  { file: "frame-shows.png", fixture: "sourceOwnAlbums", route: "frames/AA0000000003?shows=edit", wait: 2000, prepare: oneEntryPerPicture },
  { file: "library.png", fixture: "default", route: "library", prepare: oneEntryPerPicture },
  { file: "image-studio.png", fixture: "default", route: "library/image/img-0001/studio", wait: 2500 },
  { file: "slideshows.png", fixture: "slideshowTimes", route: "schedules" },
  { file: "slideshow-editor.png", fixture: "slideshowTimes", route: "schedules/rot-kinderzimmer", height: 1300, wait: 2000, prepare: openWeekendRule },
  { file: "frame-settings.png", fixture: "slideshowTimes", route: "frames/AA0000000001", wait: 2000, prepare: openFrameSettingsWithNobodyHome },
];

if (!existsSync(join(bundle, "artframe-studio.js"))) {
  console.error("No bundle found. Run `npm run build:lab` first.");
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const server = await startServer(port);
let browser;
try {
  // native time and date fields follow the browser UI language, which only the new headless mode takes from --lang
  browser = await chromium.launch(lang === "de" ? { headless: true, channel: "chromium", args: ["--lang=de-DE"] } : { headless: true });
  const forecasts = await readForecasts(browser);
  for (const shot of SHOTS.filter((s) => !only || only.includes(s.file))) {
    const context = await browser.newContext({
      viewport: { width: WIDTH, height: shot.height ?? HEIGHT },
      deviceScaleFactor: 1,
      colorScheme: shot.dark ? "dark" : "light",
      reducedMotion: "reduce",
      locale: lang === "de" ? "de-DE" : "en-GB",
    });
    try {
      // the editor formats numbers by the document language: English shots need "0.0°", not "0,0°"
      await context.addInitScript((l) => document.addEventListener("readystatechange", () => document.documentElement.setAttribute("lang", l)), lang);
      const page = await context.newPage();
      await page.goto(stateUrl(port, { fixture: shot.fixture, route: shot.route, dark: !!shot.dark, lang }), { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(shot.wait ?? 1500);
      await calm(page, forecasts);
      await shot.prepare?.(page);
      // no focus ring or marker left from loading
      await page.evaluate(() => {
        let el = document.activeElement;
        while (el) {
          el.blur?.();
          el = el.shadowRoot?.activeElement;
        }
      });
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(out, shot.file) });
      console.log(`wrote ${shot.file}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server.close();
}
