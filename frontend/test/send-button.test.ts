// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AfSendButton, glyphOf, type SendTarget } from "../src/components/af-send-button";
import { setLanguage } from "../src/i18n";
import { DUR } from "../src/styles/motion";

const BUERO: SendTarget = { id: "bl", name: "Büro links", orientation: "portrait" };
const SOFA: SendTarget = { id: "sofa", name: "Sofa", orientation: "landscape" };
const FLUR: SendTarget = { id: "flur", name: "Flur", orientation: "portrait" };
const LANG: SendTarget = { id: "x", name: "Ein sehr langer Name eines Rahmens im Obergeschoss rechts", orientation: "portrait" };

beforeEach(() => setLanguage("de"));
afterEach(() => {
  document.body.replaceChildren();
  setLanguage("de");
});

async function mount(props: Partial<AfSendButton> = {}): Promise<AfSendButton> {
  const el = document.createElement("af-send-button") as AfSendButton;
  Object.assign(el, { targets: [BUERO], ...props });
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const root = (el: AfSendButton) => el.shadowRoot!;
const group = (el: AfSendButton) => root(el).querySelector<HTMLElement>(".split")!;
const doors = (el: AfSendButton) => [...root(el).querySelectorAll<HTMLButtonElement>("button")];
const visibleLabel = (el: AfSendButton) => root(el).querySelector(".cell > span:not([data-off])")!.textContent!.replace(/\s+/g, " ").trim();

describe("af-send-button single", () => {
  it("keeps the chevron door by default and drops it with single", async () => {
    expect(root(await mount()).querySelectorAll("button[aria-haspopup]")).toHaveLength(1);
    const one = await mount({ single: true });
    expect(root(one).querySelector("button[aria-haspopup]")).toBeNull();
    expect(doors(one)).toHaveLength(1);
  });
});

describe("af-send-button label", () => {
  it("names one target, counts several, in both languages", async () => {
    expect(group(await mount()).getAttribute("aria-label")).toBe("An Büro links senden");
    expect(group(await mount({ targets: [BUERO, SOFA] })).getAttribute("aria-label")).toBe("An 2 Rahmen senden");
    setLanguage("en");
    expect(group(await mount()).getAttribute("aria-label")).toBe("Send to Büro links");
    expect(group(await mount({ targets: [BUERO, SOFA, FLUR] })).getAttribute("aria-label")).toBe("Send to 3 frames");
  });

  it("lets only the name give way: the words around it are separate spans, the name ellipsizes", async () => {
    const el = await mount({ targets: [LANG] });
    const spans = [...root(el).querySelectorAll(".cell > span:not([data-off]) .words, .cell > span:not([data-off]) .name")];
    expect(spans.map((s) => s.className)).toEqual(["words", "name", "words"]);
    expect(spans.map((s) => s.textContent)).toEqual(["An ", LANG.name, "senden"]);
    const css = [(AfSendButton.styles as unknown[]).flat(Infinity)]
      .flat()
      .map((s) => (s as { cssText?: string }).cssText ?? "")
      .join(" ");
    expect(css).toMatch(/\.name \{[^}]*overflow: hidden[^}]*text-overflow: ellipsis/s);
  });

  it("keeps the target named while busy and keeps both labels in one grid cell so the width cannot change", async () => {
    const idle = await mount();
    const long = async (el: AfSendButton): Promise<AfSendButton> => {
      // the look of work waits 300 ms
      expect(root(el).querySelector(".run")).toBeNull();
      await new Promise((ok) => setTimeout(ok, DUR.wait + 20));
      await el.updateComplete;
      return el;
    };
    const busy = await long(await mount({ busy: true }));
    expect(visibleLabel(busy)).toBe("Sendet an Büro links …");
    expect(root(busy).querySelector(".run")).not.toBeNull();
    // both layers exist in both states (the hidden one reserves the width), so the cell is as wide as the wider label
    for (const el of [idle, busy]) {
      const cell = root(el).querySelector(".cell")!;
      expect(cell.children).toHaveLength(2);
      expect(cell.querySelectorAll("[data-off]")).toHaveLength(1);
      expect(cell.textContent).toContain("An Büro links senden");
      expect(cell.textContent).toContain("Sendet an Büro links");
    }
    // the glyph stays while the line runs, so the lead is as wide as before
    expect(root(idle).querySelector(".lead")).not.toBeNull();
    expect(root(busy).querySelector(".lead")).not.toBeNull();
    expect(busy.hasAttribute("busy")).toBe(true);
    expect(group(await long(await mount({ busy: true, targets: [BUERO, SOFA] }))).querySelector(".cell > span:not([data-off])")!.textContent).toBe("Sendet an 2 Rahmen …");
  });
});

