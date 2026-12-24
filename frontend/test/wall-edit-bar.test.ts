// @vitest-environment happy-dom
/**
 * The wall's phone edit bar and the toasts around it: a failed save takes a line of its own (the words and the retry
 * never fit between the tools and Fertig), a save in progress or done shows only its mark, the toasts rise above the
 * bar so they never cover its buttons, and the bar gives the lift back when it goes. The boxes themselves are asserted
 * with real layout by `npm run lab:clearance`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { AfToastHost } from "../src/components/af-toast";
import { WallLift } from "../src/views/wall/wall-lift";
import { wallViewStylesRows } from "../src/views/wall/wall-view-styles-rows";
import { all, mount, settle } from "./helpers/wall-view-rig";

type Internals = { save: string; dirty: boolean; flush: () => Promise<boolean>; enterEdit: () => Promise<void>; exitEdit: () => Promise<boolean> };
const css = wallViewStylesRows.cssText.replace(/\s+/g, " ");

afterEach(() => vi.restoreAllMocks());

describe("the phone edit bar", () => {
  it.each(["wide", "narrow"] as const)("shows the failed save once in the toolbar, with at most one help mark, on %s", async (size) => {
    const { view, store } = await mount("default", size);
    const toast = vi.spyOn(store, "toast");
    vi.spyOn(store.actions, "setPlacements").mockRejectedValue(new Error("offline"));
    await (view as unknown as { enterEdit: () => Promise<void> }).enterEdit();
    const helps = () => all(view.shadowRoot!, ".bar af-help, .edit-bar af-help, .scale af-help").length;
    expect(helps()).toBe(1);
    const v = view as unknown as { dirty: boolean; flush: () => Promise<boolean> };
    v.dirty = true;
    await v.flush();
    await settle(view);
    const bar = view.shadowRoot!.querySelector(size === "narrow" ? ".edit-bar" : ".bar")!;
    expect(helps(), "a phone needs the room for the retry").toBe(size === "narrow" ? 0 : 1);
    expect(bar.querySelector("span.save.error")).not.toBeNull();
    // the phone's save has its retry beside it; the wide row keeps its width and leaves the reason and the retry to the hint band
    expect(bar.querySelector("span.save.error af-button") !== null).toBe(size === "narrow");
    expect(view.shadowRoot!.querySelector(".stage-hint.failed af-button") !== null).toBe(size === "wide");
    expect(toast).not.toHaveBeenCalled();
  });

  it("never shrinks the help mark, which Fertig would cover, and spaces the row so a 320 px phone holds it", () => {
    expect(css).toMatch(/\.edit-bar af-help \{[^}]*flex: none/);
    expect(css).toMatch(/@media \(width < 480px\) \{ \.edit-bar \{ gap: var\(--af-space-1\); padding-inline: var\(--af-space-2\)/);
  });

  // a quiet button's words stand in from its box by its padding, beside the hint's edge; the link variant has no box
  it.each([
    ["narrow", "link"],
    ["wide", "quiet"],
  ] as const)("shows the estimated wall width on %s as a %s button", async (size, variant) => {
    const { view } = await mount("default", size);
    await (view as unknown as Internals).enterEdit();
    await settle(view);
    expect(view.shadowRoot!.querySelector(".scale af-button")?.getAttribute("variant")).toBe(variant);
  });

  it("takes a failed save to a line of its own, above the tools", async () => {
    const { view, store } = await mount("default", "narrow");
    vi.spyOn(store.actions, "setPlacements").mockRejectedValue(new Error("offline"));
    const v = view as unknown as Internals;
    await v.enterEdit();
    await settle(view);
    expect(view.shadowRoot!.querySelector(".edit-bar")!.classList.contains("failed")).toBe(false);
    v.dirty = true;
    await v.flush();
    await settle(view);
    const bar = view.shadowRoot!.querySelector(".edit-bar")!;
    expect(bar.classList.contains("failed")).toBe(true);
    expect(bar.querySelector(".grow .save.error af-button")).not.toBeNull();
    // the line: wrapped bar, the save first and as wide as the bar, the help mark gone so the tools and Fertig keep one line at 320 px
    expect(css).toMatch(/\.edit-bar\.failed \{[^}]*flex-wrap: wrap/);
    expect(css).toMatch(/\.edit-bar\.failed \.grow \{[^}]*order: -1;[^}]*flex-basis: 100%/);
    expect(bar.querySelector("af-help"), "the help mark waits").toBeNull();
    // the spacer is on the first line, so Fertig keeps the right edge of the second line by itself
    expect(css).toMatch(/\.edit-bar\.failed > af-button \{[^}]*margin-inline-start: auto/);
  });

  it("shows only the mark of a save in progress or done, and the words of a failed one", async () => {
    const { view } = await mount("default", "narrow");
    const v = view as unknown as Internals;
    await v.enterEdit();
    const hidden = () => [...view.shadowRoot!.querySelectorAll(".edit-bar .save > span:not(.swatch)")].map((s) => s.classList.contains("sr-only"));
    for (const state of ["saving", "saved"]) {
      v.save = state;
      await settle(view);
      expect(hidden(), state).toEqual([true]);
    }
    v.save = "error";
    await settle(view);
    expect(hidden(), "a failed save says it in words").toEqual([false]);
  });

  it("keeps the words of a save on the wide toolbar", async () => {
    const { view } = await mount("default", "wide");
    const v = view as unknown as Internals;
    await v.enterEdit();
    v.save = "saved";
    await settle(view);
    expect(view.shadowRoot!.querySelector(".bar .save .sr-only")).toBeNull();
  });
});

describe("toasts above the phone edit bar", () => {
  /** panel (host) > shadow { af-toast-host, outlet > shadow { wall } }: how the shell holds a view. */
  function shell() {
    const panel = document.createElement("div");
    const shadow = panel.attachShadow({ mode: "open" });
    shadow.append(document.createElement("af-toast-host"));
    const outlet = document.createElement("div");
    shadow.append(outlet);
    const wall = document.createElement("div");
    outlet.attachShadow({ mode: "open" }).append(wall);
    return { panel, wall };
  }

  it("sets the lift on the panel and takes it back", () => {
    const { panel, wall } = shell();
    const lift = new WallLift(wall);
    lift.toastsAbove("calc(60px - var(--af-safe-bottom))");
    expect(panel.style.getPropertyValue("--af-toast-lift")).toBe("calc(60px - var(--af-safe-bottom))");
    lift.release();
    expect(panel.style.getPropertyValue("--af-toast-lift")).toBe("");
  });

  it("is read by the toast host at its bottom, in the page and above a sheet", () => {
    const host = AfToastHost.styles
      .map((s) => (s as { cssText: string }).cssText)
      .join(" ")
      .replace(/\s+/g, " ");
    expect(host).toMatch(/:host \{[^}]*bottom: calc\([^;]*var\(--af-toast-lift, 0px\)\)/);
    expect(host).toMatch(/:host\(:popover-open\) \{[^}]*inset: [^;]*var\(--af-toast-lift, 0px\)/);
  });

  it("is asked for while the bar is up, and given back after Fertig", async () => {
    const asked: string[] = [];
    vi.spyOn(WallLift.prototype, "toastsAbove").mockImplementation((lift: string) => void asked.push(lift));
    const { view } = await mount("default", "narrow");
    const v = view as unknown as Internals;
    await v.enterEdit();
    await settle(view);
    expect(asked.at(-1), "the bar is up").toMatch(/^calc\(.*var\(--af-safe-bottom\)\)$/);
    await v.exitEdit();
    await settle(view);
    expect(asked.at(-1), "the bar is gone").toBe("");
  });
});
