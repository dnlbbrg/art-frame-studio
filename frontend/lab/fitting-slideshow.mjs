#!/usr/bin/env node
// Lab: the slideshow mode "Passend" in every state, in the sheet of a frame, in the schedule editor and on the frame page.
// `npm run build:lab && npm run lab:fitting -- --out <dir> --only <word>`. Writes PNGs and results.json (default .lab-out/fitting);
// `--only` keeps the shots whose name contains it. Checks per shot: sideways overflow, clipped words, touch targets under 44 px
// on phones, pictures that did not load, and that the state really shows. Exit 1 when one fails.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startServer } from "./lab-common.mjs";
import { stateUrl } from "./state-url.mjs";

const option = (name) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : undefined);
const PORT = Number(option("port") ?? 5197);
const out = resolve(option("out") ?? join(dirname(fileURLToPath(import.meta.url)), "../.lab-out/fitting"));
const only = option("only") ?? "";
mkdirSync(out, { recursive: true });

// a Tuesday afternoon in Advent: the look ahead still offers "this evening", and winter, Advent and an anniversary meet
const NOW = new Date("2026-12-22T15:10:00");
// in the evening the look ahead offers "tomorrow morning" instead
const LATE = new Date("2026-12-22T19:10:00");
const EDIT = "frames/AA0000000003?shows=edit";
const PREVIEW = "af-fitting-picks";
const READER = "af-picture-reader";
const DAYS = "af-own-days";

/** `see`: a selector that proves the state; `at`: the block to scroll to; `act`: clicks before the picture; `now`: another time of day. */
const STATES = [
  { name: "editor", fixture: "fitting", at: PREVIEW, see: `${PREVIEW} ol[aria-label] li:nth-child(6)` },
  { name: "mode", fixture: "fitting", at: "af-shows-editor af-segmented.mode", see: `${PREVIEW} .why` },
  { name: "evening", fixture: "fitting", at: PREVIEW, act: look(1), see: `${PREVIEW} .why` },
  { name: "morning", fixture: "fitting", now: LATE, at: PREVIEW, act: look(1), see: `${PREVIEW} .why` },
  { name: "christmas", fixture: "fitting", at: PREVIEW, act: look(2), see: `${PREVIEW} .why` },
  { name: "midsummer", fixture: "fitting", at: PREVIEW, act: look(3), see: `${PREVIEW} .why` },
  { name: "own-day", fixture: "fittingDay", at: PREVIEW, see: `${PREVIEW} .why` },
  { name: "nothing-fits", fixture: "fittingNothing", at: PREVIEW, see: `${PREVIEW} .name, ${PREVIEW} li .why` },
  { name: "empty", fixture: "fittingEmpty", at: PREVIEW, see: `${PREVIEW} .count[aria-live]` },
  { name: "loading", fixture: "fittingLoading", at: PREVIEW, see: `${PREVIEW} af-skeleton` },
  { name: "fails", fixture: "fittingFails", at: PREVIEW, see: `${PREVIEW} af-inline-error` },
  { name: "wide", fixture: "fittingWide", route: "frames/AA0000000002?shows=edit", at: PREVIEW, see: `${PREVIEW}[landscape] .why` },
  { name: "reading", fixture: "fitting", at: READER, see: `${READER} af-progress-line` },
  { name: "done", fixture: "fittingDone", at: READER, see: `${READER} .state` },
  { name: "paused", fixture: "fittingPaused", at: READER, see: `${READER} .state` },
  { name: "gone", fixture: "fittingGone", at: READER, see: `${READER} .state` },
  { name: "limit", fixture: "fittingLimit", at: READER, see: `${READER} .state` },
  { name: "off", fixture: "fittingOff", at: READER, see: `${DAYS} af-button.add` },
  { name: "ask", fixture: "fittingOff", at: READER, act: (p) => p.locator(`${READER} af-switch button`).click(), see: `${READER} .ask` },
  { name: "no-ai", fixture: "fittingNoEntity", at: READER, see: `${READER} af-button` },
  { name: "days", fixture: "fitting", at: DAYS, see: `${DAYS} af-list-item` },
  { name: "days-edit", fixture: "fitting", at: DAYS, act: (p) => p.locator(`${DAYS} af-list-item button`).first().click(), see: `${DAYS} .form` },
  { name: "days-wrong", fixture: "fittingOff", at: DAYS, act: addWrong, see: `${DAYS} .err, ${DAYS} [role=alert]` },
  { name: "long", fixture: "fittingLong", at: PREVIEW, see: `${PREVIEW} .why` },
  { name: "long-days", fixture: "fittingLong", at: READER, see: `${DAYS} .today` },
  { name: "schedule", fixture: "fitting", route: "schedules/own-1", at: PREVIEW, see: `${PREVIEW} .why` },
  { name: "frame", fixture: "fitting", route: "frames/AA0000000003", see: "af-frame-detail .why" },
  { name: "frame-day", fixture: "fittingLong", route: "frames/AA0000000003", see: "af-frame-detail .why" },
  { name: "frame-reader", fixture: "fittingReader", route: "frames/AA0000000003", see: "af-frame-detail .why" },
  { name: "list", fixture: "fitting", route: "schedules", at: '[data-id="own-1"]', see: '[data-id="own-1"]' },
];
const LOOKS = [
  { width: 390, lang: "de" },
  { width: 390, lang: "de", dark: true },
  { width: 390, lang: "en" },
  { width: 320, lang: "de" },
  { width: 768, lang: "de" },
  { width: 768, lang: "en", dark: true },
  { width: 1440, lang: "de" },
  { width: 1440, lang: "de", dark: true },
  { width: 1440, lang: "en" },
];

