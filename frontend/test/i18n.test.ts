import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dictionaries, resolveLanguage, setLanguage, t } from "../src/i18n";
import "../src/views/library/strings";

describe("i18n", () => {
  it("falls back to en and has identical key sets", () => {
    const de = Object.keys(dictionaries.de).sort();
    const en = Object.keys(dictionaries.en).sort();
    expect(de).toEqual(en);

    expect(resolveLanguage("fr-FR")).toBe("en");
    expect(resolveLanguage("de-AT")).toBe("de");
    expect(resolveLanguage(undefined)).toBe("en");

    setLanguage("fr");
    expect(t("nav.wall")).toBe(dictionaries.en["nav.wall"]);
    setLanguage("de");
    expect(t("nav.wall")).toBe(dictionaries.de["nav.wall"]);
    // An unknown key returns the key itself, never throws.
    expect(t("does.not.exist")).toBe("does.not.exist");
  });

  it("keeps German copy free of dash punctuation", () => {
    for (const [key, value] of Object.entries(dictionaries.de)) {
      expect(value, key).not.toMatch(/[—–]/);
    }
    for (const [key, value] of Object.entries(dictionaries.en)) {
      expect(value, key).not.toMatch(/[—–]/);
    }
  });
});

describe("formatNumber", () => {
  it("groups German thousands with a visible no-break space", async () => {
    const { formatNumber, formatPercent, formatSeconds } = await import("../src/i18n");
    const { formatBytes } = await import("../src/views/schedules/logic");
    setLanguage("de");
    expect(formatNumber(1840)).toBe("1\u00a0840");
    expect(formatNumber(10000)).toBe("10\u00a0000");
    expect(formatNumber(2.5, { maximumFractionDigits: 1 })).toBe("2,5");
    expect(formatPercent(84)).toBe("84 %");
    expect(formatSeconds(23)).toBe("23\u00a0s");
    expect(formatBytes(1500000)).toBe("1,5\u00a0MB");
    expect(formatBytes(0)).toBe("0\u00a0B");
    setLanguage("en");
    expect(formatNumber(1840)).toBe("1,840");
    expect(formatPercent(84)).toBe("84%");
    expect(formatPercent(12.6)).toBe("13%");
    setLanguage("de");
  });
});

describe("number to unit gap in the editor", () => {
  it("uses the shared visible gap, never the thin U+202F", async () => {
    const { UNIT_GAP } = await import("../src/i18n");
    const { UNIT_GAP: editorGap } = await import("../src/editor/controls");
    expect(editorGap).toBe(UNIT_GAP);
    for (const f of ["controls.ts", "engine.ts"]) {
      expect(readFileSync(new URL(`../src/editor/${f}`, import.meta.url), "utf8")).not.toContain(" ");
    }
  });
});

describe("the drop instruction", () => {
  it.each(["de", "en"] as const)("is worded the same on the shell and in the library (%s)", (lang) => {
    setLanguage(lang, "24");
    expect(t("shell.drop.title")).toBe(t("lib.drop.release"));
    setLanguage("de", "24");
  });
});
