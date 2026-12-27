/**
 * Gate "hover" (a menu without hover effects, or doubled hover highlights, look wrong). The interaction state contract of the design system: every interactive element shows
 * exactly one hover cue, and never the accent ink as that cue.
 *
 * In a rendered lab state it parks the real mouse where no control is, reads the computed paint of every interactive
 * element (the element, its shadow parts, its slotted content, ::before and ::after), moves the mouse onto the element,
 * reads again and sorts what changed into cue kinds: fill, layer (a ::before or ::after that appears), colour,
 * underline, outline, border, shadow. It fails when
 *
 *   a. an enabled element at rest changes no cue, or more than one kind;
 *   b. a chosen element (current, selected, checked, pressed) changes more than one kind;
 *   c. a disabled element changes anything;
 *   d. the hover colour is the accent ink (red text as the hover).
 *
 * Without a fine pointer (a touch layout) hover does not exist and the gate measures nothing. Without a page it judges
 * the source (checkSource): no :hover rule sets two cue kinds, and the parts that carry the contract use its tokens.
 * serve-and-shoot.mjs, library-states.mjs and dialogs.mjs run `hoverFailures` on every state they shoot.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cssRules } from "../gate-dom.mjs";

/** Cue kinds of one hover; a change of any property in a kind counts once. */
export const CUE_KINDS = ["fill", "layer", "colour", "underline", "outline", "border", "shadow"];

/**
 * Runs in the page (or a test DOM): finds every interactive element that is on screen, keeps it in
 * `globalThis.__afHover` and answers [{ i, label, state, points }]. `points` are the client points whose hit lands on
 * the element itself and not on a control nested in it. Self-contained: the lab passes its source to the browser.
 */
