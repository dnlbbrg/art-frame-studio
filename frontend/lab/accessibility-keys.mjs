/**
 * The keyboard half of lab/accessibility.mjs. Every check drives real key presses and reads the real page; each finding is
 * one line, no finding means the keyboard works:
 *
 *   walk      Tab through a page: every stop can be seen (not covered, not off screen), draws a focus indicator that
 *             contrasts 3:1 with what it sits on (pixels compared with and without focus), the walk never sticks, and a
 *             control that only answers a pointer (cursor: pointer, no way to focus it) is reported.
 *   sheets    every sheet and dialog of lab/sheet-cases.mjs: Tab stays inside a modal one, Escape closes it, the focus goes
 *             back to the element that held it before, and that element opens the sheet again with Enter.
 */
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { HELPERS } from "./accessibility-page.mjs";
import { SHEETS } from "./sheet-cases.mjs";
import { decodePng } from "./png-decode.mjs";
import { stateUrl } from "./state-url.mjs";

const luminance = ([r, g, b]) => {
  const f = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** The focus indicator of the focused element: pixels around it with focus and without. Returns { changed, ratio } or null. */
async function indicator(page, rect) {
  const pad = 8;
  const vp = page.viewportSize();
  const x = Math.max(0, Math.floor(rect.x - pad));
  const y = Math.max(0, Math.floor(rect.y - pad));
  const clip = { x, y, width: Math.min(vp.width - x, Math.ceil(rect.w + pad * 2)), height: Math.min(vp.height - y, Math.ceil(rect.h + pad * 2)) };
  if (clip.width < 4 || clip.height < 4) return null;
  const withFocus = decodePng(await page.screenshot({ clip, animations: "disabled" }));
  await page.evaluate(() => window.__a11y.deepActive()?.blur());
  await page.waitForTimeout(60);
  const without = decodePng(await page.screenshot({ clip, animations: "disabled" }));
  const changed = [];
  const rest = new Map();
  for (let j = 0; j < withFocus.height; j += 1)
    for (let i = 0; i < withFocus.width; i += 1) {
      const [p, q] = [withFocus.at(i, j), without.at(i, j)];
      if (Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2])) > 24) changed.push({ p, q });
      else rest.set(q.join(","), (rest.get(q.join(",")) ?? 0) + 1);
    }
  if (changed.length < 6) return { changed: changed.length, ratio: 0 };
  // the indicator against what it sits on: its pixels as drawn, against the same pixels without focus
  const ratios = changed.map(({ p, q }) => contrast(p, q)).sort((a, b) => a - b);
  return { changed: changed.length, ratio: ratios[Math.floor(ratios.length * 0.9)], clip, withFocus: null };
}

/** Tab through the open page; one string per problem, tagged with `label`. */
export async function walk(page, label, { max = 150, rings = true, shots = null } = {}) {
  const found = [];
  await page.evaluate(HELPERS);
  await page.evaluate(() => {
    window.__a11y.deepActive()?.blur();
    document.activeElement?.blur?.();
    window.scrollTo(0, 0);
  });
  let prev = 0;
  let same = 0;
  let stops = 0;
  for (let i = 1; i <= max; i += 1) {
    await page.keyboard.press("Tab");
    await page.evaluate(() => window.__a11y.settle());
    const s = await page.evaluate((n) => window.__a11y.stop(n), i);
    if (s.body) {
      if (stops === 0) found.push(`${label}: Tab never reached a control`);
      break;
    }
    if (s.again) {
      // a time field takes a few Tabs for its parts; the same control five times in a row is a stuck Tab, an earlier one means the walk came round
      if (s.visit !== prev) break;
      same += 1;
      if (same >= 5) {
        found.push(`${label}: Tab sticks on ${s.path}`);
        break;
      }
      continue;
    }
    same = 0;
    stops += 1;
    prev = i;
    const before = found.length;
    if (!s.inView) found.push(`${label}: focus is off screen on ${s.path}`);
    else if (!s.clear) found.push(`${label}: focus is covered on ${s.path}`);
    else if (rings) {
      const ring = await indicator(page, s.rect);
      if (ring && ring.changed < 6) found.push(`${label}: no visible focus indicator on ${s.path}`);
      else if (ring && ring.ratio < 3) found.push(`${label}: focus indicator ${ring.ratio.toFixed(1)}:1 on ${s.path}`);
      // the indicator check blurred the control: give the focus back before the next Tab
      await page.evaluate((n) => {
        const all = [];
        const deep = (root) => {
          for (const el of root.querySelectorAll("*")) {
            if (el.__a11yVisit === n) all.push(el);
            if (el.shadowRoot) deep(el.shadowRoot);
          }
        };
        deep(document);
        all[0]?.focus({ preventScroll: true });
      }, i);
    }
    // a picture of the page at the stop that failed, to look at
    if (shots && found.length > before) await page.screenshot({ path: join(shots, `${label.replace(/\W+/g, "-")}-${i}.png`) });
  }
  if (stops === 0 || stops >= max) found.push(`${label}: ${stops} Tab stops without coming round (more than ${max}?)`);
  for (const p of await page.evaluate(() => window.__a11y.pointerOnly())) found.push(`${label}: only a pointer reaches ${p}`);
  return found;
}