function look(index) {
  return async (page) => {
    await page.locator(`${PREVIEW} af-segmented button`).nth(index).click();
    await page.waitForTimeout(400);
  };
}

async function addWrong(page) {
  await page.locator(`${DAYS} af-button.add button`).click();
  await page.locator(`${DAYS} af-field.name input`).fill("Idas Geburtstag");
  await page.locator(`${DAYS} af-field.day input`).fill("31");
  await page.locator(`${DAYS} af-field.day input`).blur();
  await page.locator(`${DAYS} af-filter-select.month button`).first().click();
  await page.locator(`${DAYS} af-filter-select.month [role^=menuitem]`).nth(1).click();
  await page.locator(`${DAYS} af-button.save button`).click();
}

/** What is wrong with the blocks of this feature, measured in the page. */
function measure({ phone }) {
  const problems = [];
  const all = (root, out = []) => {
    for (const el of root.querySelectorAll("*")) {
      out.push(el);
      if (el.shadowRoot) all(el.shadowRoot, out);
    }
    return out;
  };
  const doc = document.documentElement;
  if (doc.scrollWidth > doc.clientWidth) problems.push(`page overflows sideways by ${doc.scrollWidth - doc.clientWidth}px`);
  const hosts = all(document).filter((e) => ["af-fitting-block", "af-shown-reason"].includes(e.localName));
  // a select shows a long value cut with the whole one as its title; a legend is as wide as its row, the help button inside reaches past it on purpose
  const parts = [...hosts.flatMap((h) => all(h.shadowRoot)), ...all(document).filter((e) => e.matches(".caption .why"))];
  for (const el of parts) {
    const box = el.getBoundingClientRect();
    if (box.width === 0 || getComputedStyle(el).visibility === "hidden" || el.closest(".sr-only")) continue;
    const words = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    const name = `${el.localName}.${el.className || ""} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
    if (words && !el.matches("legend, .box .value") && box.width > 2 && el.scrollWidth > Math.ceil(box.width) + 1) problems.push(`clipped: ${name}`);
    if (box.right > doc.clientWidth + 1 || box.left < -1) problems.push(`outside the page: ${name}`);
    if (
      phone &&
      el.matches("button, a.btn, input") &&
      Math.max(box.height, parseFloat(getComputedStyle(el, "::after").height) || 0, el.closest("label, .box, .control")?.getBoundingClientRect().height ?? 0) < 43.5
    )
      problems.push(`target ${Math.round(box.height)}px high: ${name}`);
    if (el.localName === "img" && el.complete && el.naturalWidth === 0) problems.push(`picture did not load: ${el.src}`);
  }
  // the two pictures beside the large one stay together, however long its caption is
  const tiles = parts.filter((e) => e.matches(".picks > li"));
  if (tiles.length > 2) {
    const apart = tiles[2].getBoundingClientRect().top - tiles[1].lastElementChild.getBoundingClientRect().bottom;
    const gap = parseFloat(getComputedStyle(tiles[0].parentElement).rowGap);
    if (Math.abs(apart - gap) > 1) problems.push(`the small pictures stand ${Math.round(apart)}px apart, not ${gap}px`);
  }
  return [...new Set(problems)];
}

const results = [];
const server = await startServer(PORT);
let browser;
try {
  browser = await chromium.launch();
  const queue = [...LOOKS];
  const shoot = async ({ width, lang, dark = false }) => {
    const phone = width < 600;
    const context = await browser.newContext({
      viewport: { width, height: phone ? 844 : 1000 },
      deviceScaleFactor: phone ? 2 : 1,
      hasTouch: phone,
      isMobile: phone,
      reducedMotion: "reduce",
      locale: lang === "de" ? "de-DE" : "en-US",
    });
    try {
      for (const state of STATES) {
        const name = `${state.name}-${width}-${lang}${dark ? "-dark" : ""}`;
        if (only && !name.includes(only)) continue;
        const page = await context.newPage();
        const problems = [];
        page.on("pageerror", (e) => problems.push(`error: ${e.message}`));
        await page.clock.setFixedTime(state.now ?? NOW);
        await page.goto(stateUrl(PORT, { fixture: state.fixture, route: state.route ?? EDIT, dark, lang }), { waitUntil: "networkidle" });
        try {
          if (state.at) await page.locator(state.at).first().waitFor({ timeout: 8000 });
          await state.act?.(page);
          await page.locator(state.see).first().waitFor({ timeout: 8000 });
          if (state.at)
            await page
              .locator(state.at)
              .first()
              .evaluate((e) => e.scrollIntoView({ block: "start" }));
        } catch (err) {
          problems.push(`state not reached: ${String(err).split("\n")[0]}`);
        }
        await page.waitForTimeout(500);
        problems.push(...(await page.evaluate(measure, { phone })));
        await page.screenshot({ path: join(out, `${name}.png`) });
        results.push({ name, problems });
        if (problems.length > 0) console.log(name, problems);
        await page.close();
      }
    } finally {
      await context.close();
    }
  };
  // three windows at once, more only slows each other down
  await Promise.all(
    [0, 1, 2].map(async () => {
      while (queue.length > 0) await shoot(queue.shift());
    }),
  );
} finally {
  await browser?.close();
  server.close();
}
writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 2));
const bad = results.filter((r) => r.problems.length > 0).length;
console.log(`fitting-slideshow: ${results.length} shots, ${bad} with problems, ${out}`);
process.exitCode = bad > 0 || results.length === 0 ? 1 : 0;
