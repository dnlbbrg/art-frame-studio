// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { DUR } from "../src/styles/motion";
import { AfMonth, type MonthDay } from "../src/components/af-month";
import "../src/components/af-month";
import { setLanguage } from "../src/i18n";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cssRule, cssRules, flatCss } from "./support/css-text";

beforeAll(() => setLanguage("de", "24"));

const tokens = readFileSync(join(__dirname, "../src/styles/tokens-features.css"), "utf8");

const css = flatCss(
  [AfMonth.styles]
    .flat(4)
    .map((s) => ("cssText" in s ? s.cssText : ""))
    .join("\n"),
);

async function mount(props: Partial<AfMonth> = {}): Promise<AfMonth> {
  const el = document.createElement("af-month") as AfMonth;
  Object.assign(el, { month: "2026-12", today: "2026-12-16", ...props });
  document.body.append(el);
  await el.updateComplete;
  return el;
}

const root = (el: AfMonth): ShadowRoot => el.shadowRoot!;
const buttons = (el: AfMonth): HTMLButtonElement[] => [...root(el).querySelectorAll<HTMLButtonElement>("button.day")];
const day = (el: AfMonth, date: string): HTMLButtonElement => buttons(el).find((b) => b.dataset.date === date)!;
const stops = (el: AfMonth): string[] =>
  buttons(el)
    .filter((b) => b.tabIndex === 0)
    .map((b) => b.dataset.date!);
const key = (target: Element, k: string): void => {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, composed: true, cancelable: true }));
};
const listen = <T>(el: AfMonth, name: string): T[] => {
  const got: T[] = [];
  el.addEventListener(name, (e) => got.push((e as CustomEvent<T>).detail));
  return got;
};
const entry = (date: string, extra: Partial<MonthDay> = {}): MonthDay => ({ date, bars: [], added: false, label: `Tag ${date}`, ...extra });

