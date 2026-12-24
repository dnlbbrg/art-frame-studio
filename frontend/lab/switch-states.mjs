#!/usr/bin/env node
/**
 * Lab: the switch and the checkbox in every state, on the kit page and in the slideshow list. Opens the panel in German
 * at 390 px (a phone: touch, coarse pointer) and 1440 px (a desktop: fine pointer), light and dark, and walks through the
 * cases of `#switches`: rest, hover, pressed, keyboard focus, click, Space and Enter, geometry, no red inside the
 * controls, forced colours, reduced motion, the states matrix and the real list. Writes results.json and the
 * screenshots to --out; exits 1 on any failed check or when the screenshot count is not the planned one.
 *
 *   npm run build:lab && node lab/switch-states.mjs [--port 5362] [--out .lab-out/switch-states]
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { bundle, startServer } from "./lab-common.mjs";
import { createShooter } from "./shoot-region.mjs";
import { measureSwitches } from "./switch-measure.mjs";
import { stateUrl } from "./state-url.mjs";

const args = Object.fromEntries(
  [
    ...process.argv
      .slice(2)
      .join(" ")
      .matchAll(/--(\w+) (\S+)/g),
  ].map((m) => [m[1], m[2]]),
);
const port = Number(args.port ?? 5362);
const out = resolve(args.out ?? ".lab-out/switch-states");
const VIEWPORTS = [
  { name: "390", width: 390, height: 844, mobile: true },
  { name: "1440", width: 1440, height: 900, mobile: false },
];
const THEMES = ["light", "dark"];
const PLANNED_SHOTS = 35;

if (!existsSync(join(bundle, "artframe-studio.js"))) {
  console.error("No bundle found. Run `npm run build:lab` first.");
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const results = [];
const shots = new Set();
let ctx = { view: "", theme: "" };
const record = (what, ok, got, wanted, extra = {}) => results.push({ view: ctx.view, theme: ctx.theme, what, ok: !!ok, got, ...(wanted === undefined ? {} : { wanted }), ...extra });

const { shoot, snap, stateShot, unionShot } = createShooter({ out, shots, record });

/** One check: polls the read until it equals the wanted value (or passes the predicate), then records the last answer. */
async function check(page, what, read, wanted) {
  const is = (v) => (typeof wanted === "function" ? wanted(v) : JSON.stringify(v) === JSON.stringify(wanted));
  let got;
  for (const end = Date.now() + 4_000; Date.now() < end; await page.waitForTimeout(60)) {
    got = await Promise.resolve(read()).catch((e) => `error: ${e.message.split("\n")[0]}`);
    if (is(got)) break;
  }
  record(what, is(got), got, typeof wanted === "function" ? undefined : wanted);
}

const SW = (id) => `#switches [data-kind="switch"] [data-case="${id}"] af-switch`;
const CB = (id) => `#switches [data-kind="checkbox"] [data-case="${id}"] af-checkbox`;

