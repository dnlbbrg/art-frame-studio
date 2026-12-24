import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dictionaries } from "../../src/i18n";
import "../../src/views/library/strings";
import "../../src/views/library/album-upload";
import "../../src/views/library/load-strings";
import "../../src/views/library/note-strings";
import "../../src/views/library/trash-outcome";

const DIR = join(__dirname, "../../src/views/library");
const source = readdirSync(DIR)
  .filter((f) => f.endsWith(".ts") && f !== "strings.ts")
  .map((f) => readFileSync(join(DIR, f), "utf8"))
  .join("\n");

/** Every literal `lib.*` key used in the library sources, plus the computed sort keys. */
const used = new Set<string>([...source.matchAll(/["`](lib\.[a-zA-Z0-9]+(?:\.[a-zA-Z0-9]+)*)["`]/g)].map((m) => m[1]!));
for (const id of ["newest", "oldest", "title", "shown"]) used.add(`lib.sort.${id}`);

const has = (lang: "de" | "en", key: string): boolean => key in dictionaries[lang] || (`${key}.one` in dictionaries[lang] && `${key}.other` in dictionaries[lang]);

describe("library strings", () => {
  it("defines every key the sources use, in both languages", () => {
    const missing = [...used].filter((k) => !has("de", k) || !has("en", k));
    expect(missing).toEqual([]);
  });

  it("has the same keys in German and English", () => {
    const keys = (lang: "de" | "en"): string[] =>
      Object.keys(dictionaries[lang])
        .filter((k) => k.startsWith("lib."))
        .sort();
    expect(keys("de")).toEqual(keys("en"));
  });

  it("keeps the placeholders of both languages equal", () => {
    const names = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
    const bad = Object.keys(dictionaries.en)
      .filter((k) => k.startsWith("lib.") && !k.endsWith(".one") && !k.endsWith(".other"))
      .filter((k) => names(dictionaries.en[k]!).join() !== names(dictionaries.de[k]!).join());
    expect(bad).toEqual([]);
  });

  it("has no dash punctuation in either language", () => {
    for (const lang of ["de", "en"] as const) {
      for (const [k, v] of Object.entries(dictionaries[lang])) if (k.startsWith("lib.")) expect(v, k).not.toMatch(/[\u2013\u2014]/);
    }
  });
});
