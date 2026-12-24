// @vitest-environment happy-dom
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// A switch is for a setting that takes effect the moment it flips; an option of a form or a send, and a pick from a
// set, is a checkbox. These tests read the sources, so a switch cannot creep back into a form.
const SRC = join(__dirname, "..", "src");
const read = (rel: string): string => readFileSync(join(SRC, rel), "utf8");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : /\.(ts|css)$/.test(name) ? [path] : [];
  });
}

/** The files where a switch belongs: slideshow and sleep plan rows, letting an AI read the pictures, the frame mounting, the editor and the kit page. */
const SWITCH_FILES = [
  "editor/engine.ts",
  "views/frames/frame-settings.ts",
  "views/kit-interactions.ts",
  "views/kit-switches.ts",
  "views/kit-view.ts",
  "views/onboarding/ob-frame-setup.ts",
  "views/fitting/picture-reader.ts",
  "views/schedules/schedules-row.ts",
  "views/schedules/sleep-plan-row.ts",
];

const CHECKBOX_FILES = ["views/frames/frame-picker.ts", "views/library/lib-send.ts", "views/library/library-view.ts", "views/schedules/sleep-editor.ts", "views/onboarding/onboarding-view.ts"];

describe("where switches and checkboxes are used", () => {
  it("keeps every af-switch tag in a view whose setting takes effect the moment it flips", () => {
    const used = sources(SRC)
      .filter((f) => readFileSync(f, "utf8").includes("<af-switch"))
      .map((f) => relative(SRC, f).split("\\").join("/"))
      .sort();
    expect(used).toEqual([...SWITCH_FILES].sort());
  });

  for (const file of CHECKBOX_FILES) {
    it(`uses af-checkbox and no af-switch for the options of ${file}`, () => {
      const text = read(file);
      expect(text).not.toContain("af-switch");
      expect(text).toContain("af-checkbox");
    });
  }

  it("registers the checkbox in every file that renders one, itself or through the fields module", async () => {
    await import("../src/components/af-fields");
    expect(customElements.get("af-checkbox")).toBeDefined();
    const unregistered = sources(SRC)
      .filter((f) => !f.includes("/components/") && readFileSync(f, "utf8").includes("<af-checkbox"))
      .filter((f) => !/import "(\.\.\/)+components\/af-(checkbox|fields)"/.test(readFileSync(f, "utf8")))
      .map((f) => relative(SRC, f));
    expect(unregistered).toEqual([]);
  });

  it("styles the frames of a wall as checks, not switches", () => {
    expect(read("views/onboarding/onboarding-view-styles.ts")).not.toContain("af-switch");
    expect(read("views/onboarding/onboarding-view.ts")).toContain('class="checks"');
  });
});
