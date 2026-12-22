#!/usr/bin/env node
/**
 * Lab: every page in WebKit, the engine of Safari and of the Home Assistant app on an iPhone or iPad. The other labs run in Chromium.
 *
 *   npm run build:lab && npm run lab:webkit -- [--port 5180] [--out <dir>]
 *
 * Per page and size: no page error or console error (WebKit reports an observer loop Chromium keeps to itself), no
 * sideways scrolling, nothing of the page under the pinned bar of a frame's page. On an iPad upright the library's tools
 * stand in one row. Scrolled past, the bar covers no heading after it. Screenshots go to --out.
 */
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { devices, webkit } from "playwright";
import { startServer } from "./lab-common.mjs";
import { stateUrl } from "./state-url.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : process.argv[at + 1];
};
const port = Number(option("port", "5180"));
const out = resolve(option("out", join(here, "../.lab-out/webkit")));
mkdirSync(out, { recursive: true });

const PAGES = [
  ["wall", "default", "wall"],
  ["frames", "default", "frames"],
  ["frame", "battery", "frames/AA0000000001"],
  ["frame-sending", "default", "frames/AA0000000003"],
  ["library", "default", "library"],
  ["schedules", "default", "schedules"],
  ["activity", "default", "activity"],
  ["settings", "default", "settings"],
  ["setup", "onboarding", "setup"],
];
const SIZES = [
  [375, 667, "iPhone SE (3rd gen)"],
  [393, 852, "iPhone 15"],
  [844, 390, "iPhone 15"],
  [768, 1024, "iPad Pro 11"],
  [820, 1180, "iPad Pro 11"],
  [1180, 820, "iPad Pro 11"],
];

/** In the page: what is wrong with the layout, in words. */
function inspect(size) {
  const found = [];
  const all = (selector, root = document) => [...root.querySelectorAll("*")].flatMap((e) => [...(e.matches(selector) ? [e] : []), ...(e.shadowRoot ? all(selector, e.shadowRoot) : [])]);
  const doc = document.documentElement;
  if (doc.scrollWidth > doc.clientWidth) found.push(`the page scrolls sideways (${doc.scrollWidth} > ${doc.clientWidth})`);
  for (const layer of all('.layer[data-state="active"]')) if (layer.scrollWidth > layer.clientWidth) found.push(`the layer scrolls sideways (${layer.scrollWidth} > ${layer.clientWidth})`);
  if (size === 768)
    for (const bar of all('.bar[role="toolbar"]')) {
      const middles = new Set([...bar.children].filter((c) => c.offsetHeight > 0).map((c) => Math.round((c.offsetTop + c.offsetHeight / 2) / 10)));
      if (middles.size > 1) found.push("the library's tools wrap into a second row");
    }
  for (const dock of all(".one .control-dock")) {
    const strip = innerHeight - dock.getBoundingClientRect().bottom;
    const ground = Number.parseFloat(getComputedStyle(dock, "::after").height) || 0;
    const bottomNav = all("af-bottom-nav").some((n) => n.offsetHeight > 0);
    if (!bottomNav && strip > 1 && ground < strip - 1) found.push(`the page runs on under the pinned bar (${Math.round(strip)} px)`);
  }
  return found;
}

/** In the page: scroll a frame's page past its bar; the heading that follows must be what one sees there. */
function headingBehindBar() {
  const all = (selector, root = document) => [...root.querySelectorAll("*")].flatMap((e) => [...(e.matches(selector) ? [e] : []), ...(e.shadowRoot ? all(selector, e.shadowRoot) : [])]);
  const heading = all(".one af-frame-shows").flatMap((s) => all(".section-heading", s.shadowRoot))[0];
  if (!heading) return [];
  heading.scrollIntoView({ block: "center" });
  const box = heading.getBoundingClientRect();
  let hit = document.elementFromPoint(box.left + 4, box.top + box.height / 2);
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(box.left + 4, box.top + box.height / 2);
    if (!inner || inner === hit) break;
    hit = inner;
  }
  return heading.contains(hit) ? [] : [`the heading after the bar is covered by ${hit?.className || hit?.localName}`];
}

const server = await startServer(port);
const browser = await webkit.launch();
let failures = 0;
try {
  for (const [width, height, device] of SIZES) {
    const context = await browser.newContext({ ...devices[device], viewport: { width, height } });
    for (const [name, fixture, route] of PAGES) {
      const page = await context.newPage();
      const problems = [];
      page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
      page.on("console", (m) => m.type() === "error" && problems.push(`console error: ${m.text()}`));
      await page.goto(stateUrl(port, { fixture, route }));
      await page.waitForTimeout(1800);
      problems.push(...(await page.evaluate(inspect, width)));
      await page.screenshot({ path: join(out, `${name}-${width}x${height}.png`) });
      problems.push(...(await page.evaluate(headingBehindBar)));
      await page.close();
      failures += problems.length;
      for (const p of problems) console.log(`FAIL ${name} ${width}x${height}: ${p}`);
    }
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(`${PAGES.length * SIZES.length} pages in WebKit, ${failures} problems`);
process.exit(failures ? 1 : 0);
