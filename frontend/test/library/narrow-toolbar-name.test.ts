// @vitest-environment happy-dom
// The phone's scope row at 320 px: a long count must take a line of its own before the album name is cut.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "../../src/i18n";
import { libraryViewStyles } from "../../src/views/library/library-view-styles";
import { mountLibrary } from "../support/library-rig";

beforeAll(async () => {
  setLanguage("de");
  await import("../../src/views/library/library-view");
}, 30_000);
afterEach(() => document.body.replaceChildren());

const css = [libraryViewStyles]
  .flat(Infinity)
  .map((s) => (s as { cssText?: string }).cssText ?? "")
  .join(" ")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\s+/g, " ");
const rule = (selector: string) => new RegExp(`\\${selector} \\{([^}]*)\\}`).exec(css)?.[1] ?? "";

describe("the narrow scope row", () => {
  it("lets the count wrap under the album name and never splits the name from its menu", async () => {
    const { view } = await mountLibrary("/library/album/album-natur", { size: "narrow" });
    const lead = view.shadowRoot!.querySelector(".top .row > .lead")!;
    expect([...lead.children].map((c) => c.className)).toEqual(["who", "count"]);
    expect([...lead.querySelector(".who")!.children].map((c) => c.className)).toEqual(["scope", "album-actions"]);
    expect(rule(".top .lead")).toMatch(/flex-wrap: wrap/);
    // the count keeps its own width, so the line breaks instead of squeezing the name
    expect(rule(".top .count")).toMatch(/flex: 1 0 auto/);
  });
});