describe("af-month", () => {
  it("renders six weeks from the monday on or before the first", async () => {
    const el = await mount();
    const dates = buttons(el).map((b) => b.dataset.date);
    expect(dates).toHaveLength(42);
    // 1 December 2026 is a Tuesday
    expect(dates[0]).toBe("2026-11-30");
    expect(dates[41]).toBe("2027-01-10");
    expect(root(el).querySelector(".title")!.textContent).toBe("Dezember 2026");
    expect([...root(el).querySelectorAll("[role=columnheader]")].map((h) => h.textContent)).toEqual(["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]);
    // a month that starts on a Monday has no leading days
    expect(buttons(await mount({ month: "2026-06" }))[0]!.dataset.date).toBe("2026-06-01");
  });

  it("grid rows and gridcells carry their roles", async () => {
    const el = await mount();
    const grid = root(el).querySelector("[role=grid]")!;
    const rows = [...grid.querySelectorAll(":scope > [role=row]")];
    expect(rows).toHaveLength(7);
    expect(rows[0]!.querySelectorAll("[role=columnheader]")).toHaveLength(7);
    for (const row of rows.slice(1)) {
      const cells = [...row.querySelectorAll(":scope > [role=gridcell]")];
      expect(cells).toHaveLength(7);
      for (const cell of cells) expect(cell.querySelectorAll("button")).toHaveLength(1);
    }
  });

  it("one tab stop through the roving tabindex", async () => {
    const el = await mount();
    expect(stops(el)).toEqual(["2026-12-16"]);
    day(el, "2026-12-16").focus();
    key(day(el, "2026-12-16"), "ArrowRight");
    await el.updateComplete;
    expect(stops(el)).toEqual(["2026-12-17"]);
    // outside the shown month's today the stop is the 1st
    expect(stops(await mount({ month: "2027-02" }))).toEqual(["2027-02-01"]);
  });

  it("own other and skipped bars use their tokens", async () => {
    const days = [
      entry("2026-12-18", {
        bars: [
          { from: 0, to: 1440, tone: "own" },
          { from: 360, to: 720, tone: "other" },
          { from: 720, to: 1080, tone: "skipped" },
        ],
      }),
    ];
    const el = await mount({ days });
    const bars = [...day(el, "2026-12-18").querySelectorAll(".track i")];
    expect(bars.map((b) => b.className)).toEqual(["own", "other", "skipped"]);
    expect(cssRule(css, ".own")).toContain("background: var(--af-month-own)");
    expect(cssRule(css, ".other")).toContain("background: var(--af-month-other)");
    expect(cssRule(css, ".skipped")).toContain("border: var(--af-border-strong)");
    expect(cssRule(css, ".skipped")).not.toContain("background");
    expect(cssRule(css, ".track")).toContain("height: var(--af-month-bar)");
    // 06:00 to 12:00 sits a quarter in and is a quarter wide
    expect((bars[1] as HTMLElement).style.getPropertyValue("--_from")).toBe("25");
    expect((bars[1] as HTMLElement).style.getPropertyValue("--_span")).toBe("25");
  });

  it("skipped day number is struck through", async () => {
    const el = await mount({ days: [entry("2026-12-18", { bars: [{ from: 0, to: 1440, tone: "skipped" }] }), entry("2026-12-19", { bars: [{ from: 0, to: 1440, tone: "own" }] })] });
    expect(day(el, "2026-12-18").classList.contains("struck")).toBe(true);
    // the day button must not carry the tone class, or it would draw the skipped outline around the whole day
    expect(day(el, "2026-12-18").classList.contains("skipped")).toBe(false);
    expect(day(el, "2026-12-19").classList.contains("struck")).toBe(false);
    expect(cssRule(css, ".day.struck .num")).toContain("text-decoration: line-through");
  });

  it("added day carries the plus mark", async () => {
    const el = await mount({ days: [entry("2026-12-22", { added: true }), entry("2026-12-23")] });
    expect(day(el, "2026-12-22").querySelector(".plus")!.textContent).toBe("+");
    expect(day(el, "2026-12-23").querySelector(".plus")).toBeNull();
    expect(cssRule(css, ".plus")).toContain("color: var(--af-text-2)");
  });

  it("legend lists only the tones shown", async () => {
    const legend = { own: "Dieser Zeitplan", other: "Andere Zeitpläne", skipped: "Ausgelassen" };
    const own = await mount({ legend, days: [entry("2026-12-18", { bars: [{ from: 0, to: 60, tone: "own" }] })] });
    expect([...root(own).querySelectorAll(".legend li")].map((li) => li.textContent)).toEqual(["Dieser Zeitplan"]);
    const all = await mount({
      legend,
      days: [
        entry("2026-12-18", { bars: [{ from: 0, to: 60, tone: "own" }] }),
        entry("2026-12-19", {
          bars: [
            { from: 0, to: 60, tone: "skipped" },
            { from: 60, to: 120, tone: "other" },
          ],
        }),
      ],
    });
    expect([...root(all).querySelectorAll(".legend li")].map((li) => li.textContent)).toEqual(["Dieser Zeitplan", "Andere Zeitpläne", "Ausgelassen"]);
    // a tone without text in the legend is not listed, and no bars means no legend
    const noText = await mount({ legend: { own: "Dieser Zeitplan" }, days: [entry("2026-12-19", { bars: [{ from: 0, to: 60, tone: "other" }] })] });
    expect(root(noText).querySelector(".legend")).toBeNull();
  });

  it("today is underlined without colour", async () => {
    const el = await mount();
    const today = day(el, "2026-12-16");
    expect(today.classList.contains("today")).toBe(true);
    expect(today.getAttribute("aria-current")).toBe("date");
    expect(day(el, "2026-12-17").classList.contains("today")).toBe(false);
    expect(cssRule(css, ".day.today .num")).toContain("border-bottom: var(--af-rule-w) solid var(--af-text)");
    // only today has a border: forced colours paint a transparent one on every day. The other days keep its height as padding.
    expect(cssRule(css, ".num")).not.toContain("border");
    expect(cssRule(css, ".num")).toContain("padding-bottom: var(--af-rule-w)");
  });

  it("a bar, the chosen rule and the underline survive forced colours through system colours", () => {
    const forced = /@media \(forced-colors: active\) \{(.*?)\n\}/s.exec(tokens)?.[1] ?? "";
    expect(forced).toMatch(/--af-month-own: CanvasText;/);
    expect(forced).toMatch(/--af-month-other: GrayText;/);
    expect(forced).toMatch(/--af-selected-rule: Highlight;/);
    // the two bars read the tokens, so the override reaches the bar and the legend's sample alike
    expect(cssRule(css, ".own")).toContain("var(--af-month-own)");
    expect(cssRule(css, ".other")).toContain("var(--af-month-other)");
  });

  it("the focus ring is drawn inside the day", () => {
    // a column on the edge of a scroll area (a dialog body) would lose a ring drawn outside the cell
    expect(cssRule(css, ".day")).toContain("--af-focus-offset: calc(-1 * var(--af-rule-w))");
    expect(cssRule(css, ".day")).toContain("--af-focus-ring: none");
  });

  it("the grid has no minimum width that a narrow box cannot hold", () => {
    // seven cells of 44 px ran 20 px past a 288 px box on a 320 px phone
    expect(cssRules(css, ":host")).toContain("display: block");
    expect(cssRules(css, ":host")).not.toContain("min-width");
  });

  it("the legend sample keeps its width beside a long label", () => {
    expect(cssRule(css, ".legend .sample")).toContain("flex: none");
  });

  it("today's underline hugs its number so the bar below stays clear of it", () => {
    expect(cssRule(css, ".num")).toContain("line-height: var(--af-lh-tight)");
    expect(cssRule(css, ".day.today .num")).toContain("line-height: var(--af-lh-tight)");
  });

  it("days before disabled-before do not emit", async () => {
    const el = await mount({ disabledBefore: "2026-12-16" });
    const got = listen<{ date: string }>(el, "af-day");
    day(el, "2026-12-15").click();
    expect(day(el, "2026-12-15").getAttribute("aria-disabled")).toBe("true");
    expect(got).toEqual([]);
    day(el, "2026-12-16").click();
    day(el, "2026-12-17").click();
    expect(got).toEqual([{ date: "2026-12-16" }, { date: "2026-12-17" }]);
  });

  it("arrows home end and page keys move focus and month", async () => {
    const el = await mount();
    const focused = (): string | undefined => (root(el).activeElement as HTMLElement | null)?.dataset.date;
    const moves = listen<{ month: string }>(el, "af-month-change");
    const press = async (k: string): Promise<void> => {
      key(root(el).activeElement ?? day(el, "2026-12-16"), k);
      await el.updateComplete;
    };
    day(el, "2026-12-16").focus();
    await press("ArrowRight");
    expect(focused()).toBe("2026-12-17");
    await press("ArrowDown");
    expect(focused()).toBe("2026-12-24");
    await press("ArrowLeft");
    expect(focused()).toBe("2026-12-23");
    await press("ArrowUp");
    expect(focused()).toBe("2026-12-16");
    // Wednesday: the week runs 14 to 20 December
    await press("Home");
    expect(focused()).toBe("2026-12-14");
    await press("End");
    expect(focused()).toBe("2026-12-20");
    // the arrows stop at the grid's last day instead of leaving it
    day(el, "2027-01-10").focus();
    await press("ArrowRight");
    expect(focused()).toBe("2027-01-10");
    // PageDown asks for the next month and keeps the day once it arrives
    day(el, "2026-12-31").focus();
    await press("PageDown");
    expect(moves).toEqual([{ month: "2027-01" }]);
    el.month = "2027-01";
    await el.updateComplete;
    expect(focused()).toBe("2027-01-31");
    // a shorter month keeps the last day it has
    await press("PageDown");
    el.month = "2027-02";
    await el.updateComplete;
    expect(focused()).toBe("2027-02-28");
    await press("PageUp");
    expect(moves.at(-1)).toEqual({ month: "2027-01" });
  });

  it("prev and next stop at min and max", async () => {
    const el = await mount({ min: "2026-12", max: "2027-01" });
    const moves = listen<{ month: string }>(el, "af-month-change");
    const [prev, next] = [...root(el).querySelectorAll<HTMLElement>("af-icon-button")];
    expect(prev!.hasAttribute("disabled")).toBe(true);
    expect(next!.hasAttribute("disabled")).toBe(false);
    prev!.click();
    key(day(el, "2026-12-16"), "PageUp");
    expect(moves).toEqual([]);
    next!.click();
    expect(moves).toEqual([{ month: "2027-01" }]);
    el.month = "2027-01";
    await el.updateComplete;
    expect(next!.hasAttribute("disabled")).toBe(true);
    expect(prev!.hasAttribute("disabled")).toBe(false);
    key(day(el, "2027-01-15"), "PageDown");
    expect(moves).toHaveLength(1);
    expect(prev!.getAttribute("label")).toBe("Vorheriger Monat");
    expect(next!.getAttribute("label")).toBe("Nächster Monat");
  });

  it("each day has its label and the grid is described once", async () => {
    const el = await mount({ hint: "Tippe auf einen Termin, um ihn auszulassen.", days: [entry("2026-12-18", { label: "Freitag, 18. Dezember: läuft ganztägig." })] });
    expect(day(el, "2026-12-18").getAttribute("aria-label")).toBe("Freitag, 18. Dezember: läuft ganztägig.");
    // a day the host has no entry for still has a name
    expect(day(el, "2026-12-19").getAttribute("aria-label")).toContain("19. Dezember 2026");
    const grid = root(el).querySelector("[role=grid]")!;
    expect(grid.getAttribute("aria-labelledby")).toBe("title");
    expect(root(el).getElementById("title")!.textContent).toBe("Dezember 2026");
    expect(root(el).getElementById(grid.getAttribute("aria-describedby")!)!.textContent).toBe("Tippe auf einen Termin, um ihn auszulassen.");
    expect(root(el).querySelectorAll("[aria-describedby]")).toHaveLength(1);
  });

  it("loading replaces the bars with skeleton lines and keeps every day", async () => {
    const el = await mount({ loading: true, legend: { own: "Dieser Zeitplan" }, days: [entry("2026-12-18", { bars: [{ from: 0, to: 1440, tone: "own" }] })] });
    expect(buttons(el)).toHaveLength(42);
    expect(root(el).querySelectorAll(".track i")).toHaveLength(0);
    expect(root(el).querySelectorAll(".track af-skeleton")).toHaveLength(0);
    await new Promise((ok) => setTimeout(ok, DUR.wait + 20));
    await el.updateComplete;
    expect(root(el).querySelectorAll(".track af-skeleton[line]")).toHaveLength(42);
    expect(root(el).querySelector("[role=grid]")!.getAttribute("aria-busy")).toBe("true");
    expect(root(el).querySelector(".legend")).toBeNull();
  });

  it("no red and nothing painted behind a day but the hover layer of its button", () => {
    expect(css).not.toMatch(/--af-(accent|danger|selected|layer-pressed)/);
    for (const selector of [".day", ".cell", ".week", ".day.today", ".day.outside", '.day[aria-disabled="true"]']) {
      expect(cssRule(css, selector), selector).not.toMatch(/background(?!: transparent)/);
    }
    const hovers = css.match(/[^\s{}]*:hover[^{}]*\{[^}]*\}/g) ?? [];
    expect(hovers.map((r) => r.replace(/\s+/g, " "))).toEqual(['.day:hover:not([aria-disabled="true"]) { background-color: var(--af-layer-hover); }']);
    expect(css).not.toMatch(/:active/);
    expect(cssRule(css, ".day")).toContain("min-height: var(--af-month-cell)");
  });
});
