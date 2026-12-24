// @vitest-environment happy-dom
// What a sleep sheet says when the house refuses: the reason stands in the sheet's footer, where it is in sight, and a
// delete on its way shows on the held button.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../src/i18n";
import "../src/views/schedules/sleep-away";
import { APPLIED, button, field, footer, holdDelete, mount, openRow, q, settle, type, wait } from "./support/schedules-sleep-mount";

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterEach(() => {
  vi.useRealTimers();
  setLanguage("de", "24");
  document.body.innerHTML = "";
});

const reason = (sheet: Element): HTMLElement | null => q(sheet, "[role=alert]");

describe("sleep plan sheet, the house refuses", () => {
  it.each(["plan_delete", "plan_upsert"])("says why in the footer after a failed %s", async (command) => {
    const m = await mount("sleepnacht", { fail: [`artframe_studio/sleep/${command}`] });
    const ed = await openRow(m, 0);
    if (command === "plan_delete") holdDelete(ed);
    else await type(ed, field(ed, "Name"), "Nacht neu");
    await wait(APPLIED);
    await settle(ed);
    expect(reason(ed)?.closest("[slot=footer]")).toBeTruthy();
    expect(footer(ed, "Fertig")).toBeTruthy();
  });

  it("shows the delete as work on the held button", async () => {
    let release = (): void => undefined;
    const until = new Promise<void>((r) => (release = r));
    const m = await mount("sleepnacht", { hold: { type: "artframe_studio/sleep/plan_delete", until } });
    const ed = await openRow(m, 0);
    holdDelete(ed);
    await settle(ed);
    expect(q(ed, "af-hold-button")!.hasAttribute("loading")).toBe(true);
    release();
    await settle(m.section);
  });

  it("does not blame the next plan for a delete that failed late", async () => {
    let release = (): void => undefined;
    const until = new Promise<void>((r) => (release = r));
    const m = await mount("sleepnacht", { hold: { type: "artframe_studio/sleep/plan_delete", until }, fail: ["artframe_studio/sleep/plan_delete"] });
    const ed = await openRow(m, 0);
    holdDelete(ed);
    await settle(ed);
    (ed as unknown as { begin: () => void }).begin(); // the sheet starts over with another plan
    const closed = vi.fn();
    ed.addEventListener("af-close", closed);
    release();
    await wait(APPLIED);
    await settle(ed);
    expect(reason(ed)).toBeNull();
    expect(closed).not.toHaveBeenCalled();
  });
});

describe("away sheet, the house refuses", () => {
  it("says why in the footer", async () => {
    const m = await mount("sleepnacht", { fail: ["artframe_studio/sleep/away"] });
    button(m.section, "Einschalten")!.click();
    await settle(m.section);
    const away = q(m.section, "af-sleep-away")!;
    await settle(away as never);
    q(away, "[slot=footer] af-button[variant=primary]")!.shadowRoot!.querySelector("button")!.click();
    await wait(APPLIED);
    await settle(away as never);
    expect(reason(away)?.closest("[slot=footer]")).toBeTruthy();
  });
});