/** The computed colour a token paints, read through a probe element inside the kit section. */
const tokenColour = (page, token) =>
  page.locator("#switches").evaluate((host, name) => {
    const probe = document.createElement("i");
    probe.style.color = `var(${name})`;
    host.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, token);

const computed = (locator, prop) => locator.evaluate((el, p) => getComputedStyle(el)[p], prop);

/** The deepest focused element is this node. */
const isFocused = (locator) =>
  locator.evaluate((el) => {
    let a = document.activeElement;
    while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    return a === el;
  });

/** Tab and Shift+Tab until the keyboard focus sits on the node, as a person would reach it (a few steps back first: the controls sit close together). */
async function reach(page, locator) {
  for (const [key, steps] of [
    ["Shift+Tab", 24],
    ["Tab", 200],
    ["Shift+Tab", 200],
  ]) {
    for (let i = 0; i < steps; i++) {
      if (await isFocused(locator)) return true;
      await page.keyboard.press(key);
    }
  }
  return isFocused(locator);
}

const ariaChecked = (page, id) => () => page.locator(`${SW(id)} button`).getAttribute("aria-checked");

/** Everything measured on the kit section at rest: sizes, the 3 px inset, ink fills, the red edge, names, no accent. */
async function restChecks(page, vp) {
  const accent = await tokenColour(page, "--af-accent");
  const strong = await tokenColour(page, "--af-strong");
  const danger = await tokenColour(page, "--af-danger");
  const minRow = vp.mobile ? 44 : 36;
  const m = await page.locator("#switches").evaluate(measureSwitches, accent);

  const near = (a, b, tol = 0.5) => Math.abs(a - b) <= tol;
  for (const s of m.switches) {
    record(`switch ${s.id}: the track is 36 x 20`, near(s.trackSize[0], 36) && near(s.trackSize[1], 20), s.trackSize, [36, 20]);
    record(`switch ${s.id}: the ${s.busy ? "spinner" : "knob"} is 14 x 14`, near(s.knobSize[0], 14) && near(s.knobSize[1], 14), s.knobSize, [14, 14]);
    const side = s.checked ? s.inset.right : s.inset.left;
    record(`switch ${s.id}: the knob is 3 px from the track edge on all sides`, near(side, 3) && near(s.inset.top, 3) && near(s.inset.bottom, 3), s.inset, 3);
    record(`switch ${s.id}: the row is at least ${minRow} px tall`, s.rowHeight >= minRow - 0.5, s.rowHeight, `>= ${minRow}`);
    record(`switch ${s.id}: role switch with aria-checked`, s.role === "switch" && (s.ariaChecked === "true" || s.ariaChecked === "false"), [s.role, s.ariaChecked], ["switch", String(s.checked)]);
    if (s.busy) record(`switch ${s.id}: shows the spinner and no knob`, s.hasSpinner && !s.hasKnob, { spinner: s.hasSpinner, knob: s.hasKnob }, { spinner: true, knob: false });
    if (s.checked && !s.id.startsWith("busy")) record(`switch ${s.id}: the on track is filled with ink`, s.fill === strong, s.fill, strong);
    if (s.id.startsWith("error-")) {
      record(`switch ${s.id}: the edge is 2 px`, s.edgeWidth === "2px", s.edgeWidth, "2px");
      record(`switch ${s.id}: the edge is the danger colour`, s.edgeColour === danger, s.edgeColour, danger);
    }
    if (s.id === "error-on") record("switch error-on: the fill stays ink", s.fill === strong, s.fill, strong);
  }
  for (const c of m.checkboxes) {
    record(`checkbox ${c.id}: the box is 22 x 22`, near(c.boxSize[0], 22) && near(c.boxSize[1], 22), c.boxSize, [22, 22]);
    record(`checkbox ${c.id}: the row is at least ${minRow} px tall`, c.rowHeight >= minRow - 0.5, c.rowHeight, `>= ${minRow}`);
  }
  record("the kit section has 10 switch cases and 5 checkbox cases", m.switches.length === 10 && m.checkboxes.length === 5, [m.switches.length, m.checkboxes.length], [10, 5]);
  record("no accent inside any switch or checkbox", m.accentHits.length === 0, m.accentHits, []);
  record("no accent", true, "the .track border of error-off and error-on is not read", undefined, { skipped: ["error-off", "error-on"], reason: "D3 error edge" });
  await check(page, "the unlabelled switch is named 'Diashow Esszimmer aktiv' and is the only one", () => page.getByRole("switch", { name: "Diashow Esszimmer aktiv" }).count(), 1);
}

/** Hover cues at 1440 (a fine pointer): one cue off and on, and the error edge stays under the pointer. */
async function hoverChecks(page, theme) {
  const text = await tokenColour(page, "--af-text");
  const strongHover = await tokenColour(page, "--af-strong-hover");
  const strong = await tokenColour(page, "--af-strong");
  const danger = await tokenColour(page, "--af-danger");
  const track = (id) => page.locator(`${SW(id)} .track`);
  await page.locator("#switches").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.locator(`${SW("off")} button`).hover();
  await check(page, "hover off: the edge turns the text colour", () => computed(track("off"), "borderTopColor"), text);
  await stateShot(page, `switches-1440-${theme}-hover-off.png`);
  await page.locator(`${SW("on")} button`).hover();
  await check(page, "hover on: the fill turns --af-strong-hover", () => computed(track("on"), "backgroundColor"), strongHover);
  await stateShot(page, `switches-1440-${theme}-hover-on.png`);
  for (const id of ["error-off", "error-on"]) {
    await page.locator(`${SW(id)} button`).hover();
    await page.waitForTimeout(300);
    await check(page, `hover ${id}: the edge stays 2 px`, () => computed(track(id), "borderTopWidth"), "2px");
    await check(page, `hover ${id}: the edge stays the danger colour`, () => computed(track(id), "borderTopColor"), danger);
  }
  await check(page, "hover error-on: the fill stays ink", () => computed(track("error-on"), "backgroundColor"), strong);
  await page.mouse.move(0, 0);
}

/** The knob stretches while the button is held; letting go outside the control toggles nothing. */
async function pressedChecks(page, vp, theme) {
  await page.locator("#switches").evaluate((el) => el.scrollIntoView({ block: "start" }));
  const button = page.locator(`${SW("on")} button`);
  const box = await button.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await check(
    page,
    "pressed: the knob is stretched",
    async () => {
      const t = await computed(page.locator(`${SW("on")} .knob`), "transform");
      const m = /^matrix\(([-\d.e]+),/.exec(t);
      return m ? Number(m[1]) : t;
    },
    (v) => typeof v === "number" && v > 1,
  );
  await stateShot(page, `switches-${vp.name}-${theme}-pressed-on.png`);
  await page.mouse.move(2, 2);
  await page.mouse.up();
  await check(page, "pressed: letting go outside the control does not toggle", ariaChecked(page, "on"), "true");
}

async function focusChecks(page, vp, theme) {
  const focus = await tokenColour(page, "--af-focus");
  const button = page.locator(`${SW("off")} button`);
  const reached = await reach(page, button);
  record("focus: Tab reaches the off switch", reached, reached, true);
  await check(page, "focus: the track outline is 2 px", () => computed(page.locator(`${SW("off")} .track`), "outlineWidth"), "2px");
  await check(page, "focus: the track outline is the focus colour", () => computed(page.locator(`${SW("off")} .track`), "outlineColor"), focus);
  await stateShot(page, `switches-${vp.name}-${theme}-focus-off.png`);
}

async function clickChecks(page, vp, theme) {
  await page.locator(`${SW("off")} button`).click();
  await check(page, "click: the off switch turns on", ariaChecked(page, "off"), "true");
  await page.mouse.move(0, 0);
  await snap(page.locator("#switches"), `switches-${vp.name}-${theme}-toggled.png`);
  await page.locator(`${SW("off")} button`).click();
  await check(page, "click: the switch turns off again", ariaChecked(page, "off"), "false");
  for (const id of ["busy-on", "disabled-off"]) {
    const before = await ariaChecked(page, id)();
    await page.locator(`${SW(id)} button`).click({ force: true });
    await page.waitForTimeout(150);
    await check(page, `click: ${id} stays as it is`, ariaChecked(page, id), before);
  }
  await page.mouse.move(0, 0);
  const button = page.locator(`${SW("off")} button`);
  await button.focus();
  await page.keyboard.press("Space");
  await check(page, "keys: Space turns the off switch on", ariaChecked(page, "off"), "true");
  await page.keyboard.press("Enter");
  await check(page, "keys: Enter turns it off again", ariaChecked(page, "off"), "false");

  const box = page.locator(CB("off"));
  await box.evaluate((el) => {
    window.__afChanges = 0;
    el.addEventListener("af-change", () => window.__afChanges++);
  });
  const input = box.locator("input");
  await input.focus();
  await page.keyboard.press("Space");
  await check(page, "keys: Space ticks the checkbox input", () => input.isChecked(), true);
  await check(page, "keys: Space fires one af-change on the checkbox", () => page.evaluate(() => window.__afChanges), 1);
  await page.keyboard.press("Space");
  await check(page, "keys: Space clears the checkbox input again", () => input.isChecked(), false);
}

/** Windows high contrast: the on track paints Highlight, the off track does not. */
async function forcedChecks(page) {
  await page.emulateMedia({ forcedColors: "active" });
  await page.waitForTimeout(300);
  await snap(page.locator("#switches"), "switches-1440-forced-rest.png");
  const highlight = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.cssText = "background: Highlight; forced-color-adjust: none";
    document.body.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  });
  const on = await computed(page.locator(`${SW("on")} .track`), "backgroundColor");
  const off = await computed(page.locator(`${SW("off")} .track`), "backgroundColor");
  record("forced colours: the on track paints Highlight", on === highlight, on, highlight);
  record("forced colours: the on track differs from the off track", on !== off, { on, off });
  await page.locator("#switches").evaluate((el) => el.scrollIntoView({ block: "start" }));
  const reached = await reach(page, page.locator(`${SW("on")} button`));
  record("forced colours: Tab reaches the on switch", reached, reached, true);
  await stateShot(page, "switches-1440-forced-focus-on.png");
  await page.emulateMedia({ forcedColors: "none" });
}

