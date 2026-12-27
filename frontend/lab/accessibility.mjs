#!/usr/bin/env node
/**
 * Lab: accessibility of the panel against the mock transport, light and dark, on a phone (390) and a desktop (1280).
 *
 * Part 1, axe-core (WCAG 2.0 A and AA, 2.1 A and AA, 2.2 AA and the best practices) over every route and every state of the
 * state files, injected with page.addScriptTag. axe-core is not a dependency of the repository: point AXE at an installed
 * axe.min.js (npm i --prefix <scratch folder> axe-core, then AXE=<folder>/node_modules/axe-core/axe.min.js). A serious or
 * critical violation fails the run; moderate and minor ones are listed.
 * Part 2, the keyboard (lab/accessibility-keys.mjs): every sheet and dialog of lab/sheet-cases.mjs closes on Escape and gives
 * the focus back to the element that held it before the sheet opened, a modal sheet keeps Tab inside, and every control a
 * person can reach by Tab shows a focus ring. A missing focus return or a control without a ring fails the run.
 * Part 2b, text contrast (lab/accessibility-contrast.mjs), in the same pages as axe: every line of text against the pixels behind it,
 * 4.5:1 or 3:1 for large text. Any line under its minimum fails the run, with the colours that met.
 * Part 3, roving and announcing (lab/accessibility-roving.mjs): place tabs, library grid, month of a rule card, toast status
 * region, skip link and the tab stops of the frames page, each driven with real key presses.
 *
 *   npm run build:lab && AXE=<path to axe.min.js> npm run lab:a11y -- [--port 5210] [--out <dir>] [--routes wall,frames]
 *     [--state-file a,b | all] [--viewports 390,1280] [--themes light,dark] [--only axe|contrast|keys] [--jobs 4]
 *
 * Default: the routes (wall, frames, library, schedules, activity, settings, kit) and the coverage state files. Writes
 * results.json (every finding with its rule, impact, target and the states that show it) and exits 1 on a failure.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { bundle, startServer, stateFileEntries } from "./lab-common.mjs";
import { stateUrl } from "./state-url.mjs";
import { keyboardFindings } from "./accessibility-keys.mjs";
import { rovingFindings } from "./accessibility-roving.mjs";
import { contrastFindings } from "./accessibility-contrast.mjs";
import { underLayer } from "./accessibility-layer.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "1"]] : acc), []),
);
const port = Number(args.port ?? 5210);
const out = resolve(args.out ?? ".lab-out/accessibility");
const only = args.only ?? "all";
const jobs = Number(args.jobs ?? 4);
const THEMES = (args.themes ?? "light,dark").split(",");
const VIEWPORTS = (args.viewports ?? "390,1280").split(",").map((w) => ({ name: w, width: Number(w), height: Number(w) < 600 ? 844 : 800 }));
const ROUTES = (args.routes ?? "wall,frames,library,schedules,activity,settings,kit").split(",").filter(Boolean);
const COVERAGE = [
  "frames-coverage",
  "library-coverage",
  "schedules-coverage",
  "wall-coverage",
  "setup-coverage",
  "empty-states-shell",
  "empty-states-library-sheets",
  "schedules-sleep-states",
  "settings-charts",
  "inputs",
];
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const BLOCKING = new Set(["serious", "critical"]);
const axePath = process.env.AXE ? resolve(process.env.AXE) : "";
const scanning = only !== "keys";
const axeOn = only === "all" || only === "axe";
if (axeOn && !existsSync(axePath)) {
  console.error("axe-core not found. npm i --prefix <scratch folder> axe-core, then AXE=<folder>/node_modules/axe-core/axe.min.js.");
  process.exit(1);
}
if (!existsSync(join(bundle, "artframe-studio.js"))) {
  console.error("No bundle found. Run `npm run build:lab` first (or point LAB_BUNDLE at a lab build).");
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const stateKeys = args["state-file"] === "all" ? readdirSync(new URL("./states/", import.meta.url)).map((f) => f.replace(/\.mjs$/, "")) : args["state-file"] ? args["state-file"].split(",") : COVERAGE;
const entries = [];
if (!args["state-file"]) for (const route of ROUTES) entries.push({ name: `route-${route}`, fixture: "default", route });
for (const key of args["state-file"] || !args.routes ? stateKeys : []) for (const e of await stateFileEntries(key)) entries.push({ ...e, name: `${key}/${e.name}` });

const SETTLED = () => {
  const o = document.querySelector("artframe-studio-panel")?.shadowRoot?.querySelector("af-router-outlet");
  return !!o?.shadowRoot?.querySelector('section.layer[data-state="active"] .column > :not(af-skeleton-gate)');
};

/**
 * In the page: one line per axe node, shadow paths joined with " >> ". The size of a target under an open menu or a fixed
 * bar is not judged: axe measures what the layer leaves free, and the layer goes away or the page scrolls.
 */
const run = () =>
  /* eslint-disable no-undef -- axe is injected into the page by the runner, the placeholders are filled in below */
  axe.run(document, { runOnly: { type: "tag", values: TAGS_PLACEHOLDER }, resultTypes: ["violations"] }).then((r) =>
    r.violations
      .map((v) => ({ ...v, nodes: v.nodes.filter((n) => v.id !== "target-size" || !COVERED_PLACEHOLDER(n.target.flat())) }))
      .filter((v) => v.nodes.length)
      .map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.map((n) => ({ target: n.target.flat().join(" >> "), html: n.html.slice(0, 160), summary: n.failureSummary?.split("\n").slice(1, 3).join(" ") })),
      })),
  );
