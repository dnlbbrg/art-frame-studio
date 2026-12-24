// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { AfBottomNav } from "../src/components/af-bottom-nav";
import { SECTIONS } from "../src/nav";

const rules = (styles: unknown) => {
  const css = ([styles].flat(Infinity) as { cssText: string }[])
    .map((s) => s.cssText)
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel = "", body = ""]) => ({ sel: sel.trim(), body }));
};
const items = SECTIONS.map((s) => ({ id: s.id, icon: s.icon, label: s.id, href: `/${s.id}` }));
/** Every item 78 px wide; its label is 40 px wide and starts 19 px into the cell. */
const CELL = 78;
const LABEL = 40;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("bottom navigation", () => {
  it("an action of the selection bar answers the mouse with a line under its label", () => {
    const hover = rules(AfBottomNav.styles).filter((r) => r.sel.includes("button:hover"));
    expect(hover).toHaveLength(1);
    expect(hover[0]!.sel).toContain("button:hover:not(:disabled) .label");
    expect(hover[0]!.body).toContain("text-decoration: underline");
  });

  it("paints nothing behind an item: only the host and the mark (travelling, or drawn by the item until that is placed) have a background", () => {
    for (const r of rules(AfBottomNav.styles)) {
      if (!/background(?!:\s*none)/.test(r.body)) continue;
      expect(r.sel, r.body).toMatch(/^:host$|^\.mark$|\.ring::before$/);
    }
  });

  it("changes no fill on hover or press, and adds no wash or icon box", () => {
    const all = rules(AfBottomNav.styles);
    for (const r of all.filter((x) => /:hover|:active/.test(x.sel))) expect(r.body, r.sel).not.toMatch(/background/);
    expect(all.some((r) => /\.wash|\.icon\b/.test(r.sel))).toBe(false);
  });

  it("lets a column grow to its longest word, so no label is cut at 320 px", () => {
    const nav = rules(AfBottomNav.styles).find((r) => r.sel === "nav")!;
    expect(nav.body).toMatch(/grid-template-columns:\s*repeat\(5, minmax\(max-content, 1fr\)\)/);
  });

  it("draws the red mark on the bar's top border", () => {
    const mark = rules(AfBottomNav.styles).find((r) => r.sel === ".mark")!;
    expect(mark.body).toMatch(/top:\s*calc\(-1 \* var\(--af-line-w\)\)/);
    expect(mark.body).toMatch(/background:\s*var\(--af-place-mark\)/);
    expect(mark.body).toMatch(/height:\s*var\(--af-mark-w\)/);
  });

  it.each(items.map((i, n) => [i.id, n] as const))("marks %s as current: filled icon, mark as wide as its label", async (id, n) => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const cell = this.closest("a")?.getAttribute("href");
      const i = cell ? items.findIndex((x) => x.href === cell) : -1;
      const isLabel = this.classList.contains("label");
      const left = i < 0 ? 0 : i * CELL + (isLabel ? (CELL - LABEL) / 2 : 0);
      const width = i < 0 ? CELL * items.length : isLabel ? LABEL : CELL;
      return { left, width, top: 0, height: 64, right: left + width, bottom: 64, x: left, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    const nav = document.createElement("af-bottom-nav") as AfBottomNav;
    nav.items = items;
    nav.label = "Bereiche";
    nav.current = id;
    document.body.append(nav);
    await nav.updateComplete;
    // the page navigation measures in the next frame (IndicatorController inFrame)
    await new Promise<void>((ok) => requestAnimationFrame(() => ok()));
    const root = nav.shadowRoot!;
    const current = [...root.querySelectorAll("a")].filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.map((a) => a.getAttribute("href"))).toEqual([`/${id}`]);
    expect([...root.querySelectorAll("af-icon")].map((i) => i.hasAttribute("filled"))).toEqual(items.map((x) => x.id === id));
    const mark = root.querySelector(".mark") as HTMLElement;
    expect(root.querySelectorAll(".mark")).toHaveLength(1);
    // translateX(label left) scaleX(label width): the width of the mark equals the current label's width
    expect(mark.style.transform).toBe(`translateX(${n * CELL + (CELL - LABEL) / 2}px) scaleX(${LABEL})`);
    expect(mark.style.opacity).toBe("1");
  });
});

describe("bottom navigation in actions mode", () => {
  async function bar(): Promise<AfBottomNav> {
    const nav = document.createElement("af-bottom-nav") as AfBottomNav;
    nav.mode = "actions";
    nav.label = "Auswahl";
    nav.items = [
      { id: "send", label: "Senden", href: "", icon: "send", tone: "send" },
      { id: "album", label: "Zum Album", href: "", icon: "album" },
      { id: "trash", label: "Papierkorb", href: "", icon: "trash", tone: "destructive", disabled: true },
    ];
    document.body.append(nav);
    await nav.updateComplete;
    await new Promise<void>((ok) => requestAnimationFrame(() => ok()));
    return nav;
  }

  it("draws buttons, not links: no current item, a column per action, disabled and tone per item", async () => {
    const nav = await bar();
    const root = nav.shadowRoot!;
    expect(root.querySelectorAll("a")).toHaveLength(0);
    const buttons = [...root.querySelectorAll("button")];
    expect(buttons.map((b) => b.dataset.action)).toEqual(["send", "album", "trash"]);
    expect(buttons.map((b) => b.disabled)).toEqual([false, false, true]);
    expect(buttons.map((b) => b.className)).toEqual(["send", "", "destructive"]);
    expect(root.querySelector("nav")!.getAttribute("style")).toContain("repeat(3, minmax(0, 1fr))");
    nav.remove();
  });

  it("fires af-select with the action id and ignores a disabled action", async () => {
    const nav = await bar();
    const seen: string[] = [];
    nav.addEventListener("af-select", (e) => seen.push((e as CustomEvent<string>).detail));
    for (const b of nav.shadowRoot!.querySelectorAll("button")) b.click();
    expect(seen).toEqual(["send", "album"]);
    nav.remove();
  });
});
