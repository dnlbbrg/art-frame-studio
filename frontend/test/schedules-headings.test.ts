// @vitest-environment happy-dom
// Schedules: one heading per section in every state, one style per role, one word per concept.
import { ContextProvider } from "@lit/context";
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { sizeContext, type PanelSize } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { setLanguage, t } from "../src/i18n";
import { parseRoute } from "../src/nav";
import { AfSleepDayLine } from "../src/views/schedules/day-line";
import { AfSleepSection } from "../src/views/schedules/sleep-section";
import "../src/views/schedules/schedules-view";

const NOW = Date.UTC(2026, 11, 10, 12);
const cssOf = (c: { styles?: unknown }): string =>
  [c.styles]
    .flat(4)
    .map((x) => (x as { cssText?: string }).cssText ?? "")
    .join("\n");
const settle = async (el: { updateComplete: Promise<unknown> }, rounds = 10): Promise<void> => {
  for (let i = 0; i < rounds; i += 1) {
    await el.updateComplete;
    await new Promise((r) => setTimeout(r, 0));
  }
};
const q = <T extends Element = HTMLElement>(el: Element, sel: string): T | null => el.shadowRoot?.querySelector<T>(sel) ?? null;
const qa = <T extends Element = HTMLElement>(el: Element, sel: string): T[] => [...(el.shadowRoot?.querySelectorAll<T>(sel) ?? [])];

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterEach(() => {
  setLanguage("de", "24");
  document.body.innerHTML = "";
});

async function mount(fixture: string, size: PanelSize = "wide", path = "/schedules") {
  setLanguage("de", "24");
  const store = new Store({ now: () => NOW });
  await store.start(createMockTransport({ delayScale: 0, fixture, now: () => NOW }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  const view = document.createElement("af-view-schedules") as LitElement & { route?: unknown };
  view.route = parseRoute(path);
  host.append(view);
  document.body.append(host);
  await settle(view);
  return { view, store };
}

describe("sleep section heading", () => {
  for (const size of ["wide", "narrow"] as const) {
    it(`keeps the Ruhezeiten heading when there is no plan (${size})`, async () => {
      const { view } = await mount("default", size);
      const sleep = q(view, "af-sleep-section")!;
      expect(q(sleep, "af-empty")).not.toBeNull();
      const h2 = qa(sleep, "section h2").map((h) => h.textContent!.trim());
      expect(h2).toEqual(["Ruhezeiten"]);
      // the heading comes before the empty sentence, in the same section
      const section = q(sleep, "section")!;
      const order = [...section.querySelectorAll("h2, af-empty")].map((e) => e.tagName.toLowerCase());
      expect(order).toEqual(["h2", "af-empty"]);
      // the empty sentence holds its action and the other ways in as one group, never red links alone below it
      expect(qa(sleep, "af-empty af-button")).toHaveLength(3);
      // the same weight as "Diashow anlegen" in the empty Diashows: the page keeps its one fill for its state action
      expect(q(sleep, "af-empty af-button")!.getAttribute("variant") ?? "secondary").toBe("secondary");
      expect(
        qa(sleep, "af-empty af-button")
          .slice(1)
          .every((b) => b.getAttribute("variant") === "quiet"),
      ).toBe(true);
    });
  }

  it("the empty sentence draws no rule of its own", () => {
    const css = cssOf(AfSleepSection);
    const empty = /(?:^|\n)\s*af-empty \{([^}]*)\}/.exec(css)![1]!;
    expect(empty).not.toMatch(/border/);
    expect(css).toMatch(/h2 \{[^}]*font: var\(--af-type-section\)/);
  });

  it("with plans the same heading stands over the list", async () => {
    const { view } = await mount("sleepautomation");
    const sleep = q(view, "af-sleep-section")!;
    expect(qa(sleep, "section h2").map((h) => h.textContent!.trim())).toEqual(["Ruhezeiten"]);
  });
});

describe("one style per role", () => {
  it("the Heute heading uses the section role, never the dialog title", () => {
    const css = cssOf(AfSleepDayLine);
    const h2 = /h2 \{([^}]*)\}/.exec(css)![1]!;
    expect(h2).toContain("font: var(--af-type-section)");
    expect(h2).not.toContain("--af-type-title");
  });

  it("the interval field carries its unit and menu in the box, no segmented control beside it", async () => {
    const { view } = await mount("default", "wide", "/schedules/new");
    const editor = q<LitElement>(view, "af-schedule-editor")!;
    await settle(editor);
    const often = q<LitElement>(editor, "af-schedule-often")!;
    q(often, '[data-key="custom"]')!.dispatchEvent(new CustomEvent("af-activate"));
    await settle(often);
    const field = q(often, "af-field.interval")!;
    expect(field.getAttribute("unit")).toBe("Std.");
    expect(field.getAttribute("chars")).toBe("4");
    expect(editor.shadowRoot!.querySelector("af-segmented")).toBeNull();
    expect(often.shadowRoot!.querySelector("af-segmented")).toBeNull();
  });
});

