#!/usr/bin/env node
/**
 * Lab for the photo editor's top bar on phones held sideways, short upright ones (Safari with its bars) and tablets, in
 * Chromium and WebKit: the picture title stays readable beside both main actions and every target is large enough for a finger.
 * Writes PNGs and checks.json to --out; exits 1 when a check fails.
 *
 *   npm run build:lab && node lab/editor-topbar.mjs --port 5352 --out <dir> [--only 844x390]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium, webkit } from "playwright";
import { EDITOR_ROOT } from "./editor-kit.mjs";
import { startServer } from "./lab-common.mjs";

const { values: args } = parseArgs({ options: { port: { type: "string", default: "5352" }, out: { type: "string", default: ".lab-out/editor-topbar" }, only: { type: "string", default: "" } } });
const port = Number(args.port);
const out = resolve(args.out);
const SIDEWAYS = ["844x390", "667x375", "932x430", "740x360"];
const UPRIGHT_SHORT = ["320x568", "375x553", "390x664", "430x670", "560x640"];
const TABLET = ["600x960", "744x1133", "820x1180", "999x1300", "1024x768", "1180x820"];
const SIZES = [...SIDEWAYS, ...UPRIGHT_SHORT, ...TABLET].filter((name) => name.startsWith(args.only));
const TITLES = ["24. Dezember 2026 · 17:02", "Büro links · 13. Dezember 2026", "A picture title far too long for the top bar of any phone, whatever stands beside it"];
const TITLE_CHARS = 16;
const IMAGE = "img-0001";
const FRAME = "AA0000000001"; // Büro links, portrait

/** Runs in the page: puts each title into the top bar and measures what of it can be read beside the actions. */
function auditTopBar({ root, titles, minChars }) {
  const R = eval(root);
  const problems = [];
  const shown = [];
  const targets = [];
  const title = R.querySelector("#title");
  const pen = document.createElement("canvas").getContext("2d");
  const deepAt = (x, y) => {
    let hit = document.elementFromPoint(x, y);
    for (let inner = hit?.shadowRoot?.elementFromPoint(x, y); inner && inner !== hit; inner = hit.shadowRoot?.elementFromPoint(x, y)) hit = inner;
    return hit;
  };
  const within = (el, host) => {
    for (let n = el; n; n = n.parentNode ?? n.host) if (n === host) return true;
    return false;
  };
  for (const text of titles) {
    title.textContent = title.title = text;
    const box = title.getBoundingClientRect();
    const cs = getComputedStyle(title);
    pen.font = cs.font;
    // the layout says whether the title is cut: WebKit's canvas measures the same text a few pixels wider
    const cut = title.scrollWidth > title.clientWidth + 1;
    const room = box.width - pen.measureText("…").width;
    let chars = cut ? 0 : text.length;
    while (chars < text.length && pen.measureText(text.slice(0, chars + 1)).width <= room) chars += 1;
    shown.push(`${chars}/${text.length}`);
    if (chars < Math.min(minChars, text.length)) problems.push({ kind: "title-unreadable", el: "#title", chars, text });
    if (cut && (cs.textOverflow !== "ellipsis" || cs.overflowX === "visible")) problems.push({ kind: "title-no-ellipsis", el: "#title", text });
    const parts = ["#title", "#btnCancel", "#btnUndo", "#btnRedo", "#btnMore", "#btnSaveMain"]
      .map((q) => ({ q, el: R.querySelector(q) }))
      // tiny: undo and redo sit in the more menu
      .filter(({ q, el }) => !el.hidden && !(/Undo|Redo/.test(q) && R.querySelector("#app").hasAttribute("data-tiny")));
    // the split send holds two buttons, each a target of its own
    const send = R.querySelector("#btnSend");
    if (!send.hidden) parts.push(...[".main", ".door"].map((q) => ({ q: `#btnSend ${q}`, el: send.shadowRoot.querySelector(q) })));
    parts.forEach((p) => (p.r = p.el.getBoundingClientRect()));
    targets.push(
      parts
        .slice(1)
        .map(({ q, r }) => `${q} ${Math.round(r.width)}`)
        .join(", "),
    );
    for (const { q, el, r } of parts) {
      if (r.width === 0 || r.left < 0 || r.top < 0 || r.right > innerWidth) problems.push({ kind: "off-bar", el: q, left: Math.round(r.left), right: Math.round(r.right) });
      if (q === "#title") continue;
      // the target may reach past the drawn button (the send button is 36 px tall): ask who takes a tap 21 px off the middle
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
      if (r.width < 43.5 || ![-21, 21].every((d) => within(deepAt(x, y + d), el))) problems.push({ kind: "small-target", el: q, w: Math.round(r.width), h: Math.round(r.height) });
    }
    parts.forEach((a, i) =>
      parts.slice(i + 1).forEach((b) => {
        if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 1)
          problems.push({ kind: "overlap", el: `${a.q} ${b.q}` });
      }),
    );
  }
  // title and format read as one block, in two lines or in one
  const apart = R.querySelector(".c-title .fmt").getBoundingClientRect().top - title.getBoundingClientRect().bottom;
  if (!R.querySelector("#app").hasAttribute("data-tiny") && apart > 4) problems.push({ kind: "format-apart", apart });
  // a phone whose status bar lies over the page: the bar keeps clear of it, and a toast never covers the bar
  const app = R.querySelector("#app");
  const top = (q) => R.querySelector(q).getBoundingClientRect().top;
  for (const inset of [0, 20]) {
    app.style.setProperty("--af-safe-top", `${inset}px`);
    if (Math.min(top("#title"), top("#btnCancel")) < inset) problems.push({ kind: "under-status-bar", inset, title: top("#title") });
    const bar = R.querySelector(".topbar").getBoundingClientRect().bottom;
    if (top(".toasts") < bar) problems.push({ kind: "toast-over-bar", inset, toast: top(".toasts"), bar });
  }
  app.style.removeProperty("--af-safe-top");
  return { shown, targets, problems };
}

