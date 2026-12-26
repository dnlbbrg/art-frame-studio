#!/usr/bin/env node
/**
 * Lab for the Bildstudio : opens the editor in the mock panel at five sizes,
 * drives every state of the console, screenshots the named ones and checks every visible control:
 * not clipped, not overlapping, equal heights per row, touch targets, the stage keeps half the
 * height, and a real-mouse hit test (the pointer over the control's centre hovers that control).
 * Writes PNGs and checks.json to --out; exits 1 when a check fails.
 *
 *   npm run build:lab && node lab/editor-states.mjs --port 5351 --out <dir> [--only 390] [--combos light-de,dark-en]
 *   LAB_BUNDLE=<dir> points it at a bundle built elsewhere.
 * Every size runs the console sweep (every mode, tool, option and state) in light and dark, German and
 * English; the flows that need German copy (drafts, conflict, leave question) run once per size in light-de.
 * Per size and combo it also asserts: one stage ground in every mode, rulers on the frame's edge, crop
 * handles only in Zuschnitt and never under the view plate, the menu's caps (none on bare touch), the
 * overview's focus, footer and phrases, the edited marks, the panel head grammar and the phone top bar.
 * The title and targets of the top bar at every phone size: editor-topbar.mjs.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { EDITOR_ROOT as ROOT, openWithoutPicture } from "./editor-kit.mjs";
import { startServer } from "./lab-common.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "1"]] : acc), []),
);
const port = Number(args.port ?? 5351);
const out = resolve(args.out ?? ".lab-out/editor");
const ONLY = args.only;
const COMBOS = (args.combos ?? "light-de,dark-de,light-en,dark-en").split(",");
const SIZES = [
  { name: "320x568", w: 320, h: 568, touch: true },
  { name: "390x664", w: 390, h: 664, touch: true },
  { name: "390x844", w: 390, h: 844, touch: true },
  { name: "768x1024", w: 768, h: 1024, touch: true },
  { name: "1024x1366", w: 1024, h: 1366, touch: true },
  { name: "1440x900", w: 1440, h: 900, touch: false },
  { name: "1920x1080", w: 1920, h: 1080, touch: false },
];
const IMAGE = "img-0001";
const innerWidthOf = (sz) => sz.w;
const FRAME = "AA0000000001"; // Büro links, portrait
const LANDSCAPE = "AA0000000002"; // Flur, landscape

/** Runs in the page: measures every visible control of the console, popovers and dialogs. */
function audit(ctx) {
  const deep = (root, sel) => {
    const hit = root.querySelector(sel);
    if (hit) return hit;
    for (const el of root.querySelectorAll("*")) {
      const inner = el.shadowRoot && deep(el.shadowRoot, sel);
      if (inner) return inner;
    }
    return null;
  };
  const host = deep(document, "af-studio");
  const R = host.shadowRoot;
  const minTarget = ctx.touch ? 44 : 36;
  const up = (n) => n.parentElement || (n.getRootNode() instanceof ShadowRoot ? n.getRootNode().host : null);
  const hiddenUp = (el) => {
    for (let n = el; n; n = up(n)) if (n.hidden) return true;
    return false;
  };
  const vis = (el) => {
    if (hiddenUp(el)) return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && +cs.opacity > 0.01;
  };
  const roots = [...R.querySelectorAll(".console, .popover, .menu, af-dialog, .stage-err, .restore, .draft-banner")].filter(vis);
  const sel = "button, input:not([type=checkbox]), .nf, .seg, [role=slider], af-tool-item"; // a tool tile is its own tab (role on the host), not a button
  let ctrls = roots.flatMap((r) => (r.matches(sel) ? [r] : []).concat([...r.querySelectorAll(sel)])).filter(vis);
  ctrls = [...new Set(ctrls)].filter((el) => !(el.matches("input") && el.closest(".nf")));
  const problems = [];
  const clipBox = (el) => {
    let b = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    for (let a = up(el); a && a !== document.documentElement; a = up(a)) {
      if (a === document.body) continue;
      const cs = getComputedStyle(a);
      if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
      const r = a.getBoundingClientRect();
      const bl = parseFloat(cs.borderLeftWidth),
        bt = parseFloat(cs.borderTopWidth);
      b = { left: Math.max(b.left, r.left + bl), top: Math.max(b.top, r.top + bt), right: Math.min(b.right, r.left + bl + a.clientWidth), bottom: Math.min(b.bottom, r.top + bt + a.clientHeight) };
    }
    return b;
  };
  const name = (el) => (el.id ? "#" + el.id : "") + "." + [...el.classList].join(".") + ' "' + (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40) + '"';
  let scrolledAway = 0;
  ctrls = ctrls.filter((el) => {
    const r = el.getBoundingClientRect(),
      b = clipBox(el);
    const w = Math.min(r.right, b.right) - Math.max(r.left, b.left),
      h = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top);
    if (w <= 0.5 || h <= 0.5) {
      scrolledAway++;
      return false;
    }
    if (w < r.width - 1 || h < r.height - 1) {
      // the tool row scrolls sideways under a fade on purpose: a tile half under the edge is a scroll hint
      if (el.closest(".c-items")) {
        scrolledAway++;
        return false;
      }
      problems.push({ kind: "partly-hidden", el: name(el), shownW: Math.round(w), w: Math.round(r.width), shownH: Math.round(h), h: Math.round(r.height) });
    }
    return true;
  });
  const selItem = R.querySelector('#cItems [aria-selected="true"]');
  if (!ctx.pagedAway && selItem && vis(selItem) && !ctrls.includes(selItem)) problems.push({ kind: "selected-hidden", el: selItem.textContent.trim() });
  // the open tool stays clear of the 32 px fade (prototype konsole-v2 DESIGN.md)
  if (!ctx.pagedAway && selItem && ctrls.includes(selItem)) {
    const strip = selItem.closest(".c-items"),
      row = strip.getBoundingClientRect(),
      sr = selItem.getBoundingClientRect();
    const fadeLeft = strip.scrollLeft > 1,
      fadeRight = strip.scrollLeft < strip.scrollWidth - strip.clientWidth - 1;
    if ((fadeLeft && sr.left - row.left < 31.5) || (fadeRight && row.right - sr.right < 31.5))
      problems.push({ kind: "selected-under-fade", el: name(selItem), left: Math.round(sr.left - row.left), right: Math.round(row.right - sr.right) });
  }
  for (const el of ctrls) {
    const r = el.getBoundingClientRect();
    for (const t of [el, ...el.querySelectorAll("span, .lbl")]) {
      // .vh and the 1 px clip idiom are labels for screen readers only
      if (!vis(t) || t.classList.contains("vh") || (t.clientWidth <= 1 && t.clientHeight <= 1)) continue;
      if (t.scrollWidth > t.clientWidth + 1 && getComputedStyle(t).overflow !== "visible") problems.push({ kind: "clipped", el: name(el), scrollWidth: t.scrollWidth, clientWidth: t.clientWidth });
      if (t !== el && t.textContent.trim()) {
        const tr = t.getBoundingClientRect();
        if (tr.right > r.right + 1 || tr.left < r.left - 1 || tr.bottom > r.bottom + 1 || tr.top < r.top - 1)
          problems.push({ kind: "text-outside", el: name(el), text: t.textContent.trim().slice(0, 30) });
      }
    }
    if (el.scrollWidth > el.clientWidth + 1) problems.push({ kind: "clipped", el: name(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
    // the tool row bleeds to the screen edge and scrolls under its fade: a tile there is cut by the row, not lost
    if ((r.left < -0.5 || r.right > innerWidth + 0.5) && !el.closest(".c-items")) problems.push({ kind: "off-screen", el: name(el), left: Math.round(r.left), right: Math.round(r.right) });
    const isSeg = el.classList.contains("seg");
    const isSlider = el.getAttribute("role") === "slider";
    if (!isSeg && !isSlider && (r.height < minTarget - 0.5 || r.width < minTarget - 0.5))
      problems.push({ kind: "small-target", el: name(el), w: Math.round(r.width), h: Math.round(r.height), min: minTarget });
  }
  const rootOf = (el) => el.closest(".popover, .menu, af-dialog") || R;
  const leaf = ctrls.filter((a) => !ctrls.some((b) => b !== a && b.contains(a) && !b.classList.contains("seg")) || a.closest(".seg"));
  for (let i = 0; i < leaf.length; i++)
    for (let j = i + 1; j < leaf.length; j++) {
      const a = leaf[i],
        b = leaf[j];
      if (a.contains(b) || b.contains(a) || rootOf(a) !== rootOf(b)) continue;
      const ra = a.getBoundingClientRect(),
        rb = b.getBoundingClientRect();
      const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left),
        iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (ix > 1 && iy > 1) problems.push({ kind: "overlap", a: name(a), b: name(b), ix: Math.round(ix), iy: Math.round(iy) });
    }
  for (const rs of [".tb-l", ".tb-r", ".foot", ".c-act", ".c-ctl .opts", ".undo-group", ".c-items", ".c-modes", ".swatches", ".popover .acts", ".draft-banner .acts"])
    for (const row of R.querySelectorAll(rs)) {
      if (!vis(row)) continue;
      const kids = [...row.querySelectorAll(":scope > button, :scope > .seg, :scope > label, :scope > div > button, :scope > .nf")]
        .filter(vis)
        .filter((k) => !k.closest(".seg") || k.classList.contains("seg"));
      const hs = [...new Set(kids.map((k) => Math.round(k.getBoundingClientRect().height)))];
      if (hs.length > 1) problems.push({ kind: "row-heights", row: rs, heights: hs, els: kids.map(name) });
    }
  // Level 3's head line shares the control's two edges (name over its left end, last action over its right end)
  const lv3 = R.querySelector("#lv3");
  if (lv3 && vis(lv3)) {
    const ctl = R.querySelector("#cCtl").getBoundingClientRect();
    const k = [...R.querySelectorAll("#cHl > *")].find(vis);
    const acts = [...R.querySelectorAll("#cAct > *")].filter(vis);
    const ctlKids = [...R.querySelectorAll("#cCtl > *")].filter(vis);
    if (ctlKids.length && k && !lv3.classList.contains("frei")) {
      const left = Math.min(...ctlKids.map((c) => c.getBoundingClientRect().left));
      if (Math.abs(k.getBoundingClientRect().left - left) > 2) problems.push({ kind: "head-edge", el: "name vs control left", d: Math.round(k.getBoundingClientRect().left - left) });
    }
    if (acts.length && ctlKids.length) {
      const right = Math.max(...ctlKids.map((c) => c.getBoundingClientRect().right));
      const last = acts[acts.length - 1].getBoundingClientRect().right;
      if (Math.abs(last - right) > 2 && right - ctl.left > ctl.width - 4) problems.push({ kind: "head-edge", el: "last action vs control right", d: Math.round(last - right) });
    }
    // the head line's parts never collide
    const parts = ["#cHl", "#cVl", "#cAct"]
      .map((q) => R.querySelector(q))
      .filter(vis)
      .map((e) => [...e.children].filter(vis))
      .flat();
    for (let i = 0; i < parts.length; i++)
      for (let j = i + 1; j < parts.length; j++) {
        const a = parts[i].getBoundingClientRect(),
          b = parts[j].getBoundingClientRect();
        if (parts[i].contains(parts[j]) || parts[j].contains(parts[i])) continue;
        const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left),
          iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ix > 1 && iy > 1) problems.push({ kind: "head-overlap", a: name(parts[i]), b: name(parts[j]) });
      }
  }
  // the mode rule lies under the open mode's label, on the row's hairline
  const tabs = R.querySelector("#cTabs")?.shadowRoot,
    ink = tabs?.querySelector(".rule"),
    on = tabs?.querySelector('button[aria-selected="true"] .label');
  if (ink && on && vis(R.querySelector(".lv1"))) {
    ink.getAnimations().forEach((an) => an.finish()); // the rule slides in 200 ms: measure where it comes to rest, not where the load put it
    const a = ink.getBoundingClientRect(),
      b = on.getBoundingClientRect(),
      row = R.querySelector(".lv1").getBoundingClientRect();
    if (Math.abs(a.left - b.left) > 1.5 || Math.abs(a.width - b.width) > 1.5 || Math.abs(a.bottom - row.bottom) > 1.5)
      problems.push({ kind: "mode-rule", rule: [Math.round(a.left), Math.round(a.width), Math.round(a.bottom)], label: [Math.round(b.left), Math.round(b.width)], rowBottom: Math.round(row.bottom) });
  }
  // the open tool never sits under the edge fade
  const items = R.querySelector("#cItems");
  if (items && selItem && vis(items)) {
    const a = items.getBoundingClientRect(),
      b = selItem.getBoundingClientRect();
    if ((items.classList.contains("more-l") && b.left < a.left + 32 - 1) || (items.classList.contains("more-r") && b.right > a.right - 32 + 1))
      problems.push({ kind: "selected-under-fade", el: selItem.textContent.trim() });
    const over = items.scrollWidth > items.clientWidth + 1;
    if (over !== (items.classList.contains("more-l") || items.classList.contains("more-r"))) problems.push({ kind: "edge-fade", over, cls: items.className });
  }
  const ti = R.querySelector("#title");
  // A long title may end in an ellipsis (the title slot gives way); then its full text must sit in the title attribute.
  const ellipsed = ti && getComputedStyle(ti).textOverflow === "ellipsis" && ti.title === ti.textContent;
  if (ti && vis(ti) && ti.scrollWidth > ti.clientWidth + 1 && !ellipsed) problems.push({ kind: "clipped", el: "#title", scrollWidth: ti.scrollWidth, clientWidth: ti.clientWidth });
  const st = R.querySelector(".stage").getBoundingClientRect();
  if (st.height < innerHeight * 0.5 && !R.querySelector(".popover.sheet, af-dialog")) problems.push({ kind: "stage-small", h: Math.round(st.height), vh: innerHeight });
  // Short layout: the merged top bar and the view plate fit the panel, and the send reads "Senden"
  const appEl = R.querySelector("#app");
  if (appEl.hasAttribute("data-short")) {
    const ab = appEl.getBoundingClientRect(),
      vc = R.querySelector("#viewCtl").getBoundingClientRect(),
      send = R.querySelector("#btnSend");
    if (ab.left < -0.5 || ab.right > innerWidth + 0.5) problems.push({ kind: "short-shifted", left: Math.round(ab.left), right: Math.round(ab.right) });
    if (vc.left < -0.5 || vc.right > innerWidth + 0.5) problems.push({ kind: "short-view-plate", left: Math.round(vc.left), right: Math.round(vc.right) });
    const tbr = R.querySelector(".tb-r").getBoundingClientRect();
    if (tbr.right > innerWidth + 0.5 || R.querySelector("#foot").children.length) problems.push({ kind: "short-topbar", right: Math.round(tbr.right), foot: R.querySelector("#foot").children.length });
    if (send && vis(send)) {
      const word = send.shadowRoot.querySelector(".cell > span:not([data-off])")?.textContent.trim();
      if (!/^(Senden|Send)$/.test(word)) problems.push({ kind: "short-send-label", word });
    }
  }
  // Targets for the hit test: the centre of every control that is not covered by design (a popover over the console).
  // Clear the marks of the previous state first: a stale mark on a now hidden control would answer for this one.
  for (const el of R.querySelectorAll("[data-lab-hit]")) el.removeAttribute("data-lab-hit");
  ctrls.forEach((el, i) => el.setAttribute("data-lab-hit", String(i)));
  const hits = ctrls.map((el, i) => {
    const r = el.getBoundingClientRect();
    return { i, x: r.left + r.width / 2, y: r.top + r.height / 2, name: name(el), floating: !!el.closest(".popover, .menu, af-dialog") };
  });
  return { controls: ctrls.length, scrolledAway, problems, hits, layered: !!R.querySelector(".popover, .menu, af-dialog") };
}