/* eslint-enable no-undef -- the page part ends here */

const findings = new Map();
const keyFindings = [];
const contrast = new Map();
let textLines = 0;
const textSkipped = new Set();
const states = [];
const note = (state, list) => {
  for (const v of list)
    for (const n of v.nodes) {
      const key = `${v.id}|${n.target}`;
      const hit = findings.get(key) ?? { id: v.id, impact: v.impact, help: v.help, target: n.target, html: n.html, summary: n.summary, states: [] };
      if (!hit.states.includes(state)) hit.states.push(state);
      findings.set(key, hit);
    }
};

async function scan(browser, vp, theme) {
  const queue = [...entries];
  const worker = async () => {
    for (let e = queue.shift(); e; e = queue.shift()) {
      const state = `${e.name} ${vp.name} ${theme}`;
      // one context per state: a state that writes its progress to localStorage (the setup chapters) must not reach the states beside it
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: theme, reducedMotion: "reduce", locale: "de-DE", hasTouch: vp.width < 600 });
      const page = await context.newPage();
      try {
        await page.goto(stateUrl(port, { fixture: e.fixture, route: e.route, dark: theme === "dark", lang: e.lang ?? "de" }), { waitUntil: "networkidle" });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForFunction(SETTLED, null, { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(500);
        if (e.act) await e.act(page, vp);
        await page.waitForTimeout(400);
        let list = [];
        if (axeOn) {
          await page.addScriptTag({ path: axePath });
          list = await page.evaluate(
            `(${run
              .toString()
              .replace("TAGS_PLACEHOLDER", JSON.stringify(TAGS))
              .replace("COVERED_PLACEHOLDER", () => `(${underLayer})`)})()`,
          );
          note(state, list);
        }
        if (only !== "axe") {
          const measured = await contrastFindings(page, state);
          textLines += measured.lines;
          for (const k of measured.skipped) textSkipped.add(k);
          for (const f of measured.found) {
            const key = `${f.path}|${f.text}|${f.fg}|${f.bg}`;
            const hit = contrast.get(key) ?? { ...f, states: [] };
            hit.states.push(state);
            contrast.set(key, hit);
          }
        }
        states.push({ state, violations: list.reduce((n, v) => n + v.nodes.length, 0) });
      } catch (err) {
        states.push({ state, error: String(err).split("\n")[0].slice(0, 200) });
      } finally {
        await context.close();
      }
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
}

let browser;
const server = await startServer(port);
try {
  browser = await chromium.launch();
  if (scanning) for (const vp of VIEWPORTS) for (const theme of THEMES) await scan(browser, vp, theme);
  if (only === "all" || only === "keys") keyFindings.push(...(await keyboardFindings(browser, { port, viewports: VIEWPORTS, themes: THEMES, args })));
  if ((only === "all" || only === "keys") && !args["keys-only"]) keyFindings.push(...(await rovingFindings(browser, { port })));
  if ((only === "all" || only === "keys") && args["keys-only"] === "roving") keyFindings.push(...(await rovingFindings(browser, { port })));
} finally {
  await browser?.close();
  server.close();
}

const list = [...findings.values()].sort((a, b) => a.id.localeCompare(b.id) || a.target.localeCompare(b.target));
const blocking = list.filter((f) => BLOCKING.has(f.impact));
const broken = states.filter((s) => s.error);
const lowContrast = [...contrast.values()].sort((a, b) => a.ratio - b.ratio);
writeFileSync(
  join(out, "results.json"),
  JSON.stringify({ generatedAt: new Date().toISOString(), states, axe: list, contrast: lowContrast, outOfReach: [...textSkipped], keyboard: keyFindings }, null, 2),
);
const byRule = Map.groupBy(list, (f) => `${f.impact} ${f.id}`);
for (const [rule, items] of byRule) {
  console.log(`${rule}: ${items.length} place(s), ${items[0].help}`);
  for (const f of items.slice(0, 6)) console.log(`    ${f.target.slice(-150)}  [${f.states.slice(0, 2).join(", ")}${f.states.length > 2 ? `, +${f.states.length - 2}` : ""}]`);
}
for (const c of lowContrast)
  console.log(
    `CONTRAST ${c.ratio.toFixed(2)}:1 (needs ${c.need}) ${c.fg} on ${c.bg} "${c.text}" in ${c.path} [${c.states.slice(0, 2).join(", ")}${c.states.length > 2 ? `, +${c.states.length - 2}` : ""}]`,
  );
for (const k of keyFindings) console.log(`KEYBOARD ${k}`);
for (const s of broken) console.log(`ERROR ${s.state}: ${s.error}`);
console.log(
  `${states.length} axe states, ${list.length} axe findings (${blocking.length} serious or critical), ${lowContrast.length} text contrast findings (${textLines} lines measured, ${textSkipped.size} places out of reach), ${keyFindings.length} keyboard findings, ${broken.length} states that did not load`,
);
console.log(`results.json in ${out}`);
process.exit(blocking.length || lowContrast.length || keyFindings.length || broken.length ? 1 : 0);
