// @vitest-environment happy-dom
/** The wall where room is short: the medium edit bar, and the scale step of the photo editor. */
import { describe, expect, it } from "vitest";
import { setLanguage } from "../src/i18n";
import { AfWallPhotos } from "../src/views/wall/wall-photos";
import { placeMenu } from "../src/views/wall/wall-place-menu";
import { wallViewStyles } from "../src/views/wall/wall-view-styles";
import { mount, settle } from "./helpers/wall-view-rig";

describe("the wall width while editing", () => {
  it.each(["wide", "medium"] as const)("stands where the tabs keep their room, on %s", async (size) => {
    const { view } = await mount("default", size);
    await (view as unknown as { enterEdit: () => Promise<void> }).enterEdit();
    await settle(view);
    const root = view.shadowRoot!;
    expect(root.querySelectorAll(".scale")).toHaveLength(1);
    // a medium bar has no room for it: the tabs would shrink to one and a sliver
    expect(root.querySelector(".scale")!.parentElement!.matches(size === "wide" ? ".edit-tools" : ".stage-hint.band")).toBe(true);
  });
});

describe("the medium band", () => {
  // happy-dom lays nothing out, so the rules that keep a wrapped hint off the tab bar are read from the sheet
  const rule = (selector: string): string => wallViewStyles.cssText.split(`\n  ${selector} {`)[1]?.split("}")[0] ?? "";

  it("stands in the column and grows with its lines, the control going under the hint when both do not fit", () => {
    expect(rule(".stage-hint.band")).toMatch(/position: static;[^]*height: auto;[^]*flex-wrap: wrap;/);
    expect(rule(".stage-area:has(> .stage-hint.band)")).toContain("padding-top: 0;");
    expect(rule(".band > .hint")).toContain("flex: 1 1 calc(7 * var(--af-space-12));");
    expect(rule(".stage-area:has(> .photo-note, > .stage-hint.band) > .swap")).toContain("flex: 1 1 0;");
  });
});

describe("the wall menu", () => {
  it.each([
    ["de", "Eigenes Foto hochladen"],
    ["en", "Upload your own photo"],
  ])("names the upload short enough for one line of a 320 px sheet, in %s", (lang, label) => {
    setLanguage(lang);
    expect(placeMenu(false, false, false).find((m) => m.id === "photo-upload")!.label).toBe(label);
  });
});

describe("the photo editor's board", () => {
  it("is bounded by the screen's height too, so the step's field stays above the footer", () => {
    const css = ([] as unknown[])
      .concat(AfWallPhotos.styles)
      .map((s) => (s as { cssText: string }).cssText)
      .join("");
    expect(css).toMatch(/\.board \{[^}]*width: min\([^;]*calc\(36vh \* var\(--_ar\)\)\)/);
  });
});