/** Real mouse: move the pointer over each control's centre and ask the control whether it is hovered. */
async function hitTest(page, a) {
  const problems = [];
  for (const h of a.hits) {
    if (a.layered && !h.floating) continue; // the console sits under an open popover or dialog on purpose
    await page.mouse.move(h.x, h.y);
    const res = await page.evaluate(
      ([root, i, x, y]) => {
        const R = eval(root);
        const el = R.querySelector(`[data-lab-hit="${i}"]`);
        if (!el) return { gone: true };
        // Controls the state switches off on purpose (the error state dims the areas) take no pointer.
        if (getComputedStyle(el).pointerEvents === "none") return { inert: true };
        if (el.matches(":hover")) return { ok: true };
        let top = document.elementFromPoint(x, y);
        while (top && top.shadowRoot && top.shadowRoot.elementFromPoint(x, y) && top.shadowRoot.elementFromPoint(x, y) !== top) top = top.shadowRoot.elementFromPoint(x, y);
        // Hover state can lag a text swap under a resting pointer; the topmost element still tells who gets the click.
        if (top && el.contains(top)) return { ok: true };
        const owner = top && top.closest("button");
        return {
          over: top
            ? `${top.localName}#${top.id}.${[...top.classList].join(".")}${owner ? ` in ${owner.id || owner.className} "${owner.textContent.trim().slice(0, 20)}"${owner.isConnected ? "" : " (detached)"}` : ""}`
            : null,
          elConnected: el.isConnected,
        };
      },
      [ROOT, h.i, h.x, h.y],
    );
    if (!res.ok && !res.inert) problems.push({ kind: "hit-miss", el: h.name, x: Math.round(h.x), y: Math.round(h.y), over: res.over ?? (res.gone ? "gone" : null), elConnected: res.elConnected });
  }
  await page.mouse.move(1, 1);
  return problems;
}