async function reducedChecks(page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("body").click({ position: { x: 1, y: 1 } });
  await page.evaluate(() => {
    let a = document.activeElement;
    while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    a?.blur();
  });
  await page.waitForTimeout(300);
  await snap(page.locator("#switches"), "switches-390-reduced-rest.png");
  const property = await computed(page.locator(`${SW("on")} .knob`), "transitionProperty");
  record("reduced motion: the knob does not transition transform", !property.includes("transform"), property, "no transform");
  await page.emulateMedia({ reducedMotion: "no-preference" });
}

/** The Schalter and Ankreuzfeld rows of the states matrix, as one picture. */
async function matrixShot(page, vp) {
  const row = (name) => page.locator("#states .states > div").filter({ has: page.locator("h3", { hasText: new RegExp(`^${name}$`) }) });
  const read = async () => {
    const boxes = [await row("Schalter").boundingBox(), await row("Ankreuzfeld").boundingBox()];
    const left = Math.min(...boxes.map((b) => b.x));
    const top = Math.min(...boxes.map((b) => b.y));
    return { x: left, y: top, width: Math.max(...boxes.map((b) => b.x + b.width)) - left, height: Math.max(...boxes.map((b) => b.y + b.height)) - top };
  };
  await shoot(page, row("Schalter"), (await read()).height, `states-${vp.name}-light.png`, read);
  record("states matrix: the Schalter row has a loading cell with a spinner", (await page.locator("#states af-switch[busy]").count()) === 1, await page.locator("#states af-switch[busy]").count(), 1);
}

