/**
 * Gate "alignment" (inconsistent indents and button heights must never happen). In a rendered lab state it measures boxes and fails when
 *
 *   a. buttons side by side (same parent, overlapping vertical range) differ in height by more than 0.5 px;
 *   b. the items of one list or menu (same list container, same column, same aria-level) start their text at
 *      x positions more than 0.5 px apart;
 *   c. a group heading or hint line of a list starts at another x than the row after it: its icon, or its text when
 *      the row has no icon.
 *
 * The contract behind it is the design system (tokens --af-row-inset, --af-lead-w, --af-lead-gap, --af-head-gap,
 * --af-group-gap, --af-group-head-gap, --af-button-pad-x and the control heights). Without a page the gate judges the
 * source of the parts that carry the contract (checkSource). serve-and-shoot.mjs, library-states.mjs and dialogs.mjs
 * run `collect` on every state they shoot.
 */
import { join } from "node:path";
import { cssRules } from "../gate-dom.mjs";

const srcFile = (ctx, path) => join(ctx?.srcDir ?? new URL("../../src", import.meta.url).pathname, path);

/** The contract in the source: one padding per button, rows and the rail on the shared grid. Exported for the unit test. */
export function checkSource(ctx) {
  const fails = [];
  const rules = (path) => cssRules(srcFile(ctx, path));
  for (const [path, name] of [
    ["components/af-button-styles.ts", "af-button"],
    ["components/af-send-button.ts", "af-send-button"],
  ]) {
    for (const { selector, body } of rules(path)) {
      const pad = /(?:^|; ?)padding(?:-inline|-left|-right)?(?:-start|-end)?: ([^;]+)/.exec(body)?.[1];
      // a link has no box, so no padding
      if (pad && !/link/.test(selector) && !/var\(--af-button-pad-x\)/.test(pad)) fails.push(`${name}: ${selector} pads with ${pad}, every button of a size pads with --af-button-pad-x`);
    }
  }
  const row = rules("components/af-list-item.ts").find((r) => r.selector === ".row")?.body ?? "";
  if (!/padding: [^;]*var\(--af-row-inset\)/.test(row) || !/gap: var\(--af-lead-gap\)/.test(row)) fails.push("af-list-item: a row pads with --af-row-inset and sets its icon apart with --af-lead-gap");
  const rail = rules("views/library/lib-rail.ts");
  const body = (sel) => rail.find((r) => r.selector === sel)?.body ?? "";
  if (!/margin: [^;]*var\(--af-row-inset\)/.test(body("h2"))) fails.push("lib-rail: the group heading is not at the row inset");
  if (!/margin: [^;]*var\(--af-row-inset\)/.test(body(".none"))) fails.push("lib-rail: the hint line is not at the row inset");
  if (!/padding-inline-start: calc\(var\(--af-lead-w\) \+ var\(--af-lead-gap\)\)/.test(body(".row.sub .name"))) fails.push("lib-rail: a frame row under Von Rahmen does not start at the label column");
  const lib = cssRules(srcFile(ctx, "views/library/library-view-styles.ts")).find((r) => r.selector === "lib-rail")?.body ?? "";
  if (!/margin-inline-start: calc\(-1 \* var\(--af-row-inset\)\)/.test(lib)) fails.push("library: the rail does not hang by the row inset, its icons miss the page title's edge");
  // a quiet button's box stands on the content edge, never hangs out of it: its hover surface would stick out past
  // the text above and below (owner 2026-12-14, "Fläche ragt links raus")
  for (const [path, selector] of [
    ["views/library/library-view-styles.ts", ".bar > af-menu.scope:first-child"],
    ["views/library/lib-viewer.ts", ".albums + af-button"],
    ["views/frames/frame-unit.ts", ".actions af-button"],
    ["views/wall/wall-picker.ts", ".tools"],
  ]) {
    for (const { selector: sel, body } of rules(path)) {
      if (
        !sel
          .split(",")
          .map((part) => part.trim())
          .some((part) => part === selector || part.startsWith(`${selector} `))
      )
        continue;
      if (/margin(?:-inline-start|-left|-inline)?: (?:calc\(-1|calc\(var\([^)]*\) \* -1)/.test(body)) fails.push(`${path}: ${sel} hangs out of the content edge, a quiet button's box stands on it`);
    }
  }
  const top = cssRules(srcFile(ctx, "views/library/library-view-styles.ts")).find((r) => r.selector === ".top .row")?.body ?? "";
  if (!/padding: [^;]* var\(--af-gutter\);?$|padding: 0 var\(--af-space-1\) 0 var\(--af-gutter\)/.test(top)) fails.push("library: on a phone the album menu's box does not stand on the page edge");
  // a menu that opens as a bottom sheet: the sheet title, the body and the item labels share one left edge
  const sheet = rules("components/af-sheet-styles.ts");
  const bodyPad = /padding: ([^;]+)/.exec(sheet.find((r) => r.selector === ".mode-bottom .body")?.body ?? "")?.[1];
  const headPad = /padding-inline-start: ([^;]+)/.exec(sheet.find((r) => r.selector === ".mode-bottom:not(.framed) header")?.body ?? "")?.[1];
  if (!bodyPad || headPad !== bodyPad) fails.push(`af-sheet: a bottom sheet's title starts at ${headPad ?? "the header padding"}, its body at ${bodyPad}`);
  const menu = rules("components/af-menu-styles.ts");
  const itemPad = /padding: 0 ([^;]+)/.exec(menu.find((r) => r.selector === ".item")?.body ?? "")?.[1];
  const hangBy = /margin-inline: calc\(-1 \* ([^)]+\))\)/.exec(menu.find((r) => r.selector === ".sheet-list")?.body ?? "")?.[1];
  if (!itemPad || hangBy !== itemPad) fails.push(`af-menu: in a sheet the items hang by ${hangBy ?? "nothing"}, their padding is ${itemPad}`);
  // the onboarding frame list: frames of any orientation share one leading column
  const ob = rules("views/onboarding/onboarding-view-styles-part2.ts").find((r) => r.selector === ".targets .lead")?.body ?? "";
  if (!/inline-size: var\(--af-thumb-xs\)/.test(ob)) fails.push("onboarding: the frame list has no fixed leading column, names start at different x");
  return fails;
}