export function findTargets(doc) {
  const HOSTS = new Set(["af-button", "af-icon-button", "af-send-button", "af-list-item", "af-tool-item", "af-field", "af-switch", "af-checkbox"]);
  // pictures, handles and dials have their own cue (the picture mask, the knob), not this contract
  const SKIP = new Set(["af-thumb", "af-image", "af-frame", "af-resize-handle", "canvas", "af-kit-view", "af-wall-label"]);
  const NATIVE =
    'a[href], button, summary, [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="tab"], [role="radio"], [role="switch"], [role="link"], [role="button"]';
  const all = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll("*")) {
      all.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(doc);
  const up = (n) => n.parentNode ?? n.host ?? null;
  const panel = doc.querySelector("artframe-studio-panel");
  const resting = [...(panel?.shadowRoot?.querySelector("af-router-outlet")?.shadowRoot?.querySelectorAll('section.layer:not([data-state="active"])') ?? [])];
  const shown = (el) => {
    for (let n = el; n; n = up(n)) {
      if (n.nodeType !== 1) continue;
      if (SKIP.has(n.localName) || n.hasAttribute("inert") || n.hasAttribute("hidden") || n.getAttribute("aria-hidden") === "true" || resting.includes(n)) return false;
      const cs = getComputedStyle(n);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  };
  const hostOf = (el) => el.getRootNode()?.host ?? null;
  const units = all
    .filter((el) => {
      if (HOSTS.has(el.localName)) return el.localName !== "af-list-item" || !!el.shadowRoot?.querySelector("a.row, button.row");
      // the skip link shows only while the keyboard is on it: no mouse ever meets it at rest
      if (!el.matches(NATIVE) || el.matches("a.skip")) return false;
      // the button inside af-button is that af-button
      const host = hostOf(el);
      return !(host && HOSTS.has(host.localName));
    })
    .filter(shown);
  const unitSet = new Set(units);
  /** The unit a node belongs to: the closest unit on its composed ancestor path. */
  const unitOf = (n) => {
    for (let x = n; x; x = x.assignedSlot ?? up(x)) if (unitSet.has(x)) return x;
    return null;
  };
  const deepHit = (x, y) => {
    let el = doc.elementFromPoint(x, y);
    while (el?.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  };
  const main = (el) => (HOSTS.has(el.localName) ? (el.shadowRoot?.querySelector("button, a, [role], .box, .row") ?? el) : el);
  const attr = (el, name) => el.getAttribute(name) ?? main(el)?.getAttribute?.(name) ?? null;
  const state = (el) => {
    if (el.hasAttribute("disabled") || attr(el, "aria-disabled") === "true" || main(el)?.disabled) return "disabled";
    const cur = attr(el, "aria-current");
    // a field someone types in already wears its focus ink: the mouse over it adds nothing
    if (el.localName === "af-field" && el.matches(":focus-within")) return "chosen";
    if ((cur && cur !== "false") || ["aria-selected", "aria-checked", "aria-pressed"].some((a) => attr(el, a) === "true") || el.hasAttribute("selected")) return "chosen";
    return "rest";
  };
  const label = (el) => (el.getAttribute("label") || el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40) || el.localName;
  const where = (el) => {
    const host = hostOf(el);
    const cls = typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/)[0] : "";
    return `${host ? host.localName + " " : ""}${el.localName}${cls}`;
  };
  const vw = doc.defaultView?.innerWidth ?? 0;
  const vh = doc.defaultView?.innerHeight ?? 0;
  const seen = new Map();
  const out = [];
  globalThis.__afHover = [];
  for (const el of units) {
    const st = state(el);
    // a grid of forty tiles has forty equal buttons: three of each kind are enough
    const sig = `${where(el)}|${el.getAttribute("variant") ?? ""}|${st}`;
    if ((seen.get(sig) ?? 0) >= 3) continue;
    // a field answers the mouse with its box: the label and the helper line around it are plain text, and a panel that
    // scrolls may show nothing else of the field
    const r = ((el.localName === "af-field" && el.shadowRoot?.querySelector(".box")) || el).getBoundingClientRect();
    const cands = [
      [r.left + r.width / 2, r.top + r.height / 2],
      [r.left + Math.min(6, r.width / 4), r.top + r.height / 2],
      [r.right - Math.min(6, r.width / 4), r.top + r.height / 2],
      [r.left + r.width / 2, r.top + Math.min(4, r.height / 4)],
    ].filter(([x, y]) => x >= 0 && y >= 0 && x < vw && y < vh);
    // an expanded row is tall: its detail below the row button is no part of the row's hover
    const rowBox = el.localName === "af-list-item" ? el.shadowRoot?.querySelector("a.row, button.row")?.getBoundingClientRect() : null;
    const points = cands.filter(([x, y]) => unitOf(deepHit(x, y)) === el && (!rowBox || (x >= rowBox.left && x <= rowBox.right && y >= rowBox.top && y <= rowBox.bottom)));
    if (!points.length) continue;
    seen.set(sig, (seen.get(sig) ?? 0) + 1);
    out.push({ i: globalThis.__afHover.length, label: label(el), where: where(el), state: st, points: points.slice(0, 1) });
    globalThis.__afHover.push(el);
  }
  // a parking place for the mouse: a point whose hit belongs to no control
  globalThis.__afHoverPark = null;
  for (let y = vh - 2; y > 0 && !globalThis.__afHoverPark; y -= 37) {
    for (let x = 2; x < vw; x += 53) {
      const hit = deepHit(x, y);
      if (hit && !unitOf(hit)) {
        globalThis.__afHoverPark = [x, y];
        break;
      }
    }
  }
  return { targets: out, park: globalThis.__afHoverPark };
}

/**
 * Runs in the page: the computed paint of target `i` and its parts, transitions finished first. One record per node:
 * [fill, layer, colour, underline, outline, border, shadow].
 */
export function snapshot(i) {
  const el = globalThis.__afHover?.[i];
  // a tile's buttons leave the page when the mouse goes to another tile: what is gone has no paint to read
  if (!el?.isConnected) return null;
  const HOSTS = new Set(["af-button", "af-icon-button", "af-send-button", "af-list-item", "af-tool-item", "af-field", "af-switch", "af-checkbox"]);
  const units = new Set(globalThis.__afHover);
  const nodes = [];
  const add = (n) => {
    if (nodes.length > 120 || n.nodeType !== 1) return;
    if (n !== el && units.has(n)) return;
    if (["style", "script", "af-spinner", "af-image", "af-thumb"].includes(n.localName)) return;
    nodes.push(n);
    // a tooltip's tip is no hover cue of its trigger: it opens at once while another tip is open,
    // and the tooltips gate checks it; its trigger (the light children) is read as usual
    const ownPaint = n.localName !== "af-tooltip";
    if (n.shadowRoot && ownPaint && (n === el || !HOSTS.has(n.localName) || n.localName === "af-icon")) for (const k of n.shadowRoot.children) add(k);
    for (const k of n.children) add(k);
  };
  add(el);
  const live = (n) => {
    for (const a of n.getAnimations?.({ subtree: true }) ?? []) {
      if (a.transitionProperty === undefined) continue;
      try {
        a.finish();
      } catch {
        /* an endless animation cannot finish; it is no state */
      }
    }
  };
  nodes.forEach(live);
  const pseudo = (n, which) => {
    const cs = getComputedStyle(n, which);
    if (!cs.content || cs.content === "none" || cs.content === "normal") return "";
    return `${cs.backgroundColor}|${cs.opacity}|${cs.transform}|${parseFloat(cs.borderBottomWidth) > 0 ? cs.borderBottomColor : "-"}`;
  };
  const records = nodes.map((n) => {
    const cs = getComputedStyle(n);
    const deco =
      !cs.textDecorationLine || cs.textDecorationLine === "none" || cs.textDecorationColor === "rgba(0, 0, 0, 0)"
        ? "none"
        : `${cs.textDecorationLine} ${cs.textDecorationStyle} ${cs.textDecorationColor}`;
    const outline = !cs.outlineStyle || cs.outlineStyle === "none" || parseFloat(cs.outlineWidth) === 0 ? "none" : `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`;
    const border = ["Top", "Right", "Bottom", "Left"].map((s) => (parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== "none" ? cs[`border${s}Color`] : "-")).join(" ");
    const fill = `${cs.backgroundColor} ${cs.backgroundImage}`;
    return [fill, `${pseudo(n, "::before")}/${pseudo(n, "::after")}`, cs.color, deco, outline, border, cs.boxShadow];
  });
  // a row's hover layer is a ::before of the row, not of the link in it: what lights up behind an element is its cue when it has none of its own
  for (let n = el.parentElement; n; n = n.parentElement) {
    // its layer fades in a transition of its own: finish it, or the reading is the middle of a fade
    if (pseudo(n, "::before") || pseudo(n, "::after")) live(n);
    if (pseudo(n, "::before") || pseudo(n, "::after")) records.push(["", `${pseudo(n, "::before")}/${pseudo(n, "::after")}`, "", "none", "none", "", "", "row"]);
  }
  return records;
}

/**
 * `hover` with every value that also moved while the mouse was away put back to its rest value (pure): what changes by
 * itself (a progress bar that grows, a shimmer) is no hover cue.
 */
export function steady(rest, hover, away) {
  if (!rest || !hover || !away) return hover;
  return hover.map((rec, n) => rec.map((v, k) => (rest[n] && away[n] && rest[n][k] !== away[n][k] ? rest[n][k] : v)));
}

/** The cue kinds that differ between two snapshots of one element (pure, exported for the unit test). */
export function cueDiff(rest, hover, ownOnly = false) {
  const kinds = new Set();
  if (!rest || !hover) return kinds;
  const diff = (own) => {
    for (let n = 0; n < Math.min(rest.length, hover.length); n++) {
      if ((rest[n][7] === "row") !== !own) continue;
      for (let k = 0; k < CUE_KINDS.length; k++) if (rest[n][k] !== hover[n][k]) kinds.add(CUE_KINDS[k]);
    }
  };
  diff(true);
  if (!kinds.size && !ownOnly) diff(false);
  return kinds;
}

/**
 * One finding for a target whose hover changed `kinds`, or null (pure). `accents` are the computed accent inks; a
 * hover colour among them fails when the rest colour was another.
 */
export function judge(target, kinds, rest, hover, accents = []) {
  const name = `${target.where} "${target.label}"`;
  const list = [...kinds].join(" and ");
  if (target.state === "disabled") return kinds.size ? `${name} is disabled but its hover changes ${list}` : null;
  if (kinds.size > 1) return `${name} shows ${kinds.size} hover cues (${list}), the contract allows one`;
  if (target.state === "rest" && kinds.size === 0) return `${name} shows no hover cue`;
  if (kinds.has("colour") && rest && hover) {
    const to = hover.find((h, n) => h[2] !== rest[n]?.[2])?.[2];
    if (to && accents.includes(to)) return `${name} turns to the accent ink on hover`;
  }
  return null;
}

/** Runs in the page: the computed accent inks of the panel, to tell a red hover apart. */
export function accentInks(doc) {
  const root = doc.querySelector("artframe-studio-panel")?.shadowRoot ?? doc.body;
  const probe = doc.createElement("span");
  root.appendChild(probe);
  const out = ["--af-accent-text", "--af-accent", "--af-accent-hover"].map((v) => {
    probe.style.color = `var(${v})`;
    return getComputedStyle(probe).color;
  });
  probe.remove();
  return out.filter(Boolean);
}

const fn = (f, ...args) => `(${f.toString()})(${args.map((a) => JSON.stringify(a)).join(",")})`;

/**
 * Drives the page: every target is read parked and hovered. `driver` replaces the mouse in a test DOM
 * ({ move(x, y), evaluate(src) }). Answers the findings and how many elements were measured.
 */
export async function hoverRun(page, driver = { move: (x, y) => page.mouse.move(x, y), evaluate: (src) => page.evaluate(src) }) {
  const fine = await driver.evaluate(`matchMedia("(hover: hover) and (pointer: fine)").matches`);
  if (!fine) return { fails: [], measured: 0 };
  const accents = await driver.evaluate(`(${accentInks.toString()})(document)`);
  /** Hovers every target of a fresh find (only those named in `only`, when given) and answers the findings with their targets. */
  const pass = async (only) => {
    const { targets, park } = await driver.evaluate(`(${findTargets.toString()})(document)`);
    const found = [];
    for (const t of targets) {
      if (only && !only.has(`${t.where}|${t.label}`)) continue;
      if (park) await driver.move(park[0], park[1]);
      const rest = await driver.evaluate(fn(snapshot, t.i));
      await driver.move(t.points[0][0], t.points[0][1]);
      const moved = await driver.evaluate(fn(snapshot, t.i));
      if (park) await driver.move(park[0], park[1]);
      const hover = steady(rest, moved, await driver.evaluate(fn(snapshot, t.i)));
      if (!rest || !moved) continue;
      const f = judge(t, cueDiff(rest, hover, t.state === "disabled"), rest, hover, accents);
      if (f) found.push({ f, t });
    }
    if (park) await driver.move(park[0], park[1]);
    return { found, measured: targets.length };
  };
  const first = await pass();
  // A cue that is missing is measured once more on a page that has settled: a machine under load lays a view out
  // after the gate has placed the mouse, and the mouse then hovers something else. A control that has no cue still has none.
  const missing = first.found.filter(({ f }) => / shows no hover cue$/.test(f));
  if (!missing.length) return { fails: first.found.map(({ f }) => f), measured: first.measured };
  await driver.evaluate(`new Promise((done) => setTimeout(done, 400))`);
  const again = await pass(new Set(missing.map(({ t }) => `${t.where}|${t.label}`)));
  const still = new Set(again.found.map(({ f }) => f));
  return { fails: first.found.filter(({ f }) => !missing.some((m) => m.f === f) || still.has(f)).map(({ f }) => f), measured: first.measured };
}

/** The findings of one page, for the lab runners. */
export const hoverFailures = async (page) => (await hoverRun(page)).fails;

const srcDir = (ctx) => ctx?.srcDir ?? new URL("../../src", import.meta.url).pathname;
const KIND_OF = [
  ["fill", /^background(-color|-image)?$/],
  ["colour", /^(color|--af-link-color)$/],
  ["underline", /^text-decoration(-line|-color|-style|-thickness)?$/],
  ["outline", /^outline(-color|-style|-width)?$/],
  ["border", /^border(-(top|right|bottom|left|block|inline)(-start|-end)?)?(-color)?$/],
  ["shadow", /^box-shadow$/],
];

/** Every :hover rule of the source (component css`` templates and the studio stylesheet) as { file, selector, kinds }. */
export function hoverRules(ctx) {
  const root = srcDir(ctx);
  const files = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|css)$/.test(n) && !/kit-view/.test(n)) files.push(p);
    }
  };
  walk(root);
  const out = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const rules = file.endsWith(".css")
      ? [...text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim().replace(/\s+/g, " "), body: m[2] }))
      : /css`/.test(text)
        ? cssRules(file)
        : [];
    for (const { selector, body } of rules) {
      if (!/:hover/.test(selector)) continue;
      const kinds = new Set();
      for (const d of body.split(";")) {
        const prop = d.split(":")[0].trim();
        for (const [kind, re] of KIND_OF) if (re.test(prop)) kinds.add(kind);
      }
      out.push({ file: file.slice(root.length + 1), selector, kinds });
    }
  }
  return out;
}

/** The contract in the source (exported for the unit test). */
export function checkSource(ctx) {
  const fails = [];
  for (const r of hoverRules(ctx)) if (r.kinds.size > 1) fails.push(`${r.file}: "${r.selector}" sets ${[...r.kinds].join(" and ")} on hover, one cue only`);
  const rules = (path) => cssRules(join(srcDir(ctx), path));
  const hov = (path, re) =>
    rules(path)
      .filter((r) => /:hover/.test(r.selector) && re.test(r.selector))
      .map((r) => r.body)
      .join(";");
  if (!/background-color: var\(--af-layer-hover\)/.test(hov("components/af-menu-styles.ts", /\.item/))) fails.push("af-menu: an item does not take the hover layer");
  if (!/text-decoration-color: currentColor/.test(hov("components/af-button-styles.ts", /variant="link"/))) fails.push("af-button: a text link is not underlined on hover");
  // an icon button takes the hover layer and keeps its ink: fill plus ink were two cues (owner 2026-12-14, the wall tray's magnifier)
  const icon = hov("components/af-icon-button.ts", /button:hover/);
  if (!/background-color: var\(--af-layer-hover\)/.test(icon) || /(^|[^-])color:/.test(icon)) fails.push("af-icon-button: an icon button does not take the hover layer alone");
  // the brand takes the quiet button's layer, never an underline
  const brand = hov("components/af-toolbar.ts", /\.brand/);
  if (!/background-color: var\(--af-layer-hover\)/.test(brand) || /text-decoration/.test(brand)) fails.push("af-toolbar: the brand does not take the hover layer, or underlines on hover");
  return fails;
}

export default {
  name: "hover",
  async run(page, ctx) {
    const fails = checkSource(ctx);
    if (!page?.mouse) return fails;
    return fails.concat(await hoverFailures(page));
  },
};
