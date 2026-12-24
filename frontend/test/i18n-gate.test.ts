// @vitest-environment happy-dom
/**
 * i18n gate (Repo-Gold E1). Loads every dictionary the panel registers (the shared JSON, every
 * strings.ts module and the three registerStrings blocks) and checks that German and English stay in
 * step: same keys, same placeholders, complete plural pairs, no empty text, and every literal
 * t("key") in src resolves.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { dictionaries } from "../src/i18n";

/** Placeholder sets that differ on purpose: German writes the hour ("{h} Uhr"), English the formatted clock time. */
const PLACEHOLDER_ALLOW = new Set(["ob.auto.at"]);
/**
 * baseline: `.one` keys without `.other` in view strings. Two pick `.one`/`.many` by hand, one is only called with n: 1. Rename to `.other`, then drop them here.
 */
const ONE_WITHOUT_OTHER = new Set(["activity.now", "sched.sug.offline", "sched.row.offline"]);
/** Values that are empty on purpose: German puts the verb after the frame name ("… senden"), English needs nothing there. */
const EMPTY_ALLOW = new Set(["send.one.after"]);

const src = resolve(__dirname, "../src");

beforeAll(async () => {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  await Promise.all([
    import("../src/views/frames/strings"),
    import("../src/views/frames/nobody-home-strings"),
    import("../src/views/frames/battery-chart-strings"),
    import("../src/views/library/strings"),
    import("../src/views/library/album-upload"),
    import("../src/views/library/tidy-strings"),
    import("../src/views/library/trash-outcome"),
    import("../src/views/library/load-strings"),
    import("../src/views/library/note-strings"),
    import("../src/views/onboarding/strings"),
    import("../src/views/schedules/strings"),
    import("../src/views/schedules/rules-strings"),
    import("../src/views/schedules/conditions-strings"),
    import("../src/views/fitting/fitting-strings"),
    import("../src/views/wall/strings"),
    import("../src/editor/strings"),
    import("../src/editor/load-strings"),
    // the three views that register their own pairs
    import("../src/components/af-ticket"),
    import("../src/views/frames/frame-picker"),
    import("../src/views/frames/frame-album"),
  ]);
});

const placeholders = (text: string): string => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join(",");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sourceFiles(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []));
}

describe("i18n gate", () => {
  it("German and English have the same keys", () => {
    const de = Object.keys(dictionaries.de);
    const en = new Set(Object.keys(dictionaries.en));
    expect(
      de.filter((k) => !en.has(k)),
      "only German",
    ).toEqual([]);
    expect(
      [...en].filter((k) => !(k in dictionaries.de)),
      "only English",
    ).toEqual([]);
    expect(de.length).toBeGreaterThan(1000);
  });

  it("both languages use the same placeholders", () => {
    const bad = Object.keys(dictionaries.de)
      .filter((k) => k in dictionaries.en && !PLACEHOLDER_ALLOW.has(k))
      .filter((k) => placeholders(dictionaries.de[k]!) !== placeholders(dictionaries.en[k]!))
      .map((k) => `${k}: de {${placeholders(dictionaries.de[k]!)}} en {${placeholders(dictionaries.en[k]!)}}`);
    expect(bad).toEqual([]);
  });

  it("the placeholder allowlist only names keys that still differ", () => {
    for (const k of PLACEHOLDER_ALLOW) {
      expect(k in dictionaries.de, k).toBe(true);
      expect(placeholders(dictionaries.de[k]!), k).not.toBe(placeholders(dictionaries.en[k]!));
    }
  });

  it("every .one has an .other or a base key", () => {
    for (const lang of ["de", "en"] as const) {
      const dict = dictionaries[lang];
      const bad = Object.keys(dict)
        .filter((k) => k.endsWith(".one"))
        .map((k) => k.slice(0, -".one".length))
        .filter((base) => !(`${base}.other` in dict) && !(base in dict));
      expect(
        bad.filter((b) => !ONE_WITHOUT_OTHER.has(b)),
        lang,
      ).toEqual([]);
      // the baseline may only shrink: a fixed key must leave the list
      expect(
        [...ONE_WITHOUT_OTHER].filter((b) => !bad.includes(b)),
        `${lang}: fixed, remove from ONE_WITHOUT_OTHER`,
      ).toEqual([]);
    }
  });

  it("no value is empty", () => {
    for (const lang of ["de", "en"] as const) {
      const bad = Object.entries(dictionaries[lang])
        .filter(([k, v]) => v.trim() === "" && !EMPTY_ALLOW.has(k))
        .map(([k]) => k);
      expect(bad, lang).toEqual([]);
    }
  });

  it('every literal t("key") in src is defined', () => {
    const missing: string[] = [];
    let calls = 0;
    for (const file of sourceFiles(src)) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/(?<![\w.$])t\(\s*(["'`])((?:(?!\1)[^\\$]|\\.)*)\1\s*[,)]/g)) {
        const key = m[2]!;
        calls += 1;
        const defined = key in dictionaries.en || `${key}.other` in dictionaries.en || `${key}.one` in dictionaries.en;
        if (!defined) missing.push(`${relative(src, file)}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
    expect(calls).toBeGreaterThan(500);
  });
});