/**
 * Runs in the page (or in a test DOM): every finding of a, b and c as a string, plus how much was measured.
 * Self-contained, because the lab runners pass its source to the browser.
 */
export function collect(doc) {
  const TOL = 0.5;
  const LIST = 'nav, ul, ol, menu, [role="menu"], [role="list"], [role="listbox"], [role="radiogroup"], [data-align-list]';
  const ICON = new Set(["af-icon", "svg", "img"]);
  const SKIP = new Set(["style", "script", "af-spinner", "af-image", "af-thumb", "canvas"]);
  const all = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll("*")) {
      all.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(doc);
  const up = (n) => n.parentNode ?? n.host ?? null;
  const parentOf = (el) => el.parentElement ?? el.getRootNode().host ?? null;
  // pages the router outlet keeps at rest are not on screen
  const panel = doc.querySelector("artframe-studio-panel");
  const resting = [...(panel?.shadowRoot?.querySelector("af-router-outlet")?.shadowRoot?.querySelectorAll('section.layer:not([data-state="active"])') ?? [])];
  const shown = (el) => {
    for (let n = el; n; n = up(n)) {
      if (n.nodeType !== 1) continue;
      if (n.hasAttribute("inert") || n.hasAttribute("hidden") || n.getAttribute("aria-hidden") === "true" || resting.includes(n)) return false;
      // the kit page sets every size and state side by side on purpose
      if (n.localName === "af-kit-view") return false;
      const cs = getComputedStyle(n);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  };
  const closestUp = (el, sel) => {
    for (let n = parentOf(el); n; n = parentOf(n)) if (n.matches?.(sel)) return n;
    return null;
  };
  const label = (el) => (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 32) || el.getAttribute?.("label") || el.localName;
  const where = (el) => {
    const host = el.getRootNode().host;
    return `${host ? host.localName + " " : ""}${el.localName}${typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/)[0] : ""}`;
  };
  const px = (n) => Math.round(n * 10) / 10;

  /** The first text and the icon before it, in rendered order through shadow roots and slots. */
  const lead = (el) => {
    let icon = null;
    const visit = (n) => {
      if (n.nodeType === 3) return n.textContent.trim() ? n : null;
      if (n.nodeType !== 1) return null;
      const name = n.localName;
      if (SKIP.has(name) || ["trailing", "meta", "detail"].includes(n.getAttribute("slot"))) return null;
      if (n.matches(".tail, .meta, .count, .shortcut, .sr, .sr-only, [hidden]")) return null;
      if (name !== "slot" && getComputedStyle(n).display === "none") return null;
      if (ICON.has(name)) {
        if (!icon && n.getBoundingClientRect().width > 0) icon = n;
        return null;
      }
      const kids = name === "slot" ? (n.assignedNodes({ flatten: true }).length ? n.assignedNodes({ flatten: true }) : [...n.childNodes]) : [...(n.shadowRoot ?? n).childNodes];
      for (const k of kids) {
        const hit = visit(k);
        if (hit) return hit;
      }
      return null;
    };
    const text = visit(el);
    if (!text) return null;
    const range = doc.createRange();
    range.selectNodeContents(text);
    const first = range.getClientRects?.()[0] ?? range.getBoundingClientRect();
    return { x: first.left, icon: icon ? icon.getBoundingClientRect().left : null };
  };

  const out = { buttons: [], lists: [], headings: [], measured: { buttons: 0, lists: 0, headings: 0 } };

  // a. buttons side by side
  const buttons = all.filter((el) => (el.localName === "af-button" && el.getAttribute("variant") !== "link") || el.localName === "af-send-button" || el.localName === "af-icon-button").filter(shown);
  const byParent = new Map();
  for (const b of buttons) {
    const box = (b.shadowRoot?.querySelector(".btn, button, a") ?? b).getBoundingClientRect();
    const key = parentOf(b);
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push({ b, box });
  }
  for (const group of byParent.values()) {
    if (group.length < 2) continue;
    // icon buttons are judged only against a text button beside them
    if (!group.some((g) => g.b.localName !== "af-icon-button")) continue;
    out.measured.buttons += group.length;
    const seen = new Set();
    for (const a of group) {
      for (const c of group) {
        if (a === c || seen.has(c) || (a.b.localName === "af-icon-button" && c.b.localName === "af-icon-button")) continue;
        const overlap = Math.min(a.box.bottom, c.box.bottom) - Math.max(a.box.top, c.box.top);
        if (overlap <= 1 || Math.abs(a.box.height - c.box.height) <= TOL) continue;
        out.buttons.push(`${where(a.b)} in ${where(parentOf(a.b))}: "${label(a.b)}" is ${px(a.box.height)} px high, "${label(c.b)}" beside it ${px(c.box.height)} px`);
      }
      seen.add(a);
    }
  }

  // b. text start of the items of one list
  const isItem = (el) => el.localName === "af-list-item" || /^(menuitem|menuitemradio|menuitemcheckbox|option)$/.test(el.getAttribute("role") ?? "");
  const items = all.filter((el) => isItem(el) && !closestUp(el, "af-list-item") && shown(el));
  const lists = new Map();
  const info = new Map();
  for (const el of items) {
    const l = lead(el);
    if (!l) continue;
    info.set(el, l);
    const container = closestUp(el, LIST) ?? parentOf(el);
    const key = `${Math.round(el.getBoundingClientRect().left)}|${el.getAttribute("aria-level") ?? ""}`;
    if (!lists.has(container)) lists.set(container, new Map());
    const cols = lists.get(container);
    if (!cols.has(key)) cols.set(key, []);
    cols.get(key).push(el);
  }
  for (const [container, cols] of lists) {
    for (const group of cols.values()) {
      if (group.length < 2) continue;
      out.measured.lists += group.length;
      const xs = group.map((el) => info.get(el).x);
      if (Math.max(...xs) - Math.min(...xs) <= TOL) continue;
      const common = xs.map((x) => xs.filter((y) => Math.abs(y - x) <= TOL).length);
      const base = xs[common.indexOf(Math.max(...common))];
      const off = group.filter((el) => Math.abs(info.get(el).x - base) > TOL).map((el) => `"${label(el)}" at ${px(info.get(el).x)}`);
      out.lists.push(`${where(container)}: text starts at x ${px(base)}, but ${off.join(", ")}`);
    }
  }

  // c. a heading or hint line in a list starts where the row after it starts (its icon, or its text)
  const HEAD = 'h1, h2, h3, h4, h5, h6, p, [role="heading"], .heading';
  // a menu that opened as a sheet sits in the list that opened it, but its title belongs to the sheet alone
  const sheetOf = (el) => closestUp(el, "af-sheet[open], af-dialog[open], :popover-open");
  for (const [container] of lists) {
    const inside = all.filter((el) => el.matches?.(HEAD) && !closestUp(el, "af-list-item") && closestUp(el, LIST) === container && shown(el));
    for (const h of inside) {
      const hl = lead(h);
      if (!hl) continue;
      const next = all.slice(all.indexOf(h) + 1).find((el) => info.has(el) && (closestUp(el, LIST) ?? parentOf(el)) === container);
      if (!next || sheetOf(h) !== sheetOf(next)) continue;
      out.measured.headings += 1;
      const row = info.get(next);
      const x = row.icon ?? row.x;
      if (Math.abs(hl.x - x) > TOL)
        out.headings.push(`${where(container)}: "${label(h)}" starts at x ${px(hl.x)}, the ${row.icon !== null ? "icon" : "text"} of "${label(next)}" below it at ${px(x)}`);
    }
  }
  return out;
}

/** The source the lab runners evaluate in the page. */
export const inPage = `() => (${collect.toString()})(document)`;

/** Every finding as one failure string. */
export const failures = (found) => [...found.buttons, ...found.lists, ...found.headings];

export default {
  name: "alignment",
  async run(page, ctx) {
    const fails = checkSource(ctx);
    if (!page?.evaluate) return fails;
    return fails.concat(failures(await page.evaluate(`(${inPage})()`)));
  },
};
