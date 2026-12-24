/**
 * Gate "sleep": the 23 sleep schedule rules and six further sleep rules, judged on a
 * snapshot of the page. `snapshotInPage` measures the live page (it returns plain data), every rule in `RULES` is a
 * pure function of that data, and every rule carries its own `broken` change to the clean snapshot (the `--prove`
 * fixture). `prove()` runs each rule on the clean snapshot (must pass) and on its broken one (must fail).
 *
 *   node lab/gates/sleep.mjs --prove          every rule proved once
 *
 * Without a page (command line through look-gate) the gate judges the source; with a page (a state of
 * `lab/states/schedules-sleep.mjs` calls `liveFails`) it also judges the snapshot of what is open.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEEP_ALL } from "../gate-dom.mjs";

/* ---------------------------------------------------------------------------------------------- source rules */

const FILES = ["sleep-section", "sleep-plan-row", "sleep-editor", "sleep-away", "sleep-automation", "day-line"];

/** Source rules: each is [id, test on the concatenated source that must be true, a source that breaks it]. */
const SOURCE_RULES = [
  ["no hand-rolled button in the sleep files", (s) => !/<button\b/.test(s), "<button>x</button>"],
  ["no dash punctuation in sleep copy", (s) => !/sched\.sleep\.[^\n]*["`][^"`\n]*[—–][^"`\n]*["`]/.test(s), 'sched.sleep.a": ["Ruhe – Zeit", "x"]'],
  ["the day line fills rest names outside the template", (s) => !/class="rest-name[^"]*"[^>]*>\$\{/.test(s), 'class="rest-name" a>${n}'],
  ["day line track classes are scoped to the track (the legend keys share them)", (s) => !/^ {6}\.(rest|run|tick|nowline)\b(?!-)/m.test(s), "      .rest {\n        top: 50%;"],
  ["no raw pixel size in the sleep files", (s) => !/\b\d+px\b/.test(s.replace(/\/\*[\s\S]*?\*\//g, "")), "gap: 12px;"],
  ["the empty state heading comes from af-empty only", (s) => (s.match(/sched\.sleep\.emptyTitle/g) ?? []).length === 1, "sched.sleep.emptyTitle sched.sleep.emptyTitle"],
];

export function checkSource(srcDir, files = FILES) {
  const source = files.map((f) => readFileSync(join(srcDir, "views", "schedules", `${f}.ts`), "utf8")).join("\n");
  return SOURCE_RULES.filter(([, ok]) => !ok(source)).map(([id]) => `sleep: ${id}`);
}

/* ---------------------------------------------------------------------------------------------- snapshot rules */

const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
const fmt = (xs) => xs.slice(0, 3).join(", ");

/**
 * A page that satisfies every rule. A rule's `broken` returns the fields it changes; `prove` merges them over this.
 * Lengths are CSS pixels, `fill` and `empty` are fractions of the viewport, `ratio` is a contrast ratio.
 */
export const CLEAN = {
  vw: 1440,
  vh: 900,
  wide: true,
  sheet: null,
  scrollsSideways: false,
  hatch: 0,
  filledText: [],
  quadrants: [0.5, 0.5, 0.5, 0.5],
  warns: 1,
  red: 1,
  clipped: [],
  textOverlap: [],
  lowContrast: [],
  rests: [
    { row: 0, left: 100, right: 200 },
    { row: 0, left: 260, right: 300 },
  ],
  restRatio: { ground: 6, run: 4 },
  next: [{ frames: "Bett", album: "Berge", pageText: "Zeitplan Berge" }],
  hold: { mode: "plans", rows: [] },
  hiddenHours: 1,
  planRows: [{ name: "Nachtruhe", status: "ab 22:00", gap: false, gapShown: false }],
  battery: [{ name: "Bett", text: "Damit reicht der Akku nach bisherigen Messungen 2 bis 3 Wochen länger." }],
  buttons: [{ label: "Ruhezeit anlegen", rank: "secondary", closesOnly: false, fill: "none" }],
  boxed: [],
  warnHelp: null,
  contentBottom: 0.8,
  spans: [
    { days: 30, low: 28 },
    { days: 90, low: 70 },
  ],
  actions: [{ sentenceLeft: 10, sentenceBottom: 40, actionLeft: 10, actionTop: 44 }],
  nowOverNames: [],
  legendOut: [],
  hiddenUnderFooter: [],
  sideSheetEmpty: 0.3,
};

/** [id, rule name, check(snap) -> failure texts, broken(snap) -> changed fields]. */
export const RULES = [
  ["hatch", "schedule hatch", (s) => (s.hatch ? [`${s.hatch} repeating gradient or image fills`] : []), () => ({ hatch: 2 })],
  ["greybox", "schedule greybox", (s) => s.filledText.map((t) => `filled box behind text: ${t}`), () => ({ filledText: ["Alle Rahmen ruhen"] })],
  [
    "quadrant",
    "schedule quadrant",
    (s) => {
      if (!s.wide || s.sheet) return [];
      const q = s.quadrants;
      const opposite = [3, 2, 1, 0];
      return q.flatMap((fill, i) =>
        1 - fill > 0.92 && q[opposite[i]] > 0.45 ? [`quarter ${i} is ${Math.round((1 - fill) * 100)} % empty while its diagonal is ${Math.round(q[opposite[i]] * 100)} % filled`] : [],
      );
    },
    () => ({ quadrants: [0.9, 0.05, 0.5, 0.5] }),
  ],
  ["warning", "schedule warning", (s) => (s.warns > 1 ? [`${s.warns} warnings in one viewport`] : []), () => ({ warns: 2 })],
  ["red", "schedule red", (s) => (s.red > 2 ? [`${s.red} red elements in one viewport`] : []), () => ({ red: 3 })],
  [
    "clip",
    "schedule clip",
    (s) => [...s.clipped.map((t) => `text cut: ${t}`), ...s.textOverlap.map((t) => `text over text: ${t}`), ...(s.scrollsSideways ? ["the page scrolls sideways"] : [])],
    () => ({ clipped: ["Wochenende ruhen alle"], scrollsSideways: true }),
  ],
  ["contrast", "schedule contrast", (s) => s.lowContrast.map((c) => `${c.text} is ${c.ratio.toFixed(2)}:1`), () => ({ lowContrast: [{ text: "Abwesend", ratio: 3.1 }] })],
  [
    "rest",
    "schedule rest",
    (s) => {
      const rows = new Map();
      for (const r of s.rests)
        rows.set(
          r.row,
          [...(rows.get(r.row) ?? []), r].sort((a, b) => a.left - b.left),
        );
      return [...rows].flatMap(([row, rs]) => rs.slice(1).flatMap((r, i) => (r.left - rs[i].right < 1 ? [`rest bars of row ${row} touch at ${Math.round(r.left)}`] : [])));
    },
    () => ({
      rests: [
        { row: 0, left: 100, right: 200 },
        { row: 0, left: 200, right: 300 },
      ],
    }),
  ],
  [
    "next",
    "schedule next",
    (s) => s.next.filter((n) => !n.pageText.includes(n.album)).map((n) => `${n.frames} named with ${n.album}, no schedule shows it`),
    () => ({ next: [{ frames: "Bett", album: "Berge", pageText: "Zeitplan Wald" }] }),
  ],
  [
    "marks",
    "schedule marks",
    (s) => [
      ...(s.restRatio.ground < 3 ? [`rest against the ground ${s.restRatio.ground.toFixed(2)}:1`] : []),
      ...(s.restRatio.run < 3 ? [`rest against the run rule ${s.restRatio.run.toFixed(2)}:1`] : []),
    ],
    () => ({ restRatio: { ground: 6, run: 1.4 } }),
  ],
  [
    "hold",
    "schedule hold",
    (s) =>
      s.hold.mode === "hold"
        ? s.hold.rows.filter((r) => !(r.restRight >= r.trackRight - 1.5)).map((r) => `${r.name}: the hold's rest ends ${Math.round(r.trackRight - r.restRight)} px before the end of today`)
        : [],
    () => ({ hold: { mode: "hold", rows: [{ name: "Bett", restRight: 300, trackRight: 600 }] } }),
  ],
  ["axis", "schedule axis", (s) => (s.hiddenHours > 1 ? [`${s.hiddenHours} hour labels hidden for Jetzt`] : []), () => ({ hiddenHours: 2 })],
  [
    "when",
    "schedule when",
    (s) => s.planRows.filter((r) => !r.status.trim()).map((r) => `${r.name} shows no time or state`),
    () => ({ planRows: [{ name: "Nachtruhe", status: "", gap: false, gapShown: false }] }),
  ],
  [
    "battery",
    "schedule battery",
    (s) =>
      s.battery
        .filter((b) => /länger|longer/.test(b.text) && !(/nach bisherigen Messungen|measurements so far/.test(b.text) && /\d/.test(b.text)))
        .map((b) => `${b.name}: gain line without its basis or span`),
    () => ({ battery: [{ name: "Bett", text: "Damit reicht der Akku länger." }] }),
  ],
  [
    "primary",
    "schedule primary",
    (s) => s.buttons.filter((b) => b.closesOnly && b.rank === "primary").map((b) => `"${b.label}" only closes and is primary`),
    () => ({ buttons: [{ label: "Abbrechen", rank: "primary", closesOnly: true, fill: "none" }] }),
  ],
  ["box", "schedule box", (s) => s.boxed.map((l) => `${l} has a four sided outline`), () => ({ boxed: ["Mo"] })],
  [
    "warnhelp",
    "schedule warnhelp",
    (s) => (s.warnHelp && !/Speichern geht trotzdem|You can still save/.test(s.warnHelp.text) ? ["the warning in the edit sheet lacks its help line"] : []),
    () => ({ warnHelp: { text: "Kürze die Ruhezeit." } }),
  ],
  [
    "gap",
    "schedule gap",
    (s) => s.planRows.filter((r) => r.gap && !r.gapShown).map((r) => `${r.name}: the short gap is not on its row`),
    () => ({ planRows: [{ name: "Nachtruhe", status: "ab 22:00", gap: true, gapShown: false }] }),
  ],
  [
    "primary-red",
    "schedule primary",
    (s) => s.buttons.filter((b) => b.fill === "red").map((b) => `"${b.label}" is filled in the panel red`),
    () => ({ buttons: [{ label: "Senden", rank: "primary", closesOnly: false, fill: "red" }] }),
  ],
  ["fill", "schedule fill", (s) => (s.wide && s.contentBottom < 0.6 ? [`content ends at ${Math.round(s.contentBottom * 100)} % of the viewport`] : []), () => ({ contentBottom: 0.4 })],
  [
    "span",
    "schedule span",
    (s) => {
      const sorted = [...s.spans].sort((a, b) => a.days - b.days);
      return sorted.slice(1).flatMap((x, i) => (x.low < sorted[i].low ? [`${x.days} days show a smaller low end (${x.low}) than ${sorted[i].days} days (${sorted[i].low})`] : []));
    },
    () => ({
      spans: [
        { days: 30, low: 28 },
        { days: 90, low: 20 },
      ],
    }),
  ],
  [
    "action",
    "schedule action",
    (s) =>
      s.actions
        .filter((a) => !near(a.actionLeft, a.sentenceLeft) || a.actionTop < a.sentenceBottom - 1)
        .map((a) => `the action is not under its sentence on the left edge (${Math.round(a.actionLeft)} against ${Math.round(a.sentenceLeft)})`),
    () => ({ actions: [{ sentenceLeft: 10, sentenceBottom: 40, actionLeft: 300, actionTop: 20 }] }),
  ],
  [
    "dead",
    "schedule dead",
    (s) => (s.sheet && !s.wide && s.sheet.emptyAboveFooter > 0.25 ? [`the open sheet is empty for ${Math.round(s.sheet.emptyAboveFooter * 100)} % of the viewport above its footer`] : []),
    () => ({ wide: false, vw: 390, vh: 844, sheet: { kind: "edit", labels: [], heading: "", emptyAboveFooter: 0.4 } }),
  ],
  // sheet rules (the text rules are judged in the unit test and the source rules)
  ["footer-hides-button", "sheet footer", (s) => s.hiddenUnderFooter.map((l) => `"${l}" stays under the sheet footer`), () => ({ hiddenUnderFooter: ["Bis 18:00 kürzen"] })],
  [
    "side-sheet-empty",
    "side sheet",
    (s) => (s.wide && s.sheet && s.sideSheetEmpty > 0.6 ? [`the side sheet is ${Math.round(s.sideSheetEmpty * 100)} % empty`] : []),
    () => ({ sheet: { kind: "away", labels: [], heading: "", emptyAboveFooter: 0 }, sideSheetEmpty: 0.8 }),
  ],
  ["legend-keys", "day line", (s) => s.legendOut.map((l) => `the legend key of "${l}" is drawn outside its entry`), () => ({ legendOut: ["Ruht"] })],
  ["now-over-name", "now line", (s) => s.nowOverNames.map((n) => `"${n}" is drawn across the Jetzt line`), () => ({ nowOverNames: ["Abwesend"] })],
  [
    "new-sheet-actions",
    "sheet actions",
    (s) => {
      const sh = s.sheet;
      if (!sh || !["new", "edit"].includes(sh.kind)) return [];
      const del = sh.labels.includes("Ruhezeit löschen") || sh.labels.includes("Delete sleep time");
      const cancel = sh.labels.includes("Abbrechen") || sh.labels.includes("Cancel");
      return sh.kind === "new"
        ? [...(del ? ["a new plan sheet offers delete"] : []), ...(cancel ? [] : ["a new plan sheet has no Abbrechen"])]
        : [...(del ? [] : ["a stored plan sheet has no delete"]), ...(cancel ? ["a stored plan sheet offers Abbrechen"] : [])];
    },
    () => ({ sheet: { kind: "new", labels: ["Ruhezeit löschen", "Fertig"], heading: "Neue Ruhezeit", emptyAboveFooter: 0 } }),
  ],
];

/** Every rule's failures on one snapshot. */
export function judge(snap) {
  return RULES.flatMap(([id, , check]) => check(snap).map((f) => `sleep ${id}: ${f}`));
}

/** The proof: each rule passes the clean snapshot and fails its own broken one. Returns what did not hold. */
export function prove() {
  const bad = [];
  for (const [id, , check, broken] of RULES) {
    if (check(CLEAN).length) bad.push(`${id}: the clean snapshot fails (${fmt(check(CLEAN))})`);
    if (!check({ ...CLEAN, ...broken(CLEAN) }).length) bad.push(`${id}: the broken snapshot passes`);
  }
  // the clean source is the real one: the unit test runs checkSource on src
  for (const [id, ok, broken] of SOURCE_RULES) if (ok(broken)) bad.push(`source ${id}: the broken source passes`);
  return bad;
}

/* ---------------------------------------------------------------------------------------------- the live page */

/**
 * Runs in the page: measures what the rules need. A string, because Playwright serialises the function it is given.
 * `labels` holds the German and English copy of the few texts it looks for.
 */
export const snapshotInPage = `async () => {
  ${DEEP_ALL}
  const vw = innerWidth, vh = innerHeight;
  const rgba = (c) => {
    const m = /^rgba?\\(\\s*([\\d.]+)[ ,]+([\\d.]+)[ ,]+([\\d.]+)(?:\\s*[,/]\\s*([\\d.]+))?/.exec(c) ?? /^color\\(srgb\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)(?:\\s*\\/\\s*([\\d.]+))?/.exec(c);
    if (!m) return null;
    const k = c.startsWith("color(") ? 255 : 1;
    return [m[1] * k, m[2] * k, m[3] * k, m[4] === undefined ? 1 : Number(m[4])];
  };
  const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const parent = (el) => el.parentElement ?? el.getRootNode().host ?? null;
  const ground = (el) => {
    for (let n = el; n; n = parent(n)) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c && c[3] > 0.98) return c;
    }
    return rgba(getComputedStyle(document.body).backgroundColor) ?? [255, 255, 255, 1];
  };
  // tokens live on the panel's shadow root, so the probe sits there
  const tokenRoot = document.querySelector("artframe-studio-panel")?.shadowRoot ?? document.body;
  const colourOf = (token) => { const p = document.createElement("i"); p.style.color = "var(" + token + ")"; tokenRoot.append(p); const c = rgba(getComputedStyle(p).color); p.remove(); return c; };
  const accent = colourOf("--af-accent");
  const same = (a, b) => a && b && Math.abs(a[0] - b[0]) < 2 && Math.abs(a[1] - b[1]) < 2 && Math.abs(a[2] - b[2]) < 2 && (a[3] ?? 1) > 0.5;
  const rectOf = (el) => el.getBoundingClientRect();
  const shown = (el) => { const r = rectOf(el); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !el.closest("[hidden]"); };
  // the schedules page only: the shell around it (navigation, other routes) is not this gate's to judge
  const view = deepAll(document).find((e) => e.localName === "af-view-schedules");
  if (!view) throw new Error("sleep gate: no af-view-schedules on the page");
  const everything = deepAll(view.shadowRoot);
  const all = everything.filter(shown);
  const text = (el) => (el.textContent ?? "").replace(/\\s+/g, " ").trim();
  const own = (el) => [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(" ");
  // the box of the element's own text nodes only (a child's box does not count as its text)
  const textRect = (el) => {
    const boxes = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); });
    return { left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)), top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)) };
  };
  const controls = "af-button, af-send-button, af-icon-button, af-thumb, af-switch, af-checkbox, af-segmented, af-menu, af-field, af-list-item, af-toast, af-badge, button, input, [role=switch]";
  // hosts such as af-sheet draw no box of their own (display: contents), so they are found unfiltered
  const named = (name) => everything.filter((e) => e.localName === name);
  const sheets = named("af-sheet").filter((e) => e.hasAttribute("open"));
  const sheet = sheets[sheets.length - 1] ?? null;
  const inSheet = (e) => { for (let n = e; n; n = parent(n)) if (n === sheet) return true; return false; };

  const snap = { vw, vh, wide: vw >= 768, sheet: null };
  snap.scrollsSideways = document.documentElement.scrollWidth > vw + 1;
  snap.hatch = all.filter((e) => { const b = getComputedStyle(e).backgroundImage; return /repeating-/.test(b) || (/url\\(/.test(b) && !/^(img|picture|canvas|video)$/.test(e.localName)); }).length;
  snap.filledText = all.filter((e) => {
    if (!own(e) || e.closest(controls) || e.closest("[slot=trailing]")) return false;
    const bg = rgba(getComputedStyle(e).backgroundColor);
    if (!bg || bg[3] < 0.5) return false;
    const up = parent(e);
    const g = up ? ground(up) : bg;
    return Math.abs(bg[0] - g[0]) + Math.abs(bg[1] - g[1]) + Math.abs(bg[2] - g[2]) > 6;
  }).map((e) => text(e).slice(0, 40));
  // quadrants: occupied 24 px cells of the first viewport
  const cells = new Set();
  for (const e of all) {
    const painted = own(e) || /^(img|svg|canvas|picture)$/.test(e.localName) || (rgba(getComputedStyle(e).backgroundColor)?.[3] ?? 0) > 0.5 && e.children.length === 0;
    if (!painted) continue;
    const r = e.localName === "svg" || !own(e) ? rectOf(e) : textRect(e);
    for (let x = Math.floor(Math.max(0, r.left) / 24); x <= Math.floor(Math.min(vw - 1, r.right) / 24); x++) for (let y = Math.floor(Math.max(0, r.top) / 24); y <= Math.floor(Math.min(vh - 1, r.bottom) / 24); y++) cells.add(x + "," + y);
  }
  const quad = (x0, y0) => { let n = 0, total = 0; for (let x = x0; x < x0 + vw / 2; x += 24) for (let y = y0; y < y0 + vh / 2; y += 24) { total++; if (cells.has(Math.floor(x / 24) + "," + Math.floor(y / 24))) n++; } return n / total; };
  snap.quadrants = [quad(0, 0), quad(vw / 2, 0), quad(0, vh / 2), quad(vw / 2, vh / 2)];
  snap.warns = all.filter((e) => e.matches(".warn, [role=alert]") && text(e)).length;
  snap.red = all.filter((e) => {
    if (e.closest("af-top-nav, af-bottom-nav, nav")) return false;
    const s = getComputedStyle(e);
    const svg = e.localName === "svg" || e.closest("svg") ? [s.fill, s.stroke] : [];
    const own2 = own(e) || e.children.length === 0 || e.localName === "af-icon";
    return own2 && [s.color, s.backgroundColor, s.borderTopColor, ...svg].some((c) => { const p = rgba(c); return same(p, accent) && (c === s.color ? !!own(e) || e.localName === "af-icon" : c !== s.borderTopColor || parseFloat(s.borderTopWidth) > 0); });
  }).length;
  // the page header is the shell's toolbar (its title is placed over the scrolling page by design)
  const pinned = (e) => { for (let n = e; n; n = parent(n)) { const p = getComputedStyle(n).position; if (p === "fixed" || p === "sticky" || n.localName === "af-page-header") return true; } return false; };
  snap.clipped = all.filter((e) => own(e) && !e.matches(".sr-only") && !pinned(e) && getComputedStyle(e).overflow !== "visible" && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2)).map((e) => text(e).slice(0, 40));
  const leaves = all.filter((e) => own(e) && !e.matches(".sr-only") && !pinned(e));
  // behind an open sheet the page is covered, not overlapped: only the sheet's own text is compared then
  // text scrolled under the sheet footer is out of its scroll area, not overlapping the footer (the footer-hides-button rule judges that)
  const footEl = sheet?.shadowRoot?.querySelector("footer");
  const footTop = footEl && shown(footEl) ? rectOf(footEl).top : Infinity;
  const boxes = leaves.filter((e) => !sheet || inSheet(e)).map((e) => [e, textRect(e)]).map(([e, r]) => [e, e.closest("[slot=footer]") ? r : { ...r, bottom: Math.min(r.bottom, footTop) }]).filter(([e, r]) => e.closest("[slot=footer]") || r.top < footTop);
  snap.textOverlap = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, ra] = boxes[i], [b, rb] = boxes[j];
    if (a.contains(b) || b.contains(a)) continue;
    const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
    if (w > 2 && h > 2 && !(getComputedStyle(a).opacity === "0" || getComputedStyle(b).opacity === "0")) snap.textOverlap.push(text(a).slice(0, 20) + " / " + text(b).slice(0, 20));
  }
  snap.lowContrast = leaves.filter((e) => !e.matches("[disabled], [disabled] *, [aria-disabled=true], [aria-disabled=true] *")).flatMap((e) => {
    const c = rgba(getComputedStyle(e).color);
    if (!c) return [];
    const g = ground(e);
    const fg = c[3] < 1 ? [0, 1, 2].map((k) => c[k] * c[3] + g[k] * (1 - c[3])) : c;
    const r = ratio(fg, g);
    return r < 4.5 ? [{ text: text(e).slice(0, 30), ratio: r }] : [];
  });

  const line = named("af-sleep-day-line")[0];
  const lr = line?.shadowRoot;
  const tracks = lr ? [...lr.querySelectorAll(".track")].filter(shown) : [];
  snap.rests = tracks.flatMap((tr, row) => [...tr.querySelectorAll("i.rest")].map((i) => ({ row, left: rectOf(i).left, right: rectOf(i).right })));
  const rest0 = tracks[0]?.querySelector("i.rest");
  const run0 = tracks.map((t) => t.querySelector("i.run")).find(Boolean);
  const bgOf = (e) => rgba(getComputedStyle(e).backgroundColor);
  snap.restRatio = rest0 ? { ground: ratio(bgOf(rest0), ground(parent(rest0))), run: run0 ? ratio(bgOf(rest0), bgOf(run0)) : 99 } : { ground: 99, run: 99 };
  const mode = line?.getAttribute("mode") ?? "plans";
  snap.hold = { mode, rows: tracks.map((tr) => { const rs = [...tr.querySelectorAll("i.rest")].map(rectOf); return { name: tr.parentElement.querySelector(".name")?.textContent.trim() ?? "", restRight: Math.max(0, ...rs.map((r) => r.right)), trackRight: rectOf(tr).right, hasRest: rs.length > 0 }; }).filter((r) => r.hasRest) };
  snap.hiddenHours = lr ? [...lr.querySelectorAll(".axis span[data-h][hidden]")].length : 0;
  snap.nowOverNames = tracks.flatMap((tr) => {
    const x = rectOf(tr.querySelector(".nowline")).left;
    return [...tr.querySelectorAll(".rest-name")].filter(shown).filter((n) => { const b = textRect(n); return b.left + 3 < x && x < b.right - 3; }).map((n) => n.textContent.trim());
  });
  snap.legendOut = lr ? [...lr.querySelectorAll(".legend li")].filter((li) => { const k = rectOf(li.querySelector(".key")), b = rectOf(li); return k.top < b.top - 1 || k.bottom > b.bottom + 1; }).map((li) => li.textContent.trim()) : [];
  snap.planRows = named("af-sleep-plan-row").map((r) => ({ name: r.getAttribute("name") ?? "", status: r.shadowRoot.querySelector(".status")?.textContent ?? r.getAttribute("status") ?? "", gap: !!r.gap && !r.suppress, gapShown: !!r.shadowRoot.querySelector(".extra p") }));
  snap.battery = lr ? [...lr.querySelectorAll(".battery dd")].map((d) => ({ name: d.previousElementSibling?.textContent ?? "", text: text(d) })) : [];
  const pageText = text(document.querySelector("artframe-studio-panel")?.shadowRoot?.host ?? document.body) + " " + all.map(text).join(" ");
  snap.next = all.filter((e) => /^(Als Nächstes|Next at) /.test(own(e) || text(e)) && e.children.length === 0).map((e) => { const m = /(?:aus|from) (.+)$/.exec(text(e)); return { frames: text(e), album: m ? m[1].trim() : "", pageText: m ? pageText.replace(text(e), "") : "" }; }).filter((n) => n.album);
  const rank = (b) => b.getAttribute("variant") ?? "secondary";
  const editing = sheet && [...sheet.querySelectorAll("af-button, af-hold-button")].some((b) => /löschen|Delete/.test(text(b)));
  snap.buttons = all.filter((e) => e.matches("af-button, af-send-button")).map((b) => ({
    label: text(b),
    rank: rank(b),
    closesOnly: /^(Abbrechen|Cancel|Schließen|Close)$/.test(text(b)) || (editing && /^(Fertig|Done)$/.test(text(b))),
    fill: same(bgOf(b.shadowRoot?.querySelector("button") ?? b), accent) ? "red" : "none",
  }));
  snap.boxed = all.filter((e) => e.matches("[aria-pressed=true], [aria-checked=true], [aria-current]:not([aria-current=false])")).filter((e) => { const s = getComputedStyle(e); return ["Top", "Right", "Bottom", "Left"].every((k) => parseFloat(s["border" + k + "Width"]) >= 1 && s["border" + k + "Style"] !== "none"); }).map((e) => text(e) || e.getAttribute("aria-label") || e.localName);
  const editor = named("af-sleep-editor")[0];
  const warnInEditor = editor?.shadowRoot?.querySelector(".warn");
  snap.warnHelp = warnInEditor && sheet ? { text: text(warnInEditor.parentElement) } : null;
  snap.contentBottom = Math.min(1, Math.max(0, ...leaves.map((e) => textRect(e).bottom)) / vh);
  snap.spans = [];
  snap.actions = [];
  for (const row of named("af-sleep-plan-row")) {
    const extra = row.shadowRoot.querySelector(".extra");
    if (!extra) continue;
    for (const btn of extra.querySelectorAll("af-button")) {
      const sentence = btn.previousElementSibling;
      if (!sentence) continue;
      snap.actions.push({ sentenceLeft: rectOf(sentence).left, sentenceBottom: rectOf(sentence).bottom, actionLeft: rectOf(btn).left, actionTop: rectOf(btn).top });
    }
  }
  snap.hiddenUnderFooter = [];
  snap.sideSheetEmpty = 0;
  if (sheet) {
    const root = sheet.shadowRoot;
    const footer = root.querySelector("footer");
    const body = root.querySelector(".body");
    const panel = root.querySelector(".panel");
    const inner = [...sheet.children].filter((c) => c.getAttribute("slot") !== "footer" && shown(c));
    const bottom = Math.max(0, ...inner.map((c) => rectOf(c).bottom));
    const footTop = footer && shown(footer) ? rectOf(footer).top : rectOf(panel).bottom;
    snap.sheet = {
      kind: sheet.getRootNode().host?.localName === "af-sleep-editor" ? (sheet.getRootNode().host.plan ? "edit" : "new") : sheet.getRootNode().host?.localName === "af-sleep-away" ? "away" : "other",
      heading: sheet.getAttribute("heading") ?? "",
      labels: [...sheet.querySelectorAll("af-button, af-hold-button")].map(text),
      emptyAboveFooter: Math.max(0, footTop - bottom) / vh,
    };
    snap.sideSheetEmpty = Math.max(0, footTop - bottom) / Math.max(1, footTop - rectOf(body).top);
    // every button of the body, scrolled to the nearest edge, must end above the footer
    for (const b of sheet.querySelectorAll("af-button:not([slot=footer] *)")) {
      if (b.closest("[slot=footer]")) continue;
      b.scrollIntoView({ block: "nearest" });
      await new Promise((r) => requestAnimationFrame(r));
      if (footer && shown(footer) && rectOf(b).bottom > rectOf(footer).top + 0.5) snap.hiddenUnderFooter.push(text(b));
    }
  }
  return snap;
}`;

/** The failures of the open page, for a lab state's act: rules on the live snapshot. */
export async function liveFails(page) {
  const snap = await page.evaluate(`(${snapshotInPage})()`);
  return judge(snap);
}

export default {
  name: "sleep",
  async run(page, ctx) {
    // the unit test runs the gate folder with a bare context: the source folder is then the one next to lab/
    const fails = checkSource(ctx?.srcDir ?? join(dirname(fileURLToPath(import.meta.url)), "../../src"));
    if (!page) return fails;
    return [...fails, ...(await liveFails(page))];
  },
};

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes("--prove")) {
  const bad = prove();
  console.log(bad.length ? bad.join("\n") : `sleep gate: ${RULES.length} snapshot rules and ${SOURCE_RULES.length} source rules proved`);
  process.exit(bad.length ? 1 : 0);
}