describe("af-send-button glyph", () => {
  it.each([
    [[BUERO], "portrait", 1],
    [[SOFA], "landscape", 1],
    [[BUERO, FLUR], "portraits", 2],
    [[SOFA, { ...SOFA, id: "s2" }], "landscapes", 2],
    [[BUERO, SOFA], "mixed", 2],
  ] as const)("draws %j as %s with %i bezel(s)", async (targets, kind, bezels) => {
    expect(glyphOf(targets)).toBe(kind);
    const el = await mount({ targets: [...targets] });
    const svg = root(el).querySelector("svg.glyph")!;
    expect(svg.getAttribute("data-glyph")).toBe(kind);
    expect(svg.querySelectorAll(".bezel")).toHaveLength(bezels);
    // the front bezel of a pair is covered with the button colour so it hides the back one
    expect(svg.querySelectorAll(".cover")).toHaveLength(bezels - 1);
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    const portrait = [...svg.querySelectorAll(".bezel")].filter((r) => r.getAttribute("width") === "9").length;
    expect(portrait).toBe(kind === "portrait" || kind === "portraits" ? bezels : kind === "mixed" ? 1 : 0);
  });
});

describe("af-send-button blocked", () => {
  it("swallows the click, links the reason with aria-describedby and shows it as the tooltip", async () => {
    const el = await mount({ disabled: true, disabledReason: "Kein Rahmen gewählt." });
    let sent = 0;
    let picked = 0;
    el.addEventListener("af-send", () => sent++);
    el.addEventListener("af-pick", () => picked++);
    const [main, door] = doors(el);
    for (const b of [main!, door!]) {
      expect(b.getAttribute("aria-disabled")).toBe("true");
      const reason = root(el).getElementById(b.getAttribute("aria-describedby")!)!;
      expect(reason.textContent).toBe("Kein Rahmen gewählt.");
      b.click();
    }
    expect(root(el).querySelector("af-tooltip")!.getAttribute("text")).toBe("Kein Rahmen gewählt.");
    expect(sent + picked).toBe(0);
  });

  it("is blocked while busy too", async () => {
    const el = await mount({ busy: true });
    let n = 0;
    el.addEventListener("af-send", () => n++);
    el.addEventListener("af-pick", () => n++);
    for (const b of doors(el)) b.click();
    expect(n).toBe(0);
  });
});

describe("af-send-button doors", () => {
  it("sends from the main door and opens the list from the chevron door", async () => {
    const el = await mount();
    const seen: string[] = [];
    el.addEventListener("af-send", () => seen.push("send"));
    el.addEventListener("af-pick", () => seen.push("pick"));
    const [main, door] = doors(el);
    main!.click();
    door!.click();
    expect(seen).toEqual(["send", "pick"]);
    expect(door!.getAttribute("aria-haspopup")).toBe("dialog");
    expect(door!.getAttribute("aria-label")).toBe("Rahmen wählen");
  });

  it("opens the list with Alt and the down arrow and reflects expanded on the chevron door", async () => {
    const el = await mount();
    let picked = 0;
    el.addEventListener("af-pick", () => picked++);
    group(el).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
    group(el).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(picked).toBe(1);
    expect(doors(el)[1]!.getAttribute("aria-expanded")).toBe("false");
    el.expanded = true;
    await el.updateComplete;
    expect(doors(el)[1]!.getAttribute("aria-expanded")).toBe("true");
  });
});

describe("af-send-button on a phone", () => {
  it("drops the glyph's lead but keeps the chevron door, and the words carry the only spaces", async () => {
    const wide = await mount();
    const narrow = await mount({ narrow: true });
    expect(narrow.hasAttribute("narrow")).toBe(true);
    const shown = (el: AfSendButton, sel: string) => getComputedStyle(root(el).querySelector(sel)!).display;
    expect(shown(wide, ".lead")).not.toBe("none");
    expect(shown(narrow, ".lead")).toBe("none");
    // the chevron stays in its door, drawn and not hidden
    expect(shown(narrow, ".door af-icon")).not.toBe("none");
    expect(doors(narrow)).toHaveLength(2);
    // the words carry their own spaces, so the cell's spans add no gap on top
    const css = (AfSendButton.styles as unknown[])
      .flat(Infinity)
      .map((x) => (x as { cssText?: string }).cssText ?? "")
      .join(" ");
    expect(/\.cell > span \{([^}]*)\}/.exec(css)![1]).not.toMatch(/gap/);
    expect(visibleLabel(narrow)).toBe("An Büro links senden");
  });
});

describe("af-send-button when the name is cut on a phone", () => {
  const rule = (sel: string) => {
    const css = (AfSendButton.styles as unknown[])
      .flat(Infinity)
      .map((x) => (x as { cssText?: string }).cssText ?? "")
      .join(" ");
    return new RegExp(`\\${sel} \\{([^}]*)\\}`).exec(css)![1]!;
  };

  it("keeps the target in the visible label; only the name gives way, never a bare short label", async () => {
    const el = await mount({ narrow: true, targets: [LANG] });
    expect(visibleLabel(el)).toBe(`An ${LANG.name} senden`);
    expect(root(el).querySelector(".name")!.textContent).toBe(LANG.name);
  });

  it("draws the fixed words at full width and lets only the name shrink and ellipsize", () => {
    // a shrinkable .words would let the name overprint "An" (seen at 390 px)
    expect(rule(".head > .words")).toMatch(/flex:\s*none/);
    expect(rule(".head > .words")).not.toMatch(/min-width/);
    expect(rule(".name")).toMatch(/overflow:\s*hidden/);
    expect(rule(".name")).toMatch(/text-overflow:\s*ellipsis/);
  });
});