if (!SIZES.length) throw new Error(`no size starts with "${args.only}"`);
mkdirSync(out, { recursive: true });
const report = { sizes: {}, totalProblems: 0 };
const server = await startServer(port);
let browser;
try {
  for (const engine of [chromium, webkit]) {
    browser = await engine.launch();
    for (const name of SIZES) {
      const [width, height] = name.split("x").map(Number);
      for (const lang of ["de", "en"]) {
        const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
        const page = await ctx.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(String(e)));
        const states = {};
        for (const [state, query] of [
          ["send", ""],
          ["show", "&return=frame"],
        ]) {
          const q = new URLSearchParams({ mock: "1", fixture: "default", path: `/library/image/${IMAGE}/studio?for=${FRAME}${query}`, lang });
          await page.goto(`http://127.0.0.1:${port}/?${q}`, { waitUntil: "networkidle" });
          await page.waitForFunction((root) => !!eval(root)?.host.debug?.S.lay, EDITOR_ROOT, { timeout: 45000 });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(400);
          const { shown, targets, problems } = await page.evaluate(auditTopBar, { root: EDITOR_ROOT, titles: TITLES, minChars: TITLE_CHARS });
          const file = join(out, `${name}-${engine.name()}-${lang}-title-${state}.png`);
          await page.screenshot({ path: file });
          states[`title:${state}`] = { file, shown, targets, problems };
        }
        const problemCount = Object.values(states).reduce((n, s) => n + s.problems.length, 0);
        report.sizes[`${name}-${engine.name()}-${lang}`] = { states, errors, problemCount };
        report.totalProblems += problemCount + errors.length;
        await ctx.close();
      }
    }
    await browser.close();
  }
} finally {
  await browser?.close();
  server.close();
}
writeFileSync(join(out, "checks.json"), JSON.stringify(report, null, 2));
console.log(`problems: ${report.totalProblems}`);
for (const [size, r] of Object.entries(report.sizes)) {
  for (const e of r.errors) console.log(`${size}: page error ${e}`);
  for (const [name, s] of Object.entries(r.states)) for (const p of s.problems) console.log(`${size} ${name}: ${JSON.stringify(p)}`);
}
process.exit(report.totalProblems ? 1 : 0);
