// @vitest-environment happy-dom
/**
 * The wall's edit row on a desktop: the save status has a slot of its own, so the buttons beside it never move when it
 * appears or changes, the row gives way before the tabs do (the wall width label collapses first), and the first tab's
 * hang does not cut the strip's last word short. The boxes are measured in the browser: the coverage shots of the edit
 * states show them at 1280 px.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { wallViewStyles } from "../src/views/wall/wall-view-styles";
import { mount, settle } from "./helpers/wall-view-rig";

const css = wallViewStyles.cssText.replace(/\s+/g, " ");
const tokens = readFileSync(join(import.meta.dirname, "../src/styles/tokens.css"), "utf8");

type Internals = { save: string; enterEdit: () => Promise<void> };

describe("the wall width on a phone", () => {
  it("keeps its whole label: the stepper goes on the next line instead", () => {
    expect(css).toMatch(/:host\(\[size="narrow"\]\) \.scale \{[^}]*flex-wrap: wrap/);
    expect(css).toMatch(/:host\(\[size="narrow"\]\) \.scale-label \{[^}]*white-space: normal/);
  });
});

describe("the edit row", () => {
  it("keeps a slot for the save status whether it shows or not, as wide as its usual words", async () => {
    const { view } = await mount("default", "wide");
    const v = view as unknown as Internals;
    await v.enterEdit();
    await settle(view);
    const slot = (): Element | null => view.shadowRoot!.querySelector(".edit-tools > .save-slot");
    expect(slot(), "there while nothing is saved").not.toBeNull();
    expect(slot()!.querySelector(".save")).toBeNull();
    v.save = "saved";
    await settle(view);
    expect(slot()!.querySelector(".save")).not.toBeNull();
    expect(css).toMatch(/\.save-slot \{[^}]*flex: none[^}]*width: var\(--af-save-slot-w\)/);
    expect(tokens).toMatch(/--af-save-slot-w: 116px;/);
  });

  it("keeps a failed save's reason and retry out of the row: they take the hint band, the slot holds the words only", async () => {
    const { view } = await mount("default", "wide");
    const v = view as unknown as Internals;
    await v.enterEdit();
    await settle(view);
    const hint = () => view.shadowRoot!.querySelector(".stage-hint");
    expect(hint()!.classList.contains("failed")).toBe(false);
    v.save = "error";
    await settle(view);
    const slot = view.shadowRoot!.querySelector(".edit-tools > .save-slot")!;
    expect(slot.querySelector(".save.error")).not.toBeNull();
    expect(slot.querySelector("af-button"), "a button in the slot would widen it").toBeNull();
    expect(hint()!.classList.contains("failed")).toBe(true);
    expect(hint()!.querySelector("af-button")).not.toBeNull();
    v.save = "saved";
    await settle(view);
    expect(hint()!.classList.contains("failed"), "the hint comes back with the saved wall").toBe(false);
  });

  it("puts the slot between the history tools and the help mark, so nothing left of the status has to move", async () => {
    const { view } = await mount("default", "wide");
    await (view as unknown as Internals).enterEdit();
    await settle(view);
    const order = [...view.shadowRoot!.querySelector(".edit-tools")!.children].map((c) => c.localName + (c.className ? `.${c.className}` : ""));
    expect(order.slice(-3)).toEqual(["div.save-slot", "af-help", "af-button"]);
  });

  it("gives way before the tabs: the row shrinks 8 times as fast, so the width label collapses first", () => {
    expect(css).toMatch(/\.edit-tools \{[^}]*flex: 1 8 auto/);
    expect(css).toMatch(/\.edit-tools > \.scale \{[^}]*flex: 0 1 auto[^}]*min-width: 0/);
    expect(css).toMatch(/\.bar\.editing \.places \{[^}]*flex: 0 1 auto/);
  });

  it("lets the first tab's strip be as wide as the row plus its hang", () => {
    expect(css).toMatch(/\.places > af-wall-tabs:first-child \{[^}]*margin-inline-start: var\(--af-tab-hang\)[^}]*max-width: calc\(100% - var\(--af-tab-hang\)\)/);
  });
});
