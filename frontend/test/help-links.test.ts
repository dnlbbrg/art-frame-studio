// @vitest-environment happy-dom
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HELP, helpUrl, type HelpKey } from "../src/data/help";
import { setLanguage } from "../src/i18n";
import "../src/components/af-help";
import type { AfHelp } from "../src/components/af-help";

const ROOT = join(__dirname, "..", "..");
const SRC = join(__dirname, "..", "src");
const KEYS = Object.keys(HELP) as HelpKey[];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|css)$/.test(name) ? [path] : [];
  });
}

/** GitHub's heading anchor: lower case, punctuation dropped, spaces to hyphens. */
function slug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

const EN_HOME = "https://github.com/dnlbbrg/art-frame-studio";

/** Every anchor of a document: its headings and its explicit ids, code blocks left out. */
function headings(path: string): Set<string> {
  const text = readFileSync(join(ROOT, path), "utf8").replace(/```[\s\S]*?```/g, "");
  return new Set([...[...text.matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1]!)), ...[...text.matchAll(/<a id="([^"]+)">/g)].map((m) => m[1]!)]);
}

describe("help links", () => {
  afterEach(() => setLanguage("en"));

  it("uses every contract key in the panel or in the setup and repair texts", () => {
    const code = files(SRC)
      .filter((f) => !f.endsWith(join("data", "help.ts")))
      .map((f) => readFileSync(f, "utf8"))
      .join("\n");
    // the setup and repair texts take their links as placeholders whose values live in help_links.py
    const links = readFileSync(join(ROOT, "custom_components/artframe_studio/help_links.py"), "utf8");
    const unused = KEYS.filter((k) => !code.includes(`"${k}"`) && !links.includes(`"${helpUrl(k, "de")}"`) && !links.includes(`"${helpUrl(k, "en")}"`));
    expect(unused).toEqual([]);
  });

  it("sends German readers to alles-automatisch.de/lernen", () => {
    for (const k of KEYS) expect(helpUrl(k, "de")).toMatch(/^https:\/\/alles-automatisch\.de\/lernen\//);
  });

  it("opens the guide family on alles-automatisch.de/lernen/art-frame-studio in German and the repository elsewhere", () => {
    expect(helpUrl("help.home", "de")).toBe("https://alles-automatisch.de/lernen/art-frame-studio");
    for (const k of KEYS) expect(helpUrl(k, "de"), k).toMatch(/^https:\/\/alles-automatisch\.de\/lernen\/art-frame-studio(-[a-z-]+)?(#[a-z0-9-]+)?$/);
    for (const lang of ["en", "fr"] as const) expect(helpUrl("help.home", lang as "en")).toBe("https://github.com/dnlbbrg/art-frame-studio");
  });

  it("points every English link at a heading that exists in the guide", () => {
    const setup = [...readFileSync(join(ROOT, "custom_components/artframe_studio/help_links.py"), "utf8").matchAll(/"(https:\/\/github\.com\/dnlbbrg\/art-frame-studio\/[^"]+#[^"]+)"/g)].map(
      (m) => m[1]!,
    );
    expect(setup.length).toBeGreaterThan(20);
    const urls = [...KEYS.map((k) => helpUrl(k, "en")).filter((u) => u !== EN_HOME), ...setup];
    for (const url of urls) {
      const [, page, anchor] = /^https:\/\/github\.com\/dnlbbrg\/art-frame-studio\/blob\/main\/(docs\/guide\/[a-z-]+\.md)#([a-z0-9-]+)$/.exec(url) ?? [];
      expect(page, url).toBeDefined();
      expect(headings(page!), url).toContain(anchor);
    }
  });

  it("keeps the README sections that versions up to 0.5.2 open, and every link between the documents", () => {
    // the main sections only: any other old anchor opens the README at its top, one click from the chapter
    const readme = readFileSync(join(ROOT, "README.md"), "utf8");
    for (const id of [
      "setup",
      "troubleshooting",
      "wall-and-frames",
      "library",
      "image-studio",
      "sending-images",
      "slideshows-and-sleep-times",
      "sleep-times",
      "battery-and-requests",
      "automations",
      "entities",
      "actions-reference",
      "notices-under-repairs",
    ])
      expect(readme, id).toContain(`<a id="${id}"></a>`);
    const docs = ["README.md", "CONTRIBUTING.md", "docs/guide.de.md", ...readdirSync(join(ROOT, "docs/guide")).map((f) => `docs/guide/${f}`)];
    for (const doc of docs) {
      const text = readFileSync(join(ROOT, doc), "utf8").replace(/```[\s\S]*?```/g, "");
      const targets = [...text.matchAll(/\]\(([^)\s]+)\)|(?:href|src)="([^"]+)"/g)].map((m) => (m[1] ?? m[2])!);
      for (const target of targets) {
        const local = target.replace(/^https:\/\/github\.com\/dnlbbrg\/art-frame-studio\/blob\/main\//, "/").replace(/^https:\/\/raw\.githubusercontent\.com\/dnlbbrg\/art-frame-studio\/main\//, "/");
        if (/^https?:/.test(local)) continue;
        const [path, anchor] = local.split("#");
        const file = path ? (path.startsWith("/") ? path.slice(1) : join(dirname(doc), path)) : doc;
        expect(existsSync(join(ROOT, file)), `${doc} -> ${target}`).toBe(true);
        if (anchor) expect(headings(file), `${doc} -> ${target}`).toContain(anchor);
      }
    }
  });

  it("offers the German guide at the top of the README and the way back", () => {
    expect(readFileSync(join(ROOT, "README.md"), "utf8").split("\n").slice(0, 10).join("\n")).toContain("docs/guide.de.md");
    expect(readFileSync(join(ROOT, "docs/guide.de.md"), "utf8").split("\n").slice(0, 10).join("\n")).toContain('href="../README.md"');
  });

  it("links the translations to the German pages in German and to the guide in English", () => {
    const read = (l: string): string => readFileSync(join(ROOT, "custom_components/artframe_studio/translations", `${l}.json`), "utf8");
    const links = readFileSync(join(ROOT, "custom_components/artframe_studio/help_links.py"), "utf8");
    const table = (name: string): string => links.slice(links.indexOf(`${name}: Final`), links.indexOf("}", links.indexOf(`${name}: Final`)));
    for (const l of ["de", "en"]) {
      expect(read(l)).toContain("]({help_");
      expect(read(l)).not.toMatch(/\]\(https:/);
    }
    expect(table("_HELP_DE")).toContain('"https://alles-automatisch.de/lernen/art-frame-studio');
    expect(table("_HELP_DE")).not.toContain('"https://github.com/dnlbbrg/art-frame-studio');
    expect(table("_HELP_EN")).toContain('"https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/');
    expect(table("_HELP_EN")).not.toContain('"https://alles-automatisch.de/');
  });

  it("follows the panel language: German page for de, guide chapter otherwise", async () => {
    setLanguage("de");
    expect(helpUrl("help.sleep")).toBe("https://alles-automatisch.de/lernen/art-frame-studio-diashows#ruhezeiten");
    const el = document.createElement("af-help") as AfHelp;
    el.topic = "help.sleep";
    document.body.append(el);
    await el.updateComplete;
    const link = (): HTMLAnchorElement => el.shadowRoot!.querySelector("a")!;
    expect(link().href).toBe("https://alles-automatisch.de/lernen/art-frame-studio-diashows#ruhezeiten");
    expect(link().target).toBe("_blank");
    expect(link().rel).toContain("noopener");
    expect(link().getAttribute("aria-label")).toContain("alles-automatisch.de");
    setLanguage("en");
    await el.updateComplete;
    expect(link().href).toBe("https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/slideshows.md#sleep-times");
    expect(link().getAttribute("aria-label")).toContain("guide on GitHub");
    el.remove();
  });
});