mkdirSync(out, { recursive: true });
const server = await startServer(port);
const report = { when: new Date().toISOString(), sizes: {}, totalProblems: 0 };
let browser;
try {
  browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  for (const sz of SIZES)
    for (const combo of COMBOS) {
      if (ONLY && !sz.name.includes(ONLY)) continue;
      const [theme, lang] = combo.split("-");
      const full = combo === "light-de";
      const ctx = await browser.newContext({
        viewport: { width: sz.w, height: sz.h },
        deviceScaleFactor: 1,
        hasTouch: sz.touch,
        isMobile: sz.touch && sz.w < 600,
        locale: lang === "de" ? "de-DE" : "en-GB",
        colorScheme: theme,
      });
      const page = await ctx.newPage();
      const errors = [];
      let expectBroken = false;
      page.on("pageerror", (e) =>
        errors.push(
          String(e.stack ?? e)
            .split("\n")
            .slice(0, 3)
            .join(" / "),
        ),
      );
      page.on("console", (m) => m.type() === "error" && !expectBroken && errors.push(m.text()));
      const open = async (path) => {
        const q = new URLSearchParams({ mock: "1", fixture: "default", dark: theme === "dark" ? "1" : "0", path, lang });
        await page.goto(`http://127.0.0.1:${port}/?${q}`, { waitUntil: "networkidle" });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForFunction(
          (root) => {
            const R = eval(root);
            const s = R && R.host.debug?.S;
            return !!(s && s.img && s.lay);
          },
          ROOT,
          { timeout: 45000 },
        );
        await page.waitForTimeout(700);
      };
      await open(`/library/image/${IMAGE}/studio?for=${FRAME}`);
      const sr = (report.sizes[`${sz.name}-${combo}`] = { states: {}, errors });
      const ev = (fn, arg) =>
        page.evaluate(
          ([root, src, a]) => {
            const R = eval(root);
            const s = R.host.debug;
            return new Function("s", "R", "a", `return (${src})(s, R, a)`)(s, R, a);
          },
          [ROOT, fn.toString(), arg],
        );
      const shot = async (n) => {
        const f = join(out, `${sz.name}-${combo}-${n}.png`);
        await page.screenshot({ path: f });
        return f;
      };
      const check = async (state, n, pagedAway = false) => {
        await page.waitForTimeout(350);
        const a = await page.evaluate(audit, { touch: sz.touch, pagedAway });
        const file = n ? await shot(n) : null;
        const hits = await hitTest(page, a);
        const problems = [...a.problems, ...hits];
        // a state checked twice keeps the problems of both looks, so the total always matches what the states list
        sr.states[state] = { file, controls: a.controls, scrolledAway: a.scrolledAway, problems: [...(sr.states[state]?.problems ?? []), ...problems] };
        report.totalProblems += problems.length;
      };
      /* console choices are af-segmented (buttons in its shadow root, no data-v); the view plate keeps its own buttons */
      const click = async (selector) => {
        // short layout: the quiet Speichern lives in the more menu
        if (selector === "#btnSave" && !(await page.locator("af-studio #btnSave").first().isVisible())) {
          await page.locator("af-studio #btnMore").click();
          await page
            .locator('af-studio [role="menuitem"]')
            .filter({ hasText: /^\s*Speichern/ })
            .first()
            .click();
          return;
        }
        const m = selector.match(/^(#\w+) button\[data-v="([^"]+)"\]$/);
        const i = m ? await ev((s, R, a) => R.querySelector(`${a.id} af-segmented`)?.options.findIndex((o) => o.id === a.v) ?? -1, { id: m[1], v: m[2] }) : -1;
        if (i >= 0) await page.locator(`af-studio ${m[1]} af-segmented button[role="radio"]`).nth(i).click();
        else await page.locator(`af-studio ${selector}`).first().click();
      };

      const fail = (state, name, got) => {
        (sr.states[state] ??= { problems: [] }).problems.push({ kind: "probe-failed", name, got });
        report.totalProblems++;
      };
      const narrow = sz.w < 600;
      const short = narrow && sz.h < 680; // the short layout: the foot merges into the top bar
      // where the bar has no room for the help mark, its link is the menu's last row
      const guideRow = () => ev((s, R) => Number(getComputedStyle(R.querySelector(".c-title af-help")).display === "none"));

      // touch without a keyboard: the more menu has no caps and no overview entry; with a mouse both, as caps
      await click("#btnMore");
      await page.waitForTimeout(300);
      const m0 = await ev((s, R) => ({
        rows: R.querySelectorAll(".menu af-list-item").length,
        caps: R.querySelectorAll(".menu .kbd kbd.kc").length,
        plain: [...R.querySelectorAll(".menu .kbd")].filter((k) => !k.querySelector("kbd")).length,
        prose: !!R.querySelector(".menu .mhead"),
      }));
      await check("menu:first", "mehr-menue-zuerst");
      if (sz.touch ? m0.rows !== 4 + (await guideRow()) || m0.caps : m0.rows !== 5 + (await guideRow()) || m0.caps < 2 || m0.plain)
        fail("menu:first", sz.touch ? "Touch ohne Tastatur: keine Kürzel im Menü" : "Kürzel im Menü als Tastenkappen", m0);
      if (m0.prose) fail("menu:first", "Keine Fließtext-Kürzel im Menü", m0);
      await click("#btnMore");
      await page.waitForTimeout(200);

      /** The stage's geometry for the mode on screen: ground, rulers against the frame, handles against the plate. */
      const stageGeo = () =>
        ev((s, R) => {
          const box = (el) => {
            const r = el.getBoundingClientRect();
            return { l: r.left, t: r.top, r: r.right, b: r.bottom };
          };
          /* #bezel carries a 2 px padding around the frame (engine placeStage), so its box is the frame grown by that padding */
          const bz = R.querySelector("#bezel"),
            pad = parseFloat(getComputedStyle(bz).paddingLeft) || 0;
          const bezel = (({ l, t, r, b }) => ({ l: l + pad, t: t + pad, r: r - pad, b: b - pad }))(box(bz)),
            area = box(R.querySelector("#bezelArea")),
            plate = box(R.querySelector("#viewCtl"));
          const p = R.querySelector(".ground.present"),
            c = R.querySelector(".ground.cut");
          const ground = +getComputedStyle(p).opacity > 0.5 ? getComputedStyle(p).backgroundColor : getComputedStyle(c).backgroundColor;
          const rulers = R.querySelector("#rulers");
          const shown = +getComputedStyle(rulers).opacity > 0.5;
          const rx = [...rulers.querySelectorAll(".rx")].map(box),
            ry = [...rulers.querySelectorAll(".ry")].map(box);
          const ticks = [...rulers.querySelectorAll(".rx, .ry")].every((e) => {
            const a = getComputedStyle(e, "::after");
            return a.content !== "none" && parseFloat(a.width) >= 1 && parseFloat(a.height) >= 1;
          });
          const hs = R.querySelector("#handles");
          const handlesOn = +getComputedStyle(hs).opacity > 0.01;
          const live = [...hs.querySelectorAll(".h")].filter((h) => getComputedStyle(h).pointerEvents !== "none").length;
          const clip = (a) => ({ l: Math.max(a.l, area.l), t: Math.max(a.t, area.t), r: Math.min(a.r, area.r), b: Math.min(a.b, area.b) });
          const under = [...hs.querySelectorAll(".h")]
            .map((h) => [h.dataset.h, clip(box(h))])
            .filter(([, q]) => Math.min(q.r, plate.r) - Math.max(q.l, plate.l) > 0.5 && Math.min(q.b, plate.b) - Math.max(q.t, plate.t) > 0.5)
            .map(([n]) => n);
          return { ground, bezel, plate, shown, rx, ry, unit: rulers.querySelector(".ru")?.textContent ?? null, ticks, handlesOn, live, under };
        });
      const grounds = {};
      for (const tool of ["crop", "light", "finish"]) {
        await ev((s, R, t) => {
          s.setView("photo");
          s.setTool(t);
        }, tool);
        await page.waitForTimeout(500);
        // under load a fade can still run after 500 ms: wait until the rulers settle on their target state
        let g = await stageGeo();
        for (let i = 0; i < 15 && !narrow && g.shown !== (tool !== "light"); i++) {
          await page.waitForTimeout(200);
          g = await stageGeo();
        }
        grounds[tool] = g.ground;
        const st = `stage:${tool}`;
        // the view plate has its own row: no crop handle (nor its touch area) ever lies under it
        if (g.under.length || g.plate.t < g.bezel.b) fail(st, "Ansichtsplatte frei von Rahmen und Griffen", { under: g.under, plate: g.plate, bezel: g.bezel });
        if (tool === "crop" ? !g.handlesOn || g.live !== 8 : g.handlesOn || g.live) fail(st, "Zuschnittgriffe nur im Zuschnitt", { on: g.handlesOn, live: g.live });
        if (narrow) {
          if (g.rx.length || g.ry.length) fail(st, "Keine Lineale auf dem Telefon", g.rx.length);
        } else if (tool === "light") {
          if (g.shown) fail(st, "Keine Lineale in Licht und Farbe", g.shown);
        } else {
          const onTop = g.rx.every((q) => Math.abs(q.b - g.bezel.t) <= 1.5 && (q.l + q.r) / 2 >= g.bezel.l - 0.5 && (q.l + q.r) / 2 <= g.bezel.r + 0.5);
          const onLeft = g.ry.every((q) => Math.abs(q.r - g.bezel.l) <= 1.5 && (q.t + q.b) / 2 >= g.bezel.t - 0.5 && (q.t + q.b) / 2 <= g.bezel.b + 0.5);
          if (!g.shown || g.rx.length < 2 || g.ry.length < 2 || !onTop || !onLeft || !g.ticks || g.unit !== "cm")
            fail(st, "Lineale am Rahmen mit Strichen und Einheit", { shown: g.shown, rx: g.rx.slice(0, 2), ry: g.ry.slice(0, 2), bezel: g.bezel, ticks: g.ticks, unit: g.unit });
        }
      }
      if (new Set(Object.values(grounds)).size !== 1) fail("stage:ground", "Eine Bühnenfarbe in allen Modi", grounds);

      // the tool row on a phone: whole tiles plus half of the next where it scrolls
      await ev((s) => {
        s.setTool("light");
        s.setItem("helper");
      });
      await page.waitForTimeout(500);
      const strip = await ev((s, R) => {
        const row = R.querySelector("#cItems"),
          edge = row.getBoundingClientRect().left + row.clientWidth;
        const cut = [...row.querySelectorAll("af-tool-item")].map((b) => b.getBoundingClientRect()).find((r) => r.left < edge - 0.5 && r.right > edge + 0.5);
        return { over: row.scrollWidth > row.clientWidth + 1, left: row.scrollLeft, shown: cut ? edge - cut.left : null, w: cut?.width ?? null, fade: row.classList.contains("more-r") };
      });
      if (strip.over && strip.left < 1 && (strip.w === null || Math.abs(strip.shown - strip.w / 2) > 1.5 || !strip.fade)) fail("light:strip", "Halbe Kachel am Rand mit Verlauf", strip);

      // the edited mark takes no width: labels stay centred under their icons, the open mode shows none
      await ev((s) => {
        s.setTone("exposure", 12);
        s.setTool("crop");
        s.setTool("light");
        s.setItem("exposure");
      });
      await page.waitForTimeout(400);
      const marks = await ev((s, R) => {
        const tile = R.querySelector('af-tool-item[data-id="exposure"]'),
          ic = tile.querySelector("svg, af-icon").getBoundingClientRect(),
          lb = tile.shadowRoot.querySelector(".lbl").getBoundingClientRect(),
          dot = tile.shadowRoot.querySelector(".dot");
        const mode = R.querySelector("#cTabs").shadowRoot.querySelector('[data-id="light"] .dot');
        return {
          changed: tile.hasAttribute("changed"),
          dot: getComputedStyle(dot).display,
          abs: getComputedStyle(dot).position,
          off: Math.abs((ic.left + ic.right) / 2 - (lb.left + lb.right) / 2),
          mode: mode ? "block" : "none",
        };
      });
      if (!marks.changed || marks.dot === "none" || marks.abs !== "absolute" || marks.off > 1 || marks.mode !== "none") fail("light:marks", "Ruhige Änderungsmarke ohne Breite", marks);
      await ev((s) => s.setTone("exposure", 0));

      // every tool of every mode
      const items = {
        crop: ["straighten", "persp", "rotate", "flip", "zoom", "pos", "guides"],
        light: ["helper", "amount", "exposure", "contrast", "highlights", "shadows", "saturation", "warmth", "sharpness"],
        finish: ["fit", "aspect", "bg", "mat", "matcolor", "mount"],
      };
      const named = {
        "crop:straighten": "zuschnitt",
        "crop:persp": "perspektive",
        "crop:rotate": "drehen",
        "crop:zoom": "zoom",
        "light:exposure": "licht-und-farbe",
        "light:amount": "staerke-leer",
        "light:sharpness": "schaerfe",
        "finish:fit": "rahmung",
        "finish:aspect": "seitenverhaeltnis-fuellen",
        "finish:mat": "passepartout-breite",
        "finish:matcolor": "passepartout-farbe",
        "finish:mount": "ausrichtung",
      };
      for (const tool of Object.keys(items)) {
        await ev((s, R, t) => s.setTool(t), tool);
        const listed = await ev((s, R) => [...R.querySelectorAll("#cItems af-tool-item")].map((b) => b.dataset.id));
        if (listed.join() !== items[tool].join()) fail(`${tool}:list`, "Werkzeuge des Modus", listed);
        for (const it of items[tool]) {
          await ev((s, R, i) => s.setItem(i), it);
          await check(`${tool}:${it}`, named[`${tool}:${it}`]);
        }
      }

      // fold: the open tool again hides level 3, the tool stays named; a tap brings it back
      await ev((s) => {
        s.setTool("crop");
        s.setItem("straighten");
      });
      await click('#cItems af-tool-item[data-id="straighten"]');
      await page.waitForTimeout(300);
      const folded = await ev((s, R) => ({
        folded: R.querySelector("#app").classList.contains("folded"),
        lv3: getComputedStyle(R.querySelector("#lv3")).display,
        sel: R.querySelector('#cItems [aria-selected="true"]')?.dataset.id,
      }));
      await check("crop:folded", "eingeklappt");
      if (!folded.folded || folded.lv3 !== "none" || folded.sel !== "straighten") fail("crop:folded", "Werkzeug einklappen", folded);
      await click('#cItems af-tool-item[data-id="straighten"]');
      await page.waitForTimeout(300);
      if (await ev((s, R) => R.querySelector("#app").classList.contains("folded"))) fail("crop:folded", "Werkzeug wieder aufklappen", true);
      await click('#cItems af-tool-item[data-id="rotate"]');
      await click('#cItems af-tool-item[data-id="rotate"]');
      await click('#cItems af-tool-item[data-id="flip"]');
      if (await ev((s, R) => R.querySelector("#app").classList.contains("folded") || s.S.nItem.crop !== "flip")) fail("crop:folded", "Anderes Werkzeug klappt auf", true);

      // the last light tool keeps clear of the fade where the row scrolls
      await ev((s) => {
        s.setTool("light");
        s.setItem("sharpness");
      });
      await page.waitForTimeout(500);
      await check("light:scrolled-end", "licht-ende");
      await ev((s) => s.setItem("helper"));
      await page.waitForTimeout(500);
      await check("light:scrolled-start", null);

      // perspective: one tool, the axis chooses the ruler
      await ev((s) => {
        s.setTool("crop");
        s.setItem("persp");
      });
      await click('#axisSeg button[data-v="ph"]');
      await page.waitForTimeout(250);
      const ax = await ev((s, R) => ({ axis: s.S.perspAxis, label: R.querySelector("#cDial").getAttribute("aria-label") }));
      if (ax.axis !== "ph") fail("crop:persp-h", "Achse Horizontal", ax);
      await page.locator("af-studio #cDial").focus();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(1800); // the key step commits after 800 ms, then the reset shows
      const pv = await ev((s, R) => ({
        ph: s.S.rec.ph,
        pv: s.S.rec.pv,
        reset: !R.querySelector("#cAct [data-rst]").hidden,
        dot: R.querySelector('af-tool-item[data-id="persp"]').hasAttribute("changed"),
      }));
      await check("crop:persp-h", "perspektive-horizontal");
      if (pv.ph !== 2 || pv.pv !== 0 || !pv.reset || !pv.dot) fail("crop:persp-h", "Horizontal ändert nur ph, zeigt Zurücksetzen und Punkt", pv);
      await click("#cAct [data-rst]");
      await page.waitForTimeout(900);
      if (await ev((s) => s.S.rec.ph)) fail("crop:persp-h", "Zurücksetzen der Perspektive", await ev((s) => s.S.rec.ph));
      await click('#axisSeg button[data-v="pv"]');
      if ((await ev((s) => s.S.perspAxis)) !== "pv") fail("crop:persp-v", "Achse Vertikal", null);

      // rotate: four picture tiles, "Original" is the way back
      await ev((s) => {
        s.setItem("rotate");
      });
      await click('#rotSeg [data-v="1"]');
      await page.waitForTimeout(200);
      await check("crop:rotated", "gedreht");
      if ((await ev((s) => s.S.rec.q)) !== 1) fail("crop:rotated", "Drehen 90° rechts", await ev((s) => s.S.rec.q));
      await click('#rotSeg [data-v="0"]');
      await page.waitForTimeout(200);
      if (await ev((s) => s.S.rec.q)) fail("crop:rotated", "Drehen zurück auf Original", await ev((s) => s.S.rec.q));

      // Rahmung: every fit, shape and background, the mat switch
      await ev((s) => {
        s.setTool("finish");
        s.setItem("bg");
      });
      const coverBg = await ev((s, R) => ({ note: !!R.querySelector("#cVl .c-note"), tiles: R.querySelectorAll("#bgSeg af-thumb").length }));
      if (!coverBg.note || coverBg.tiles !== 4) fail("finish:bg-cover", "Hintergrund bei Füllen sagt warum und bleibt wählbar", coverBg);
      await click('#bgSeg [data-v="blur"]');
      await page.waitForTimeout(400);
      if ((await ev((s) => s.S.rec.fit)) !== "contain") fail("finish:bg-cover", "Einpassen aus dem Hintergrund", null);
      for (const bg of ["blur", "black", "white", "color"]) {
        await click(`#bgSeg [data-v="${bg}"]`);
        await page.waitForTimeout(300);
        const st = await ev((s, R) => ({ bg: s.S.rec.bg, inks: !!R.querySelector("#bgInks") }));
        await check(`finish:bg-${bg}`, bg === "color" || bg === "blur" ? `hintergrund-${bg === "color" ? "farbe" : "unscharf"}` : null);
        if ((bg === "color") !== st.inks || (bg !== "color" && st.bg !== bg)) fail(`finish:bg-${bg}`, "Hintergrund wählen", st);
      }
      await click('#bgInks [data-bg="blue"]');
      if ((await ev((s) => s.S.rec.bg)) !== "blue") fail("finish:bg-color", "Farbfeld wählt die Farbe", await ev((s) => s.S.rec.bg));
      await ev((s) => s.setItem("aspect"));
      for (const shape of ["frame", "original", "free"]) {
        await click(`#shapeSeg [data-v="${shape}"]`);
        await page.waitForTimeout(350);
        // the name leads the head, except where the open tool above has to say it: Frei on a phone (its two fields need the
        // line) and a tiny phone (the head starts with the value); Frei's fields always end inside the screen
        const st = await ev((s, R) => {
          const app = R.querySelector("#app"),
            k = R.querySelector("#cHl .k"),
            act = R.querySelector("#cAct").getBoundingClientRect();
          const frei = R.querySelector("#lv3").classList.contains("frei"),
            narrow = app.dataset.size === "narrow";
          return {
            fields: !!R.querySelector("#cAct #arW"),
            frei,
            name: getComputedStyle(R.querySelector("#cHl")).display !== "none" && !!k && getComputedStyle(k).display !== "none",
            want: !((narrow && frei) || app.hasAttribute("data-tiny")),
            inside: act.right <= innerWidth + 0.5,
          };
        });
        if (st.name !== st.want || !st.inside) fail(`finish:aspect-${shape}`, "Name links, außer Frei am Handy und am winzigen Handy; Felder im Bild", st);
        await check(`finish:aspect-${shape}`, shape === "free" ? "seitenverhaeltnis-frei" : shape === "original" ? "seitenverhaeltnis-original" : null);
        if ((shape === "free") !== st.fields || st.fields !== st.frei) fail(`finish:aspect-${shape}`, "Frei zeigt Pixelfelder", st);
      }
      // zoom and position under Einpassen say why and offer Füllen
      await ev((s) => {
        s.setTool("crop");
        s.setItem("zoom");
      });
      await check("crop:zoom-contain", "zoom-einpassen");
      const why = await ev((s, R) => ({ note: !!R.querySelector("#cVl .c-note"), dial: !!R.querySelector("#cDial"), btn: !!R.querySelector("#cAct .way") }));
      if (!why.note || why.dial || !why.btn) fail("crop:zoom-contain", "Zoom bei Einpassen sagt warum", why);
      await ev((s) => s.setItem("pos"));
      await click("#cAct .way");
      await page.waitForTimeout(400);
      if ((await ev((s, R) => [s.S.rec.fit, !!R.querySelector("#posX")].join())) !== "cover,true") fail("crop:pos-contain", "Füllen bringt die Position zurück", null);
      await ev((s) => {
        s.setTool("finish");
        s.setItem("mat");
      });
      const likeOn = await ev((s, R) => ({ rest: R.querySelector("#cDial").classList.contains("rest"), sw: String(R.querySelector("#likeSw").checked) }));
      if (!likeOn.rest || likeOn.sw !== "true") fail("finish:mat", "Wie der Rahmen lässt die Skala ruhen", likeOn);
      await click("#likeSw");
      await page.waitForTimeout(300);
      const likeOff = await ev((s, R) => ({ rest: R.querySelector("#cDial").classList.contains("rest"), mat: !!s.S.rec.mat }));
      await check("finish:mat-own", "passepartout-eigene-breite");
      if (likeOff.rest || !likeOff.mat) fail("finish:mat-own", "Eigene Breite weckt die Skala", likeOff);
      await ev((s) => s.setItem("matcolor"));
      await click('.swatch[data-c="red"]');
      await page.waitForTimeout(200);
      await check("finish:matcolor-red", "passepartout-rot");
      // "Wie der Rahmen" is a choice of its own: exactly one of it and the swatches is marked
      const pick = () =>
        ev((s, R) => ({
          like: String(R.querySelector("#likeColorSw")?.checked),
          on: [...R.querySelectorAll(".swatch[data-c]")].filter((x) => x.getAttribute("aria-checked") === "true").map((x) => x.dataset.c),
          mat: s.S.rec.mat,
        }));
      const red = await pick();
      if (red.like !== "false" || red.on.join() !== "red") fail("finish:matcolor-red", "Rot gewählt, Wie der Rahmen aus", red);
      if (red.like) {
        await click("#likeColorSw");
        await page.waitForTimeout(250);
        const like = await pick();
        await check("finish:matcolor-like", "passepartout-wie-der-rahmen");
        if (like.like !== "true" || like.on.length || like.mat) fail("finish:matcolor-like", "Wie der Rahmen wählbar und markiert", like);
        await click("#likeColorSw");
        await page.waitForTimeout(250);
        const own = await pick();
        if (own.like !== "false" || own.on.join() !== "white") fail("finish:matcolor-like", "Eigene Farbe beginnt mit Weiß", own);
      }
      for (const it of ["fit", "aspect", "bg"]) {
        await ev((s, R, i) => s.setItem(i), it);
        const head = await ev((s, R) => {
          const v = R.querySelector("#cVal");
          return {
            k: R.querySelector("#cHl .k")?.textContent || (R.querySelector("#cHl .seg") ? "seg" : null),
            v: v && !v.hidden ? (v.localName === "af-field" ? `${v.shadowRoot.querySelector("input").value}${v.unit ? " " + v.unit : ""}` : v.textContent) : "",
          };
        });
        if (head.v || !head.k) fail(`finish:${it}-head`, "Name links, kein doppelter Wert über der Auswahl", head);
      }
      await ev((s) => s.setItem("fit"));
      await click('#fitSeg [data-v="cover"]');
      await page.waitForTimeout(300);
      if ((await ev((s) => s.S.rec.fit)) !== "cover") fail("finish:fit", "Füllen", null);
      await ev((s) => {
        s.setTool("light");
        s.setItem("sharpness");
        s.setTone("sharpness", 40);
        s.setItem("sharpness");
      });
      await check("light:sharpness-40", "schaerfe-40");

      // helpers and a tone change
      await ev((s) => {
        s.setTool("light");
        s.setItem("helper");
      });
      await click('#helperSeg [data-v="punch"]');
      await page.waitForTimeout(400);
      await check("light:helper-on", "hilfe-kraeftig");
      await ev((s) => s.setItem("amount"));
      await check("light:amount", "staerke");
      await ev((s) => {
        s.setTone("exposure", 12);
        s.setTone("warmth", -8);
        s.setItem("exposure");
      });
      await check("light:changed", "licht-geaendert");
      const dots = await ev((s, R) => ({
        mode: R.querySelector("#cTabs").items.find((i) => i.id === "light").changed,
        exposure: R.querySelector('af-tool-item[data-id="exposure"]').hasAttribute("changed"),
        contrast: R.querySelector('af-tool-item[data-id="contrast"]').hasAttribute("changed"),
      }));
      if (!dots.mode || !dots.exposure || dots.contrast) fail("light:changed", "Punkt nur an geänderten Werkzeugen", dots);

      // straighten while dragging the dial with the mouse
      await ev((s) => {
        s.setTool("crop");
        s.setItem("straighten");
      });
      await page.waitForTimeout(300);
      const d = await page.locator("af-studio #cDial").boundingBox();
      await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++) {
        await page.mouse.move(d.x + d.width / 2 - i * 5, d.y + d.height / 2);
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(120);
      if (full) await shot("begradigen-ziehen");
      await page.mouse.up();
      const angle = await ev((s) => s.S.rec.angle);
      await check("crop:straighten-after-drag", "begradigen-danach");
      if (!(Math.abs(angle) > 0.5)) fail("crop:straighten-after-drag", "Skala ziehen begradigt", angle);

      // a fixed scale: the needle follows the finger to the right
      await ev((s) => {
        s.setTool("light");
        s.setItem("sharpness");
        s.setTone("sharpness", 0);
        s.setItem("sharpness");
      });
      await page.waitForTimeout(250);
      const sd = await page.locator("af-studio #cDial").boundingBox();
      await page.mouse.move(sd.x + 14, sd.y + sd.height / 2);
      await page.mouse.down();
      // a fifth of the scale, whatever its width (it spans the console: 120 px are 9 of 100 on a desktop)
      for (let i = 1; i <= 10; i++) {
        await page.mouse.move(sd.x + 14 + (i * sd.width) / 50, sd.y + sd.height / 2);
        await page.waitForTimeout(16);
      }
      await page.mouse.up();
      const sharp = await ev((s) => s.S.rec.tone.sharpness);
      if (!(sharp > 10)) fail("light:sharpness-drag", "Feste Skala folgt dem Finger", sharp);

      // views
      await ev((s) => s.setView("proof"));
      await page.waitForTimeout(1200);
      await check("view:proof", "rahmen-proof");
      await ev((s) => s.setView("split"));
      await page.waitForTimeout(1200);
      await check("view:split", "geteilt");
      await ev((s) => s.setView("photo"));
      // the view plate sits below the frame, never on the crop
      const plate = await ev((s, R) => ({ plate: Math.round(R.querySelector("#viewCtl").getBoundingClientRect().top), frame: Math.round(R.querySelector("#bezel").getBoundingClientRect().bottom) }));
      if (plate.plate < plate.frame) fail("view:photo", "Ansichtsplatte unter dem Rahmen", plate);

      // top bar: the x at the left, the save slot beside the split send; on a phone the action group sits in the foot
      const bar = await ev((s, R) => ({
        foot: [...R.querySelector("#foot").children].map((e) => e.id || e.className),
        send: !R.querySelector("#btnSend").hidden,
        slot: !R.querySelector("#btnSave").hidden || !R.querySelector("#saveState").hidden,
        left: R.querySelector(".tb-l #btnCancel")?.localName,
        noFertig: !R.querySelector("#btnDone, #btnTarget"),
      }));
      if (!bar.send || !bar.slot || bar.left !== "af-icon-button" || !bar.noFertig) fail("topbar", "x links, Speichern neben Senden, kein Fertig, kein Für-Menü", bar);
      if ((narrow && !short) !== (bar.foot.join() === "actions")) fail("topbar", "Aktionsgruppe nur auf dem Telefon im Fuß", bar);
      if (short && !(await ev((s, R) => !!R.querySelector(".tb-r #actions")))) fail("topbar", "Kurzes Layout: Aktionsgruppe in der oberen Leiste", bar);

      // the format sits beside the title and follows the target; nothing tests for a target button any more
      await ev((s) => s.setTarget("landscape"));
      await page.waitForTimeout(600);
      const fmt = await ev((s, R) => ({ fmt: R.querySelector("#fmt").textContent, title: Math.round(R.querySelector("#title").clientWidth) }));
      if (!/Querformat|Landscape/.test(fmt.fmt) || (narrow && !short && fmt.title < innerWidthOf(sz) * 0.35)) fail("topbar:format", "Format neben dem Titel, der Titel behält Platz", fmt);
      if (narrow) await check("topbar:generic", "ziel-allgemein");
      await ev((s, R, id) => s.setTarget(id), FRAME);
      await page.waitForTimeout(600);

      // target picker, then the landscape frame
      await ev((s) => s.targetPicker());
      await page.waitForTimeout(400);
      await check("target:picker", "ziel-auswahl");
      await click(`.tp-row[data-id="${LANDSCAPE}"]`);
      await page.waitForTimeout(900);
      const target = await ev((s) => s.S.target);
      await check("target:landscape", "querformat");
      await click(`.tp-row[data-id="${LANDSCAPE}"]`);
      await ev((s) => s.targetPicker()); // the list stays open after a tick: the chevron closes it
      await page.waitForTimeout(400);
      if (target !== LANDSCAPE) fail("target:landscape", "Zielwechsel ins Querformat", target);
      await ev((s, R, id) => s.setTarget(id), FRAME);
      await page.waitForTimeout(600);

      // more menu: with a keyboard the line of keys closes it
      await click("#btnMore");
      await page.waitForTimeout(300);
      await check("menu:more", "mehr-menue");
      const m1 = await ev((s, R) => ({
        rows: R.querySelectorAll(".menu af-list-item").length,
        caps: R.querySelectorAll(".menu .kbd kbd.kc").length,
        prose: !!R.querySelector(".menu .mhead"),
        quiet: ["#btnPick", "#btnSave"].filter((q) => !R.querySelector(q).hidden).length,
        history: R.querySelector("#app").hasAttribute("data-tiny") ? Number(s.S.hi > 0) + Number(s.S.hi < s.S.hist.length - 1) : 0,
      }));
      // a tiny phone keeps undo and redo in this menu, one row each that has a step to take
      if (m1.rows !== 5 + (await guideRow()) + (short ? m1.quiet : 0) + m1.history || m1.caps < 2 || m1.prose) fail("menu:more", "Nach einer Taste: Übersicht im Menü, Kürzel als Kappen", m1);
      await page.keyboard.press("Escape");

      // the shortcut overview: groups in columns, slashed zero, off the top edge, ? closes it
      await page.locator("af-studio #bezelArea").focus();
      await page.keyboard.press("?");
      await page.waitForTimeout(400);
      const ks = await ev((s, R) => {
        const d = R.querySelector("af-dialog.ks");
        if (!d) return null;
        const r = d.shadowRoot.querySelector(".panel").getBoundingClientRect();
        const live = d.shadowRoot.activeElement ?? d;
        const groups = [...d.querySelectorAll(".ks-group")];
        const split = groups.filter((g) => g.getClientRects().length > 1).length;
        const foot = d.querySelector(".ks-closehint"),
          row = d.querySelector(".ks-row .ks-label");
        const phrases = [...d.querySelectorAll(".ks-ph")].filter((p) => p.getClientRects().length > 1 || p.getBoundingClientRect().height > 26).length;
        return {
          top: Math.round(r.top),
          bottom: Math.round(r.bottom),
          groups: groups.length,
          split,
          slashed: d.querySelectorAll(".kc-zero").length,
          zeroCap: [...d.querySelectorAll("kbd.kc")].some((k) => k.textContent === "0"),
          caps: d.querySelectorAll(".kc").length,
          plus: /\+\s*<kbd/.test(d.innerHTML),
          focus: d.shadowRoot.activeElement?.id ?? null,
          ring: [getComputedStyle(live).outlineStyle, getComputedStyle(live).boxShadow].join("|"),
          footSize: getComputedStyle(foot).fontSize,
          rowSize: getComputedStyle(row).fontSize,
          footInk: getComputedStyle(foot).color,
          hintInk: getComputedStyle(d.querySelector(".ks-hint")).color,
          footShown: getComputedStyle(foot).display !== "none",
          phrases,
          // af-dialog fades its list above the foot while more rows wait (its shadow root owns the scroll and the fade)
          scrolls: (() => {
            const b = d.shadowRoot.querySelector(".body");
            return b.scrollHeight > b.clientHeight + 1;
          })(),
          fade: d.shadowRoot.querySelector(".fade.bottom")?.classList.contains("on") ?? false,
        };
      });
      await check("keys:overview", "tastenkuerzel");
      if (!ks || ks.groups !== 5 || ks.split || ks.slashed || !ks.zeroCap || ks.plus) fail("keys:overview", "Übersicht gruppiert, Null ohne Strich", ks);
      if (ks && (ks.focus !== "title" || ks.ring !== "none|none")) fail("keys:overview", "Fokus auf dem Titel, ohne Ring", ks);
      if (ks && ks.footShown && (ks.footSize !== "13px" || parseFloat(ks.footSize) > parseFloat(ks.rowSize) || ks.footInk !== ks.hintInk))
        fail("keys:overview", "Fußzeile klein und grau wie die Hinweise", ks);
      if (ks && ks.phrases) fail("keys:overview", "Hinweise brechen nur zwischen Phrasen", ks);
      if (ks && ks.scrolls !== ks.fade) fail("keys:overview", "Verlauf über dem Fuß, solange mehr folgt", ks);
      if (ks && !narrow && ks.top < 16) fail("keys:overview", "Übersicht klebt nicht oben", ks);
      if (ks && narrow && Math.abs(ks.bottom - sz.h) > 1) fail("keys:overview", "Übersicht als Blatt unten", ks);
      await click("#skRow");
      await page.waitForTimeout(200);
      const off = await ev((s, R) => ({ single: s.S.singleKeys, dim: R.querySelector("af-dialog.ks").classList.contains("ks-single-off") }));
      await check("keys:single-off", "tastenkuerzel-einzeltasten-aus");
      if (off.single || !off.dim) fail("keys:single-off", "Einzeltasten aus", off);
      await click("#skRow");
      await page.keyboard.press("?");
      await page.waitForTimeout(300);
      if (await ev((s, R) => !!R.querySelector("af-dialog.ks"))) fail("keys:overview", "Fragezeichen schließt die Übersicht", true);

      // h hides the tools, h brings them back
      await page.locator("af-studio #bezelArea").focus();
      await page.keyboard.press("h");
      await page.waitForTimeout(400);
      await check("clean", "werkzeuge-aus");
      if (!(await ev((s) => s.S.clean))) fail("clean", "h blendet die Werkzeuge aus", null);
      await page.keyboard.press("h");
      await page.waitForTimeout(300);
      if (await ev((s) => s.S.clean)) fail("clean", "h blendet die Werkzeuge ein", null);

      // zoomed in with the resolution popover
      await ev((s) => {
        s.setTool("crop");
        s.setItem("zoom");
        s.zoomTo(2.2);
      });
      await page.waitForTimeout(500);
      await click("#resFig");
      await page.waitForTimeout(350);
      await check("zoom:resolution", "aufloesung");
      await page.keyboard.press("Escape");
      await page.mouse.click(5, 300);

      if (!full) {
        report.totalProblems += errors.length;
        sr.problemCount = Object.values(sr.states).reduce((n, s) => n + s.problems.length, 0);
        await ctx.close();
        continue;
      }

      // loading: the skeleton frame with the picture's name, tools dimmed, no Senden
      await page.route("**/*", async (route) => {
        if (route.request().resourceType() === "image" || /\.(jpe?g|png|webp)(\?|$)/.test(route.request().url())) await new Promise((r) => setTimeout(r, 4000));
        await route.continue().catch(() => {});
      });
      await page.evaluate((url) => document.querySelector("artframe-studio-panel").navigate(url), `/lab/library/image/${IMAGE}/studio?for=${FRAME}`);
      await page.waitForTimeout(1500);
      const loading = await page.evaluate((root) => {
        const R = eval(root);
        return R ? { on: R.querySelector("#app").classList.contains("loading"), msg: R.querySelector("#loadMsg").textContent, send: getComputedStyle(R.querySelector("#btnSend")).display } : null;
      }, ROOT);
      // shortcut: the mock serves the picture before the route delay can hold it, so the loading state is
      // only checked when it was caught; catch it with a slow image server when the lab gets one
      if (loading?.on) await shot("laedt");
      if (loading?.on && (!loading.msg.startsWith("Lädt") || loading.send !== "none")) fail("loading", "Ladezustand", loading);
      sr.loadingCaught = !!loading?.on;
      await page.unroute("**/*");
      await page.waitForFunction(
        (root) => {
          const R = eval(root);
          const s = R && R.host.debug?.S;
          return !!(s && s.img && s.lay);
        },
        ROOT,
        { timeout: 45000 },
      );
      await page.waitForTimeout(500);
      await ev((s) => s.setTone("exposure", 5));

      // cancel with unsaved changes
      await click("#btnCancel");
      await page.waitForTimeout(400);
      await check("dialog:cancel", "abbrechen-dialog");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);

      // keyboard: arrow keys move between modes, the focus ring shows
      await page.locator('af-studio #cTabs [data-id="crop"]').focus();
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(300);
      const kb = await ev((s, R) => ({ tool: s.S.tool, focused: R.activeElement && R.activeElement.id }));
      await check("keyboard:areas", "tastatur-fokus");
      if (kb.tool !== "light" || kb.focused !== "cTabs") sr.states["keyboard:areas"].problems.push({ kind: "keyboard", got: kb });

      // functional probes: each control changes the recipe or the view the way it says
      const probe = await ev(async (s, R) => {
        const S = s.S,
          out = [];
        const ok = (name, cond) => out.push({ name, ok: !!cond });
        const SB = async (id, v) => {
          const g = R.querySelector(`${id} af-segmented`);
          await g?.updateComplete;
          return g ? g.shadowRoot.querySelectorAll("button")[g.options.findIndex((o) => o.id === v)] : R.querySelector(`${id} [data-v="${v}"]`);
        };
        s.setTool("crop");
        s.setItem("flip");
        R.querySelector('#cCtl [data-a="h"]').click();
        ok("Horizontal spiegeln", S.rec.fh || S.rec.fv);
        s.setItem("rotate");
        const q0 = S.rec.q;
        R.querySelector(`#rotSeg [data-v="${(q0 + 1) % 4}"]`).click();
        ok("90° nach rechts", S.rec.q === (q0 + 1) % 4);
        R.querySelector(`#rotSeg [data-v="${q0}"]`).click();
        ok("zurück", S.rec.q === q0);
        s.setItem("guides");
        (await SB("#guideSeg", "golden")).click();
        ok("Goldener Schnitt", S.guide === "golden");
        const h0 = S.hi;
        s.undo();
        ok("Rückgängig", S.hi === h0 - 1);
        R.querySelector("#btnRedo").click();
        ok("Wiederholen", S.hi === h0);
        (await SB("#viewSeg", "proof")).click();
        ok("Ansicht Rahmen", S.view === "proof");
        (await SB("#viewSeg", "photo")).click();
        ok("Ansicht Foto", S.view === "photo");
        s.setTool("finish");
        s.setItem("matcolor");
        R.querySelector(".swatch[data-c]").click();
        ok("Passepartout-Farbe", !!S.rec.mat);
        s.setTool("light");
        s.setItem("helper");
        (await SB("#helperSeg", "off")).click();
        ok("Hilfe aus", !S.rec.helper);
        return out;
      });
      sr.probes = probe;
      const bad = probe.filter((p) => !p.ok);
      if (bad.length) {
        sr.states.probes = { problems: bad.map((b) => ({ kind: "probe-failed", name: b.name })) };
        report.totalProblems += bad.length;
      }

      // Speichern saves through the store and stays; the x then leaves along the return path
      await click("#btnSave");
      await page.waitForTimeout(1200);
      if ((await ev((s) => s.S.save)) !== "saved") {
        sr.states.save = { problems: [{ kind: "probe-failed", name: "Speichern sichert" }] };
        report.totalProblems++;
      }
      await click("#btnCancel");
      await page.waitForTimeout(1500);
      const left = await page.evaluate((root) => !eval(root), ROOT);
      if (!left) {
        sr.states.done = { problems: [{ kind: "probe-failed", name: "Schließen nach dem Speichern" }] };
        report.totalProblems++;
      }

      // a second visit opens with the saved recipe
      await open(`/library/image/${IMAGE}/studio?for=${FRAME}&tool=finish`);
      const reopened = await ev((s) => ({ tool: s.S.tool, mat: !!s.S.rec.mat }));
      if (reopened.tool !== "finish") {
        sr.states.reopen = { problems: [{ kind: "probe-failed", name: "tool aus der Adresse", got: reopened }] };
        report.totalProblems++;
      }

      const studioUrl = `/lab/library/image/${IMAGE}/studio?for=${FRAME}`;
      // the studio may be gone when a probe fails, so these two ask without the debug hooks
      const dialogText = () =>
        page.evaluate(
          (root) =>
            (() => {
              const d = eval(root)?.querySelector("af-dialog");
              return d ? `${d.heading} ${d.textContent}` : null;
            })(),
          ROOT,
        );
      const pressInDialog = (label) => page.evaluate(([root, l]) => [...(eval(root)?.querySelectorAll("af-dialog af-button") ?? [])].find((b) => b.textContent === l)?.click(), [ROOT, label]);

      // a local draft made on an older revision: the stage banner offers it, and after restoring
      // Speichern ends in the conflict dialog instead of overwriting the newer save
      const DRAFT_KEY = `artframe-studio:draft:${IMAGE}`;
      await ev((s) => s.setTone("exposure", 20));
      await page.waitForTimeout(900);
      const raw = await page.evaluate((k) => localStorage.getItem(k), DRAFT_KEY);
      await click("#btnSave");
      await page.waitForTimeout(1500);
      await click("#btnCancel");
      await page.waitForTimeout(800);
      await page.evaluate(
        ([k, r, url]) => {
          const d = JSON.parse(r);
          d.rec.tone.exposure = -30;
          if (d.hist?.[d.hi]) d.hist[d.hi].rec = d.rec;
          localStorage.setItem(k, JSON.stringify(d));
          document.querySelector("artframe-studio-panel").navigate(url);
        },
        [DRAFT_KEY, raw, studioUrl],
      );
      await page.waitForFunction(
        (root) => {
          const R = eval(root);
          const s = R && R.host.debug?.S;
          return !!(s && s.img && s.lay);
        },
        ROOT,
        { timeout: 45000 },
      );
      await page.waitForTimeout(700);
      const offer = await ev((s, R) => ({ shown: !R.querySelector("#draftBanner").hidden, text: R.querySelector("#draftText").textContent, rev: s.S.rev, dialog: !!R.querySelector("af-dialog") }));
      await check("draft:banner", "entwurf-banner");
      if (!offer.shown || offer.dialog || !offer.text.startsWith("Ungespeicherte Bearbeitung vom")) fail("draft:banner", "Entwurf als Banner über der Bühne", offer);
      // the banner pushes the picture down: the frame and every crop handle sit below it and stay reachable
      const reach = await ev((s, R) => {
        const b = R.querySelector("#draftBanner").getBoundingClientRect();
        const frame = R.querySelector("#bezel").getBoundingClientRect();
        const covered = [...R.querySelectorAll("#handles .h")]
          .map((h) => {
            const r = h.getBoundingClientRect();
            const hit = R.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return hit === h || h.contains(hit) ? null : h.dataset.h;
          })
          .filter(Boolean);
        return { bannerBottom: Math.round(b.bottom), frameTop: Math.round(frame.top), covered };
      });
      if (reach.frameTop < reach.bannerBottom || reach.covered.length) fail("draft:banner", "Banner verdeckt weder Rahmen noch Griffe", reach);
      await click("#btnDraftRestore");
      await page.waitForTimeout(500);
      const restored = await ev((s, R) => ({ exposure: s.S.rec.tone.exposure, rev: s.S.rev, steps: s.S.hist.length, banner: !R.querySelector("#draftBanner").hidden }));
      if (restored.exposure !== -30 || restored.banner || restored.steps < 2) fail("draft:restore", "Wiederherstellen mit Rückgängig-Verlauf", restored);
      if (restored.rev !== 0) fail("draft:restore", "Entwurf sichert gegen seine Revision", restored);
      await click("#btnSave");
      await page.waitForTimeout(1200);
      const conflict = await dialogText();
      if (conflict) await check("draft:conflict", "entwurf-konflikt");
      if (!conflict?.includes("Meine speichern")) fail("draft:conflict", "Konfliktdialog nach wiederhergestelltem Entwurf", conflict);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      if (!(await page.evaluate((root) => !!eval(root), ROOT))) await open(`/library/image/${IMAGE}/studio?for=${FRAME}`);
      await ev((s) => s.setTone("exposure", 25));

      // browser back with unsaved changes: the studio address comes back and the leave question asks
      await page.evaluate((url) => {
        history.replaceState(null, "", "/lab/library");
        history.pushState(null, "", url);
        dispatchEvent(new CustomEvent("location-changed"));
      }, studioUrl);
      await page.waitForTimeout(500);
      await page.evaluate(() => history.back());
      await page.waitForTimeout(700);
      const asked = await page.evaluate((root) => ({ open: !!eval(root), path: location.pathname }), ROOT);
      const askedText = await dialogText();
      if (asked.open) await check("dialog:back", "zurueck-dialog");
      if (!asked.open || !asked.path.endsWith("/studio") || !askedText?.includes("Verwerfen")) fail("dialog:back", "Zurück fragt vor dem Verwerfen", { ...asked, askedText });
      await pressInDialog("Weiter bearbeiten");
      await page.waitForTimeout(500);
      const kept = await page.evaluate((root) => ({ open: !!eval(root), dirty: !!eval(root)?.host.isDirty(), path: location.pathname }), ROOT);
      if (!kept.open || !kept.dirty || !kept.path.endsWith("/studio")) fail("dialog:back", "Weiter bearbeiten bleibt im Studio", kept);
      // an in-panel navigation (the sidebar inside the panel) waits for the same question
      const entries = await page.evaluate(() => history.length);
      await page.evaluate(() => document.querySelector("artframe-studio-panel").navigate("/lab/wall"));
      await page.waitForTimeout(500);
      // held before it touches the address: no history entry, no detour through the wall
      const held = { open: await page.evaluate((root) => !!eval(root), ROOT), text: await dialogText(), added: (await page.evaluate(() => history.length)) - entries };
      if (!held.open || held.added || !held.text?.includes("Verwerfen")) fail("dialog:back", "Navigation im Panel fragt zuerst", held);
      await pressInDialog("Weiter bearbeiten");
      await page.waitForTimeout(400);
      await page.evaluate(() => history.back());
      await page.waitForTimeout(700);
      await pressInDialog("Verwerfen");
      await page.waitForTimeout(1200);
      const gone = await page.evaluate((root) => ({ open: !!eval(root), path: location.pathname }), ROOT);
      if (gone.open || gone.path !== "/lab/library") fail("dialog:back", "Verwerfen geht zurück", gone);

      // error state: the image cannot be loaded
      await open(`/library/image/${IMAGE}/studio?for=${FRAME}`);
      expectBroken = true;
      if (await openWithoutPicture(page)) await check("error:image", "fehler-bild");
      else fail("error:image", "Meldung, dass sich das Bild nicht öffnen ließ", null);
      expectBroken = false;

      report.totalProblems += errors.length;
      sr.problemCount = Object.values(sr.states).reduce((n, s) => n + s.problems.length, 0);
      await ctx.close();
    }
} finally {
  await browser?.close();
  server.close();
}
writeFileSync(join(out, "checks.json"), JSON.stringify(report, null, 2));
console.log(`problems: ${report.totalProblems}`);
for (const [size, r] of Object.entries(report.sizes)) {
  const states = Object.entries(r.states).filter(([, s]) => s.problems.length);
  console.log(`${size}: ${r.problemCount} problems${r.errors.length ? `, ${r.errors.length} page errors: ${r.errors.slice(0, 3).join(" | ")}` : ""}`);
  for (const [name, s] of states.slice(0, 12))
    console.log(
      `  ${name}: ${s.problems
        .slice(0, 4)
        .map((p) => `${p.kind} ${p.el ?? p.name ?? p.row ?? ""} ${p.w ?? ""}x${p.h ?? ""}`)
        .join("; ")}`,
    );
}
process.exit(report.totalProblems ? 1 : 0);
