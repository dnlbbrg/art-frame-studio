#!/usr/bin/env node
/**
 * Guard: base components live once, in src/components, and
 * views only import them. Fails when a file outside src/components
 *   1. defines a custom element whose tag already exists in src/components (a copy),
 *   2. defines a class that extends a class exported from src/components (a fork),
 *   3. defines a base primitive under its own name (lib-icon, af-m-counter, lib-modal ...),
 *   4. has the same file name as a component (a copied file),
 *   5. largely repeats the source lines of a component under a new name (a renamed copy),
 *   6. is a view that draws its own search box (`<input type="search">`) instead of af-field variant="search".
 * Run: node scripts/check-components.mjs (part of `npm test`, so the pre-commit hook runs it).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Tag endings that name a base primitive but are no tag in src/components (aliases and reserved
 * names); the tags of src/components add their own endings on top, see `protectedEndings`.
 */
export const BASE_PRIMITIVES = [
  "button",
  "btn",
  "icon",
  "icon-button",
  "mark",
  "dialog",
  "modal",
  "sheet",
  "ticket",
  "dock",
  "delivery-progress",
  "field",
  "fields",
  "input",
  "select",
  "skeleton",
  "spinner",
  "tooltip",
  "menu",
  "toast",
  "banner",
  "empty",
  "segmented",
  "disclosure",
  "counter",
  "rolling-number",
  "tool-group",
  "confirm",
];

const TAG = /(?:@customElement\(\s*|customElements\.define\(\s*)["'`]([a-z][a-z0-9-]*)["'`]/g;
const EXPORTED_CLASS = /export\s+(?:abstract\s+)?class\s+([A-Za-z0-9_]+)/g;
const EXTENDS = /class\s+([A-Za-z0-9_]+)\s+extends\s+([A-Za-z0-9_]+)/g;
/** An <input> with type="search"; `=>` of an inline handler does not end the tag. */
const RAW_SEARCH = /<input\b(?:=>|[^>])*?\btype=["'`]?search\b/;

/** Share of a component's own lines that another file may repeat before it counts as a copy. */
export const COPY_SHARE = 0.5;
/** A component needs this many own lines before its content is compared (tiny files match by chance). */
const MIN_OWN_LINES = 6;
/** A line used by this many components is shared boilerplate (`baseStyles,`, `display: flex;`), not content. */
const COMMON_IN = 3;

/**
 * Last words too generic to name a primitive on their own: `af-progress-line` protects "progress-line",
 * not every view tag ending in "line" (`af-sleep-day-line` is a timeline, no progress line), and `af-entity-picker`
 * protects "entity-picker", not the frame and wall pickers of the views; `artframe-studio-panel` is the whole panel in Home Assistant.
 */
export const GENERIC_LAST_WORDS = new Set(["line", "picker", "panel"]);

/** Tag endings that mark a primitive: the list above, every component tag without `af-`, and its last word. */
export function protectedEndings(tags) {
  const out = new Set(BASE_PRIMITIVES);
  for (const tag of tags) {
    const rest = tag.replace(/^af-/, "");
    out.add(rest);
    const last = rest.slice(rest.lastIndexOf("-") + 1);
    if (!GENERIC_LAST_WORDS.has(last) || last === rest) out.add(last);
  }
  return out;
}

/** Significant source lines: trimmed, whitespace collapsed, without imports, comments and bare brackets. */
function contentLines(source) {
  const out = new Set();
  for (const raw of source.split("\n")) {
    const line = raw.trim().replace(/\s+/g, " ");
    if (line.length < 8 || /^(import |export \* |\/\/|\/\*|\*)/.test(line)) continue;
    if (/customElement|customElements\.define|class\s|HTMLElementTagNameMap|^"[a-z0-9-]+": /.test(line)) continue;
    out.add(line);
  }
  return out;
}

/**
 * @param {{ path: string, source: string }[]} components files in src/components
 * @param {{ path: string, source: string }[]} others every other source file
 * @returns {string[]} one message per violation
 */
export function findViolations(components, others) {
  const tags = new Set();
  const classes = new Set();
  const names = new Set();
  for (const f of components) {
    names.add(basename(f.path));
    for (const m of f.source.matchAll(TAG)) tags.add(m[1]);
    for (const m of f.source.matchAll(EXPORTED_CLASS)) classes.add(m[1]);
  }
  const endings = protectedEndings(tags);
  const lineSets = components.map((f) => ({ path: f.path, lines: contentLines(f.source) }));
  const usedBy = new Map();
  for (const { lines } of lineSets) for (const l of lines) usedBy.set(l, (usedBy.get(l) ?? 0) + 1);
  const own = lineSets.map(({ path, lines }) => ({ path, lines: [...lines].filter((l) => usedBy.get(l) < COMMON_IN) })).filter((c) => c.lines.length >= MIN_OWN_LINES);
  const out = [];
  for (const f of others) {
    if (names.has(basename(f.path))) out.push(`${f.path}: copies the file ${basename(f.path)} from src/components`);
    for (const m of f.source.matchAll(TAG)) {
      const tag = m[1];
      if (tags.has(tag)) out.push(`${f.path}: defines <${tag}>, which src/components already defines`);
      else if ([...endings].some((p) => tag === p || tag.endsWith(`-${p}`))) out.push(`${f.path}: defines <${tag}>, a base primitive; add it to src/components (or extend the existing one there)`);
    }
    for (const m of f.source.matchAll(EXTENDS)) {
      if (classes.has(m[2])) out.push(`${f.path}: class ${m[1]} forks ${m[2]} from src/components; give the component an option instead`);
    }
    if (/(^|\/)src\/views\//.test(f.path) && RAW_SEARCH.test(f.source)) out.push(`${f.path}: draws a raw <input type="search">; use <af-field variant="search"> from src/components`);
    const lines = contentLines(f.source);
    for (const c of own) {
      const shared = c.lines.filter((l) => lines.has(l)).length;
      if (shared / c.lines.length >= COPY_SHARE) out.push(`${f.path}: repeats ${shared} of ${c.lines.length} lines of ${c.path}; import the component instead of copying it`);
    }
  }
  return out;
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(ts|js|mjs)$/.test(name) ? [path] : [];
  });
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = resolve(fileURLToPath(import.meta.url), "../..");
  const src = join(root, "src");
  const read = (path) => ({ path: relative(root, path), source: readFileSync(path, "utf8") });
  const all = walk(src);
  const inComponents = (p) => relative(src, p).startsWith("components/");
  const problems = findViolations(all.filter(inComponents).map(read), all.filter((p) => !inComponents(p)).map(read));
  if (problems.length) {
    console.error(`check-components: ${problems.length} base component copies outside src/components\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log("check-components: ok");
}
