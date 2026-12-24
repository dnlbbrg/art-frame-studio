/**
 * Gate "buttons". One filled button per surface, no fill behind quiet and icon
 * buttons or a chosen item, every label at 4.5:1, touch targets at 44 on a phone and no cut or overflowing label.
 *
 * Without a page (command line) it judges the source and the tokens; with a page it also walks the live DOM.
 */
import { readFileSync } from "node:fs";
import { componentFile, DEEP_ALL, ratios } from "../gate-dom.mjs";

/** Label token on its fill, and the destructive text on the raised surface. */
const PAIRS = [
  ["--af-text-on-primary", "--af-primary"],
  ["--af-text-on-destructive", "--af-destructive"],
  ["--af-destructive-text", "--af-surface-raised"],
];

/** Source and tokens. Exported for the unit test. */
export function checkSource(ctx) {
  const fails = [];
  for (const [a, b] of PAIRS) {
    for (const { theme, ratio } of ratios(a, b)) if (ratio < 4.5) fails.push(`${theme}: ${a} on ${b} is ${ratio.toFixed(2)}:1, needs 4.5:1`);
  }
  for (const name of ["af-button-styles", "af-icon-button", "af-send-button"]) {
    const css = [...readFileSync(componentFile(ctx, name), "utf8").matchAll(/css`([\s\S]*?)`/g)].map((m) => m[1]).join("\n");
    // Quiet buttons tint with the neutral state layer on hover (no underline); the hover-language test pins that.
    if (/:hover[^{]*\{[^}]*text-decoration:\s*underline/.test(css)) fails.push(`${name}: hover underlines, hover tints with the state layer`);
  }
  if (/variant="(danger|danger-quiet|send)"/.test(readFileSync(componentFile(ctx, "af-confirm"), "utf8"))) fails.push("af-confirm: uses an alias rank, use destructive");
  return fails;
}

/** In the page: filled buttons, labels cut by their box and horizontal overflow; touch targets on a phone. */
export const inPage = `() => {
  ${DEEP_ALL}
  const all = deepAll(document);
  const colour = (token) => {
    const probe = document.createElement("i");
    probe.style.color = "var(" + token + ")";
    document.body.append(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  };
  const [primary, destructive] = [colour("--af-primary"), colour("--af-destructive")];
  const filled = all.filter((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return (s.backgroundColor === primary || s.backgroundColor === destructive) && r.width >= 24 && r.height >= 24 && !el.closest("[hidden], [inert]");
  });
  // a split send button is one filled surface: its doors are transparent, the group carries the fill
  const clipped = all.filter((el) => el.matches(".name, .words, af-button .label") && el.scrollWidth > el.clientWidth + 1 && !getComputedStyle(el).textOverflow.includes("ellipsis")).map((el) => el.textContent.trim());
  const targets = innerWidth <= 430
    ? all.filter((el) => el.matches("af-button, af-send-button")).map((el) => ({ label: el.textContent.trim(), h: el.getBoundingClientRect().height, sm: el.getAttribute("size") === "sm" })).filter((b) => !b.sm && b.h > 0 && b.h < 44)
    : [];
  return { filled: filled.length, clipped, overflow: document.documentElement.scrollWidth > innerWidth + 1, targets };
}`;

export default {
  name: "buttons",
  async run(page, ctx) {
    const fails = checkSource(ctx);
    if (!page) return fails;
    const url = page.url?.() ?? "";
    const { filled, clipped, overflow, targets } = await page.evaluate(`(${inPage})()`);
    // the kit page shows every rank side by side on purpose
    if (!/kit/.test(url) && filled > 1) fails.push(`${filled} filled buttons on one view, at most 1`);
    for (const c of clipped) fails.push(`label cut without an ellipsis: "${c}"`);
    if (overflow) fails.push("the page scrolls sideways");
    for (const b of targets) fails.push(`touch target under 44 px: "${b.label}" is ${Math.round(b.h)} px`);
    return fails;
  },
};