const SETTLED = () => {
  const o = document.querySelector("artframe-studio-panel")?.shadowRoot?.querySelector("af-router-outlet");
  return !!o?.shadowRoot?.querySelector('section.layer[data-state="active"] .column > :not(af-skeleton-gate)');
};

export async function load(context, port, entry, theme, lang = "de") {
  const page = await context.newPage();
  await page.goto(stateUrl(port, { fixture: entry.fixture ?? "default", route: entry.route, dark: theme === "dark", lang }), { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(SETTLED, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(700);
  if (entry.act) await entry.act(page, page.viewportSize());
  await page.waitForTimeout(500);
  return page;
}

/** Every sheet and dialog: Tab stays inside, Escape closes, the focus returns to the opener, and Enter on the opener opens it again. */
async function sheets(browser, { port, viewports }) {
  const found = [];
  for (const vp of viewports) {
    const narrow = vp.width < 600;
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: "light", reducedMotion: "reduce", locale: "de-DE", hasTouch: narrow });
    try {
      for (const sheet of SHEETS) {
        if ((sheet.wide && narrow) || (sheet.narrow && !narrow) || sheet.touch || sheet.name === "theme-hint") continue;
        const label = `${sheet.name} ${vp.width}`;
        const page = await context.newPage();
        try {
          await page.addInitScript(() => localStorage.clear());
          const q = new URLSearchParams({ mock: "1", fixture: sheet.fixture ?? "default", dark: "0", path: `/${sheet.route}`, lang: "de", ha: "1", ...(sheet.query ?? {}) });
          await page.goto(`http://127.0.0.1:${port}/?${q}`, { waitUntil: "networkidle" });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForFunction(SETTLED, null, { timeout: 8000 }).catch(() => {});
          await page.waitForTimeout(900);
          await page.evaluate(HELPERS);
          // every focus change is logged: the element focused before the sheet took the focus is its opener
          await page.evaluate(() => {
            window.__focusLog = [];
            document.addEventListener("focusin", (e) => window.__focusLog.push(e.composedPath()[0]), true);
            // a focus move inside one shadow tree never reaches the document: ask at the click as well; an entry of an
            // open menu sheet closes with it, there the menu's own button is the opener
            const atClick = () => {
              const a = window.__a11y.deepActive();
              if (a && !window.__a11y.sheetOf(a)) window.__focusLog.push(a);
            };
            document.addEventListener("click", atClick, true);
          });
          if ((await sheet.open(page, "de")) === false) {
            found.push(`${label}: the opener was not found`);
            continue;
          }
          await page.waitForTimeout(900);
          const opened = await page.evaluate(() => window.__a11y.openSheets().length);
          if (!opened) {
            found.push(`${label}: did not open`);
            continue;
          }
          const hasOpener = await page.evaluate(() => {
            const log = window.__focusLog;
            const opener = [...log].reverse().find((el) => el !== document.body && el.isConnected && !window.__a11y.sheetOf(el));
            window.__opener = opener ?? null;
            window.__openerPath = opener ? window.__a11y.path(opener) : "";
            return !!opener;
          });
          const modal = await page.evaluate(() => {
            const top = window.__a11y.openSheets().at(-1);
            return !!top && top.shadowRoot?.querySelector('[aria-modal="true"]') !== null;
          });
          // focus must be inside the sheet once it has opened
          const first = await page.evaluate(() => {
            const a = window.__a11y.deepActive();
            return { inSheet: !!(a && window.__a11y.sheetOf(a)), body: a === document.body };
          });
          if (!first.inSheet && !sheet.focusMayLeave) found.push(`${label}: the focus did not move into the sheet`);
          // Tab and Shift+Tab never leave a modal sheet
          if (modal) {
            for (const key of ["Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
              await page.keyboard.press(key);
              const left = await page.evaluate(() => {
                const a = window.__a11y.deepActive();
                return !(a && window.__a11y.sheetOf(a));
              });
              if (left) {
                found.push(`${label}: ${key} left the modal sheet (focus trap)`);
                break;
              }
            }
          }
          for (const round of [1, 2]) {
            const before = await page.evaluate(() => window.__a11y.openSheets().length);
            await page.keyboard.press("Escape");
            await page.waitForTimeout(800);
            const after = await page.evaluate(() => window.__a11y.openSheets().length);
            if (after !== before - 1) {
              found.push(`${label}: Escape left ${after} of ${before} sheets open`);
              break;
            }
            if (sheet.stacked && after > 0) break;
            const back = await page.evaluate(() => {
              const a = window.__a11y.deepActive();
              const op = window.__opener;
              return { body: a === document.body || !a, same: !!op && a === op, connected: !op || op.isConnected, opener: window.__openerPath, now: a ? window.__a11y.path(a) : "" };
            });
            if (!sheet.focusMayLeave && hasOpener && back.connected && !back.same) found.push(`${label}: focus did not return to ${back.opener} (it is on ${back.now || "nothing"})`);
            else if (!sheet.focusMayLeave && back.body) found.push(`${label}: focus is on nothing after the sheet closed`);
            if (round === 2 || sheet.focusMayLeave || !hasOpener || !back.same) break;
            // the opener works from the keyboard: Enter opens the sheet again
            await page.keyboard.press("Enter");
            await page.waitForTimeout(900);
            let again = await page.evaluate(() => window.__a11y.openSheets().length);
            if (!again) {
              await page.keyboard.press("Space");
              await page.waitForTimeout(900);
              again = await page.evaluate(() => window.__a11y.openSheets().length);
            }
            if (!again) {
              found.push(`${label}: ${back.opener} does not open the sheet with Enter or Space`);
              break;
            }
          }
        } catch (err) {
          found.push(`${label}: ${String(err).split("\n")[0]}`);
        } finally {
          await page.close();
        }
      }
    } finally {
      await context.close();
    }
  }
  return found;
}

/** The pages and states the Tab walk visits. */
const WALKS = [
  { name: "wall", fixture: "default", route: "wall" },
  { name: "frames", fixture: "default", route: "frames" },
  { name: "frame", fixture: "default", route: "frames/AA0000000003" },
  { name: "library", fixture: "default", route: "library" },
  { name: "schedules", fixture: "default", route: "schedules" },
  { name: "slideshow-editor", fixture: "default", route: "schedules/rot-1" },
  { name: "activity", fixture: "default", route: "activity" },
  { name: "settings", fixture: "default", route: "settings" },
];

export async function keyboardFindings(browser, { port, viewports, themes, args }) {
  const found = [];
  if (args["key-shots"]) mkdirSync((args["key-shots"] = resolve(args["key-shots"])), { recursive: true });
  const only = args["keys-only"] ? args["keys-only"].split(",") : null;
  const run = (name) => !only || only.includes(name);
  if (run("walk")) {
    for (const vp of viewports)
      for (const theme of themes) {
        const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: theme, reducedMotion: "reduce", locale: "de-DE", hasTouch: vp.width < 600 });
        try {
          for (const entry of WALKS.filter((w) => !args.walk || args.walk.split(",").includes(w.name))) {
            const page = await load(context, port, entry, theme);
            try {
              found.push(...(await walk(page, `walk ${entry.name} ${vp.width} ${theme}`, { rings: !args["no-rings"], shots: args["key-shots"] ?? null })));
            } catch (err) {
              found.push(`walk ${entry.name} ${vp.width} ${theme}: ${String(err).split("\n")[0]}`);
            } finally {
              await page.close();
            }
          }
        } finally {
          await context.close();
        }
      }
  }
  if (run("sheets")) found.push(...(await sheets(browser, { port, viewports })));
  return found;
}