async function scheduleChecks(browser, vp) {
  const page = await open(browser, vp, "schedules", "light");
  try {
    const list = page
      .locator('[role="list"]')
      .filter({ has: page.locator("af-list-item") })
      .first();
    await list.waitFor({ state: "visible", timeout: 20_000 });
    await page.waitForTimeout(500);
    await snap(list, `schedules-${vp.name}-light.png`);
    const names = await list.locator("af-switch").evaluateAll((hosts) =>
      hosts.map((host) => {
        const button = host.shadowRoot.querySelector("button");
        const slot = button.querySelector("slot");
        const slotted = slot ? slot.assignedNodes({ flatten: true }).map((n) => n.textContent) : [];
        return {
          checked: button.getAttribute("aria-checked"),
          name: [...button.querySelector(".text").childNodes]
            .filter((n) => n.nodeType === 3)
            .map((n) => n.textContent)
            .concat(slotted)
            .join("")
            .trim(),
        };
      }),
    );
    record("slideshow list: there are switches", names.length > 0, names.length, "> 0");
    record(
      "slideshow list: every switch has aria-checked and a name starting with 'Diashow '",
      names.every((n) => (n.checked === "true" || n.checked === "false") && n.name.startsWith("Diashow ")),
      names,
    );
  } finally {
    await page.context().close();
  }
}

async function open(browser, vp, route, theme) {
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, locale: "de-DE", deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(stateUrl(port, { fixture: "default", route, dark: theme === "dark", lang: "de" }), { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  return page;
}

const server = await startServer(port);
const browser = await chromium.launch();
try {
  for (const vp of VIEWPORTS) {
    for (const theme of THEMES) {
      ctx = { view: vp.name, theme };
      const page = await open(browser, vp, "kit", theme);
      try {
        await page.locator("#switches").waitFor({ state: "attached", timeout: 20_000 });
        await page.locator("#switches").scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        await snap(page.locator("#switches"), `switches-${vp.name}-${theme}-rest.png`);
        if (theme === "dark") await snap(page.locator(`#switches [data-kind="switch"] [data-case="description"]`), `switches-${vp.name}-dark-description.png`);
        if (theme === "light") await snap(page.locator('#switches [data-kind="checkbox"]'), `checkboxes-${vp.name}-light.png`);
        await unionShot(
          page,
          ["busy-off", "busy-on", "error-off", "error-on"].map((id) => `#switches [data-kind="switch"] [data-case="${id}"]`),
          `switches-${vp.name}-${theme}-busy-error.png`,
        );
        await restChecks(page, vp);
        if (!vp.mobile) await hoverChecks(page, theme);
        await pressedChecks(page, vp, theme);
        await focusChecks(page, vp, theme);
        await clickChecks(page, vp, theme);
        if (!vp.mobile && theme === "light") await forcedChecks(page);
        if (vp.mobile && theme === "light") await reducedChecks(page);
        if (theme === "light") await matrixShot(page, vp);
      } finally {
        await page.context().close();
      }
    }
    ctx = { view: vp.name, theme: "light" };
    await scheduleChecks(browser, vp);
  }
} catch (e) {
  record("the journey ran to its end", false, e.message.split("\n")[0]);
} finally {
  await browser.close();
  server.close();
}

ctx = { view: "all", theme: "all" };
record(`${PLANNED_SHOTS} screenshots`, shots.size === PLANNED_SHOTS, shots.size, PLANNED_SHOTS);
writeFileSync(join(out, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
const failed = results.filter((r) => !r.ok);
for (const r of failed) console.error(`FAIL ${r.view} ${r.theme}: ${r.what} (got ${JSON.stringify(r.got)}, wanted ${JSON.stringify(r.wanted)})`);
console.log(`${results.length - failed.length}/${results.length} checks passed, ${shots.size} screenshots in ${out}`);
if (failed.length) process.exit(1);