describe("copy", () => {
  it("one word for sleep time and one form of the imperative", () => {
    setLanguage("de", "24");
    expect(t("sched.sug.sub", { every: 3, from: "22:00", to: "7:00" })).toContain("Ruhezeit von 22:00 bis 7:00");
    expect(t("sched.row.spent")).toBe("Pausiert bis Mitternacht");
    expect(t("sched.ed.saveFailed")).toContain("Versuch es noch einmal");
    setLanguage("en", "24");
    expect(t("sched.sug.sub", { every: 3, from: "22:00", to: "7:00" })).toContain("sleep time from 22:00 to 7:00");
    expect(t("sched.sug.after")).toContain("its own sleep times");
    expect(t("sched.row.spent")).toBe("Paused until midnight");
  });
});

describe("statements under the Diashows heading", () => {
  it("the suggestion opens under the page header without a heading or rule above it", async () => {
    const { view } = await mount("schedNone");
    const wrap = q(view, ".none")!;
    expect(wrap.querySelector("af-empty")!.getAttribute("headline")).toBe("Noch wechselt kein Rahmen von selbst");
    expect(wrap.querySelector(".sub-head")).toBeNull();
    const css = cssOf(view.constructor as { styles?: unknown });
    expect(css).not.toMatch(/\.none \{[^}]*border-top/);
  });

  it("a text action in a statement keeps its own width at narrow (no dead stretch right of the label)", () => {
    const css = cssOf(customElements.get("af-view-schedules") as unknown as { styles?: unknown });
    expect(css).toMatch(/af-empty af-button\[variant="link"\] \{[^}]*width: auto;[^}]*align-self: flex-start;/);
  });

  it("the plain empty Diashows section has its h2 like the empty Ruhezeiten", async () => {
    const { view } = await mount("schedNoneOffline");
    const h2 = q(view, ".none .sub-head h2")!;
    expect(h2.textContent!.trim()).toBe("Deine Diashows");
    expect(h2.nextElementSibling).toBeNull();
    expect(q(view, ".none af-empty")!.getAttribute("tier")).toBe("section");
  });

  for (const [fixture, size] of [
    ["schedPaused", "wide"],
    ["schedPaused", "narrow"],
  ] as const) {
    it(`${fixture} at ${size}: a section sentence under the h2, never a page sized headline below it`, async () => {
      const { view } = await mount(fixture, size);
      const section = q(view, "section[slot='schedules']")!;
      const kids = [...section.children].map((c) => c.localName + (c.className ? "." + c.className : ""));
      expect(kids.slice(0, 3)).toEqual(["div.sub-head", "af-empty", "div.list"]);
      expect(section.querySelector("af-empty")!.getAttribute("tier")).toBe("section");
      expect(section.querySelector(".split")).toBeNull();
      const action = section.querySelector("af-empty af-button")!;
      expect(action.getAttribute("variant")).toBe("primary");
      expect(action.hasAttribute("block")).toBe(size === "narrow");
    });
  }

  for (const size of ["wide", "narrow"] as const) {
    it(`budget100 at ${size}: the spent budget is said by the banner only, no second sentence or link under the heading`, async () => {
      const { view } = await mount("budget100", size);
      const section = q(view, "section[slot='schedules']")!;
      expect([...section.children].map((c) => c.localName)).toEqual(["div", "div"]);
      expect(qa(section, "af-empty")).toHaveLength(0);
    });
  }
});

describe("one filled button per surface", () => {
  const filled = (el: Element): number => qa(el, "af-button").filter((b) => ["primary", "send"].includes(b.getAttribute("variant") ?? "")).length;
  for (const fixture of ["default", "schedNoneOffline", "schedPaused", "budget100", "schedNoMoreToday"]) {
    for (const size of ["wide", "narrow"] as const) {
      it(`${fixture} at ${size}: the page and its sleep section carry at most one fill together`, async () => {
        const { view } = await mount(fixture, size);
        const sleep = q(view, "af-sleep-section")!;
        expect(filled(view) + filled(sleep)).toBeLessThanOrEqual(1);
      });
    }
  }
});
