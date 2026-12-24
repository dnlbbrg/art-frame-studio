/**
 * Gate "active-states". Nothing is painted behind a chosen, hovered or
 * pressed item, the rest step is at least 2:1 below the chosen ink, the marks hold 3:1 against their bar, and at
 * most two red marks show on a screen.
 *
 * Without a page (command line) it judges the source and the tokens; with a page it also walks the live DOM.
 */
import { componentFile, cssRules, DEEP_ALL, ratios } from "../gate-dom.mjs";

/** Chrome components whose states must paint no fill. */
const COMPONENTS = ["af-bottom-nav", "af-segmented-nav", "af-segmented", "af-filter-register", "af-menu-styles", "af-icon-button"];
const STATE = /:hover|:active|:focus-visible|\[aria-(checked|current|selected|pressed)=|\.active\b|\[selected\]/;
/**
 * shortcut: a toggle that holds a fill by design (a pressed icon toggle, the on-image square, the multi select day
 * toggles, the cards' wash free ring) is exempt by selector, upgrade to a data attribute when one more appears.
 */
const EXEMPT = /aria-pressed|on-image|\.toggles|\.cards|\.mark\b|\.rule\b|::(before|after)/;
/**
 * A menu row takes the hover layer under the pointer and the
 * pressed layer while pressed, like every row (design system 2.2.2). What is chosen in a menu still paints nothing.
 */
const ROW_LAYER = { "af-menu-styles": /^\.item:(hover|active):not\(\[disabled\]\)$/ };

/** Source and tokens. Exported for the unit test. */
export function checkSource(ctx) {
  const fails = [];
  for (const name of COMPONENTS) {
    for (const { selector, body } of cssRules(componentFile(ctx, name))) {
      if (!STATE.test(selector) || EXEMPT.test(selector) || ROW_LAYER[name]?.test(selector.trim())) continue;
      if (/(^|;)\s*background(-color)?\s*:(?!\s*transparent)/.test(body) || /--af-(layer-(hover|pressed)|selected-wash|hover|pressed)\b/.test(body)) {
        fails.push(`${name}: "${selector}" paints a fill in a state (${body})`);
      }
    }
  }
  for (const { theme, ratio } of ratios("--af-text", "--af-rest")) if (ratio < 2) fails.push(`${theme}: rest to chosen step ${ratio.toFixed(2)}:1, needs 2:1`);
  for (const bar of ["--af-surface-raised", "--af-surface-ground"]) {
    for (const mark of ["--af-place-mark", "--af-choice-mark", "--af-mark-rail"]) {
      for (const { theme, ratio } of ratios(mark, bar)) if (ratio < 3) fails.push(`${theme}: ${mark} on ${bar} is ${ratio.toFixed(2)}:1, needs 3:1`);
    }
  }
  return fails;
}

/** In the page: elements that paint a fill while chosen, and the red marks on screen. */
export const inPage = `() => {
  ${DEEP_ALL}
  const all = deepAll(document);
  const fills = [];
  for (const el of all) {
    if (!el.matches('[aria-selected="true"], [aria-current="page"], [aria-checked="true"], [aria-expanded="true"]')) continue;
    if (el.closest(".split, af-switch, af-checkbox, [role=switch], .toggles, .cards") || el.getRootNode().host?.closest?.("af-switch, af-send-button, af-checkbox")) continue;
    const bg = getComputedStyle(el).backgroundColor;
    if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") fills.push((el.getRootNode().host?.localName ?? "") + " " + el.localName + " " + bg);
  }
  const probe = document.createElement("i");
  probe.style.color = "var(--af-place-mark)";
  document.body.append(probe);
  const red = getComputedStyle(probe).color;
  probe.remove();
  const marks = all.filter((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.backgroundColor === red && r.height > 0 && r.height <= 3 && r.width > 0 && Number(s.opacity) > 0 && r.bottom > 0 && r.top < innerHeight;
  }).length;
  return { fills, marks };
}`;

export default {
  name: "active-states",
  async run(page, ctx) {
    const fails = checkSource(ctx);
    if (!page) return fails;
    const { fills, marks } = await page.evaluate(`(${inPage})()`);
    for (const f of fills) fails.push(`a chosen item paints a fill: ${f}`);
    if (marks > 2) fails.push(`${marks} red marks on one screen, at most 2`);
    return fails;
  },
};
