#!/usr/bin/env node
// Lab: "Change now" in the menu of a slideshow and everything it answers, in Chromium and in WebKit (Safari's engine).
// `npm run build:lab && npm run lab:change-now -- --out <dir> --only <word>`. Writes PNGs and results.json (default .lab-out/change-now);
// `--only` keeps the shots whose name contains it. Checks per shot: the entry and its order, the words of the answer, sideways overflow,
// a menu or an answer outside the window, clipped words and touch targets under 44 px on phones. Exit 1 when one fails.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";
import { startServer } from "./lab-common.mjs";
import { stateUrl } from "./state-url.mjs";

const option = (name) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : undefined);
const PORT = Number(option("port") ?? 5203);
const out = resolve(option("out") ?? join(dirname(fileURLToPath(import.meta.url)), "../.lab-out/change-now"));
const only = option("only") ?? "";
mkdirSync(out, { recursive: true });

const NOW = new Date("2026-12-22T15:10:00");
const FRAMES = ["AA0000000001", "AA0000000002", "AA0000000003"];
const MENU = { de: ["Bearbeiten", "Jetzt wechseln", "Duplizieren", "Löschen"], en: ["Edit", "Change now", "Duplicate", "Delete"] };
/** `row`: the slideshow; `answer`: what the backend says instead of the mock; `says`: the words that must show. */
const STATES = [
  { name: "menu", row: "rot-1" },
  { name: "off", row: "rot-2", fixture: "schedPaused", says: { de: "Die Diashow ist aus.", en: "The slideshow is off." } },
  { name: "one", row: "rot-2", on: true, tap: true, says: { de: "Ein neues Bild geht an", en: "A new picture is on its way to" } },
  { name: "many", row: "rot-1", tap: true, says: { de: "Neue Bilder gehen an", en: "New pictures are on their way to" } },
  { name: "partly", row: "rot-1", tap: true, answer: [null, "busy", "no_picture"], says: { de: "Kein neues Bild für", en: "No new picture for" } },
  { name: "none", row: "rot-1", tap: true, answer: ["no_picture", "cannot_step", "failed"], says: { de: "Kein neues Bild für", en: "No new picture for" } },
  { name: "nobody", row: "rot-1", tap: true, answer: [], says: { de: "erreicht gerade keinen Rahmen", en: "reaches no frame" } },
  { name: "running", row: "rot-1", tap: true, answer: "pending", again: true },
];
const LOOKS = [
  { width: 390, lang: "de" },
  { width: 390, lang: "de", engine: "webkit", dark: true },
  { width: 320, lang: "de" },
  { width: 320, lang: "en", engine: "webkit" },
  { width: 768, lang: "de", engine: "webkit" },
  { width: 1024, lang: "en", dark: true },
  { width: 1440, lang: "de", dark: true },
  { width: 1440, lang: "en", engine: "webkit" },
];

/** Every element through all shadow trees; runs in the page. */
const WALK = `globalThis.labAll = (root, out = []) => { for (const el of root.querySelectorAll("*")) { out.push(el); if (el.shadowRoot) labAll(el.shadowRoot, out); } return out; };`;

/** Let the backend answer what this state needs, in place of the mock. */
function answerWith({ answer, frames }) {
  const store = globalThis.labAll(document).find((e) => e.localName === "af-view-schedules").store.value;
  const wait = new Promise(() => undefined);
  store.actions.changeNow = () => (answer === "pending" ? wait : Promise.resolve(answer.map((reason, i) => ({ device_id: frames[i], sent: reason === null, reason }))));
}

