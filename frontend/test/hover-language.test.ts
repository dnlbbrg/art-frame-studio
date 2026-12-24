// @vitest-environment happy-dom
import { render } from "lit";
import { describe, expect, it } from "vitest";
import { AfFilterRegister } from "../src/components/af-filter-register";
import { AfThemeHint } from "../src/components/af-theme-hint";
import { AfFrameUnit } from "../src/views/frames/frame-unit";
import { AfFrameDetail } from "../src/views/frames/frame-detail";
import { creditLine } from "../src/views/library/lib-credit";
import { LibViewer } from "../src/views/library/lib-viewer";

const cssOf = (styles: unknown): string =>
  [styles]
    .flat(Infinity)
    .map((s) => (s as { cssText?: string }).cssText ?? "")
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");

/** Every rule as [selector, body], with the at-rule it sits in ("" at top level). */
const rules = (css: string): { media: string; sel: string; body: string }[] => {
  const out: { media: string; sel: string; body: string }[] = [];
  let media = "";
  for (const m of css.matchAll(/(@media [^{]+)\{|([^{}]+)\{([^{}]*)\}|\}/g)) {
    if (m[1]) media = m[1].trim();
    else if (m[2] !== undefined) out.push({ media, sel: m[2].trim(), body: m[3]!.trim() });
    else media = "";
  }
  return out;
};
const hoverRules = (css: string) => rules(css).filter((r) => /:hover/.test(r.sel));

const cases: [string, unknown][] = [
  ["af-filter-register", AfFilterRegister.styles],
  ["af-theme-hint", AfThemeHint.styles],
  ["frame-unit", AfFrameUnit.styles],
  ["frame-detail", AfFrameDetail.styles],
];

/* One hover cue per element. Rows and buttons take a tint or an indicator; a text link inside or
   under prose ("Diashow anlegen") takes its underline and nothing else. */
describe("hover language: one cue, a tint or indicator, an underline only on a text link", () => {
  it.each(cases)("%s: hover rules sit in (hover: hover) and only a text link touches text-decoration", (_n, styles) => {
    const hovers = hoverRules(cssOf(styles));
    expect(hovers.length).toBeGreaterThan(0);
    for (const r of hovers) {
      // frame-detail has older, unrelated hover rules outside the media query: only the ones this change owns are held to it
      if (_n !== "frame-detail" || /inline-link/.test(r.sel)) expect(r.media, r.sel).toBe("@media (hover: hover)");
      if (/inline-link/.test(r.sel)) expect(r.body, r.sel).toBe("text-decoration-color: currentColor;");
      else expect(r.body, r.sel).not.toMatch(/text-decoration/);
    }
  });

  it("the filter register hover shows a neutral 2 px bar, hidden at rest", () => {
    const css = cssOf(AfFilterRegister.styles);
    expect(css).toMatch(/\.inline button::after \{[^}]*height: var\(--af-mark-w\);[^}]*background: var\(--af-mark-preview\);[^}]*opacity: 0;/);
    expect(hoverRules(css).some((r) => /::after/.test(r.sel) && /opacity: 1/.test(r.body))).toBe(true);
    expect(css).not.toMatch(/text-decoration/);
  });

  it("rows and text buttons take the state layer on hover", () => {
    const has = (styles: unknown, sel: RegExp) => hoverRules(cssOf(styles)).some((r) => sel.test(r.sel) && /background-color: var\(--af-layer-hover\)/.test(r.body));
    expect(has(AfThemeHint.styles, /\.take:hover/)).toBe(true);
    expect(has(AfFrameUnit.styles, /\.unit:hover::before/)).toBe(true);
    expect(has(AfFrameDetail.styles, /\.inline-link:hover/)).toBe(false);
  });

  it("a link in a sentence rests with a grey underline that takes the ink on hover, so nothing moves", () => {
    const css = cssOf(AfFrameDetail.styles);
    expect(css).toMatch(/\.inline-link \{[^}]*text-decoration: underline;[^}]*text-decoration-color: var\(--af-line-strong\);[^}]*text-underline-offset: var\(--af-underline-offset\);/);
  });
});

describe("the photo credit in the viewer", () => {
  // The photographer and photo page links showed no hover cue: they are sentence links like the frame page's.
  it("links the photographer and the photo page as sentence links, and the viewer styles them", () => {
    const host = document.createElement("div");
    render(creditLine({ name: "Ada", url: "https://example.org/ada", site: "Example", source_url: "https://example.org/p/1" }), host);
    const links = [...host.querySelectorAll("a")];
    expect(links.map((a) => a.textContent)).toEqual(["Ada", "Example"]);
    for (const a of links) expect(a.classList.contains("inline-link")).toBe(true);
    const hovers = hoverRules(cssOf(LibViewer.styles)).filter((r) => /\.inline-link/.test(r.sel));
    expect(hovers.map((r) => [r.media, r.body])).toEqual([["@media (hover: hover)", "text-decoration-color: currentColor;"]]);
  });
});

describe("a quiet button's box never hangs outside the text edge", () => {
  // Owner, 2026-12-14: the grey hover layer of "Alle Bilder" started 12 px left of the text above it. A quiet button
  // sits with its box on the column edge, its label inset by its own padding; no negative margin pulls it out.
  const sources = import.meta.glob(["../src/**/*.ts", "../src/**/*.css"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

  it("no style pulls a button out by its own padding", () => {
    const outdents = Object.entries(sources)
      .filter(([, src]) => /calc\(\s*-1 \* \(var\(--af-button-pad-x\)/.test(src))
      .map(([p]) => p);
    expect(outdents).toEqual([]);
  });

  it("the wall tray's album and search row starts on the text edge", () => {
    const tray = sources["../src/views/wall/wall-picker.ts"]!;
    const tools = /\n\s*\.tools \{([^}]*)\}/.exec(tray)?.[1] ?? "";
    expect(tools).toContain("display: flex");
    expect(tools).not.toMatch(/margin/);
  });
});