/** What is wrong with the open menu or the answer, measured in the page. */
function measure({ phone, menu, says }) {
  const problems = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > doc.clientWidth) problems.push(`page overflows sideways by ${doc.scrollWidth - doc.clientWidth}px`);
  const seen = globalThis.labAll(document).filter((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== "hidden");
  const items = seen.filter((e) => e.getAttribute("role") === "menuitem");
  const parts = [...items, ...seen.filter((e) => e.localName === "af-toast" || e.closest(".toast"))];
  if (menu) {
    const words = items.map((e) => e.textContent.replace(/\s+/g, " ").trim());
    if (words.length !== menu.length || !menu.every((w, i) => words[i].startsWith(w))) problems.push(`menu: ${JSON.stringify(words)}`);
  }
  if (says && !seen.some((e) => e.textContent.includes(says) && !e.closest(".sr-only"))) problems.push(`not said: ${says}`);
  for (const el of parts) {
    const box = el.getBoundingClientRect();
    const name = `${el.localName} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
    if (box.right > innerWidth + 1 || box.left < -1 || box.bottom > innerHeight + 1 || box.top < -1) problems.push(`outside the window: ${name}`);
    if (el.scrollWidth > Math.ceil(box.width) + 1) problems.push(`clipped: ${name}`);
    if (phone && el.getAttribute("role") === "menuitem" && box.height < 43.5) problems.push(`target ${Math.round(box.height)}px high: ${name}`);
  }
  return [...new Set(problems)];
}

const results = [];
const server = await startServer(PORT);
const browsers = {};
async function shoot({ width, lang, dark = false, engine = "chromium" }) {
  const phone = width < 600;
  const context = await browsers[engine].newContext({
    viewport: { width, height: phone ? 844 : 900 },
    deviceScaleFactor: 2,
    hasTouch: phone,
    isMobile: phone,
    reducedMotion: "reduce",
    locale: lang === "de" ? "de-DE" : "en-US",
  });
  try {
    for (const state of STATES) {
      const name = `${state.name}-${width}-${lang}${dark ? "-dark" : ""}-${engine}`;
      if (only && !name.includes(only)) continue;
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      const problems = [];
      page.on("pageerror", (e) => problems.push(`error: ${e.message}`));
      await page.clock.setFixedTime(NOW);
      await page.goto(stateUrl(PORT, { fixture: state.fixture ?? "default", route: "schedules", dark, lang }), { waitUntil: "networkidle" });
      const row = page.locator(`af-view-schedules [data-id="${state.row}"]`).first();
      const entry = page.getByRole("menuitem", { name: MENU[lang][1] });
      const open = async () => {
        await row.locator("af-menu af-icon-button button").click();
        await entry.waitFor({ timeout: 5000 });
      };
      try {
        await page.evaluate(WALK);
        if (state.answer) await page.evaluate(answerWith, { answer: state.answer, frames: FRAMES });
        // the bars at the top and the bottom cover what is only just in the window
        await row.evaluate((e) => e.scrollIntoView({ block: "center" }));
        if (state.on) await row.locator("af-switch button").click();
        await open();
        if (state.tap) await entry.click();
        if (state.again) {
          await entry.waitFor({ state: "hidden", timeout: 5000 });
          await open();
          if (await entry.isEnabled()) problems.push("a second change can start while one runs");
        }
      } catch (err) {
        problems.push(`state not reached: ${String(err).split("\n")[0]}`);
      }
      await page.waitForTimeout(450);
      problems.push(...(await page.evaluate(measure, { phone, menu: state.tap && !state.again ? null : MENU[lang], says: state.says?.[lang] })));
      await page.screenshot({ path: join(out, `${name}.png`) });
      results.push({ name, problems });
      if (problems.length > 0) console.log(name, problems);
      await page.close();
    }
  } finally {
    await context.close();
  }
}
try {
  Object.assign(browsers, { chromium: await chromium.launch(), webkit: await webkit.launch() });
  const queue = [...LOOKS];
  // three windows at once, more only slows each other down
  await Promise.all(
    [0, 1, 2].map(async () => {
      while (queue.length > 0) await shoot(queue.shift());
    }),
  );
} finally {
  for (const browser of Object.values(browsers)) await browser.close();
  server.close();
}
writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 2));
const bad = results.filter((r) => r.problems.length > 0).length;
console.log(`change-now: ${results.length} shots, ${bad} with problems, ${out}`);
process.exitCode = bad > 0 || results.length === 0 ? 1 : 0;
